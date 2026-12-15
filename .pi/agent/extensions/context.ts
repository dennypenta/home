// /context estimates text tokens without making a model request.
import { buildSessionContext, convertToLlm, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

// Roughly four characters per token; images and provider framing are excluded.
const est = (chars: number) => Math.round(chars / 4);
const fmt = (tokens: number) => (tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : `${tokens}`);

/** The largest entries, then the rest as one "other" line. */
function top(map: Map<string, number>, n: number): [string, number][] {
    const sorted = [...map].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    if (sorted.length <= n + 1) return sorted;
    const rest = sorted.slice(n).reduce((s, [, v]) => s + v, 0);
    return [...sorted.slice(0, n), [`${sorted.length - n} more`, rest]];
}

export default function (pi: ExtensionAPI) {
    pi.registerCommand("context", {
        description: "Where the context goes: system prompt, tools and conversation, by size",
        handler: async (_args, ctx) => {
            const prompt = ctx.getSystemPrompt();
            const options = ctx.getSystemPromptOptions();
            const promptParts = new Map<string, number>();
            for (const file of options.contextFiles ?? []) promptParts.set(file.path.replace(ctx.cwd + "/", ""), est(file.content.length));
            const skills = prompt.match(/<available_skills>[\s\S]*?<\/available_skills>/)?.[0];
            if (skills) promptParts.set(`skills (${options.skills?.length ?? 0})`, est(skills.length));
            const userParts = [...promptParts.values()].reduce((s, v) => s + v, 0);
            promptParts.set("Pi and extension instructions", Math.max(0, est(prompt.length) - userParts));

            // Hidden declarations remain callable through other tools, but are not sent directly.
            const hidden = new Set(options.hiddenTools ?? []);
            const active = new Set(pi.getActiveTools());
            const tools = new Map<string, number>();
            for (const t of pi.getAllTools()) {
                if (!active.has(t.name) || hidden.has(t.name)) continue;
                tools.set(t.name, est(t.name.length + (t.description?.length ?? 0) + JSON.stringify(t.parameters ?? {}).length));
            }

            // Reconstruct the active branch after compaction, rather than counting abandoned entries.
            const sm = ctx.sessionManager;
            const messages = convertToLlm(buildSessionContext(sm.getEntries(), sm.getLeafId()).messages);
            const convo = new Map<string, number>();
            const results = new Map<string, number>();
            let images = 0;
            const add = (m: Map<string, number>, k: string, chars: number) => m.set(k, (m.get(k) ?? 0) + est(chars));
            for (const msg of messages as Array<{ role: string; toolName?: string; content: unknown }>) {
                const parts = (typeof msg.content === "string" ? [{ type: "text", text: msg.content }] : msg.content) as Array<Record<string, any>>;
                for (const p of parts ?? []) {
                    if (p.type === "image") images++;
                    else if (msg.role === "toolResult") add(results, msg.toolName ?? "?", p.text?.length ?? 0);
                    else if (p.type === "thinking") add(convo, "thinking", p.thinking?.length ?? 0);
                    else if (p.type === "toolCall") add(convo, "tool calls", JSON.stringify(p.arguments ?? {}).length);
                    else if (p.type === "text") add(convo, msg.role === "user" ? "your messages" : msg.role === "assistant" ? "replies" : msg.role, p.text?.length ?? 0);
                }
            }
            const resultTotal = [...results.values()].reduce((s, v) => s + v, 0);
            if (resultTotal) convo.set("tool results", resultTotal);

            const sum = (m: Map<string, number>) => [...m.values()].reduce((s, v) => s + v, 0);
            const total = sum(promptParts) + sum(tools) + sum(convo);
            const theme = ctx.ui.theme;
            const muted = (text: string) => theme.fg("dim", text);
            const label = (text: string) => {
                const clipped = truncateToWidth(text, 30);
                return clipped + " ".repeat(Math.max(0, 30 - visibleWidth(clipped)));
            };
            // Ten cells show each section's share of the estimated total, not window usage.
            const bar = (share: number) => {
                const filled = Math.max(0, Math.min(10, Math.round(share * 10)));
                return theme.fg("accent", "━".repeat(filled)) + muted("─".repeat(10 - filled));
            };
            const lines = [
                theme.bold(theme.fg("accent", "Context")) + muted("  ·  ") + theme.bold(`~${fmt(total)} tokens`),
                muted("Text estimates · section bars show share of total"),
            ];
            const detail = (name: string, value: number, prefix: string) =>
                muted(label(prefix + name)) + " ".repeat(11) + muted(fmt(value).padStart(7));
            const section = (title: string, m: Map<string, number>, n: number, sub?: [string, Map<string, number>]) => {
                const value = sum(m);
                const share = total ? value / total : 0;
                lines.push("", theme.bold(label(title)) + bar(share) + " " +
                    theme.fg("accent", fmt(value).padStart(7)) + muted(`${Math.round(share * 100)}%`.padStart(5)));
                const entries = top(m, n);
                entries.forEach(([k, v], i) => {
                    const last = i === entries.length - 1;
                    lines.push(detail(k, v, last ? "  └─ " : "  ├─ "));
                    if (sub && k === sub[0]) {
                        const children = top(sub[1], 5);
                        children.forEach(([sk, sv], j) => lines.push(detail(sk, sv,
                            (last ? "     " : "  │  ") + (j === children.length - 1 ? "└─ " : "├─ "))));
                    }
                });
            };
            section("System prompt", promptParts, 6);
            section(`Tools · ${tools.size} declared`, tools, 6);
            section(`Conversation · ${messages.length} messages`, convo, 6, ["tool results", results]);
            if (images) lines.push(muted(`  + ${images} image${images === 1 ? "" : "s"} (not counted)`));

            const usage = ctx.getContextUsage();
            lines.push("", muted("─".repeat(53)));
            if (usage?.tokens != null) {
                const percent = usage.contextWindow > 0 ? ` · ${(usage.tokens / usage.contextWindow * 100).toFixed(1)}% used` : "";
                lines.push(muted(`Provider · ${fmt(usage.tokens)} / ${fmt(usage.contextWindow)}${percent}`));
                lines.push(muted("Last request count · estimates exclude images and framing"));
            } else {
                lines.push(muted("Provider count unavailable · images and framing excluded"));
            }
            ctx.ui.notify(lines.join("\n"), "info");
        },
    });
}
