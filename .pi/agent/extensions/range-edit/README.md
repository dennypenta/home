# Range edit

Loaded automatically from this extensions directory; run `/reload` in Pi.

```text
Simplify this function: /absolute/path/file.js#42-48
```

- Lines are inclusive, 1-based. Relative paths also work; paths cannot contain whitespace.
- Exactly one range per prompt grants one `replace_range` call. Supply the entire replacement block, not a diff.
- Only `read` and `replace_range` are permitted while scoped; shell, codemode, other tools, and ordinary edit/write are blocked.
- Captures the block before the run. At commit, locates its exact text at a line boundary in the latest file, preserving edits elsewhere even when line numbers shift.
- Changed, missing, or duplicated blocks fail closed. Send a fresh range after a conflict. Grants are in-memory and cleared on session load or the next user prompt; failed commits consume the grant too.
- A prompt without a range restores normal tools/permissions.

## Concurrency limits

Commits use Pi's file mutation queue, a same-directory temporary file, an immediate content recheck, and atomic rename. This preserves outside edits saved before commit, but **cannot guarantee coordination with an external editor**: a save between the final check and rename can race, and a later stale editor save can overwrite the result. Avoid saving at the exact commit instant; reload the editor afterward. Atomic replacement also changes inode identity (hard links are not updated). This is a Pi tool permission gate, not an OS sandbox against other extensions or processes.

## Tests

```sh
node --test range-edit/core.test.ts
```

`index.test.ts` additionally tests the extension hooks and one-shot grants; run with Pi's jiti loader/package aliases (or with the Pi packages locally resolvable).
