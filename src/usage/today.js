"use strict";

// Today's tokens and API-equivalent cost, and the Sessions view, from the local Claude Code and
// Codex logs.
//
// One scan feeds both: the readers keep per-request events for log files changed in the last
// HISTORY_DAYS calendar days, "Today" is the events since local midnight, and the Sessions view
// groups all of them by session. "Today" is the local calendar day. Claude counts only requests
// billed to the Claude plan (requests routed through Bedrock or Vertex are not part of the
// subscription and are left out).

const fsp = require("node:fs/promises");
const os = require("node:os");
const { createClaudeLogReader } = require("./claudeLogs");
const { createCodexLogReader } = require("./codexLogs");
const { PRICES_AS_OF, eventCost, eventTokens } = require("./prices");
const { buildSessions } = require("./sessions");
const { readLiveSessions } = require("./live");

const HISTORY_DAYS = 7;

// Local midnight via the calendar, so DST days (23 or 25 hours) are handled.
function localMidnight(ms) {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function nextLocalMidnight(ms) {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}

// Start of the history window: local midnight HISTORY_DAYS - 1 days before today.
function historyStart(ms, days = HISTORY_DAYS) {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - (days - 1)).getTime();
}

function emptyTotals() {
  return { tokens: 0, costUSD: 0, unpricedTokens: 0, requests: 0 };
}

function addEvent(totals, event) {
  const tokens = eventTokens(event);
  const cost = eventCost(event);
  totals.tokens += tokens;
  totals.requests += 1;
  if (cost === null) totals.unpricedTokens += tokens;
  else totals.costUSD += cost;
}

// costUSD is null when there were tokens but none of them could be priced.
function finish(totals) {
  const priced = totals.tokens - totals.unpricedTokens;
  return { ...totals, costUSD: totals.tokens > 0 && priced === 0 ? null : Math.round(totals.costUSD * 1e4) / 1e4 };
}

function summarizeProvider(events) {
  const totals = emptyTotals();
  const byModel = new Map();
  for (const event of events) {
    addEvent(totals, event);
    const key = event.model || "unknown";
    if (!byModel.has(key)) byModel.set(key, emptyTotals());
    addEvent(byModel.get(key), event);
  }
  const models = [...byModel].map(([model, value]) => ({ model, ...finish(value) })).sort((a, b) => b.tokens - a.tokens);
  return { status: "ok", ...finish(totals), models };
}

function summarize({ claude, codex, sinceMs }) {
  const providers = {};
  const overall = emptyTotals();
  for (const [name, result] of Object.entries({ claude, codex })) {
    if (result.status !== "ok") {
      providers[name] = { status: result.status };
      continue;
    }
    providers[name] = summarizeProvider(result.events);
    overall.tokens += providers[name].tokens;
    overall.unpricedTokens += providers[name].unpricedTokens;
    overall.requests += providers[name].requests;
    overall.costUSD += providers[name].costUSD || 0;
  }
  const anyLogs = Object.values(providers).some((p) => p.status === "ok");
  return {
    status: anyLogs ? "ok" : "noLogs",
    since: new Date(sinceMs).toISOString(),
    pricesAsOf: PRICES_AS_OF,
    ...finish(overall),
    providers,
  };
}

// Keeps both readers (and their incremental state) for the current day; a new day starts fresh,
// which also moves the history window. Returns { usage, sessions }; with `sessions: false` only
// `usage` (no live-process lookup).
function createLocalCollector({
  env = process.env,
  home = os.homedir(),
  fs = fsp,
  now = Date.now,
  includeAllRoutes = false,
  sessions = true,
  historyDays = HISTORY_DAYS,
  readLive = () => readLiveSessions({ env, home, fs }),
} = {}) {
  let day = null;
  let since = null;
  let readers = null;

  async function readProvider(reader) {
    try {
      const result = await reader.scan(since);
      return result.found ? { status: "ok", ...result } : { status: "noLogs" };
    } catch {
      return { status: "unavailable" };
    }
  }

  const planRoute = (event) => includeAllRoutes || event.provider !== "claude" || event.route === "anthropic";
  const todayOf = (result) => (result.status === "ok"
    ? { status: "ok", events: result.events.filter((event) => event.ts >= day && planRoute(event)) }
    : { status: result.status });

  return async function collect() {
    const at = now();
    const today = localMidnight(at);
    if (today !== day) {
      day = today;
      since = historyStart(at, historyDays);
      readers = { claude: createClaudeLogReader({ env, home, fs }), codex: createCodexLogReader({ env, home, fs }) };
    }
    const [claude, codex] = await Promise.all([readProvider(readers.claude), readProvider(readers.codex)]);
    const usage = summarize({ claude: todayOf(claude), codex: todayOf(codex), sinceMs: day });
    if (!sessions) return { usage };
    const live = await Promise.resolve().then(readLive).catch(() => new Map());
    return { usage, sessions: buildSessions({ claude, codex, live, now: at, windowStart: since, includeAllRoutes }) };
  };
}

// Today's totals only (scripts and tests).
function createUsageCollector(options = {}) {
  const collect = createLocalCollector({ ...options, sessions: false });
  return async () => (await collect()).usage;
}

// Wraps a collector so callers never wait longer than `timeoutMs`. A scan that finishes late
// reports through `onLate` so the window can update without asking the limit endpoints again.
// `placeholder(status)` shapes the "loading"/"unavailable" answers.
function createUsageTracker({ collect, timeoutMs = 3000, onLate = () => {}, setTimer = setTimeout, clearTimer = clearTimeout, placeholder = (status) => ({ status }) }) {
  let latest = null;
  let inFlight = null;
  const TIMED_OUT = Symbol("timeout");

  function start() {
    const run = Promise.resolve()
      .then(collect)
      .catch(() => placeholder("unavailable"))
      .then((usage) => {
        latest = usage;
        return usage;
      })
      .finally(() => {
        if (inFlight === run) inFlight = null;
      });
    run.late = false;
    return run;
  }

  async function get() {
    const run = inFlight || (inFlight = start());
    let timer;
    const deadline = new Promise((resolve) => { timer = setTimer(() => resolve(TIMED_OUT), timeoutMs); });
    const result = await Promise.race([run, deadline]);
    clearTimer(timer);
    if (result !== TIMED_OUT) return result;
    if (!run.late) {
      run.late = true;
      run.then((usage) => onLate(usage));
    }
    return latest || placeholder("loading");
  }

  return { get, get latest() { return latest; } };
}

module.exports = { createLocalCollector, createUsageCollector, createUsageTracker, summarize, localMidnight, nextLocalMidnight, historyStart, HISTORY_DAYS };
