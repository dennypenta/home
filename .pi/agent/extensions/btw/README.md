# /btw

Run `/btw <message>` to ask a side question using the selected model, effective system prompt, and current compaction-aware conversation context.

The answer appears as a UI notification. Neither the question nor answer is added to the session tree, so future context stays unchanged. This is a separate model request with no tool execution; it does not run the main agent's lifecycle/context hooks.

Requires an idle agent and a UI. Session shutdown cancels outstanding requests.

Reload extensions with `/reload` to enable it.

Test:

```sh
node btw/test.mjs /path/to/node_modules/@earendil-works/pi-coding-agent
```
