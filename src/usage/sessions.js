"use strict";

// Sessions view: groups the same per-request events "Today" sums by session, and joins in what is
// known about each session (live status, title, project folder, context fullness, cache timing).
//
// Every number is computed from the logs or left null: an unknown model gives an unknown context
// window, a session that never wrote cache has no cache countdown, an unpriced request makes the
// cost per hour unknown. Claude counts plan requests only (Bedrock/Vertex excluded), like "Today".
//
// The objects built here hold the working folder, pid and tty in `private`; `publicSession` strips
// them. Only the public shape may reach the window.

const path = require("node:path");
const { eventCost, eventTokens, PRICES_AS_OF } = require("./prices");
const { claudeContextWindow, CONTEXT_AS_OF } = require("./models");

const MINUTE = 60_000;
const CACHE_5M = 5 * MINUTE;
const CACHE_1H = 60 * MINUTE;
const RATE_WINDOW_MS = 10 * MINUTE;
const CODEX_WORKING_MS = 2 * MINUTE;
const CODEX_RECENT_MS = 30 * MINUTE;
const LIVE_RANK = { busy: 0, working: 0, idle: 1, recent: 1 };

// Local midnight of the day `now` falls in (calendar-based, so DST days are handled).
function localDayStart(now) {
  const day = new Date(now);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
}

// API-equivalent cost of the events since local midnight: 0 when there were none, null when none of
// today's tokens could be priced (a partly priced day gives the priced part, like the session total).
// `unpricedTodayTokens` says how many of today's tokens are missing from that cost.
function today(events, now) {
  const start = localDayStart(now);
  const totals = totalsOf(events.filter((event) => event.ts >= start));
  return { costTodayUSD: totals.costUSD, unpricedTodayTokens: totals.unpricedTokens };
}

const projectName = (cwd) => (typeof cwd === "string" && cwd ? path.basename(cwd.replace(/[\\/]+$/, "")) || null : null);
const round4 = (n) => Math.round(n * 1e4) / 1e4;

function groupBy(events, keyOf) {
  const groups = new Map();
  for (const event of events) {
    const key = keyOf(event);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(event);
  }
  for (const list of groups.values()) list.sort((a, b) => a.ts - b.ts);
  return groups;
}

// Totals over a session's events, in the same units as "Today".
function totalsOf(events) {
  const out = { requests: 0, tokens: 0, costUSD: 0, unpricedTokens: 0, tokensByType: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const byModel = new Map();
  for (const event of events) {
    const tokens = eventTokens(event);
    const cost = eventCost(event);
    out.requests += 1;
    out.tokens += tokens;
    if (cost === null) out.unpricedTokens += tokens;
    else out.costUSD += cost;
    const types = out.tokensByType;
    if (event.provider === "claude") {
      types.input += event.input;
      types.cacheRead += event.cacheRead;
      types.cacheWrite += event.cacheWrite5m + event.cacheWrite1h;
    } else {
      types.input += Math.max(0, event.input - event.cachedInput);
      types.cacheRead += event.cachedInput;
      types.cacheWrite += event.cacheWrite;
    }
    types.output += event.output;
    if (event.model) byModel.set(event.model, (byModel.get(event.model) || 0) + tokens);
  }
  const priced = out.tokens - out.unpricedTokens;
  out.costUSD = out.tokens > 0 && priced === 0 ? null : round4(out.costUSD);
  out.models = [...byModel].sort((a, b) => b[1] - a[1]).map(([model]) => model);
  return out;
}

// API-equivalent cost of the last 10 minutes, scaled to an hour. Unknown if any of it is unpriced.
function costPerHour(events, now) {
  let cost = 0;
  for (const event of events) {
    if (event.ts < now - RATE_WINDOW_MS || event.ts > now) continue;
    const value = eventCost(event);
    if (value === null) return null;
    cost += value;
  }
  return round4(cost * (60 * MINUTE / RATE_WINDOW_MS));
}

function contextFields(tokens, window) {
  if (!Number.isFinite(tokens)) return { contextTokens: null, contextWindow: window || null, contextPct: null };
  const pct = window ? Math.round((tokens / window) * 1000) / 10 : null;
  return { contextTokens: tokens, contextWindow: window || null, contextPct: pct };
}

// Totals for a live session whose logs could not be read: unknown, never zero.
const UNREAD_TOTALS = { requests: null, tokens: null, costUSD: null, unpricedTokens: null, tokensByType: null, models: [] };

// How full the context is: the prompt size of the last main-thread request, unless the session was
// compacted after it. Then it is the size Claude Code recorded after compacting, or unknown.
function claudeContextTokens(lastMain, info) {
  if (!lastMain) return null;
  const compaction = info?.lastCompaction;
  if (compaction && compaction.ts > lastMain.ts) return compaction.postTokens;
  return lastMain.input + lastMain.cacheRead + lastMain.cacheWrite5m + lastMain.cacheWrite1h;
}

// `logsRead` false: the Claude logs could not be read, so only the live entry is known.
function claudeSession(id, events, info, live, now, { logsRead = true } = {}) {
  const main = events.filter((event) => !event.sidechain);
  const lastMain = main.at(-1) || null;
  const totals = logsRead ? totalsOf(events) : UNREAD_TOTALS;
  const prompt = claudeContextTokens(lastMain, info);
  let cache = null;
  const lastWrite = [...main].reverse().find((event) => event.cacheWrite5m + event.cacheWrite1h > 0);
  if (lastMain && lastWrite) {
    const ttlMs = lastWrite.cacheWrite1h > 0 ? CACHE_1H : CACHE_5M;
    cache = { ttlMs, expiresAt: lastMain.ts + ttlMs };
  }
  const titles = info?.titles || {};
  const title = titles["custom-title"]?.text || titles["agent-name"]?.text || titles["ai-title"]?.text || live?.name || null;
  const cwd = info?.cwd || live?.cwd || null;
  const firstTs = events[0]?.ts ?? null;
  const startedAt = [firstTs, live?.startedAt].filter(Number.isFinite).reduce((a, b) => Math.min(a, b), Infinity);
  const liveState = live ? live.status || "idle" : null;
  return {
    id,
    tool: "claude",
    title,
    project: projectName(cwd),
    entrypoint: live?.entrypoint || null,
    live: liveState,
    // When a live session last switched between working and idle; unknown stays null.
    statusSince: live && live.status && Number.isFinite(live.statusSince) ? live.statusSince : null,
    model: lastMain?.model || events.at(-1)?.model || null,
    models: totals.models,
    startedAt: Number.isFinite(startedAt) ? startedAt : null,
    lastActivityAt: events.at(-1)?.ts ?? live?.startedAt ?? null,
    requests: totals.requests,
    tokens: totals.tokens,
    tokensByType: totals.tokensByType,
    costUSD: totals.costUSD,
    ...(logsRead ? today(events, now) : { costTodayUSD: null, unpricedTodayTokens: null }),
    unpricedTokens: totals.unpricedTokens,
    ...contextFields(prompt, lastMain ? claudeContextWindow(lastMain.model) : null),
    costPerHour: liveState && logsRead ? costPerHour(events, now) : null,
    cache,
    compactions: logsRead ? info?.compactions?.size || 0 : null,
    subagents: logsRead ? info?.subagentFiles?.size || 0 : null,
    canFocus: Boolean(live?.pid),
    private: { cwd, pid: live?.pid || null, tty: live?.tty || null },
  };
}

// A subagent thread belongs to its top-level thread when that thread's rollout is known.
function codexRoot(id, threads) {
  let current = id;
  const seen = new Set();
  while (!seen.has(current)) {
    seen.add(current);
    const parent = threads.get(current)?.parent;
    if (!parent || !threads.has(parent)) return current;
    current = parent;
  }
  return current;
}

function codexSession(id, events, group, threads, names, now) {
  const root = threads.get(id) || null;
  const totals = totalsOf(events);
  let lastWrite = null;
  for (const thread of group) for (const mtime of threads.get(thread)?.files?.values() || []) if (lastWrite === null || mtime > lastWrite) lastWrite = mtime;
  let liveState = null;
  if (lastWrite !== null && now - lastWrite <= CODEX_WORKING_MS) liveState = "working";
  else if (lastWrite !== null && now - lastWrite <= CODEX_RECENT_MS) liveState = "recent";
  const firstTs = events[0]?.ts ?? null;
  const startedAt = Number.isFinite(root?.startedAt) ? Math.min(root.startedAt, firstTs ?? Infinity) : firstTs;
  return {
    id,
    tool: "codex",
    title: names.get(id) || null,
    project: projectName(root?.cwd),
    entrypoint: root?.originator || null,
    live: liveState,
    statusSince: null, // Codex does not record when a thread went idle
    model: events.at(-1)?.model || null,
    models: totals.models,
    startedAt,
    lastActivityAt: events.at(-1)?.ts ?? startedAt,
    requests: totals.requests,
    tokens: totals.tokens,
    tokensByType: totals.tokensByType,
    costUSD: totals.costUSD,
    ...today(events, now),
    unpricedTokens: totals.unpricedTokens,
    ...contextFields(root?.context?.tokens, root?.context?.window ?? root?.window),
    costPerHour: liveState ? costPerHour(events, now) : null,
    cache: null, // Codex does not report a cache expiry
    compactions: root?.compactions?.size || 0,
    subagents: group.size - 1,
    canFocus: false,
    private: { cwd: root?.cwd || null, pid: null, tty: null },
  };
}

function sortSessions(list) {
  const rank = (session) => LIVE_RANK[session.live] ?? 2;
  return list.sort((a, b) => rank(a) - rank(b) || (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0));
}

// claude/codex: reader scan results ({ status, all, sessions } / { status, all, threads, names }).
function buildSessions({ claude, codex, live = new Map(), now, windowStart, includeAllRoutes = false }) {
  const list = [];
  if (claude?.status === "ok") {
    const events = includeAllRoutes ? claude.all : claude.all.filter((event) => event.route === "anthropic");
    const groups = groupBy(events, (event) => event.session);
    for (const id of new Set([...groups.keys(), ...live.keys()])) {
      list.push(claudeSession(id, groups.get(id) || [], claude.sessions.get(id), live.get(id), now));
    }
  } else if (live.size) {
    for (const [id, entry] of live) list.push(claudeSession(id, [], null, entry, now, { logsRead: false }));
  }
  if (codex?.status === "ok") {
    const groups = groupBy(codex.all, (event) => (event.session ? codexRoot(event.session, codex.threads) : null));
    const members = new Map();
    for (const id of codex.threads.keys()) {
      const root = codexRoot(id, codex.threads);
      if (!members.has(root)) members.set(root, new Set());
      members.get(root).add(id);
    }
    for (const [id, events] of groups) list.push(codexSession(id, events, members.get(id) || new Set([id]), codex.threads, codex.names, now));
  }
  const visible = list.filter((session) => session.live || (session.lastActivityAt ?? -Infinity) >= windowStart);
  const statuses = [claude?.status, codex?.status];
  let status = "ok";
  if (!statuses.includes("ok")) status = statuses.includes("unavailable") ? "unavailable" : "noLogs";
  // Per tool, so the window can say which logs couldn't be read while the other tool's still show.
  const tools = { claude: claude?.status || "noLogs", codex: codex?.status || "noLogs" };
  return { status, tools, since: new Date(windowStart).toISOString(), pricesAsOf: PRICES_AS_OF, contextAsOf: CONTEXT_AS_OF, list: sortSessions(visible) };
}

const PUBLIC_FIELDS = ["id", "tool", "title", "project", "entrypoint", "live", "statusSince", "model", "models", "startedAt", "lastActivityAt",
  "requests", "tokens", "tokensByType", "costUSD", "costTodayUSD", "unpricedTokens", "unpricedTodayTokens", "contextTokens", "contextWindow", "contextPct", "costPerHour", "cache", "compactions", "subagents", "canFocus"];

// What the window may see: no folder paths, pids or ttys.
function publicSession(session) {
  const out = {};
  for (const field of PUBLIC_FIELDS) out[field] = session[field];
  return out;
}

function publicSessions(sessions) {
  if (!sessions || !Array.isArray(sessions.list)) return { status: sessions?.status || "loading", list: [] };
  return { ...sessions, list: sessions.list.map(publicSession) };
}

module.exports = { buildSessions, publicSession, publicSessions, codexRoot, costPerHour, PUBLIC_FIELDS };
