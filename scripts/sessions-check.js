"use strict";

// Prints the Sessions view's numbers from this Mac's local logs, for cross-checking with ccusage.
// Always redacted: sessions are numbered ("Session 1"), never titled, and no title, folder or
// session id is printed, in the table or in --json. Match a row to ccusage by its start time and
// token count.
//
//   node scripts/sessions-check.js            # redacted table
//   node scripts/sessions-check.js --json     # the same redacted rows as JSON on stdout
//   node scripts/sessions-check.js --timing   # also time a first scan and a rescan

const { performance, monitorEventLoopDelay } = require("node:perf_hooks");
const { createLocalCollector } = require("../src/usage/today");

const args = new Set(process.argv.slice(2));
const fmt = (n) => (n === null || n === undefined ? "unknown" : n.toLocaleString("en-US"));
const usd = (n) => (n === null ? "unknown" : `$${n.toFixed(2)}`);
const pct = (n) => (n === null ? "unknown" : `${n.toFixed(1)}%`);

function numbers(session) {
  return {
    tool: session.tool,
    model: session.model,
    live: session.live,
    requests: session.requests,
    tokens: session.tokens,
    costUSD: session.costUSD,
    unpricedTokens: session.unpricedTokens,
    contextPct: session.contextPct,
    contextTokens: session.contextTokens,
    contextWindow: session.contextWindow,
    costPerHour: session.costPerHour,
    cacheTtlMin: session.cache ? session.cache.ttlMs / 60_000 : null,
    compactions: session.compactions,
    subagents: session.subagents,
    startedAt: session.startedAt === null ? null : new Date(session.startedAt).toISOString(),
    lastActivityAt: session.lastActivityAt === null ? null : new Date(session.lastActivityAt).toISOString(),
  };
}

(async () => {
  const collect = createLocalCollector();
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  let started = performance.now();
  const { sessions } = await collect();
  const first = performance.now() - started;
  lag.disable();
  if (args.has("--json")) {
    const rows = sessions.list.map((session, index) => ({ session: `Session ${index + 1}`, ...numbers(session) }));
    process.stdout.write(`${JSON.stringify({ status: sessions.status, tools: sessions.tools, since: sessions.since, sessions: rows }, null, 2)}\n`);
    return;
  }
  console.log(`Sessions since ${new Date(sessions.since).toString()}: ${sessions.status}, ${sessions.list.length} sessions`);
  console.log("  #   tool    model                  live     req        tokens       cost  context  sub  cmp");
  sessions.list.forEach((session, index) => {
    const n = numbers(session);
    console.log(`  ${String(index + 1).padStart(2)}  ${n.tool.padEnd(6)}  ${String(n.model).padEnd(21)}  ${String(n.live || "-").padEnd(7)}  ${fmt(n.requests).padStart(5)}  ${fmt(n.tokens).padStart(13)}  ${usd(n.costUSD).padStart(9)}  ${pct(n.contextPct).padStart(7)}  ${fmt(n.subagents).padStart(3)}  ${fmt(n.compactions).padStart(3)}`);
  });
  if (args.has("--timing")) {
    started = performance.now();
    await collect();
    const again = performance.now() - started;
    console.log(`\nFirst scan ${first.toFixed(0)} ms (longest event-loop stall ${(lag.max / 1e6).toFixed(0)} ms), rescan ${again.toFixed(0)} ms`);
  }
})();
