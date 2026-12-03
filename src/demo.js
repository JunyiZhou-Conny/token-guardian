"use strict";

// Clearly labeled sample data for screenshots and UI work without real sign-ins.
// Enabled only by TOKEN_GUARDIAN_DEMO=1; the UI shows a "Demo data" banner.
function demoStatus(now = Date.now) {
  const at = (hours) => new Date(now() + hours * 3600_000).toISOString();
  const fetchedAt = new Date(now() - 2 * 60_000).toISOString();
  const win = (label, usedPercent, resetsAt) => ({ label, usedPercent, remainingPercent: 100 - usedPercent, resetsAt });
  const day = new Date(now());
  const since = new Date(day.getFullYear(), day.getMonth(), day.getDate()).toISOString();
  const totals = (tokens, costUSD, requests, models) => ({ status: "ok", tokens, costUSD, unpricedTokens: 0, requests, models });
  return {
    demo: true,
    generatedAt: new Date(now()).toISOString(),
    usage: {
      status: "ok",
      since,
      pricesAsOf: "2026-11-19",
      tokens: 4_380_000,
      costUSD: 9.42,
      unpricedTokens: 0,
      requests: 212,
      providers: {
        claude: totals(3_120_000, 6.85, 164, [{ model: "claude-opus-5-5", tokens: 3_120_000, costUSD: 6.85, unpricedTokens: 0, requests: 164 }]),
        codex: totals(1_260_000, 2.57, 48, [{ model: "gpt-6.1-sol", tokens: 1_260_000, costUSD: 2.57, unpricedTokens: 0, requests: 48 }]),
      },
    },
    providers: [
      { provider: "claude", status: "ok", plan: "Max 5x", source: "demo", detail: null, fetchedAt,
        windows: [win("5-hour", 42, at(2.3)), win("Weekly (Fable)", 61, at(76))] },
      { provider: "codex", status: "ok", plan: "Plus", source: "demo", detail: null, fetchedAt,
        windows: [win("5-hour", 13, at(4.1)), win("Weekly", 27, at(130))] },
    ],
  };
}

// Clearly fake sessions for the Sessions tab in demo mode (titles start with "Demo:").
function demoSessions(now = Date.now) {
  const t = now();
  const min = 60_000;
  const session = (fields) => ({
    entrypoint: "cli", models: [fields.model], unpricedTokens: 0, compactions: 0, subagents: 0, cache: null, costPerHour: null,
    canFocus: false, startedAt: t - 3 * 3600_000, contextWindow: null, contextTokens: null, contextPct: null,
    tokensByType: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    ...fields,
    private: { cwd: `/Users/demo/${fields.project}`, pid: null, tty: null },
  });
  const list = [
    session({ id: "demo-0001-refactor", tool: "claude", title: "Demo: refactor parser", project: "demo-parser", live: "busy", model: "claude-opus-5-5",
      lastActivityAt: t - 1 * min, requests: 148, tokens: 2_410_000, costUSD: 3.12, costPerHour: 3.1, contextTokens: 640_000, contextWindow: 1_000_000, contextPct: 64,
      cache: { ttlMs: 3600_000, expiresAt: t + 41 * min }, subagents: 3, compactions: 1, canFocus: true,
      tokensByType: { input: 12_000, output: 98_000, cacheRead: 2_100_000, cacheWrite: 200_000 } }),
    session({ id: "demo-0002-tests", tool: "claude", title: "Demo: write tests", project: "demo-app", live: "idle", entrypoint: "claude-vscode", model: "claude-sonnet-5-5",
      lastActivityAt: t - 12 * min, requests: 41, tokens: 610_000, costUSD: 0.58, costPerHour: 0, contextTokens: 180_000, contextWindow: 1_000_000, contextPct: 18,
      cache: { ttlMs: 300_000, expiresAt: t - 7 * min }, canFocus: true,
      tokensByType: { input: 4_000, output: 22_000, cacheRead: 540_000, cacheWrite: 44_000 } }),
    session({ id: "demo-0003-docs", tool: "codex", title: "Demo: update docs", project: "demo-site", live: null, entrypoint: "Codex Desktop", model: "gpt-6.1-sol",
      lastActivityAt: t - 5 * 3600_000, requests: 48, tokens: 1_260_000, costUSD: 2.57, contextTokens: 120_000, contextWindow: 258_400, contextPct: 46.4,
      tokensByType: { input: 160_000, output: 40_000, cacheRead: 1_060_000, cacheWrite: 0 } }),
    session({ id: "demo-0004-old", tool: "claude", title: null, project: "demo-scripts", live: null, model: "claude-haiku-5-5",
      lastActivityAt: t - 2 * 86_400_000, requests: 9, tokens: 80_000, costUSD: 0.01,
      tokensByType: { input: 2_000, output: 3_000, cacheRead: 70_000, cacheWrite: 5_000 } }),
  ];
  const day = new Date(t);
  return { status: "ok", demo: true, since: new Date(day.getFullYear(), day.getMonth(), day.getDate() - 6).toISOString(), pricesAsOf: "2026-11-19", contextAsOf: "2026-11-03", list };
}

module.exports = { demoStatus, demoSessions };
