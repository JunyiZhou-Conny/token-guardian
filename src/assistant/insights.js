"use strict";

// Insights: plain rules over the sessions list and the plan limits. No AI, no network, no clock of
// its own (`now` is passed in). Each insight is
//   { id, severity: "warn" | "info", kind, sessionId | null, actions, data }
// `id` is stable while the same condition holds for the same session or limit window, so the page
// can keep its place. `actions` are the buttons that make sense ("compact", "handoff", "focus");
// "focus" is left out when the session's window cannot be brought forward.
//
// burnRate's default ($60/h) comes from scripts/alert-replay.js on real logs (2026-12-03): it would
// have fired about once every three active days, while $15/h was true for 45% of working minutes.
// At that rarity it is a warning and lights the menu-bar dot like contextFull and limitLow.
//
// Unknown inputs (null context, null cost, no cache record, no reset time) never produce an insight.

const MINUTE = 60_000;

const DEFAULT_THRESHOLDS = Object.freeze({
  contextFullPct: 80, // contextFull: live session at or above this
  burnRatePerHour: 60, // burnRate: live session at or above this many $/h
  cacheExpiringMs: 5 * MINUTE, // cacheExpiring: idle Claude session whose cache ends within this
  cacheExpiringContextPct: 40, // ...and whose context is at least this full
  coldContextPct: 60, // coldAndFull: cache already expired and context at least this full
  limitLeftPct: 10, // limitLow: plan window with this much or less left
  topSpenderShare: 0.5, // topSpender: at least this share of today's cost
  topSpenderMinUSD: 5, // ...and at least this many dollars today
});

const SEVERITY_RANK = { warn: 0, info: 1 };
const KIND_RANK = { limitLow: 0, contextFull: 1, burnRate: 2, cacheExpiring: 3, coldAndFull: 4, topSpender: 5 };

const finite = (value) => typeof value === "number" && Number.isFinite(value);

function sessionInsight(kind, severity, session, actions, data) {
  return {
    id: `${kind}:${session.id}`,
    severity,
    kind,
    sessionId: session.id,
    actions: actions.filter((action) => action !== "focus" || session.canFocus === true),
    data,
  };
}

function buildInsights({ sessions, status, now = Date.now(), thresholds } = {}) {
  const t = { ...DEFAULT_THRESHOLDS, ...(thresholds || {}) };
  const list = Array.isArray(sessions) ? sessions : Array.isArray(sessions?.list) ? sessions.list : [];
  const out = [];

  for (const session of list) {
    if (!session || typeof session.id !== "string" || !session.live) continue;
    const pct = finite(session.contextPct) ? session.contextPct : null;
    if (pct !== null && pct >= t.contextFullPct) {
      out.push(sessionInsight("contextFull", "warn", session, ["compact", "handoff", "focus"], { contextPct: pct }));
    }
    if (finite(session.costPerHour) && session.costPerHour >= t.burnRatePerHour) {
      out.push(sessionInsight("burnRate", "warn", session, ["focus", "compact"], { costPerHour: session.costPerHour }));
    }
    const expiresAt = finite(session.cache?.expiresAt) ? session.cache.expiresAt : null;
    if (expiresAt === null || pct === null) continue;
    const leftMs = expiresAt - now;
    if (session.tool === "claude" && session.live === "idle" && leftMs > 0 && leftMs <= t.cacheExpiringMs && pct >= t.cacheExpiringContextPct) {
      out.push(sessionInsight("cacheExpiring", "info", session, ["focus"], { contextPct: pct, expiresInMin: Math.max(1, Math.ceil(leftMs / MINUTE)), expiresAt }));
    } else if (leftMs <= 0 && pct >= t.coldContextPct) {
      out.push(sessionInsight("coldAndFull", "info", session, ["handoff", "compact"], { contextPct: pct, expiredMinAgo: Math.floor((now - expiresAt) / MINUTE), expiresAt }));
    }
  }

  // Plan windows only: extra-usage spend is money, not a limit.
  for (const provider of Array.isArray(status?.providers) ? status.providers : []) {
    for (const window of Array.isArray(provider?.windows) ? provider.windows : []) {
      if (!window || window.kind === "spend" || !finite(window.remainingPercent)) continue;
      if (window.remainingPercent > t.limitLeftPct) continue;
      out.push({
        id: `limitLow:${provider.provider}:${window.label}`,
        severity: "warn",
        kind: "limitLow",
        sessionId: null,
        actions: [],
        data: { provider: provider.provider, label: window.label, left: window.remainingPercent, resetsAt: window.resetsAt || null },
      });
    }
  }

  // The session that took most of today's spend, if it is a large share and a real amount.
  // A partly priced day (or session) gives only a lower bound, so there is no honest share: silent.
  const total = status?.usage?.status === "ok" && finite(status.usage.costUSD) ? status.usage.costUSD : null;
  const partial = status?.usage?.unpricedTokens > 0 || list.some((session) => session?.unpricedTodayTokens > 0);
  if (total !== null && total > 0 && !partial) {
    let top = null;
    for (const session of list) {
      if (!session || typeof session.id !== "string" || !finite(session.costTodayUSD)) continue;
      if (top === null || session.costTodayUSD > top.costTodayUSD) top = session;
    }
    if (top && top.costTodayUSD >= t.topSpenderMinUSD && top.costTodayUSD >= t.topSpenderShare * total) {
      const actions = top.live ? ["focus"] : [];
      out.push(sessionInsight("topSpender", "info", top, actions, {
        costUSD: top.costTodayUSD,
        totalUSD: total,
        sharePct: Math.min(100, Math.round((top.costTodayUSD / total) * 100)),
      }));
    }
  }

  // Stable order: warnings first, then by kind; sessions keep the order of the list they came in.
  return out
    .map((insight, index) => ({ insight, index }))
    .sort((a, b) => SEVERITY_RANK[a.insight.severity] - SEVERITY_RANK[b.insight.severity]
      || KIND_RANK[a.insight.kind] - KIND_RANK[b.insight.kind] || a.index - b.index)
    .map((entry) => entry.insight);
}

module.exports = { buildInsights, DEFAULT_THRESHOLDS };
