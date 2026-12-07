import { convertToLlm, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function btw(pi: ExtensionAPI): void {
  let active: AbortController | undefined;

  pi.on("session_shutdown", () => {
    active?.abort();
    active = undefined;
  });

  pi.registerCommand("btw", {
    description: "Ask a contextual side question without saving it: /btw <message>",
    handler: async (args, ctx) => {
      const question = args.trim();
      if (!question) return ctx.ui.notify("Usage: /btw <message>", "warning");
      if (!ctx.hasUI) return ctx.ui.notify("btw requires a UI", "warning");
      if (active || !ctx.isIdle() || ctx.hasPendingMessages()) {
        return ctx.ui.notify("Wait for the current operation to finish.", "warning");
      }
      if (!ctx.model) return ctx.ui.notify("Select a model first.", "error");

      const controller = new AbortController();
      active = controller;
      ctx.ui.setStatus("btw", "Answering side question…");
      try {
        // A separate request avoids creating entries, abandoned branches, or compaction residue.
        const messages = convertToLlm(ctx.sessionManager.buildSessionProjection().messages);
        const response = await ctx.modelRegistry.complete(ctx.model, {
          systemPrompt: `${ctx.getSystemPrompt()}\n\nAnswer this side question using the conversation context. No tools are available. Do not claim to have performed actions.`,
          messages: [...messages, { role: "user", content: question, timestamp: Date.now() }],
        }, { signal: controller.signal });
        if (controller.signal.aborted || response.stopReason === "aborted") return;
        if (response.stopReason === "error") throw new Error(response.errorMessage || "Model request failed");
        const answer = response.content.filter((part) => part.type === "text").map((part) => part.text).join("\n");
        ctx.ui.notify(answer ? `btw: ${question}\n\n${answer}` : "No text response received.", "info");
      } catch (error) {
        if (!controller.signal.aborted) ctx.ui.notify(`btw failed: ${error instanceof Error ? error.message : String(error)}`, "error");
      } finally {
        if (active === controller) {
          active = undefined;
          ctx.ui.setStatus("btw", undefined);
        }
      }
    },
  });
}
