"use strict";

// Replays the alert rules over the Claude Code logs of the last 7 days and counts how often each
// threshold would have fired, so the defaults can be chosen from real use instead of guessed.
// Prints numbers only: no titles, folders or session ids.
//
//   node scripts/alert-replay.js
//
// "Fired" means the first request that crosses the threshold in a session; a rule fires again
// only after the value has dropped well below it (for example after /compact).

const { createClaudeLogReader } = require("../src/usage/claudeLogs");
const { historyStart } = require("../src/usage/today");
const { eventCost } = require("../src/usage/prices");
const { claudeContextWindow } = require("../src/usage/models");

const CONTEXT = [60, 70, 80, 90];
const RATE = [15, 30, 60, 100]; // $ per hour, measured like the app: last 10 minutes × 6
const WINDOW_MS = 10 * 60_000;

function day(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function main() {
  const now = Date.now();
  const result = await createClaudeLogReader({ env: process.env, home: require("node:os").homedir(), fs: require("node:fs/promises") }).scan(historyStart(now));
  const events = (result.all || result.events || []).filter((event) => event.route === "anthropic" && event.session);
  const sessions = new Map();
  for (const event of events) {
    if (!sessions.has(event.session)) sessions.set(event.session, []);
    sessions.get(event.session).push(event);
  }
  const days = [...new Set(events.map((event) => day(event.ts)))].sort();
  const fired = {}; // rule -> day -> count
  const bump = (rule, ts) => {
    fired[rule] = fired[rule] || {};
    fired[rule][day(ts)] = (fired[rule][day(ts)] || 0) + 1;
  };
  let activeMinutes = 0;
  const over = Object.fromEntries(RATE.map((rate) => [rate, 0]));

  for (const list of sessions.values()) {
    list.sort((a, b) => a.ts - b.ts);
    const armedContext = Object.fromEntries(CONTEXT.map((t) => [t, true]));
    const armedRate = Object.fromEntries(RATE.map((t) => [t, true]));
    const costs = list.map((event) => eventCost(event) || 0);
    const minutes = new Set();
    let start = 0;
    let windowCost = 0;
    list.forEach((event, index) => {
      // Context fullness: prompt size of main-thread requests against the model's window.
      const size = event.sidechain ? null : claudeContextWindow(event.model);
      if (size) {
        const pct = ((event.input + event.cacheRead + (event.cacheWrite5m || 0) + (event.cacheWrite1h || 0)) / size) * 100;
        for (const t of CONTEXT) {
          if (pct >= t && armedContext[t]) {
            bump(`context >= ${t}%`, event.ts);
            armedContext[t] = false;
          } else if (pct < t - 10) {
            armedContext[t] = true;
          }
        }
      }
      // Spending rate over the trailing 10 minutes.
      windowCost += costs[index];
      while (list[start].ts < event.ts - WINDOW_MS) {
        windowCost -= costs[start];
        start += 1;
      }
      const perHour = windowCost * 6;
      const minute = Math.floor(event.ts / 60_000);
      if (!minutes.has(minute)) {
        minutes.add(minute);
        activeMinutes += 1;
        for (const t of RATE) if (perHour >= t) over[t] += 1;
      }
      for (const t of RATE) {
        if (perHour >= t && armedRate[t]) {
          bump(`rate >= $${t}/h`, event.ts);
          armedRate[t] = false;
        } else if (perHour < t / 2) {
          armedRate[t] = true;
        }
      }
    });
  }

  const pad = (text, width) => String(text).padEnd(width);
  console.log(`Claude Code sessions used in the last 7 days (their whole history): ${sessions.size} sessions, ${events.length} requests, ${days.length} active days\n`);
  console.log(pad("rule", 18) + days.map((d) => pad(d.slice(5), 7)).join("") + pad("total", 7) + "per active day");
  const rules = [...CONTEXT.map((t) => `context >= ${t}%`), ...RATE.map((t) => `rate >= $${t}/h`)];
  for (const rule of rules) {
    const row = days.map((d) => (fired[rule] && fired[rule][d]) || 0);
    const total = row.reduce((a, b) => a + b, 0);
    console.log(pad(rule, 18) + row.map((n) => pad(n, 7)).join("") + pad(total, 7) + (total / Math.max(1, days.length)).toFixed(1));
  }
  console.log(`\nShare of active minutes at or above each rate (${activeMinutes} minutes with a request):`);
  for (const t of RATE) console.log(`  $${t}/h: ${activeMinutes ? Math.round((over[t] / activeMinutes) * 100) : 0}%`);
}

main();
