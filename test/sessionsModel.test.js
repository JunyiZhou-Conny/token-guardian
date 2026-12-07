"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { formatModel, matchesSearch, visibleSessions, costState, entrypointLabel, sessionState, liveSummary, sumSessions } = require("../src/ui/sessionsModel");
const { demoSessions } = require("../src/demo");
const { publicSessions, PUBLIC_FIELDS } = require("../src/usage/sessions");

const sessions = [
  { id: "4f1c9a00-aaaa", tool: "claude", title: "Refactor parser", project: "compiler", model: "claude-opus-5-5", models: ["claude-opus-5-5", "claude-haiku-5-5"], live: "busy" },
  { id: "9b2e0000-bbbb", tool: "codex", title: null, project: "website", model: "gpt-6.1-sol", models: ["gpt-6.1-sol"], live: "recent" },
  { id: "c0ffee00-cccc", tool: "claude", title: "Write tests", project: "compiler", model: "claude-sonnet-5-5", models: ["claude-sonnet-5-5"], live: null },
];
const ids = (list) => list.map((s) => s.id.slice(0, 4));

test("cloud sessions: their own filter, also under their tool, found by \"cloud\" or \"chatgpt\"", () => {
  const cloud = [
    { id: "cloud-1111", tool: "codex", cloud: true, kind: "task", title: "Add retry", live: "working" },
    { id: "cloud-2222", tool: "codex", cloud: true, kind: "chat", title: "Plan the parser rewrite", live: null },
  ];
  const all = (list) => list.map((s) => s.id);
  assert.deepEqual(all(visibleSessions(cloud, { filter: "cloud" })), ["cloud-1111", "cloud-2222"]);
  assert.deepEqual(all(visibleSessions(cloud, { filter: "codex" })), ["cloud-1111", "cloud-2222"]);
  assert.deepEqual(all(visibleSessions(cloud, { filter: "claude" })), []);
  assert.deepEqual(all(visibleSessions(cloud, { filter: "live" })), ["cloud-1111"]);
  assert.deepEqual(all(visibleSessions(cloud, { query: "chatgpt parser" })), ["cloud-2222"]);
  assert.deepEqual(all(visibleSessions(cloud, { query: "cloud" })), ["cloud-1111", "cloud-2222"]);
  assert.deepEqual(ids(visibleSessions(sessions, { filter: "cloud" })), [], "local sessions are never cloud");
  assert.deepEqual(ids(visibleSessions(sessions, { query: "cloud" })), []);
});

test("search matches title, project, model, tool and the start of the id, all words together", () => {
  assert.deepEqual(ids(visibleSessions(sessions, { query: "parser" })), ["4f1c"]);
  assert.deepEqual(ids(visibleSessions(sessions, { query: "COMPILER" })), ["4f1c", "c0ff"]);
  assert.deepEqual(ids(visibleSessions(sessions, { query: "haiku" })), ["4f1c"], "any model the session used");
  assert.deepEqual(ids(visibleSessions(sessions, { query: "sonnet 5.5" })), ["c0ff"], "the readable model name");
  assert.deepEqual(ids(visibleSessions(sessions, { query: "codex" })), ["9b2e"]);
  assert.deepEqual(ids(visibleSessions(sessions, { query: "claude code" })), ["4f1c", "c0ff"]);
  assert.deepEqual(ids(visibleSessions(sessions, { query: "9b2e" })), ["9b2e"], "id prefix");
  assert.deepEqual(ids(visibleSessions(sessions, { query: "aaaa" })), [], "only the start of the id");
  assert.deepEqual(ids(visibleSessions(sessions, { query: "compiler tests" })), ["c0ff"]);
  assert.equal(matchesSearch(sessions[0], "   "), true);
});

test("filter chips: live (Claude busy/idle, Codex working/recent), per tool, all", () => {
  assert.deepEqual(ids(visibleSessions(sessions, { filter: "live" })), ["4f1c", "9b2e"]);
  assert.deepEqual(ids(visibleSessions(sessions, { filter: "codex" })), ["9b2e"]);
  assert.deepEqual(ids(visibleSessions(sessions, { filter: "claude", query: "tests" })), ["c0ff"]);
  assert.equal(visibleSessions(sessions, {}).length, 3);
});

test("model names read naturally; unknown ones are left as they are", () => {
  assert.equal(formatModel("claude-opus-5-5"), "Opus 5.5");
  assert.equal(formatModel("claude-haiku-4-5-20251001"), "Haiku 4.5");
  assert.equal(formatModel("claude-fable-5"), "Fable 5");
  assert.equal(formatModel("claude-opus-5-5[1m]"), "Opus 5.5");
  assert.equal(formatModel("gpt-6.1-sol"), "gpt-6.1-sol");
  assert.equal(formatModel(null), null);
});

test("demo sessions are clearly fake and pass through the same public filter", () => {
  const demo = publicSessions(demoSessions(() => Date.parse("2026-11-19T15:00:00Z")));
  assert.equal(demo.demo, true);
  for (const session of demo.list) {
    assert.deepEqual(Object.keys(session).sort(), [...PUBLIC_FIELDS].sort());
    assert.ok(session.title === null || session.title.startsWith("Demo:"));
    assert.ok(session.project.startsWith("demo-"));
  }
  assert.ok(!JSON.stringify(demo).includes("/Users/"));
});

test("row cost: a sum that leaves out unpriced tokens is partial, never shown as the whole cost", () => {
  assert.equal(costState({ requests: 3, costUSD: 3.12, unpricedTokens: 0 }), "full");
  assert.equal(costState({ requests: 3, costUSD: 3.12, unpricedTokens: 400_000 }), "partial");
  assert.equal(costState({ requests: 3, costUSD: null, unpricedTokens: 900 }), "unknown");
  assert.equal(costState({ requests: 0, costUSD: null, unpricedTokens: 0 }), "none");
  assert.equal(costState({ requests: null, costUSD: null, unpricedTokens: null }), "none", "unread logs show no cost, not $0.00");
});

test("'Runs in' uses plain labels per tool and hides raw values it doesn't know", () => {
  const labels = { claude: { cli: "Command line" }, codex: { codex_cli_rs: "Codex CLI" } };
  assert.equal(entrypointLabel({ tool: "claude", entrypoint: "cli" }, labels), "Command line");
  assert.equal(entrypointLabel({ tool: "codex", entrypoint: "codex_cli_rs" }, labels), "Codex CLI");
  assert.equal(entrypointLabel({ tool: "codex", entrypoint: "codex_something_new" }, labels), null);
  assert.equal(entrypointLabel({ tool: "codex", entrypoint: "cli" }, labels), null, "labels are per tool");
  assert.equal(entrypointLabel({ tool: "claude", entrypoint: "toString" }, labels), null);
  assert.equal(entrypointLabel({ tool: "claude", entrypoint: null }, labels), null);
});

test("state text: how long a session has been working or idle; unknown start stays unknown", () => {
  const now = 1_000_000_000;
  const min = 60_000;
  assert.deepEqual(sessionState({ live: "busy", statusSince: now - 4 * min }, now), { kind: "working", ms: 4 * min });
  assert.deepEqual(sessionState({ live: "idle", statusSince: now - 12 * min }, now), { kind: "idle", ms: 12 * min });
  assert.deepEqual(sessionState({ live: "busy", statusSince: null }, now), { kind: "working", ms: null });
  assert.deepEqual(sessionState({ live: "idle" }, now), { kind: "idle", ms: null }, "a missing field is unknown, not zero");
  assert.deepEqual(sessionState({ live: "working", statusSince: null, lastActivityAt: now - min }, now), { kind: "working", ms: null }, "Codex has no status clock");
  assert.deepEqual(sessionState({ live: "recent", lastActivityAt: now - 3 * min }, now), { kind: "recent", ms: 3 * min });
  assert.deepEqual(sessionState({ live: null, lastActivityAt: now - 300 * min }, now), { kind: "ended", ms: 300 * min });
  assert.deepEqual(sessionState({ live: null, lastActivityAt: null }, now), { kind: "ended", ms: null });
  assert.equal(sessionState({ live: "busy", statusSince: now + min }, now).ms, 0, "a clock a little ahead never gives a negative time");
});

test("summary line counts running sessions and adds only the hourly costs that are known", () => {
  const list = [
    { live: "busy", costPerHour: 3.1 }, { live: "working", costPerHour: null }, { live: "idle", costPerHour: 0.44 },
    { live: "recent", costPerHour: null }, { live: null, costPerHour: 99 },
  ];
  assert.deepEqual(liveSummary(list), { working: 2, idle: 1, recent: 1, costPerHour: 3.54 });
  assert.deepEqual(liveSummary([{ live: "busy", costPerHour: null }]), { working: 1, idle: 0, recent: 0, costPerHour: null });
  assert.deepEqual(liveSummary([]), { working: 0, idle: 0, recent: 0, costPerHour: null });
  assert.deepEqual(liveSummary(undefined), { working: 0, idle: 0, recent: 0, costPerHour: null });
});

test("7-day total: sums the list, keeps unpriced tokens visible and never counts unread sessions as zero", () => {
  assert.deepEqual(sumSessions([
    { requests: 3, tokens: 1000, costUSD: 1.5, unpricedTokens: 0 },
    { requests: 2, tokens: 500, costUSD: 0.25, unpricedTokens: 100 },
    { requests: 1, tokens: 70, costUSD: null, unpricedTokens: 70 },
    { requests: null, tokens: null, costUSD: null, unpricedTokens: null },
    { requests: 0, tokens: 0, costUSD: null, unpricedTokens: 0 },
  ]), { tokens: 1570, costUSD: 1.75, unpricedTokens: 170, unread: 1 });
  assert.deepEqual(sumSessions([{ requests: 1, tokens: 70, costUSD: null, unpricedTokens: 70 }]), { tokens: 70, costUSD: null, unpricedTokens: 70, unread: 0 });
  assert.deepEqual(sumSessions([]), { tokens: 0, costUSD: null, unpricedTokens: 0, unread: 0 });
});
