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

module.exports = { demoStatus };
