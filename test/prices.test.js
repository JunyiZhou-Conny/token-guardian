"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { eventCost, eventTokens, normalizeClaudeModel, PRICES_AS_OF } = require("../src/usage/prices");

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const claude = (fields) => ({ provider: "claude", model: "claude-opus-5-5", speed: "standard", geo: "", input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, ...fields });
const codex = (fields) => ({ provider: "codex", model: "gpt-6.1-sol", tier: "default", input: 0, cachedInput: 0, cacheWrite: 0, output: 0, reasoning: 0, ...fields });
const M = 1_000_000;

test("the price table is dated", () => {
  assert.match(PRICES_AS_OF, /^\d{4}-\d\d-\d\d$/);
});

test("Claude: input, output, cache reads and both cache-write durations are priced separately", () => {
  // Opus 5.5: $4 in, $20 out, $0.20 read, $5 5-min write, $8 1-hour write.
  close(eventCost(claude({ input: M, output: M, cacheRead: M, cacheWrite5m: M, cacheWrite1h: M })), 4 + 20 + 0.2 + 5 + 8);
  assert.equal(eventTokens(claude({ input: 1, output: 2, cacheRead: 3, cacheWrite5m: 4, cacheWrite1h: 5 })), 15);
});

test("Claude: Haiku 5.5 prompts over 100K tokens use the higher rate for the whole request", () => {
  close(eventCost(claude({ model: "claude-haiku-5-5", input: 50_000, cacheRead: 50_000, output: 1000 })), (50_000 * 0.1 + 50_000 * 0.01 + 1000 * 0.5) / M);
  close(eventCost(claude({ model: "claude-haiku-5-5", input: 50_000, cacheRead: 50_001, output: 1000 })), (50_000 * 0.5 + 50_001 * 0.05 + 1000 * 2.5) / M);
});

test("Claude: fast mode uses the published fast rate; unknown models and modes stay unpriced", () => {
  close(eventCost(claude({ speed: "fast", input: M, output: M, cacheRead: M })), 8 + 40 + 0.4);
  assert.equal(eventCost(claude({ model: "claude-sonnet-5-5", speed: "fast", input: 1 })), null);
  assert.equal(eventCost(claude({ model: "claude-future-9", input: 1 })), null);
  assert.equal(eventCost(claude({ speed: "turbo", input: 1 })), null);
  close(eventCost(claude({ geo: "us", input: M })), 4.4);
});

test("Claude: provider prefixes, date suffixes and context tags map to the base model", () => {
  assert.equal(normalizeClaudeModel("us.anthropic.claude-opus-4-5-20251101-v1:0"), "claude-opus-4-5");
  assert.equal(normalizeClaudeModel("claude-opus-5-5[1m]"), "claude-opus-5-5");
  assert.equal(normalizeClaudeModel("claude-haiku-4-5-20251001"), "claude-haiku-4-5");
});

test("Codex: cached input is split out of input, and output already includes reasoning", () => {
  // gpt-6.1-sol: $2 in, $0.10 cached, $10 out.
  close(eventCost(codex({ input: 240_000, cachedInput: 160_000, output: 80_000, reasoning: 40_000 })), (80_000 * 2 + 160_000 * 0.1 + 80_000 * 10) / M);
  assert.equal(eventTokens(codex({ input: 300, cachedInput: 200, output: 50, reasoning: 20 })), 350);
});

test("Codex: fast mode (priority) and long prompts change the rate; undocumented cases stay unpriced", () => {
  close(eventCost(codex({ tier: "priority", input: 200_000 })), (200_000 * 2 * 2) / M);
  close(eventCost(codex({ input: 300_000, cachedInput: 100_000, output: 1000 })), (200_000 * 4 + 100_000 * 0.2 + 1000 * 15) / M);
  assert.equal(eventCost(codex({ model: "gpt-5.6-terra", input: 300_000 })), null);
  assert.equal(eventCost(codex({ model: "gpt-5.4-mini", tier: "priority", input: 1 })), null);
  assert.equal(eventCost(codex({ input: 10, cacheWrite: 5 })), null);
  assert.equal(eventCost(codex({ model: null, input: 10 })), null);
});
