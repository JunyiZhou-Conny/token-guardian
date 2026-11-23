"use strict";

// Today's tokens and API-equivalent cost, from the local Claude Code and Codex logs.
//
// "Today" is the local calendar day. Claude counts only requests billed to the Claude plan
// (requests routed through Bedrock or Vertex are not part of the subscription and are left out).

const fsp = require("node:fs/promises");
const os = require("node:os");
const { createClaudeLogReader } = require("./claudeLogs");
const { createCodexLogReader } = require("./codexLogs");
const { PRICES_AS_OF, eventCost, eventTokens } = require("./prices");

// Local midnight via the calendar, so DST days (23 or 25 hours) are handled.
function localMidnight(ms) {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function nextLocalMidnight(ms) {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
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

// Keeps both readers (and their incremental state) for the current day; a new day starts fresh.
function createUsageCollector({ env = process.env, home = os.homedir(), fs = fsp, now = Date.now, includeAllRoutes = false } = {}) {
  let day = null;
  let readers = null;

  async function readProvider(reader) {
    try {
      const { found, events } = await reader.scan(day);
      return found ? { status: "ok", events } : { status: "noLogs" };
    } catch {
      return { status: "unavailable" };
    }
  }

  return async function collect() {
    const today = localMidnight(now());
    if (today !== day) {
      day = today;
      readers = { claude: createClaudeLogReader({ env, home, fs }), codex: createCodexLogReader({ env, home, fs }) };
    }
    const [claude, codex] = await Promise.all([readProvider(readers.claude), readProvider(readers.codex)]);
    if (claude.status === "ok" && !includeAllRoutes) claude.events = claude.events.filter((event) => event.route === "anthropic");
    return summarize({ claude, codex, sinceMs: day });
  };
}

// Wraps a collector so callers never wait longer than `timeoutMs`. A scan that finishes late
// reports through `onLate` so the window can update without asking the limit endpoints again.
function createUsageTracker({ collect, timeoutMs = 3000, onLate = () => {}, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let latest = null;
  let inFlight = null;
  const TIMED_OUT = Symbol("timeout");

  function start() {
    const run = Promise.resolve()
      .then(collect)
      .catch(() => ({ status: "unavailable" }))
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
    return latest || { status: "loading" };
  }

  return { get, get latest() { return latest; } };
}

module.exports = { createUsageCollector, createUsageTracker, summarize, localMidnight, nextLocalMidnight };
