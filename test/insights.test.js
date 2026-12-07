"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildInsights, DEFAULT_THRESHOLDS } = require("../src/assistant/insights");

const NOW = Date.parse("2026-11-19T15:00:00Z");
const MIN = 60_000;

const session = (extra = {}) => ({
  id: "sess-1", tool: "claude", live: "busy", canFocus: true, contextPct: 10, costPerHour: 1, costUSD: 1, costTodayUSD: 1,
  cache: { ttlMs: 3600_000, expiresAt: NOW + 30 * MIN }, ...extra,
});
const status = ({ windows = [], costUSD = 100, usageStatus = "ok" } = {}) => ({
  usage: { status: usageStatus, costUSD },
  providers: [{ provider: "claude", status: "ok", windows }],
});
const run = (sessions, extra = {}) => buildInsights({ sessions, status: status(), now: NOW, ...extra });
const kinds = (insights) => insights.map((insight) => insight.kind);

test("the default thresholds are the documented ones", () => {
  assert.deepEqual({ ...DEFAULT_THRESHOLDS }, {
    contextFullPct: 80, burnRatePerHour: 60, cacheExpiringMs: 5 * MIN, cacheExpiringContextPct: 40, coldContextPct: 60,
    limitLeftPct: 10, topSpenderShare: 0.5, topSpenderMinUSD: 5,
  });
});

test("contextFull: a live session at 80% or more, with a stable id and the three actions", () => {
  const [insight] = run([session({ contextPct: 80 })]);
  assert.deepEqual(insight, { id: "contextFull:sess-1", severity: "warn", kind: "contextFull", sessionId: "sess-1", actions: ["compact", "handoff", "focus"], data: { contextPct: 80 } });
  assert.deepEqual(run([session({ contextPct: 79.9 })]), []);
  assert.deepEqual(run([session({ contextPct: 95, live: null })]), [], "ended sessions are left alone");
  assert.deepEqual(run([session({ contextPct: null })]), [], "unknown context is silent");
  assert.deepEqual(run([session({ contextPct: 95, tool: "codex", live: "working", canFocus: false, cache: null })])[0].actions, ["compact", "handoff"], "no focus button when the window cannot be found");
  assert.deepEqual(kinds(run([session({ contextPct: 70 })], { thresholds: { contextFullPct: 70 } })), ["contextFull"], "thresholds can be overridden");
});

test("burnRate: a live session at $60 per hour or more is a warning", () => {
  const [insight] = run([session({ costPerHour: 60 })]);
  assert.deepEqual(insight, { id: "burnRate:sess-1", severity: "warn", kind: "burnRate", sessionId: "sess-1", actions: ["focus", "compact"], data: { costPerHour: 60 } });
  assert.deepEqual(run([session({ costPerHour: 59.99 })]), []);
  assert.deepEqual(run([session({ costPerHour: null })]), [], "unknown rate is silent");
  assert.deepEqual(run([session({ costPerHour: 90, live: null })]), []);
});

test("cacheExpiring: an idle Claude session whose cache ends within 5 minutes and whose context is 40% or more", () => {
  const idle = (extra) => session({ live: "idle", contextPct: 40, cache: { ttlMs: 300_000, expiresAt: NOW + 5 * MIN }, ...extra });
  const [insight] = run([idle()]);
  assert.deepEqual(insight, { id: "cacheExpiring:sess-1", severity: "info", kind: "cacheExpiring", sessionId: "sess-1", actions: ["focus"], data: { contextPct: 40, expiresInMin: 5, expiresAt: NOW + 5 * MIN } });
  assert.equal(run([idle({ cache: { expiresAt: NOW + 20_000 } })])[0].data.expiresInMin, 1, "never says 0 minutes while it still holds");
  assert.deepEqual(run([idle({ cache: { expiresAt: NOW + 5 * MIN + 1 } })]), [], "more than 5 minutes left");
  assert.deepEqual(run([idle({ contextPct: 39.9 })]), [], "small context");
  assert.deepEqual(run([idle({ live: "busy" })]), [], "a working session keeps its cache warm");
  assert.deepEqual(run([idle({ tool: "codex", live: "recent" })]), [], "Claude only");
  assert.deepEqual(run([idle({ cache: null })]), [], "no cache record is silent");
  assert.deepEqual(run([idle({ contextPct: null })]), [], "unknown context is silent");
  assert.deepEqual(run([idle({ canFocus: false })])[0].actions, []);
});

test("coldAndFull: a live session whose cache expired and whose context is 60% or more", () => {
  const cold = (extra) => session({ live: "idle", contextPct: 60, cache: { ttlMs: 300_000, expiresAt: NOW }, ...extra });
  const [insight] = run([cold()]);
  assert.deepEqual(insight, { id: "coldAndFull:sess-1", severity: "info", kind: "coldAndFull", sessionId: "sess-1", actions: ["handoff", "compact"], data: { contextPct: 60, expiredMinAgo: 0, expiresAt: NOW } });
  assert.equal(run([cold({ cache: { expiresAt: NOW - 7 * MIN } })])[0].data.expiredMinAgo, 7);
  assert.deepEqual(run([cold({ contextPct: 59.9 })]), []);
  assert.deepEqual(kinds(run([cold({ contextPct: 59, cache: { expiresAt: NOW + 1 } })])), ["cacheExpiring"], "not expired yet");
  assert.deepEqual(run([cold({ live: null })]), [], "ended sessions are left alone");
  assert.deepEqual(run([cold({ cache: null })]), [], "no cache record is silent");
  assert.deepEqual(run([cold({ cache: { expiresAt: null } })]), []);
  assert.deepEqual(run([cold({ contextPct: null })]), []);
});

test("limitLow: any plan window with 10% or less left; spend and unknown windows are silent", () => {
  const windows = [
    { label: "5-hour", usedPercent: 90, remainingPercent: 10, resetsAt: "2026-11-19T17:00:00.000Z" },
    { label: "Weekly", usedPercent: 89.9, remainingPercent: 10.1, resetsAt: null },
    { label: "Extra usage", usedPercent: 99, remainingPercent: 1, resetsAt: null, kind: "spend" },
    { label: "Odd", usedPercent: null, remainingPercent: null, resetsAt: null },
  ];
  const insights = buildInsights({ sessions: [], status: status({ windows }), now: NOW });
  assert.deepEqual(insights, [{
    id: "limitLow:claude:5-hour", severity: "warn", kind: "limitLow", sessionId: null, actions: [],
    data: { provider: "claude", label: "5-hour", left: 10, resetsAt: "2026-11-19T17:00:00.000Z" },
  }]);
  assert.deepEqual(buildInsights({ sessions: [], status: null, now: NOW }), []);
  assert.deepEqual(buildInsights({ sessions: [], status: { providers: [{ provider: "codex", status: "unavailable", windows: [] }] }, now: NOW }), []);
});

test("topSpender: the largest cost today, if it is half of today's total and at least $5", () => {
  const sessions = [session({ id: "a", costTodayUSD: 5 }), session({ id: "b", costTodayUSD: 3, live: null })];
  const at = (costUSD, list = sessions) => buildInsights({ sessions: list, status: status({ costUSD }), now: NOW });
  assert.deepEqual(at(10), [{ id: "topSpender:a", severity: "info", kind: "topSpender", sessionId: "a", actions: ["focus"], data: { costUSD: 5, totalUSD: 10, sharePct: 50 } }]);
  assert.deepEqual(at(10.01), [], "just under half");
  assert.deepEqual(at(8, [session({ id: "a", costTodayUSD: 4.99 })]), [], "under $5");
  assert.deepEqual(at(10, [session({ id: "a", costTodayUSD: 8, live: null, canFocus: false })])[0].actions, [], "an ended session has nothing to bring forward");
  assert.deepEqual(at(null), [], "unknown total is silent");
  assert.deepEqual(at(0), []);
  assert.deepEqual(buildInsights({ sessions, status: status({ costUSD: 10, usageStatus: "loading" }), now: NOW }), []);
  assert.deepEqual(at(10, [session({ id: "a", costTodayUSD: null, costUSD: 50 })]), [], "a 7-day cost is not today's cost");
});

test("topSpender is silent when part of today could not be priced: the total is only a lower bound", () => {
  // "small" is fully priced; "huge" used far more tokens today, most of them on a model with no price.
  const sessions = [session({ id: "small", costTodayUSD: 6, unpricedTodayTokens: 0 }), session({ id: "huge", costTodayUSD: 0.4, unpricedTodayTokens: 89_000_000 })];
  const usage = (extra) => ({ usage: { status: "ok", costUSD: 6.4, ...extra }, providers: [] });
  assert.deepEqual(kinds(buildInsights({ sessions, status: usage({ unpricedTokens: 89_000_000 }), now: NOW })), []);
  assert.deepEqual(kinds(buildInsights({ sessions, status: usage({ unpricedTokens: 0 }), now: NOW })), [], "a partly priced session is enough");
  assert.deepEqual(kinds(buildInsights({ sessions: [sessions[0]], status: usage({ unpricedTokens: 5 }), now: NOW })), [], "a partly priced day is enough");
  assert.deepEqual(kinds(buildInsights({ sessions: [sessions[0]], status: usage({ unpricedTokens: 0 }), now: NOW })), ["topSpender"], "fully priced: it speaks");
});

test("warnings come first; unknown or malformed input gives nothing", () => {
  const sessions = [
    session({ id: "cold", live: "idle", contextPct: 65, cache: { expiresAt: NOW - MIN } }),
    session({ id: "hot", contextPct: 90, costPerHour: 70 }),
  ];
  const windows = [{ label: "5-hour", remainingPercent: 4, resetsAt: null }];
  const insights = buildInsights({ sessions: { list: sessions }, status: status({ windows }), now: NOW });
  assert.deepEqual(insights.map((insight) => [insight.severity, insight.id]), [
    ["warn", "limitLow:claude:5-hour"], ["warn", "contextFull:hot"], ["warn", "burnRate:hot"], ["info", "coldAndFull:cold"],
  ]);
  assert.deepEqual(buildInsights(), []);
  assert.deepEqual(buildInsights({ sessions: null, status: undefined, now: NOW }), []);
  assert.deepEqual(run([null, {}, { id: 5, live: "busy", contextPct: 99 }, session({ contextPct: NaN, costPerHour: "20", cache: { expiresAt: "soon" } })]), []);
});
