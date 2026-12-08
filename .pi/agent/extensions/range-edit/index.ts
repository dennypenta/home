import { Type } from "@earendil-works/pi-ai";
import { withFileMutationQueue, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { apply, capture, type Scope } from "./core.ts";

export default function rangeEdit(pi: ExtensionAPI) {
  let scope: Scope | undefined;
  let restricted = false;
  let used = false;
  let savedTools: string[] | undefined;

  function reset() {
    scope = undefined;
    restricted = false;
    used = false;
    if (savedTools) pi.setActiveTools(savedTools);
    savedTools = undefined;
  }

  pi.on("session_start", reset);
  pi.on("before_agent_start", (event, ctx) => {
    if (event.messageType !== "user") return;
    reset();
    const refs = [...event.prompt.matchAll(/(?:^|\s|[`"'])([^\s`"']+)#(\d+)-(\d+)(?=$|\s|[`"',.;])/g)];
    if (!refs.length) return;
    restricted = true;
    savedTools = pi.getActiveTools();
    pi.setActiveTools(["read", "replace_range"]);
    let instruction: string;
    try {
      if (refs.length !== 1) throw new Error("Specify exactly one file range per prompt.");
      const [, file, start, end] = refs[0];
      scope = capture(ctx.cwd, file.replace(/^@/, ""), Number(start), Number(end));
      instruction = `Range-only permission for ${scope.path}#${start}-${end}. Only replace_range may mutate files. Use it once with the complete replacement block, preserving its trailing newline. Other files and lines are not authorized. The tool relocates the unchanged block and rejects conflicts.\nAuthorized original block (JSON string):\n${JSON.stringify(scope.original)}`;
    } catch (error) {
      instruction = `Range permission denied: ${String(error)}. Do not edit anything; ask for a fresh valid range.`;
    }
    return {
      message: { customType: "range-edit", content: instruction, display: true },
    };
  });

  pi.on("tool_call", (event) => {
    if (restricted && event.toolName !== "read" && event.toolName !== "replace_range")
      return { block: true, reason: "Range-only permission: only read and replace_range are allowed." };
  });

  pi.registerTool({
    name: "replace_range",
    label: "Replace authorized range",
    description: "Replace the complete block authorized by the current prompt's file#start-end reference. Preserves edits outside that block; refuses changed or ambiguous blocks. Available only with explicit range permission, once per prompt.",
    parameters: Type.Object({ replacement: Type.String({ description: "Complete replacement block, including its trailing newline if present." }) }),
    async execute(_id, { replacement }) {
      const target = scope;
      if (!restricted || !target || used) throw new Error("No unused range permission. Ask for a fresh file#start-end prompt.");
      // Consume before queuing so parallel calls cannot reuse the same grant.
      used = true;
      await withFileMutationQueue(target.path, async () => {
        if (scope !== target) throw new Error("Range permission expired.");
        apply(target, replacement);
      });
      return { content: [{ type: "text", text: `Updated only the authorized block in ${target.path}.` }], details: undefined };
    },
  });
}
