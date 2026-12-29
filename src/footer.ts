import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import type { Snapshot } from "./snapshot.ts";

/** Match pi-powerline's automatic icon detection. */
export function hasNerdFonts(env: NodeJS.ProcessEnv = process.env): boolean {
	if (env.PI_NERD_FONTS === "1") return true;
	if (env.PI_NERD_FONTS === "0") return false;
	if (env.GHOSTTY_RESOURCES_DIR || env.HERDR_ENV || env.WT_SESSION) return true;
	const terminal = `${env.TERM_PROGRAM ?? ""} ${env.TERM ?? ""}`.toLowerCase();
	return ["iterm", "wezterm", "kitty", "ghostty", "alacritty", "herdr"].some((t) => terminal.includes(t));
}

type Context = ReturnType<AgentSession["getContextUsage"]>;

/** Pi estimates from the persisted branch, including compactions, not in-flight text deltas.
 * A routed model can change the effective window after an assistant response. */
export function createContextReader() {
	let last: {
		session: AgentSession;
		id: string;
		leaf: string | null;
		model: AgentSession["model"];
		window: number | undefined;
		usage: Context;
	} | undefined;
	return (session: AgentSession | undefined): Context => {
		if (!session) return undefined;
		const id = session.sessionManager.getSessionId();
		const leaf = session.sessionManager.getLeafId();
		const model = session.model;
		const window = (session.routedModel?.model ?? model)?.contextWindow;
		if (last?.session !== session || last.id !== id || last.leaf !== leaf || last.model !== model || last.window !== window) {
			last = { session, id, leaf, model, window, usage: session.getContextUsage() };
		}
		return last.usage;
	};
}

function formatTokens(count: number): string {
	if (count < 1000) return `${count}`;
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	return `${(count / 1000000).toFixed(1)}M`;
}

export function footerStats(
	snapshot: Snapshot,
	usage: { input: number; output: number; cost: number },
	context: Context,
	width: number,
): string {
	const parts = [`snapshot ${snapshot.messages} msgs${snapshot.trimmed > 0 ? ` (-${snapshot.trimmed})` : ""}`];
	if (context && context.contextWindow > 0) {
		const pct = context.tokens === null ? "?" : `${((context.tokens / context.contextWindow) * 100).toFixed(1)}%`;
		parts.push(`${pct}/${formatTokens(context.contextWindow)}`);
	}
	if (usage.input) parts.push(`↑${formatTokens(usage.input)}`);
	if (usage.output) parts.push(`↓${formatTokens(usage.output)}`);
	if (usage.cost) parts.push(`$${usage.cost.toFixed(3)}`);
	let shown = "";
	for (const part of parts) {
		const next = `${shown} ${part}`;
		if (visibleWidth(next) <= width) shown = next;
	}
	return shown;
}
