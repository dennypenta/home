import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apply, capture, merge } from "./core.ts";

test("preserves concurrent edits and inserted lines outside the block", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-range-test-"));
  try {
    const path = join(dir, "file.js");
    writeFileSync(path, "before\ntarget\nafter\n");
    const scope = capture(dir, "file.js", 2, 2);
    writeFileSync(path, "new line\nBEFORE\ntarget\nAFTER\n");
    apply(scope, "replacement\nextra\n");
    assert.equal(readFileSync(path, "utf8"), "new line\nBEFORE\nreplacement\nextra\nAFTER\n");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("rejects changes inside the authorized block", () => {
  assert.throws(() => merge({ path: "x", original: "target\n" }, "before\nchanged\nafter\n", "new\n"), /Conflict/);
});

test("rejects ambiguous duplicate blocks", () => {
  assert.throws(() => merge({ path: "x", original: "target\n" }, "target\ntarget\n", "new\n"), /ambiguous/);
});

test("does not match a block starting in the middle of a line", () => {
  assert.throws(() => merge({ path: "x", original: "target\n" }, "not-target\n", "new\n"), /Conflict/);
});

test("preserves CRLF and handles EOF without a newline", () => {
  assert.equal(merge({ path: "x", original: "b\r\n" }, "a\r\nb\r\nc\r\n", "B\r\n"), "a\r\nB\r\nc\r\n");
  assert.equal(merge({ path: "x", original: "last" }, "first\nlast", "LAST"), "first\nLAST");
  assert.throws(() => merge({ path: "x", original: "last" }, "last\nextra", "LAST"), /EOF/);
});

test("requires the trailing newline to preserve the following boundary", () => {
  assert.throws(() => merge({ path: "x", original: "b\n" }, "a\nb\nc\n", "B"), /newline/);
});

test("validates line ranges", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-range-test-"));
  try {
    writeFileSync(join(dir, "f"), "a\nb\n");
    assert.equal(capture(dir, "f", 1, 2).original, "a\nb\n");
    for (const [start, end] of [[0, 1], [2, 1], [1, 3], [1.5, 2]])
      assert.throws(() => capture(dir, "f", start, end));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
