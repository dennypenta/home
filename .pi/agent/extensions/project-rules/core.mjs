import { access, readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';

// Bound autonomous repair cycles, command duration, and model-facing output.
const MAX_RETRIES = 3;
const TIMEOUT_MS = 120_000;
const MAX_OUTPUT = 24_000;

async function exists(path) {
  try { await access(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

export async function loadRules(cwd) {
  let root = resolve(cwd);
  while (!(await exists(join(root, '.pi', 'rules')))) {
    if (await exists(join(root, '.git')) || dirname(root) === root) return { root, rules: [] };
    root = dirname(root);
  }
  const directory = join(root, '.pi', 'rules');
  const files = (await readdir(directory, { withFileTypes: true }))
    .filter(file => file.isFile() && /\.(ya?ml|json)$/i.test(file.name))
    .map(file => file.name).sort();
  const rules = [];
  for (const name of files) {
    const rule = parse(await readFile(join(directory, name), 'utf8'));
    if (!rule || typeof rule.command !== 'string' || !rule.command.trim() ||
        typeof rule.prompt !== 'string' || !rule.prompt.trim()) {
      throw new Error(`${name}: expected non-empty command and prompt strings`);
    }
    rules.push({ name, command: rule.command, prompt: rule.prompt });
  }
  return { root, rules };
}

export function registerRules(pi) {
  let retries = 0;
  pi.on('session_start', () => { retries = 0; });
  pi.on('input', () => { retries = 0; });
  pi.on('agent_before_settle', async (event, ctx) => {
    // Never restart an aborted/failed run or compete with an existing continuation.
    if (event.outcome !== 'completed' || event.continue) return;
    try {
      const { root, rules } = await loadRules(ctx.cwd);
      const failures = [];
      for (const rule of rules) {
        if (ctx.signal?.aborted) return;
        let output;
        try {
          const result = await pi.exec('bash', ['-c', rule.command], {
            cwd: root, timeout: TIMEOUT_MS, signal: ctx.signal,
          });
          if (ctx.signal?.aborted) return;
          if (result.code === 0 && !result.killed) continue;
          output = [result.stdout, result.stderr].filter(Boolean).join('\n') || '(no output)';
          output += `\nExit code: ${result.code}${result.killed ? ' (killed or timed out)' : ''}`;
        } catch (error) {
          if (ctx.signal?.aborted) return;
          output = String(error);
        }
        if (output.length > MAX_OUTPUT) output = output.slice(0, MAX_OUTPUT) + '\n[output truncated]';
        const prompt = /{{\s*\.output\s*}}/.test(rule.prompt)
          ? rule.prompt.replace(/{{\s*\.output\s*}}/g, () => output)
          : `${rule.prompt}\n${output}`;
        failures.push(`Rule: ${rule.name}\nCommand: ${rule.command}\n${prompt}`);
      }
      if (!failures.length) { retries = 0; return; }
      const exhausted = retries >= MAX_RETRIES;
      if (!exhausted) retries++;
      return {
        entries: [{
          type: 'custom_message', customType: 'project-rules', display: true,
          content: `${exhausted ? 'Automatic repair limit reached. Checks still fail:' : 'Fix these failed project checks, then finish again:'}\n\n${failures.join('\n\n')}`,
        }],
        continue: !exhausted,
      };
    } catch (error) {
      ctx.ui.notify(`Project rules: ${error.message}`, 'error');
    }
  });
}
