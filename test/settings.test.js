"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tempDir } = require("./helpers");
const { createSettings, DEFAULT_SETTINGS } = require("../src/settings");

test("defaults: AI answers off, names shared; a missing or damaged file means the defaults", async () => {
  assert.deepEqual({ ...DEFAULT_SETTINGS }, { aiEnabled: false, shareNames: true });
  const dir = await tempDir("tg-settings-");
  assert.deepEqual(createSettings({ dir }).get(), { aiEnabled: false, shareNames: true });
  for (const text of ["{not json", "null", "[]", "\"x\"", JSON.stringify({ aiEnabled: "yes", shareNames: 0, extra: 1 })]) {
    fs.writeFileSync(path.join(dir, "settings.json"), text);
    assert.deepEqual(createSettings({ dir }).get(), { aiEnabled: false, shareNames: true }, text);
  }
});

test("set keeps only known boolean keys, writes through a temporary file, and survives a restart", async () => {
  const dir = path.join(await tempDir("tg-settings-"), "not-yet-there");
  const settings = createSettings({ dir });
  assert.deepEqual(settings.set({ aiEnabled: true, shareNames: "no", other: true, __proto__: { x: 1 } }), { aiEnabled: true, shareNames: true });
  assert.deepEqual(settings.set({ shareNames: false }), { aiEnabled: true, shareNames: false });
  assert.deepEqual(settings.set(null), { aiEnabled: true, shareNames: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8")), { aiEnabled: true, shareNames: false });
  assert.deepEqual(fs.readdirSync(dir), ["settings.json"], "no temporary file is left behind");
  assert.deepEqual(createSettings({ dir }).get(), { aiEnabled: true, shareNames: false });
  const copy = settings.get();
  copy.aiEnabled = false;
  assert.equal(settings.get().aiEnabled, true, "callers get a copy");
});

test("the write is tmp + rename; a folder that cannot be written keeps the change in memory", () => {
  const calls = [];
  const fake = {
    readFileSync: () => { throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); },
    mkdirSync: (dir) => calls.push(["mkdir", dir]),
    writeFileSync: (file, text) => calls.push(["write", file, text]),
    renameSync: (from, to) => calls.push(["rename", from, to]),
    unlinkSync: (file) => calls.push(["unlink", file]),
  };
  const settings = createSettings({ dir: "/fake/userData", fs: fake });
  settings.set({ aiEnabled: true });
  const [mkdir, write, rename] = calls;
  assert.deepEqual(mkdir, ["mkdir", "/fake/userData"]);
  assert.match(write[1], /^\/fake\/userData\/settings\.json\.\d+\.tmp$/);
  assert.deepEqual(JSON.parse(write[2]), { aiEnabled: true, shareNames: true });
  assert.deepEqual(rename, ["rename", write[1], "/fake/userData/settings.json"]);

  const broken = { ...fake, writeFileSync: () => { throw new Error("EACCES"); } };
  const memory = createSettings({ dir: "/fake/userData", fs: broken });
  assert.deepEqual(memory.set({ aiEnabled: true }), { aiEnabled: true, shareNames: true });
  assert.deepEqual(memory.get(), { aiEnabled: true, shareNames: true });
  assert.deepEqual(createSettings().set({ shareNames: false }), { aiEnabled: false, shareNames: false }, "no folder: memory only");
});

test("first-run choices live in their own file and start as: not welcomed, limits on", async () => {
  const { FIRST_RUN } = require("../src/settings");
  const dir = await tempDir("tg-first-run-");
  const store = createSettings({ dir, ...FIRST_RUN });
  assert.deepEqual(store.get(), { welcomed: false, limits: true });
  assert.deepEqual(store.set({ welcomed: true, limits: false, aiEnabled: true }), { welcomed: true, limits: false });
  assert.deepEqual(fs.readdirSync(dir), ["first-run.json"]);
  assert.deepEqual(createSettings({ dir, ...FIRST_RUN }).get(), { welcomed: true, limits: false });
  assert.deepEqual(createSettings({ dir }).get(), { aiEnabled: false, shareNames: true }, "the assistant settings are separate");
});
