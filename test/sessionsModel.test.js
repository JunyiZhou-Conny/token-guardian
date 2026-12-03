"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { formatModel, matchesSearch, visibleSessions, costState, entrypointLabel } = require("../src/ui/sessionsModel");
const { demoSessions } = require("../src/demo");
const { publicSessions, PUBLIC_FIELDS } = require("../src/usage/sessions");

const sessions = [
  { id: "4f1c9a00-aaaa", tool: "claude", title: "Refactor parser", project: "compiler", model: "claude-opus-5-5", models: ["claude-opus-5-5", "claude-haiku-5-5"], live: "busy" },
  { id: "9b2e0000-bbbb", tool: "codex", title: null, project: "website", model: "gpt-6.1-sol", models: ["gpt-6.1-sol"], live: "recent" },
  { id: "c0ffee00-cccc", tool: "claude", title: "Write tests", project: "compiler", model: "claude-sonnet-5-5", models: ["claude-sonnet-5-5"], live: null },
];
const ids = (list) => list.map((s) => s.id.slice(0, 4));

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
