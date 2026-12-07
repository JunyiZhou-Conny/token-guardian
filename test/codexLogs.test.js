"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { tempDir } = require("./helpers");
const path = require("node:path");
const zlib = require("node:zlib");
const { createCodexLogReader } = require("../src/usage/codexLogs");
const { createUsageCollector } = require("../src/usage/today");

const NOW = new Date(2026, 10, 19, 15, 0).getTime();
const TODAY = new Date(2026, 10, 19).getTime();
const at = (hours, minutes = 0) => new Date(2026, 10, 19, hours, minutes).toISOString();
const yesterday = (hours) => new Date(2026, 10, 18, hours).toISOString();

const SECRET_TEXT = "summarize the contract for bob@example.com";

let ordinal = 0;
const line = (timestamp, type, payload) => JSON.stringify({ timestamp, ordinal: ordinal++, type, payload });
const usage = (input, cached, output, reasoning = 0) => ({
  input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0,
  output_tokens: output, reasoning_output_tokens: reasoning, total_tokens: input + output,
});
const meta = (thread, ts = at(9)) => line(ts, "session_meta", { id: thread, session_id: thread, cwd: "/Users/someone/secret-repo", base_instructions: SECRET_TEXT });
const turn = (turnId, model, ts = at(9)) => line(ts, "turn_context", { turn_id: turnId, model, cwd: "/Users/someone/secret-repo" });
const tier = (serviceTier, ts = at(9)) => line(ts, "event_msg", { type: "thread_settings_applied", thread_settings: { service_tier: serviceTier } });
const record = (thread, turnId, responseId, u, ts = at(10)) => line(ts, "token_usage_record", { thread_id: thread, session_id: thread, turn_id: turnId, response_id: responseId, usage: u });
const tokenCount = (total, ts = at(10)) => line(ts, "event_msg", { type: "token_count", info: { total_token_usage: total, last_token_usage: total, model_context_window: 400000 } });
const message = (ts = at(10)) => line(ts, "response_item", { type: "message", content: [{ type: "input_text", text: SECRET_TEXT }] });
const lines = (...items) => `${items.join("\n")}\n`;

async function makeHome() {
  const home = await tempDir("tg-codex-");
  const day = path.join(home, ".codex", "sessions", "2026", "11", "19");
  await fs.mkdir(day, { recursive: true });
  await fs.mkdir(path.join(home, ".codex", "archived_sessions"), { recursive: true });
  return { home, day, archived: path.join(home, ".codex", "archived_sessions") };
}

const sum = (events, key) => events.reduce((total, event) => total + event[key], 0);

test("uses one token_usage_record per response, including compaction calls token_count misses", async () => {
  const { home, day } = await makeHome();
  await fs.writeFile(path.join(day, "rollout-a.jsonl"), lines(
    meta("thread-a"), turn("t1", "gpt-6.1-sol"), message(),
    record("thread-a", "t1", "resp_1", usage(1000, 800, 50, 20)),
    tokenCount(usage(1000, 800, 50, 20)),
    tokenCount(usage(1000, 800, 50, 20)), // re-emitted, identical
    record("thread-a", "t1", "resp_compact", usage(300, 0, 100)), // compaction: no matching token_count
    record("thread-a", "t1", "resp_1", usage(1000, 800, 50, 20)), // repeated record
  ));
  const { events } = await createCodexLogReader({ home, env: {} }).scan(TODAY);
  assert.equal(events.length, 2);
  assert.equal(sum(events, "input"), 1300);
  assert.equal(sum(events, "cachedInput"), 800);
  assert.equal(sum(events, "output"), 150);
  assert.equal(sum(events, "reasoning"), 20);
});

test("attributes each turn to its own model and service tier", async () => {
  const { home, day } = await makeHome();
  await fs.writeFile(path.join(day, "rollout-a.jsonl"), lines(
    meta("thread-a"), tier("default"), turn("t1", "gpt-6.1-sol"),
    record("thread-a", "t1", "r1", usage(100, 0, 10)),
    tier("priority"), turn("t2", "gpt-6-astra"),
    record("thread-a", "t2", "r2", usage(200, 0, 20)),
  ));
  const { events } = await createCodexLogReader({ home, env: {} }).scan(TODAY);
  assert.deepEqual(events.map((e) => [e.model, e.tier, e.input]), [["gpt-6.1-sol", "default", 100], ["gpt-6-astra", "priority", 200]]);
});

test("usage logged before the fast-mode setting takes that setting; with no setting the tier stays unknown", async () => {
  const { home, day } = await makeHome();
  await fs.writeFile(path.join(day, "rollout-fast.jsonl"), lines(
    meta("thread-f"), turn("t1", "gpt-6.1-sol"),
    record("thread-f", "t1", "rf1", usage(100, 0, 10)),
    tier("priority"),
    record("thread-f", "t1", "rf2", usage(100, 0, 10)),
  ));
  await fs.writeFile(path.join(day, "rollout-unknown.jsonl"), lines(
    meta("thread-u"), turn("t9", "gpt-6.1-sol"), record("thread-u", "t9", "ru1", usage(5, 0, 1)),
  ));
  const { events } = await createCodexLogReader({ home, env: {} }).scan(TODAY);
  const byInput = Object.fromEntries(events.map((e) => [`${e.input}`, e.tier]));
  assert.deepEqual(events.filter((e) => e.input === 100).map((e) => e.tier), ["priority", "priority"]);
  assert.equal(byInput["5"], null);
  const summary = await createUsageCollector({ home, env: {}, now: () => NOW })();
  assert.equal(summary.providers.codex.unpricedTokens, 6, "unknown tier is not assumed to be standard");
});

test("reads zstd rollouts, and a session compressed or archived between scans is not counted twice", async () => {
  const { home, day, archived } = await makeHome();
  const content = lines(meta("thread-z"), turn("t1", "gpt-6.1-terra"), record("thread-z", "t1", "rz1", usage(500, 100, 25)));
  const plain = path.join(day, "rollout-z.jsonl");
  await fs.writeFile(plain, content);
  const reader = createCodexLogReader({ home, env: {} });
  assert.equal(sum((await reader.scan(TODAY)).events, "input"), 500);

  await fs.writeFile(path.join(archived, "rollout-z.jsonl.zst"), zlib.zstdCompressSync(Buffer.from(content)));
  await fs.unlink(plain);
  const { events } = await reader.scan(TODAY);
  assert.equal(sum(events, "input"), 500);
});

test("a zstd rollout cut off mid-frame keeps the complete lines before the cut", async () => {
  const { home, day } = await makeHome();
  const head = lines(meta("thread-c"), turn("t1", "gpt-6.1-sol"), record("thread-c", "t1", "rc1", usage(10, 0, 1)));
  // Incompressible padding so the file spans several zstd blocks, like a real long rollout.
  const noise = () => require("node:crypto").randomBytes(2048).toString("base64");
  const padding = Array.from({ length: 200 }, () => line(at(11), "response_item", { type: "reasoning", encrypted_content: noise() })).join("\n");
  const compressed = zlib.zstdCompressSync(Buffer.from(head + padding));
  await fs.writeFile(path.join(day, "rollout-c.jsonl.zst"), compressed.subarray(0, compressed.length - 40));
  const { events } = await createCodexLogReader({ home, env: {} }).scan(TODAY);
  assert.equal(sum(events, "input"), 10);
});

test("without usage records, counts increases of the running total from the last total before midnight", async () => {
  const { home, day } = await makeHome();
  await fs.writeFile(path.join(day, "rollout-old.jsonl"), lines(
    meta("thread-old", yesterday(20)), turn("t1", "gpt-5.1-codex", yesterday(20)),
    tokenCount(usage(1000, 0, 100), yesterday(21)),
    tokenCount(usage(4000, 1000, 400), yesterday(23)),
    tokenCount(usage(4000, 1000, 400), at(1)), // repeated after midnight
    tokenCount(usage(6000, 1500, 500), at(2)),
    tokenCount(usage(6500, 1500, 600), at(3)),
  ));
  const { events } = await createCodexLogReader({ home, env: {} }).scan(TODAY);
  assert.equal(sum(events, "input"), 2500);
  assert.equal(sum(events, "cachedInput"), 500);
  assert.equal(sum(events, "output"), 200);
  assert.ok(events.every((e) => e.model === "gpt-5.1-codex"));
});

test("skips sessions imported from other tools", async () => {
  const { home, day } = await makeHome();
  const synthetic = { input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0, total_tokens: 90000 };
  await fs.writeFile(path.join(day, "rollout-imported-heuristic.jsonl"), lines(meta("thread-imp1"), tokenCount(synthetic)));
  await fs.writeFile(path.join(day, "rollout-imported-listed.jsonl"), lines(meta("thread-imp2"), tokenCount(usage(5000, 0, 500))));
  await fs.writeFile(path.join(home, ".codex", "external_agent_session_imports.json"), JSON.stringify({ records: [{ imported_thread_id: "thread-imp2" }] }));
  await fs.writeFile(path.join(day, "rollout-real.jsonl"), lines(meta("thread-real"), turn("t1", "gpt-6.1-sol"), record("thread-real", "t1", "r1", usage(7, 0, 3))));
  const { events } = await createCodexLogReader({ home, env: {} }).scan(TODAY);
  assert.deepEqual(events.map((e) => e.input), [7]);
});

test("honors CODEX_HOME, reports missing logs, and never returns text, paths or ids", async () => {
  const { home } = await makeHome();
  const elsewhere = await tempDir("tg-codex-home-");
  assert.equal((await createCodexLogReader({ home, env: { CODEX_HOME: elsewhere } }).scan(TODAY)).found, false);

  await fs.mkdir(path.join(elsewhere, "sessions", "2026", "11", "19"), { recursive: true });
  await fs.writeFile(path.join(elsewhere, "sessions", "2026", "11", "19", "rollout-x.jsonl"), lines(
    meta("thread-secret-id"), turn("turn-secret", "gpt-6.1-sol"), message(), record("thread-secret-id", "turn-secret", "resp-secret", usage(40, 0, 2)),
  ));
  const result = await createUsageCollector({ home, env: { CODEX_HOME: elsewhere }, now: () => NOW })();
  assert.equal(result.providers.codex.tokens, 42);
  const text = JSON.stringify(result);
  for (const secret of ["bob@example.com", "contract", "secret-repo", "thread-secret-id", "turn-secret", "resp-secret"]) {
    assert.ok(!text.includes(secret), `leaked ${secret}`);
  }
});
