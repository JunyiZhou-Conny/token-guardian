"use strict";

// Prints today's tokens and API-equivalent cost from this Mac's local logs, per tool and model,
// so the numbers can be compared with ccusage and the tools' own counters. Numbers only.
//
//   node scripts/usage-check.js               # what the app shows (Claude: plan requests only)
//   node scripts/usage-check.js --all-routes  # also Claude requests billed via Bedrock/Vertex
//   node scripts/usage-check.js --timing      # also time a first and an incremental scan

const { performance, monitorEventLoopDelay } = require("node:perf_hooks");
const { createUsageCollector } = require("../src/usage/today");

const args = new Set(process.argv.slice(2));
const fmt = (n) => n.toLocaleString("en-US");
const usd = (n) => (n === null ? "unknown" : `$${n.toFixed(2)}`);

function print(usage) {
  console.log(`Since ${new Date(usage.since).toString()}  (prices as of ${usage.pricesAsOf})`);
  for (const [name, provider] of Object.entries(usage.providers)) {
    if (provider.status !== "ok") {
      console.log(`\n${name}: ${provider.status}`);
      continue;
    }
    console.log(`\n${name}: ${fmt(provider.tokens)} tokens, ${fmt(provider.requests)} requests, ${usd(provider.costUSD)}${provider.unpricedTokens ? `, ${fmt(provider.unpricedTokens)} tokens unpriced` : ""}`);
    for (const m of provider.models) {
      console.log(`  ${m.model.padEnd(22)} ${fmt(m.tokens).padStart(15)} tokens ${String(m.requests).padStart(6)} req  ${usd(m.costUSD)}${m.unpricedTokens ? "  (unpriced)" : ""}`);
    }
  }
  console.log(`\nTotal: ${fmt(usage.tokens)} tokens, ${usd(usage.costUSD)}`);
}

(async () => {
  const collect = createUsageCollector({ includeAllRoutes: args.has("--all-routes") });
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  let started = performance.now();
  const usage = await collect();
  const first = performance.now() - started;
  lag.disable();
  print(usage);
  if (args.has("--timing")) {
    started = performance.now();
    await collect();
    const again = performance.now() - started;
    console.log(`\nFirst scan ${first.toFixed(0)} ms (longest event-loop stall ${(lag.max / 1e6).toFixed(0)} ms), rescan ${again.toFixed(0)} ms`);
  }
})();
