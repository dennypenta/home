import { readFileSync, realpathSync, statSync, writeFileSync, renameSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";

export interface Scope {
  path: string;
  original: string;
}

export function capture(cwd: string, file: string, start: number, end: number): Scope {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start)
    throw new Error("Invalid inclusive line range.");
  const path = realpathSync(resolve(cwd, file));
  const text = readFileSync(path, "utf8");
  if (text.includes("\0")) throw new Error("Binary files are not supported.");
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  if (end > lines.length) throw new Error("Range exceeds file length.");
  return { path, original: lines.slice(start - 1, end).join("") };
}

export function merge(scope: Scope, current: string, replacement: string): string {
  const matches: number[] = [];
  let offset = 0;
  while (offset <= current.length) {
    const found = current.indexOf(scope.original, offset);
    if (found < 0) break;
    if (found === 0 || current[found - 1] === "\n") matches.push(found);
    offset = found + 1;
  }
  if (matches.length !== 1)
    throw new Error("Conflict: authorized block changed, disappeared, or is ambiguous. Send a fresh range.");
  const start = matches[0];
  const end = start + scope.original.length;
  if (scope.original.endsWith("\n") && !replacement.endsWith("\n"))
    throw new Error("Replacement must retain the block's trailing newline.");
  // An EOF block without a newline must still end at EOF after relocation.
  if (!scope.original.endsWith("\n") && end !== current.length)
    throw new Error("Conflict: the original EOF boundary changed.");
  return current.slice(0, start) + replacement + current.slice(end);
}

export function apply(scope: Scope, replacement: string): void {
  if (realpathSync(scope.path) !== scope.path) throw new Error("File path changed.");
  const before = readFileSync(scope.path, "utf8");
  const next = merge(scope, before, replacement);
  const temp = join(dirname(scope.path), `.pi-range-${randomUUID()}`);
  try {
    writeFileSync(temp, next, { flag: "wx", mode: statSync(scope.path).mode });
    // Detect editor saves during preparation; rename keeps readers from seeing a partial file.
    if (readFileSync(scope.path, "utf8") !== before || realpathSync(scope.path) !== scope.path)
      throw new Error("Conflict: file changed during commit. Retry.");
    renameSync(temp, scope.path);
  } finally {
    try { unlinkSync(temp); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}
