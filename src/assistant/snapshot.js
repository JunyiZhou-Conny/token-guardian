"use strict";

// The snapshot is the only thing the assistant ever sends anywhere: a small table of numbers, with
// session titles and project folder names only when the user allows them. It is also what the window
// shows under "See exactly what's sent", so it must be built here and nowhere else.
//
// buildSnapshot(...) returns { snapshot, refs }:
//   snapshot  the plain object that is sent (and shown), exactly as is
//   refs      { "S1": <session id>, ... } to map an answer back to sessions; stays in the main process
//
// Never in the snapshot: session ids, working folders, pids, ttys, entrypoints, emails, chat text.

const MINUTE = 60_000;
const MAX_SESSIONS = 12;
const MAX_TITLE = 80;
const STATE = { busy: "working", working: "working", idle: "idle", recent: "recent" };
const STATE_RANK = { working: 0, idle: 1, recent: 2, ended: 3 };
const PRESETS = ["wrapUp", "howLong", "spend"];

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const round = (value, digits = 0) => (finite(value) ? Math.round(value * 10 ** digits) / 10 ** digits : null);
const minutesBetween = (later, earlier) => (finite(later) && finite(earlier) && later >= earlier ? Math.floor((later - earlier) / MINUTE) : null);

// A title is user text: keep it short and take out anything shaped like an email, a folder path, an
// id or a secret. Over-redacting is fine here; letting a home folder through is not.
const REDACTIONS = [
  [/[^\s@<>()"']+@[^\s@<>()"']+\.[^\s@<>()"']+/g, "[email]"],
  // A home folder, wherever it starts (@-mention, backtick, bracket, file:// ...). Folder names may
  // hold spaces, so everything up to the end of the text goes with it.
  [/(?:file:\/\/)?(?:[A-Za-z]:)?(?:[\\/]Users[\\/]|(?<![\w.])[\\/]home[\\/]|(?<![\w.])~[\\/]).*$/i, "[path]"],
  [/file:\/\/\S*/gi, "[path]"],
  // Other well-known roots (one segment is enough) and drive letters.
  [/(?<![\w.\\/])[\\/](?:Volumes|private|tmp|var|opt|etc|usr|mnt|srv|root|Library|Applications)(?=[\\/\s]|$)\S*/g, "[path]"],
  [/(?<![A-Za-z])[A-Za-z]:[\\/]\S*/g, "[path]"],
  // Any other absolute path with two or more segments ("and/or" and "src/ui/app.js" are left alone).
  [/(?<![\w.\\/])[\\/](?:[^\s\\/]+[\\/])+[^\s\\/]*/g, "[path]"],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]"],
  // Key and token shapes: sk-..., GitHub tokens, JWTs, long hex runs, long mixed letter-and-digit runs.
  [/\bsk-[A-Za-z0-9_-]{8,}/g, "[secret]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, "[secret]"],
  [/\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+){0,2}/g, "[secret]"],
  [/\b[0-9a-f]{32,}\b/gi, "[secret]"],
  [/(?<![A-Za-z0-9+/_=-])(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{40,}={0,2}/g, "[secret]"],
];

function cleanText(text, max = MAX_TITLE) {
  if (typeof text !== "string") return null;
  let cleaned = text.replace(/[\u0000-\u001f\u007f]+/g, " ");
  for (const [pattern, label] of REDACTIONS) cleaned = cleaned.replace(pattern, label);
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

// A model id is sent only when it looks like one ("claude-opus-5-5", "openai/gpt-x"); a free-form
// name from a custom provider (a path, an account tag) becomes null.
function cleanModel(model) {
  if (typeof model !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,59}$/.test(model)) return null;
  return cleanText(model, 60) === model ? model : null;
}

// "2026-12-02T03:14" in local time.
function localMinute(ms) {
  const date = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function insightText(insight, ref) {
  const d = insight.data || {};
  switch (insight.kind) {
    case "contextFull": return `${ref}: context is ${round(d.contextPct)}% full`;
    case "burnRate": return `${ref}: spending about $${round(d.costPerHour, 2)} per hour right now`;
    case "cacheExpiring": return `${ref}: idle and its cache expires in about ${d.expiresInMin} min; after that the next reply re-reads the whole conversation at full price`;
    case "coldAndFull": return `${ref}: cache expired and context is ${round(d.contextPct)}% full, so resuming is expensive; a hand-off to a fresh session is cheaper`;
    case "topSpender": return `${ref}: ${d.sharePct}% of today's cost ($${round(d.costUSD, 2)} of $${round(d.totalUSD, 2)})`;
    case "limitLow": return `${cleanText(String(d.provider), 24)} ${cleanText(String(d.label), 40)} limit: ${round(d.left)}% left`;
    default: return null;
  }
}

function buildSnapshot({ sessions, status, insights = [], now = Date.now(), shareNames = true } = {}) {
  const list = (Array.isArray(sessions) ? sessions : Array.isArray(sessions?.list) ? sessions.list : [])
    .filter((session) => session && typeof session.id === "string" && session.id);
  const stateOf = (session) => STATE[session.live] || "ended";
  const ranked = list
    .map((session, index) => ({ session, index, state: stateOf(session) }))
    .sort((a, b) => (a.state === "ended") - (b.state === "ended")
      || (b.session.costUSD ?? -1) - (a.session.costUSD ?? -1)
      || STATE_RANK[a.state] - STATE_RANK[b.state] || a.index - b.index)
    .slice(0, MAX_SESSIONS);

  const refs = {};
  const refOf = new Map();
  const rows = ranked.map(({ session, state }, index) => {
    const ref = `S${index + 1}`;
    refs[ref] = session.id;
    refOf.set(session.id, ref);
    // Minutes until the cache expires, rounded up while it is alive (25 s left is 1, never 0);
    // zero or negative only once it has expired.
    const cacheMs = finite(session.cache?.expiresAt) ? session.cache.expiresAt - now : null;
    const cacheLeft = cacheMs === null ? null : cacheMs > 0 ? Math.ceil(cacheMs / MINUTE) : Math.floor(cacheMs / MINUTE) || 0;
    return {
      ref,
      title: shareNames ? cleanText(session.title) : `Session ${index + 1}`,
      project: shareNames ? cleanText(session.project, 60) : null,
      tool: session.tool === "claude" || session.tool === "codex" ? session.tool : null,
      model: cleanModel(session.model),
      state,
      stateForMin: state === "working" || state === "idle" ? minutesBetween(now, session.statusSince) : null,
      openForMin: state === "ended" ? null : minutesBetween(now, session.startedAt), // an ended session is not open
      lastActiveMinAgo: minutesBetween(now, session.lastActivityAt),
      requests: round(session.requests),
      tokens: round(session.tokens),
      // A cost covers the priced tokens only: with unpriced tokens next to it, it is a lower bound.
      costUSD: round(session.costUSD, 2),
      unpricedTokens: round(session.unpricedTokens),
      costTodayUSD: round(session.costTodayUSD, 2),
      unpricedTodayTokens: round(session.unpricedTodayTokens),
      costPerHour: round(session.costPerHour, 2),
      contextPct: round(session.contextPct),
      cacheExpiresInMin: cacheLeft,
      compactions: round(session.compactions),
      subagents: round(session.subagents),
    };
  });

  const limits = [];
  for (const provider of Array.isArray(status?.providers) ? status.providers : []) {
    for (const window of Array.isArray(provider?.windows) ? provider.windows : []) {
      if (!window || window.kind === "spend" || !finite(window.remainingPercent)) continue;
      const resetMs = Date.parse(window.resetsAt);
      limits.push({
        tool: cleanText(String(provider.provider), 24),
        window: cleanText(String(window.label), 40),
        leftPct: round(window.remainingPercent),
        resetsInMin: Number.isFinite(resetMs) && resetMs > now ? Math.ceil((resetMs - now) / MINUTE) : null,
      });
    }
  }

  const usage = status?.usage?.status === "ok" ? status.usage : null;
  const lines = [];
  for (const insight of Array.isArray(insights) ? insights : []) {
    if (insight.sessionId && !refOf.has(insight.sessionId)) continue; // not among the sessions shown
    const text = insightText(insight, refOf.get(insight.sessionId));
    if (text) lines.push(text);
  }

  const snapshot = {
    now: localMinute(now),
    limits,
    today: {
      logs: usage ? "read" : status?.usage?.status === "noLogs" ? "none" : "unknown",
      tokens: usage ? round(usage.tokens) : null,
      costUSD: usage ? round(usage.costUSD, 2) : null,
      unpricedTokens: usage ? round(usage.unpricedTokens) : null,
    },
    sessions: rows,
    insights: lines,
  };
  return { snapshot, refs };
}

// ---- Answers without AI -------------------------------------------------------------------------

function duration(minutes) {
  if (!finite(minutes)) return null;
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}
const money = (value) => (finite(value) ? `$${value.toFixed(2)}` : null);
function compact(tokens) {
  if (tokens >= 1e9) return `${(tokens / 1e9).toFixed(1)}B`;
  if (tokens >= 1e6) return `${(tokens / 1e6).toFixed(1)}M`;
  if (tokens >= 1e3) return `${(tokens / 1e3).toFixed(1)}K`;
  return String(tokens);
}
const nameOf = (session) => (session.title ? `"${session.title}"` : session.project ? `the session in ${session.project}` : `an untitled ${session.tool === "codex" ? "Codex" : "Claude Code"} session`);
const running = (snapshot) => snapshot.sessions.filter((session) => session.state !== "ended");

function wrapUp(snapshot) {
  const live = running(snapshot);
  if (!live.length) return { answer: "No sessions are running, so there is nothing to wrap up.", sessions: [] };
  // Most urgent first: nearly full context, then a cold cache on a large context, then idle and large.
  const scored = live.map((session) => {
    const pct = session.contextPct;
    const cold = finite(session.cacheExpiresInMin) && session.cacheExpiresInMin <= 0;
    if (finite(pct) && pct >= 80) return { session, score: 300 + pct, why: `its context is ${pct}% full`, actions: ["compact", "handoff", "focus"] };
    if (finite(pct) && pct >= 60 && cold) return { session, score: 200 + pct, why: `its cache has expired and its context is ${pct}% full, so the next reply re-reads everything at full price`, actions: ["handoff", "compact"] };
    if (finite(pct) && pct >= 40 && session.state === "idle") return { session, score: 100 + pct, why: `it is idle with ${pct}% of its context used`, actions: ["handoff", "compact", "focus"] };
    return { session, score: finite(pct) ? pct : -1, why: null, actions: [] };
  }).sort((a, b) => b.score - a.score);
  const picks = scored.filter((entry) => entry.why).slice(0, 3);
  if (!picks.length) {
    const fullest = scored[0];
    const tail = fullest.score >= 0 ? ` The fullest is ${nameOf(fullest.session)} at ${fullest.session.contextPct}% context.` : " Context size is unknown for the running sessions.";
    return { answer: `Nothing needs wrapping up right now.${tail}`, sessions: fullest.score >= 0 ? [{ ref: fullest.session.ref, actions: ["focus"] }] : [] };
  }
  const [first, ...rest] = picks;
  let answer = `Wrap up ${nameOf(first.session)}: ${first.why}. Copy /compact to shrink it, or a hand-off prompt to continue in a fresh session.`;
  if (rest.length) answer += ` Also worth a look: ${rest.map((entry) => `${nameOf(entry.session)} (${entry.why})`).join("; ")}.`;
  return { answer, sessions: picks.map((entry) => ({ ref: entry.session.ref, actions: entry.actions })) };
}

function howLong(snapshot) {
  const live = running(snapshot);
  if (!live.length) return { answer: "No sessions are running.", sessions: [] };
  const lines = live.map((session) => {
    const open = duration(session.openForMin);
    const parts = [open ? `open for ${open}` : "open for an unknown time"];
    if (session.state === "working" || session.state === "idle") {
      const since = duration(session.stateForMin);
      parts.push(since ? `${session.state} for ${since}` : session.state);
    } else {
      const ago = duration(session.lastActiveMinAgo);
      parts.push(ago ? `last active ${ago} ago` : "recently active");
    }
    return `${nameOf(session)}: ${parts.join(", ")}.`;
  });
  return { answer: lines.join("\n"), sessions: live.slice(0, 3).map((session) => ({ ref: session.ref, actions: ["focus"] })) };
}

// A cost next to unpriced tokens is the priced part only: it is shown as "at least" / "$0.40+" and
// never turned into a share of the day.
function spend(snapshot) {
  const { costUSD: total, tokens, unpricedTokens, logs } = snapshot.today;
  const some = (value) => finite(value) && value > 0;
  const partialDay = some(unpricedTokens);
  const spenders = snapshot.sessions
    .filter((session) => some(session.costTodayUSD))
    .sort((a, b) => b.costTodayUSD - a.costTodayUSD)
    .slice(0, 3);
  // Sessions with tokens today that have no price at all: their cost is unknown, not zero.
  const unpriced = snapshot.sessions
    .filter((session) => some(session.unpricedTodayTokens) && !spenders.includes(session))
    .sort((a, b) => b.unpricedTodayTokens - a.unpricedTodayTokens)
    .slice(0, 2);
  if (!finite(total) && !spenders.length) {
    if (some(tokens)) return { answer: `Today's spend is unknown: today's ${compact(tokens)} tokens are on a model or pricing mode with no known price.`, sessions: [] };
    if (logs === "none") return { answer: "Today's spend is unknown: no local logs were found.", sessions: [] };
    return { answer: "Today's spend is unknown: the local logs have not been read yet.", sessions: [] };
  }
  const head = !finite(total) ? "Today's total is unknown."
    : partialDay ? `Today so far: at least ${money(total)} at API prices; ${compact(unpricedTokens)} tokens could not be priced.`
      : `Today so far: ${money(total)} at API prices.`;
  if (!spenders.length && !unpriced.length) return { answer: `${head} No single session accounts for it in the last 7 days of logs.`, sessions: [] };
  const lines = spenders.map((session) => {
    if (some(session.unpricedTodayTokens)) return `${nameOf(session)}: ${money(session.costTodayUSD)}+ (${compact(session.unpricedTodayTokens)} tokens not priced)`;
    const share = !partialDay && finite(total) && total > 0 ? ` (${Math.min(100, Math.round((session.costTodayUSD / total) * 100))}%)` : "";
    return `${nameOf(session)}: ${money(session.costTodayUSD)}${share}`;
  });
  for (const session of unpriced) lines.push(`${nameOf(session)}: cost unknown (${compact(session.unpricedTodayTokens)} tokens not priced)`);
  return {
    answer: `${head}\n${lines.join("\n")}`,
    sessions: [...spenders, ...unpriced].slice(0, 3).map((session) => ({ ref: session.ref, actions: session.state === "ended" ? ["resume"] : ["focus"] })),
  };
}

// Deterministic answers for the three preset questions; null for anything else.
function localAnswer(preset, snapshot) {
  if (!snapshot || !Array.isArray(snapshot.sessions)) return null;
  if (preset === "wrapUp") return wrapUp(snapshot);
  if (preset === "howLong") return howLong(snapshot);
  if (preset === "spend") return spend(snapshot);
  return null;
}

const PRESET_QUESTIONS = Object.freeze({
  wrapUp: "Which session should I wrap up?",
  howLong: "How long has each one been running?",
  spend: "Where did today's spend go?",
});

module.exports = { buildSnapshot, localAnswer, cleanText, cleanModel, PRESETS, PRESET_QUESTIONS, MAX_SESSIONS };
