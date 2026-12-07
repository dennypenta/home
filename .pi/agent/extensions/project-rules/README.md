# Project rules

Runs project checks before Pi hands control back to you. Failed checks become visible messages and automatically resume the agent to fix them.

Reload Pi with `/reload` after installing this extension. If needed, install dependencies with `cd project-rules && npm install`.

Create `.pi/rules/typecheck.yaml` in your project root:

```yaml
command: npx tsc --noEmit
prompt: |
  There is a compiler error:
  {{.output}}
```

- Reads `.yaml`, `.yml`, and `.json` files alphabetically, freshly on each check.
- Each file requires `command` and `prompt`. `{{.output}}` expands to stdout/stderr and exit status; without it, output is appended.
- Searches upward from the session working directory for `.pi/rules`, stopping at the Git root.
- Runs commands sequentially using `bash` at the discovered project root. Exit zero passes; nonzero, timeout, or execution error fails.
- Allows three automatic repair continuations per user input. Remaining failures are displayed without continuing.
- Each command has a two-minute timeout; each failure output is capped at 24,000 characters.
- Aborted or errored agent runs do not trigger checks.

**Only use trusted rule files:** their commands execute automatically with your user permissions.

Tests: `cd project-rules && npm test`.
