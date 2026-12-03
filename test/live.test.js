"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { tempDir } = require("./helpers");
const { readLiveSessions, parseLstart, parsePs } = require("../src/usage/live");

const START = "Thu Nov 19 14:02:07 2026"; // ps -o lstart= in UTC, C locale
const START_MS = Date.UTC(2026, 10, 19, 14, 2, 7);

async function sessionsHome(files) {
  const home = await tempDir("tg-live-");
  const dir = path.join(home, ".claude", "sessions");
  await fs.mkdir(dir, { recursive: true });
  for (const file of files) await fs.writeFile(path.join(dir, `${file.pid}.json`), JSON.stringify(file));
  return home;
}

const file = (pid, extra = {}) => ({
  pid, sessionId: `session-${pid}`, cwd: "/Users/someone/private-repo", startedAt: START_MS + 900, procStart: START,
  version: "2.9.0", kind: "interactive", entrypoint: "cli", name: "A title", nameSource: "auto", status: "idle", ...extra,
});

// Fake `ps -o pid=,lstart=,tty= -p …` output.
function fakePs(rows) {
  const calls = [];
  const ps = async (args) => {
    calls.push(args);
    return rows.map(([pid, lstart, tty]) => `${String(pid).padStart(5)} ${lstart}     ${tty}`).join("\n");
  };
  ps.calls = calls;
  return ps;
}

test("a session file counts as live only if its process runs and started when the file says", async () => {
  const home = await sessionsHome([file(101, { status: "busy" }), file(102), file(103), file(104)]);
  const ps = fakePs([
    [101, START, "ttys005"],
    [102, START, "??"],
    [103, "Fri Nov 20 09:00:00 2026", "ttys001"], // pid reused by a newer process
  ]);
  const live = await readLiveSessions({ home, env: {}, ps, isAlive: (pid) => pid !== 104 }); // 104: stale file
  assert.deepEqual([...live.keys()], ["session-101", "session-102"]);
  assert.equal(live.get("session-101").status, "busy");
  assert.equal(live.get("session-101").tty, "/dev/ttys005");
  assert.equal(live.get("session-102").status, "idle");
  assert.equal(live.get("session-102").tty, null);
  assert.deepEqual(ps.calls, [["-o", "pid=,lstart=,tty=", "-p", "101,102,103"]]);
});

test("without procStart, startedAt must fall just after the real process start", async () => {
  const home = await sessionsHome([file(201, { procStart: undefined }), file(202, { procStart: undefined, startedAt: START_MS + 3_600_000 })]);
  const ps = fakePs([[201, START, "ttys002"], [202, START, "ttys003"]]);
  const live = await readLiveSessions({ home, env: {}, ps, isAlive: () => true });
  assert.deepEqual([...live.keys()], ["session-201"]);
});

test("if ps fails, nothing is claimed live; damaged or foreign files are ignored", async () => {
  const home = await sessionsHome([file(301)]);
  await fs.writeFile(path.join(home, ".claude", "sessions", "302.json"), "{not json");
  await fs.writeFile(path.join(home, ".claude", "sessions", "notes.json"), JSON.stringify(file(303)));
  const failing = async () => { throw new Error("ps missing"); };
  assert.equal((await readLiveSessions({ home, env: {}, ps: failing, isAlive: () => true })).size, 0);
  const live = await readLiveSessions({ home, env: {}, ps: fakePs([[301, START, "ttys009"]]), isAlive: () => true });
  assert.deepEqual([...live.keys()], ["session-301"]);
  const none = await readLiveSessions({ home: await tempDir("tg-live-empty-"), env: {}, ps: failing, isAlive: () => true });
  assert.equal(none.size, 0);
});

test("honors CLAUDE_CONFIG_DIR and parses ps output with padded days", async () => {
  const other = await tempDir("tg-live-config-");
  await fs.mkdir(path.join(other, "sessions"));
  await fs.writeFile(path.join(other, "sessions", "401.json"), JSON.stringify(file(401, { procStart: "Mon Nov  2 01:02:03 2026" })));
  const live = await readLiveSessions({ home: "/nonexistent", env: { CLAUDE_CONFIG_DIR: other }, ps: fakePs([[401, "Mon Nov  2 01:02:03 2026", "ttys010"]]), isAlive: () => true });
  assert.equal(live.size, 1);
  assert.equal(parseLstart("Mon Nov  2 01:02:03 2026"), Date.UTC(2026, 10, 2, 1, 2, 3));
  assert.equal(parseLstart("garbage"), null);
  assert.deepEqual([...parsePs("  401 Mon Nov  2 01:02:03 2026 ttys010\n").values()], [{ lstart: "Mon Nov 2 01:02:03 2026", tty: "/dev/ttys010" }]);
});

test("statusSince is the recorded status time, or null when the file has none", async () => {
  const home = await sessionsHome([
    file(501, { status: "busy", statusUpdatedAt: START_MS + 60_000, updatedAt: START_MS + 90_000 }),
    file(502), file(503, { statusUpdatedAt: "yesterday" }),
  ]);
  const live = await readLiveSessions({ home, env: {}, ps: fakePs([[501, START, "ttys001"], [502, START, "ttys002"], [503, START, "ttys003"]]), isAlive: () => true });
  assert.equal(live.get("session-501").statusSince, START_MS + 60_000);
  assert.equal(live.get("session-502").statusSince, null);
  assert.equal(live.get("session-503").statusSince, null);
});

test("the assistant's own headless Claude call is never listed as a live session", async () => {
  const home = await sessionsHome([file(201), file(202, { cwd: "/private/var/folders/xx/T/token-guardian-assistant", entrypoint: "sdk-cli" })]);
  const ps = fakePs([[201, START, "ttys001"], [202, START, "??"]]);
  const live = await readLiveSessions({ home, env: {}, ps, isAlive: () => true });
  assert.deepEqual([...live.keys()], ["session-201"]);
});
