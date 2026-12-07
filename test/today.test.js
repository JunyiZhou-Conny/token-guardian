"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { tempDir } = require("./helpers");
const path = require("node:path");
const { summarize, createUsageTracker, createUsageCollector, createLocalCollector, localMidnight } = require("../src/usage/today");

const TODAY = new Date(2026, 10, 19).getTime();
const opus = (output, extra = {}) => ({ provider: "claude", ts: TODAY + 1000, model: "claude-opus-5-5", route: "anthropic", speed: "standard", geo: "", input: 0, output, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, ...extra });

test("totals tokens and cost per tool and model, and says how many tokens could not be priced", () => {
  const usage = summarize({
    sinceMs: TODAY,
    claude: { status: "ok", events: [opus(1_000_000), opus(500_000, { model: "claude-mystery-1" })] },
    codex: { status: "noLogs" },
  });
  assert.equal(usage.status, "ok");
  assert.equal(usage.tokens, 1_500_000);
  assert.equal(usage.costUSD, 20);
  assert.equal(usage.unpricedTokens, 500_000);
  assert.deepEqual(usage.providers.codex, { status: "noLogs" });
  assert.deepEqual(usage.providers.claude.models.map((m) => [m.model, m.costUSD]), [["claude-opus-5-5", 20], ["claude-mystery-1", null]]);
});

test("with no logs anywhere the summary says so; with no activity the cost is zero, not unknown", () => {
  assert.equal(summarize({ sinceMs: TODAY, claude: { status: "noLogs" }, codex: { status: "noLogs" } }).status, "noLogs");
  const quiet = summarize({ sinceMs: TODAY, claude: { status: "ok", events: [] }, codex: { status: "ok", events: [] } });
  assert.equal(quiet.tokens, 0);
  assert.equal(quiet.costUSD, 0);
});

test("local midnight is calendar based", () => {
  assert.equal(localMidnight(new Date(2026, 2, 8, 12).getTime()), new Date(2026, 2, 8).getTime());
});

test("a new day starts the counts over", async () => {
  const home = await tempDir("tg-today-");
  const project = path.join(home, ".claude", "projects", "p");
  await fs.mkdir(project, { recursive: true });
  const entry = (id, ts) => JSON.stringify({ type: "assistant", timestamp: ts, message: { id, model: "claude-opus-5-5", usage: { input_tokens: 1, output_tokens: 1 } } });
  await fs.writeFile(path.join(project, "s.jsonl"), `${entry("a", new Date(2026, 10, 19, 23, 50).toISOString())}\n`);
  let now = new Date(2026, 10, 19, 23, 55).getTime();
  const collect = createUsageCollector({ home, env: {}, now: () => now });
  assert.equal((await collect()).tokens, 2);
  now = new Date(2026, 10, 20, 0, 1).getTime();
  await fs.appendFile(path.join(project, "s.jsonl"), `${entry("b", new Date(2026, 10, 20, 0, 0, 30).toISOString())}\n`);
  await fs.utimes(path.join(project, "s.jsonl"), now / 1000, now / 1000); // the file changed "after midnight"
  assert.equal((await collect()).tokens, 2, "only the request after midnight");
});

test("the tracker answers 'loading' after its deadline and reports the late result once", async () => {
  let finish;
  const late = [];
  const timers = [];
  const tracker = createUsageTracker({
    collect: () => new Promise((resolve) => { finish = resolve; }),
    timeoutMs: 3000,
    onLate: (usage) => late.push(usage),
    setTimer: (fn) => { timers.push(fn); return fn; },
    clearTimer: () => {},
  });
  const first = tracker.get();
  const second = tracker.get();
  timers.forEach((fn) => fn());
  assert.deepEqual(await first, { status: "loading" });
  assert.deepEqual(await second, { status: "loading" });
  finish({ status: "ok", tokens: 5 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(late, [{ status: "ok", tokens: 5 }]);
  assert.deepEqual(tracker.latest, { status: "ok", tokens: 5 });
});

test("the tracker turns a failing scan into 'unavailable'", async () => {
  const tracker = createUsageTracker({ collect: async () => { throw new Error("disk"); } });
  assert.deepEqual(await tracker.get(), { status: "unavailable" });
});

test("Today and the Sessions view come from one scan: each log file is read once", async () => {
  const home = await tempDir("tg-today-one-scan-");
  const project = path.join(home, ".claude", "projects", "p");
  await fs.mkdir(project, { recursive: true });
  const entry = (id, ts) => JSON.stringify({ type: "assistant", timestamp: ts, sessionId: "s", message: { id, model: "claude-opus-5-5", usage: { input_tokens: 1, output_tokens: 1 } } });
  await fs.writeFile(path.join(project, "s.jsonl"), `${entry("a", new Date(2026, 10, 17, 9).toISOString())}\n${entry("b", new Date(2026, 10, 19, 9).toISOString())}\n`);
  const opened = [];
  const countingFs = { ...fs, open: (file, ...rest) => { opened.push(file); return fs.open(file, ...rest); } };
  const collect = createLocalCollector({ home, env: {}, fs: countingFs, now: () => new Date(2026, 10, 19, 12).getTime(), readLive: async () => new Map() });
  const { usage, sessions } = await collect();
  assert.equal(usage.tokens, 2, "today: only the request from today");
  assert.equal(sessions.list[0].tokens, 4, "the session: both days");
  assert.deepEqual(opened, [path.join(project, "s.jsonl")]);
  await collect();
  assert.equal(opened.length, 1, "an unchanged file is not read again");
});

test("the tracker's placeholder shapes 'loading' and 'unavailable'", async () => {
  const placeholder = (status) => ({ usage: { status }, sessions: { status, list: [] } });
  const failing = createUsageTracker({ collect: async () => { throw new Error("disk"); }, placeholder });
  assert.deepEqual(await failing.get(), placeholder("unavailable"));
  const timers = [];
  const slow = createUsageTracker({ collect: () => new Promise(() => {}), placeholder, setTimer: (fn) => { timers.push(fn); return fn; }, clearTimer: () => {} });
  const pending = slow.get();
  timers.forEach((fn) => fn());
  assert.deepEqual(await pending, placeholder("loading"));
});
