import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const host = process.argv[2];
assert.ok(host, 'Pass the installed pi-coding-agent package directory.');
const { loadExtensions } = await import(pathToFileURL(join(host, 'dist/core/extensions/loader.js')).href);
const loaded = await loadExtensions([resolve(import.meta.dirname, 'index.ts')], process.cwd());
assert.deepEqual(loaded.errors, []);
const ext = loaded.extensions[0];
const handler = ext.commands.get('btw').handler;
const history = [{ role: 'user', content: 'Existing context', timestamp: 1 }];
const original = structuredClone(history);
const notifications = [];
const statuses = [];
let calls = 0;
let complete = async (_model, context, options) => {
  calls++;
  assert.match(context.systemPrompt, /Current system prompt/);
  assert.deepEqual(context.messages.slice(0, -1), history);
  assert.equal(context.messages.at(-1).content, 'Side question');
  assert.ok(options.signal instanceof AbortSignal);
  return { stopReason: 'stop', content: [{ type: 'text', text: 'Side answer' }] };
};
const ctx = {
  hasUI: true, model: { id: 'test' }, isIdle: () => true, hasPendingMessages: () => false,
  getSystemPrompt: () => 'Current system prompt',
  sessionManager: { buildSessionProjection: () => ({ messages: history }) },
  modelRegistry: { complete: (...args) => complete(...args) },
  ui: { notify: (text, level) => notifications.push({ text, level }), setStatus: (...args) => statuses.push(args) },
};
await handler('  Side question  ', ctx);
assert.match(notifications.at(-1).text, /Side answer/);
assert.deepEqual(history, original, 'Side exchange must not modify the conversation');
assert.deepEqual(statuses.at(-1), ['btw', undefined]);
await handler('', ctx);
assert.match(notifications.at(-1).text, /Usage/);
await handler('Side question', { ...ctx, isIdle: () => false });
await handler('Side question', { ...ctx, hasPendingMessages: () => true });
await handler('Side question', { ...ctx, model: undefined });
assert.equal(calls, 1);
complete = async () => ({ stopReason: 'error', errorMessage: 'Provider failed', content: [] });
await handler('Side question', ctx);
assert.match(notifications.at(-1).text, /Provider failed/);
assert.deepEqual(statuses.at(-1), ['btw', undefined]);
let finish;
complete = (_model, _context, { signal }) => new Promise(resolve => {
  finish = () => resolve({ stopReason: 'stop', content: [{ type: 'text', text: 'Stale answer' }] });
  signal.addEventListener('abort', finish);
});
const pending = handler('Side question', ctx);
await handler('Side question', ctx);
assert.match(notifications.at(-1).text, /Wait/);
for (const hook of ext.handlers.get('session_shutdown') ?? []) await hook({}, ctx);
await pending;
assert.ok(!notifications.some(({ text }) => text.includes('Stale answer')));
assert.deepEqual(history, original);
console.log('PASS: context, transient answer, guards, provider failure, concurrency, shutdown cancellation');
