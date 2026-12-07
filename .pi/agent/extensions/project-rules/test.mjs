import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRules, registerRules } from './core.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'pi-rules-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '.git'));
  await mkdir(join(root, '.pi/rules'), { recursive: true });
  await writeFile(join(root, '.pi/rules/tsc.yaml'), 'command: tsc\nprompt: |\n  Compiler error:\n  {{.output}}\n');
  return root;
}

function harness(root, exec) {
  const handlers = new Map();
  registerRules({ on: (name, fn) => handlers.set(name, fn), exec });
  const event = { outcome: 'completed', continue: false, context: { canContinue: false } };
  const ctx = { cwd: root, ui: { notify: message => { throw new Error(message); } } };
  return { handlers, run: (overrides = {}) => handlers.get('agent_before_settle')({ ...event, ...overrides }, ctx) };
}

test('checks run after a final assistant response even when current context cannot continue', async t => {
  const root = await fixture(t);
  let calls = 0;
  const h = harness(root, async () => {
    calls++;
    return { code: 1, stdout: 'compiler error', stderr: '', killed: false };
  });
  // Pi reports false when the final context message is an assistant response.
  // The returned custom message supplies the context needed to continue.
  const result = await h.run({ context: { canContinue: false } });
  assert.equal(calls, 1);
  assert.equal(result.continue, true);
  assert.equal(result.entries[0].type, 'custom_message');
  assert.match(result.entries[0].content, /compiler error/);
});

test('loads YAML and JSON in order, finds root from subdirectory', async t => {
  const root = await fixture(t);
  await mkdir(join(root, 'src'));
  await writeFile(join(root, '.pi/rules/a.json'), JSON.stringify({ command: 'true', prompt: 'ok' }));
  const loaded = await loadRules(join(root, 'src'));
  assert.equal(loaded.root, root);
  assert.deepEqual(loaded.rules.map(rule => rule.name), ['a.json', 'tsc.yaml']);
});

test('failure continues with output; success settles; command runs at root', async t => {
  const root = await fixture(t);
  let code = 1;
  const h = harness(root, async (command, args, options) => {
    assert.equal(command, 'bash');
    assert.deepEqual(args, ['-c', 'tsc']);
    assert.equal(options.cwd, root);
    return { code, stdout: 'error $&', stderr: 'diagnostic', killed: false };
  });
  const result = await h.run();
  assert.equal(result.continue, true);
  assert.match(result.entries[0].content, /Compiler error:\nerror \$&\ndiagnostic/);
  code = 0;
  assert.equal(await h.run(), undefined);
});

test('limits repairs and resets on user input; abort/error do not run checks', async t => {
  const root = await fixture(t);
  let calls = 0;
  const h = harness(root, async () => { calls++; return { code: 1, stdout: '', stderr: '', killed: false }; });
  for (let i = 0; i < 3; i++) assert.equal((await h.run()).continue, true);
  assert.equal((await h.run()).continue, false);
  h.handlers.get('input')();
  assert.equal((await h.run()).continue, true);
  for (const event of [{ outcome: 'aborted' }, { outcome: 'error' }, { continue: true }]) {
    assert.equal(await h.run(event), undefined);
  }
  assert.equal(calls, 5);
});

test('missing rules are a no-op; malformed rules are rejected', async t => {
  const root = await fixture(t);
  await rm(join(root, '.pi/rules'), { recursive: true });
  assert.deepEqual((await loadRules(root)).rules, []);
  await mkdir(join(root, '.pi/rules'));
  await writeFile(join(root, '.pi/rules/bad.yaml'), 'command: false');
  await assert.rejects(loadRules(root), /expected non-empty/);
});

test('timeouts and execution errors feed back as failures', async t => {
  const root = await fixture(t);
  const killed = harness(root, async () => ({ code: 0, killed: true, stdout: '', stderr: '' }));
  assert.match((await killed.run()).entries[0].content, /timed out/);
  const thrown = harness(root, async () => { throw new Error('spawn failed'); });
  assert.match((await thrown.run()).entries[0].content, /spawn failed/);
});
