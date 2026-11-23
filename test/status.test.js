"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { collectStatus } = require("../src/status");
const { demoStatus } = require("../src/demo");
const { fakeFiles, now } = require("./helpers");

test("returns one card per provider even when nothing is signed in", async () => {
  const status = await collectStatus({
    env: {},
    home: "/nonexistent",
    platform: "linux",
    readFile: fakeFiles({}),
    exists: () => false,
    spawnFn: () => { throw new Error("no codex"); },
    fetch: async () => { throw new Error("should not be called"); },
    now,
  });
  assert.deepEqual(status.providers.map((p) => [p.provider, p.status]), [
    ["claude", "notConfigured"],
    ["codex", "notConfigured"],
  ]);
  assert.equal(status.generatedAt, new Date(now()).toISOString());
});

test("one failing provider does not hide the others", async () => {
  const status = await collectStatus({
    env: {},
    home: "/nonexistent",
    platform: "darwin",
    readFile: async () => { throw new Error("disk exploded"); },
    run: async () => { throw Object.assign(new Error("item not found"), { code: 44 }); },
    exists: () => { throw new Error("boom"); },
    spawnFn: () => { throw new Error("no codex"); },
    now,
  });
  assert.deepEqual(status.providers.map((p) => [p.provider, p.status]), [
    ["claude", "notConfigured"],
    ["codex", "unavailable"],
  ]);
  assert.equal(status.providers[1].detail, "unexpected error");
});

test("demo data is labeled as demo", () => {
  const status = demoStatus(now);
  assert.equal(status.demo, true);
  assert.ok(status.providers.every((p) => p.source === "demo"));
});

test("adds today's usage from the tracker, and a failing tracker never hides the limit cards", async () => {
  const base = {
    env: {}, home: "/nonexistent", platform: "linux", readFile: fakeFiles({}), exists: () => false,
    spawnFn: () => { throw new Error("no codex"); }, now,
  };
  assert.equal((await collectStatus(base)).usage, null);
  const withUsage = await collectStatus({ ...base, getUsage: async () => ({ status: "ok", tokens: 7 }) });
  assert.deepEqual(withUsage.usage, { status: "ok", tokens: 7 });
  const failing = await collectStatus({ ...base, getUsage: async () => { throw new Error("disk"); } });
  assert.deepEqual(failing.usage, { status: "unavailable" });
  assert.equal(failing.providers.length, 2);
});

test("demo usage is labeled demo and adds up", () => {
  const status = demoStatus(now);
  const { claude, codex } = status.usage.providers;
  assert.equal(status.usage.tokens, claude.tokens + codex.tokens);
  assert.ok(Math.abs(status.usage.costUSD - (claude.costUSD + codex.costUSD)) < 1e-9);
});
