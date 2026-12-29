import assert from "node:assert/strict";
import test from "node:test";
import { AgentSession, SessionManager } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { createContextReader, footerStats, hasNerdFonts } from "../src/footer.ts";

test("Windows Terminal detection respects explicit font overrides", () => {
	assert.equal(hasNerdFonts({ WT_SESSION: "test" }), true);
	assert.equal(hasNerdFonts({ PI_NERD_FONTS: "0", WT_SESSION: "test" }), false);
	assert.equal(hasNerdFonts({ PI_NERD_FONTS: "1" }), true);
	assert.equal(hasNerdFonts({ WT_SESSION: "", TERM: "xterm" }), false);
	assert.equal(hasNerdFonts({ TERM_PROGRAM: "WezTerm" }), true);
});

test("context follows Pi's branch, compaction, model and session without repeated scans", () => {
	const read = createContextReader();
	const manager = SessionManager.inMemory();
	let calls = 0;
	const source = {
		sessionManager: manager,
		model: { contextWindow: 10000 },
		routedModel: undefined as { model: { contextWindow: number } } | undefined,
		_limitsModel() { return this.routedModel?.model ?? this.model; },
		getContextUsage() {
			calls++;
			return AgentSession.prototype.getContextUsage.call(this as unknown as AgentSession);
		},
	};
	const session = source as unknown as AgentSession;
	assert.equal(read(undefined), undefined);
	for (let i = 0; i < 100; i++) assert.equal(read(session)?.tokens, 0);
	assert.equal(calls, 1);
	const leaf = manager.appendMessage({ role: "user", content: "中文测试".repeat(100), timestamp: 1 });
	const before = read(session);
	assert.ok(before?.tokens);
	manager.appendCompaction("summary", leaf, 100);
	assert.equal(read(session)?.tokens, null);
	assert.equal(read(session)?.tokens, null);
	assert.equal(calls, 3);
	manager.appendMessage({
		role: "assistant", content: [{ type: "text", text: "done" }], timestamp: 2,
		api: "openai-completions", provider: "test", model: "test", stopReason: "stop",
		usage: {
			input: 300, output: 20, cacheRead: 0, cacheWrite: 0, totalTokens: 320,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
	});
	assert.equal(read(session)?.tokens, 320);
	manager.branch(leaf);
	assert.deepEqual(read(session), before);
	source.model = { contextWindow: 20000 };
	assert.equal(read(session)?.contextWindow, 20000);
	source.routedModel = { model: { contextWindow: 40000 } };
	assert.equal(read(session)?.contextWindow, 40000);
	source.routedModel.model.contextWindow = 0;
	assert.equal(read(session), undefined);
	assert.equal(read(session), undefined);
	assert.equal(calls, 8);
	read({ ...source } as unknown as AgentSession);
	assert.equal(calls, 9);
});

test("each width shows only complete metrics and reflects live totals", () => {
	const snapshot = { entries: [], messages: 12345, trimmed: 45 };
	const usage = { input: 1234, output: 789, cost: 12.345 };
	const context = { tokens: 2000, contextWindow: 10000, percent: 20 };
	const parts = [" snapshot 12345 msgs (-45)", " 20.0%/10k", " ↑1.2k", " ↓789", " $12.345"];
	assert.equal(footerStats(snapshot, usage, context, 140), parts.join(""));
	for (let width = 0; width <= 80; width++) {
		const shown = footerStats(snapshot, usage, context, width);
		assert.ok(visibleWidth(shown) <= width);
		assert.equal(parts.filter((part) => shown.includes(part)).join(""), shown);
	}
	usage.output++;
	assert.match(footerStats(snapshot, usage, { ...context, tokens: null, percent: null }, 140), /\?\/10k ↑1.2k ↓790/);
});
