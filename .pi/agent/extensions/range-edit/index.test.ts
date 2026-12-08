import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import extension from "./index.ts";

test("range grant gates tools, applies once, and resets on the next prompt", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-range-gate-"));
  const handlers = new Map<string, Function>();
  let tool: any;
  let tools = ["read", "bash", "edit", "write"];
  extension({
    on: (name: string, handler: Function) => handlers.set(name, handler),
    registerTool: (value: any) => { tool = value; },
    getActiveTools: () => [...tools],
    setActiveTools: (value: string[]) => { tools = value; },
  } as any);
  const prompt = (text: string) => handlers.get("before_agent_start")!({ messageType: "user", prompt: text }, { cwd: dir });
  const call = (name: string) => handlers.get("tool_call")!({ toolName: name });
  try {
    writeFileSync(join(dir, "f.js"), "first\ntarget\nlast\n");
    const result = prompt(` @${join(dir, "f.js")}#2-2\n\nrefactor it`);
    assert.doesNotMatch(result.message.content, /permission denied/i);
    assert.deepEqual(tools, ["read", "replace_range"]);
    for (const name of ["bash", "edit", "write", "codemode", "unknown"])
      assert.equal(call(name).block, true);
    assert.equal(call("read"), undefined);
    writeFileSync(join(dir, "f.js"), "FIRST\ntarget\nlast\n");
    await tool.execute("1", { replacement: "new\n" });
    assert.equal(readFileSync(join(dir, "f.js"), "utf8"), "FIRST\nnew\nlast\n");
    await assert.rejects(() => tool.execute("2", { replacement: "again\n" }), /No unused/);
    prompt("Ordinary prompt");
    assert.deepEqual(tools, ["read", "bash", "edit", "write"]);
    assert.equal(call("bash"), undefined);
    await assert.rejects(() => tool.execute("3", { replacement: "no\n" }), /No unused/);
    prompt("Fix missing.js#1-2");
    assert.equal(call("write").block, true);
    await assert.rejects(() => tool.execute("4", { replacement: "no\n" }), /No unused/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
