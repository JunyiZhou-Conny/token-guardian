"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn: nodeSpawn } = require("node:child_process");
const { FIXTURES, tempDir } = require("./helpers");
const { createAssistant } = require("../src/assistant");
const { createSettings } = require("../src/settings");
const { demoSessions, demoStatus, demoAssistant } = require("../src/demo");
const { publicSessions } = require("../src/usage/sessions");

const FAKE_CLAUDE = path.join(FIXTURES, "fake-claude.cjs");
const NOW = new Date(2026, 10, 19, 15, 0).getTime();
const MIN = 60_000;
const SECRET_ID = "0f6c2a1e-1111-4222-8333-944455556666";
const SECRET_CWD = "/Users/someone/clients/acme-invoices";

const list = () => [
  {
    id: SECRET_ID, tool: "claude", title: "Refactor parser", project: "parser", entrypoint: "cli", live: "busy", statusSince: NOW - 4 * MIN,
    model: "claude-opus-5-5", startedAt: NOW - 180 * MIN, lastActivityAt: NOW - MIN, requests: 148, tokens: 2_410_000, costUSD: 3.12, costTodayUSD: 3.12,
    contextPct: 84, costPerHour: 3.1, cache: { ttlMs: 3600_000, expiresAt: NOW + 41 * MIN }, compactions: 1, subagents: 3, canFocus: false,
    private: { cwd: SECRET_CWD, pid: 4242, tty: "/dev/ttys009" },
  },
  {
    id: "thread-2", tool: "codex", title: "Update docs", project: "site", entrypoint: "Codex Desktop", live: null, statusSince: null, model: "gpt-6.1-sol",
    startedAt: NOW - 600 * MIN, lastActivityAt: NOW - 300 * MIN, requests: 48, tokens: 1_260_000, costUSD: 2.57, costTodayUSD: 2.57, contextPct: 46,
    costPerHour: null, cache: null, compactions: 0, subagents: 0, canFocus: false, private: { cwd: SECRET_CWD, pid: null, tty: null },
  },
];
const status = () => ({ usage: { status: "ok", tokens: 4_000_000, costUSD: 9.42 }, providers: [{ provider: "claude", status: "ok", windows: [{ label: "5-hour", usedPercent: 95, remainingPercent: 5, resetsAt: null }] }] });

async function setup({ mode = "ok", settings = createSettings(), demo = false, getSessions = async () => ({ status: "ok", list: list() }) } = {}) {
  const dir = await tempDir("tg-assistant-");
  const record = path.join(dir, "record.json");
  const calls = [];
  const deps = {
    now: () => NOW,
    env: { PATH: process.env.PATH, TOKEN_GUARDIAN_CLAUDE_COMMAND: "/fake/bin/claude", FAKE_CLAUDE_MODE: mode, FAKE_CLAUDE_RECORD: record },
    home: dir,
    exists: () => false,
    timeoutMs: 5000,
    spawn: (command, args, options) => {
      calls.push({ command, args });
      return nodeSpawn(process.execPath, [FAKE_CLAUDE, ...args], options);
    },
  };
  const assistant = createAssistant({ getSessions, getStatus: status, settings, demo, deps });
  return { assistant, calls, settings, read: () => JSON.parse(fs.readFileSync(record, "utf8")) };
}

test("state: insights with their session, the settings, and the exact text that would be sent", async () => {
  const { assistant, calls } = await setup();
  const state = await assistant.state();
  assert.deepEqual(Object.keys(state), ["insights", "settings", "preview"]);
  assert.deepEqual(state.settings, { aiEnabled: false, shareNames: true });
  assert.deepEqual(state.insights.map((insight) => [insight.severity, insight.kind, insight.session]), [
    ["warn", "limitLow", null],
    ["warn", "contextFull", { id: SECRET_ID, title: "Refactor parser", tool: "claude" }],
  ]);
  assert.deepEqual(state.insights[1].actions, ["compact", "handoff"]);
  const preview = JSON.parse(state.preview);
  assert.equal(preview.sessions[0].title, "Refactor parser");
  assert.ok(state.preview.includes("\n  "), "pretty-printed");
  for (const secret of [SECRET_ID, SECRET_CWD, "4242", "ttys009", "thread-2"]) assert.ok(!state.preview.includes(secret), secret);
  for (const secret of [SECRET_CWD, "4242", "ttys009"]) assert.ok(!JSON.stringify(state).includes(secret), secret);
  assert.equal(calls.length, 0, "looking never starts Claude");
});

test("AI off: presets are answered on this Mac, typed questions ask for AI to be turned on; nothing is started", async () => {
  const { assistant, calls } = await setup();
  const local = await assistant.ask({ preset: "wrapUp" });
  assert.deepEqual(local, {
    ok: true, source: "local", sent: false,
    answer: "Wrap up \"Refactor parser\": its context is 84% full. Copy /compact to shrink it, or a hand-off prompt to continue in a fresh session.",
    sessions: [{ id: SECRET_ID, title: "Refactor parser", tool: "claude", actions: ["compact", "handoff"] }], // no focus: canFocus is false
  });
  assert.equal((await assistant.ask({ preset: "spend" })).sessions[1].id, "thread-2");
  assert.deepEqual(await assistant.ask({ question: "what is going on?" }), { ok: false, source: "local", answer: null, sessions: [], sent: false, code: "aiOff" });
  assert.deepEqual(await assistant.ask({ question: "  " }), { ok: false, source: "local", answer: null, sessions: [], sent: false, code: "empty" });
  assert.deepEqual(await assistant.ask({ preset: "nope" }), { ok: false, source: "local", answer: null, sessions: [], sent: false, code: "empty" });
  assert.deepEqual(await assistant.ask(), { ok: false, source: "local", answer: null, sessions: [], sent: false, code: "empty" });
  assert.equal(calls.length, 0);
});

test("AI on: the question and the previewed snapshot are what is sent, and refs come back as sessions", async () => {
  const { assistant, calls, read } = await setup({ settings: createSettings() });
  assert.deepEqual(await assistant.set({ aiEnabled: true, junk: 1 }), { aiEnabled: true, shareNames: true });
  const { preview } = await assistant.state();
  const result = await assistant.ask({ question: "which one is expensive?" });
  assert.deepEqual(result, {
    ok: true, source: "ai", sent: true, costUSD: 0.0002, answer: "Wrap up the parser session: its context is 84% full.",
    sessions: [{ id: SECRET_ID, title: "Refactor parser", tool: "claude", actions: ["compact", "handoff"] }],
  });
  assert.equal(calls.length, 1);
  const seen = read();
  assert.equal(seen.prompt, `Question: which one is expensive?\n\nSnapshot (JSON):\n${JSON.stringify(JSON.parse(preview))}\n`);
  for (const secret of [SECRET_ID, SECRET_CWD, "4242", "ttys009", "thread-2"]) assert.ok(!JSON.stringify(seen).includes(secret), secret);
  await assistant.ask({ preset: "spend" });
  assert.ok(read().prompt.startsWith("Question: Where did today's spend go?\n"), "a preset sends its question");
  assert.equal(calls.length, 2);
  // "How long" is arithmetic on times this Mac has: answered here even with AI on, nothing is sent.
  const howLong = await assistant.ask({ preset: "howLong" });
  assert.deepEqual([howLong.source, howLong.sent, howLong.answer], ["local", false, "\"Refactor parser\": open for 3h 0m, working for 4m."]);
  assert.equal(calls.length, 2);
});

test("names off: titles and project names are not sent, but answers still show the real title in the window", async () => {
  const { assistant, read } = await setup({ settings: createSettings() });
  await assistant.set({ aiEnabled: true, shareNames: false });
  const state = await assistant.state();
  assert.deepEqual(JSON.parse(state.preview).sessions.map((s) => [s.title, s.project]), [["Session 1", null], ["Session 2", null]]);
  const result = await assistant.ask({ question: "anything?" });
  assert.equal(result.sessions[0].title, "Refactor parser");
  const seen = JSON.stringify(read());
  for (const name of ["Refactor parser", "Update docs", "parser", "site"]) assert.ok(!seen.includes(name), name);
});

test("names off: answers made on this Mac use the real titles, while the preview and the prompt still do not", async () => {
  const three = () => [
    ...list().map((session) => ({ ...session, live: "idle", canFocus: false, costTodayUSD: session.costTodayUSD })),
    { id: "thread-3", tool: "codex", title: null, project: "gadgets", live: "working", startedAt: NOW - 30 * MIN, lastActivityAt: NOW - MIN, costUSD: 0.1, costTodayUSD: 0.1, contextPct: 12, canFocus: false },
  ];
  const off = await setup({ getSessions: async () => ({ status: "ok", list: three() }) });
  await off.assistant.set({ shareNames: false });
  const howLong = await off.assistant.ask({ preset: "howLong" });
  assert.equal(howLong.sent, false);
  assert.deepEqual(howLong.answer.split("\n"), [
    "\"Refactor parser\": open for 3h 0m, idle for 4m.",
    "\"Update docs\": open for 10h 0m, idle.",
    "the session in gadgets: open for 30m, working.",
  ]);
  for (const preset of ["wrapUp", "spend"]) {
    const result = await off.assistant.ask({ preset });
    assert.ok(result.answer.includes("\"Refactor parser\""), preset);
    assert.ok(!/Session \d/.test(result.answer), preset);
  }
  const { preview } = await off.assistant.state();
  for (const name of ["Refactor parser", "Update docs", "parser", "site", "gadgets"]) assert.ok(!preview.includes(name), name);
  assert.equal(off.calls.length, 0);

  // AI on: the model is given "Session N" only; its answer gets the real names back on this Mac.
  const on = await setup({ mode: "numbered", getSessions: async () => ({ status: "ok", list: three() }) });
  await on.assistant.set({ aiEnabled: true, shareNames: false });
  const ai = await on.assistant.ask({ question: "which one?" });
  assert.equal(ai.answer, "\"Refactor parser\" is the fullest; \"Update docs\" and the session in gadgets are fine. Session 9 is not known.");
  assert.deepEqual([ai.source, ai.sent], ["ai", true]);
  const sent = JSON.stringify(on.read());
  for (const name of ["Refactor parser", "Update docs", "parser", "site", "gadgets"]) assert.ok(!sent.includes(name), name);
  // A preset the AI could not answer falls back to this Mac, with real titles.
  const failed = await setup({ mode: "crash", getSessions: async () => ({ status: "ok", list: three() }) });
  await failed.assistant.set({ aiEnabled: true, shareNames: false });
  const fallback = await failed.assistant.ask({ preset: "wrapUp" });
  assert.deepEqual([fallback.source, fallback.code], ["local", "failed"]);
  assert.ok(fallback.answer.includes("\"Refactor parser\""));
});

test("AI failures: a typed question reports the code; a preset falls back to the local answer", async () => {
  const on = () => { const settings = createSettings(); settings.set({ aiEnabled: true }); return settings; };
  const signedOut = await setup({ mode: "signedOut", settings: on() });
  assert.deepEqual(await signedOut.assistant.ask({ question: "hello?" }), { ok: false, source: "ai", answer: null, sessions: [], sent: true, code: "notSignedIn" });
  const fallback = await signedOut.assistant.ask({ preset: "wrapUp" });
  assert.equal(fallback.ok, true);
  assert.equal(fallback.source, "local");
  assert.equal(fallback.code, "notSignedIn");
  assert.equal(fallback.sent, true);
  assert.match(fallback.answer, /^Wrap up "Refactor parser"/);

  const dir = await tempDir("tg-assistant-");
  const missing = createAssistant({ getSessions: () => list(), getStatus: status, settings: on(), deps: { now: () => NOW, env: { TOKEN_GUARDIAN_CLAUDE_COMMAND: path.join(dir, "no-claude") }, home: dir, exists: () => false } });
  assert.deepEqual(await missing.ask({ question: "hello?" }), { ok: false, source: "ai", answer: null, sessions: [], sent: false, code: "notInstalled" });

  const broken = createAssistant({ getSessions: () => { throw new Error(SECRET_CWD); }, getStatus: () => Promise.reject(new Error("x")), deps: { now: () => NOW } });
  assert.deepEqual((await broken.state()).insights, [], "a failing source gives an empty state, not an error");
  assert.equal((await broken.ask({ preset: "howLong" })).answer, "No sessions are running.");
});

test("one request at a time", async () => {
  const settings = createSettings();
  settings.set({ aiEnabled: true });
  const { assistant, calls } = await setup({ settings });
  const [first, second] = await Promise.all([assistant.ask({ question: "one?" }), assistant.ask({ question: "two?" })]);
  assert.equal(first.ok, true);
  assert.deepEqual(second, { ok: false, source: "local", answer: null, sessions: [], sent: false, code: "busy" });
  assert.equal(calls.length, 1);
  assert.equal((await assistant.ask({ question: "three?" })).ok, true, "free again afterwards");
});

test("demo mode never starts Claude, even with AI on, and answers from the canned demo text", async () => {
  const settings = createSettings();
  settings.set({ aiEnabled: true });
  const { assistant, calls } = await setup({ demo: true, settings, getSessions: () => demoSessions(() => NOW) });
  const result = await assistant.ask({ preset: "wrapUp" });
  assert.equal(result.source, "demo");
  assert.equal(result.sent, false);
  assert.equal(result.answer, demoAssistant({ preset: "wrapUp" }).answer);
  assert.deepEqual(result.sessions.map((s) => [s.id, s.title, s.actions]), [
    ["demo-0001-refactor", "Demo: refactor parser", ["compact", "handoff", "focus"]],
    ["demo-0002-tests", "Demo: write tests", ["handoff", "compact"]],
  ]);
  assert.equal((await assistant.ask({ question: "anything" })).source, "demo");
  assert.equal(calls.length, 0);
});

test("demo data: sessions carry statusSince and today's cost, and the canned answers match what the rules say", async () => {
  const sessions = demoSessions(() => NOW);
  assert.deepEqual(sessions.list.map((s) => s.statusSince), [NOW - 4 * MIN, NOW - 12 * MIN, null, null]);
  assert.ok(sessions.list.every((s) => Number.isFinite(s.costTodayUSD)));
  assert.ok("statusSince" in publicSessions(sessions).list[0]);
  const assistant = createAssistant({ getSessions: () => sessions, getStatus: () => demoStatus(() => NOW), deps: { now: () => NOW } });
  assert.deepEqual((await assistant.state()).insights.map((insight) => insight.id), ["contextFull:demo-0001-refactor", "coldAndFull:demo-0002-tests"]);
  for (const preset of ["wrapUp", "howLong", "spend"]) {
    const local = await assistant.ask({ preset });
    const canned = demoAssistant({ preset });
    assert.ok(canned.sessions.every((item) => sessions.list.some((s) => s.id === item.id)), preset);
    if (preset !== "wrapUp") assert.equal(canned.answer, local.answer, `${preset}: the demo text is what the local answer would say`);
  }
});

test("demo data: today's totals are the sums of the demo sessions, and two sessions are live", () => {
  const sessions = demoSessions(() => NOW).list;
  const status = demoStatus(() => NOW);
  const today = sessions.filter((s) => s.costTodayUSD > 0);
  assert.equal(status.usage.tokens, today.reduce((sum, s) => sum + s.tokens, 0));
  assert.ok(Math.abs(status.usage.costUSD - today.reduce((sum, s) => sum + s.costTodayUSD, 0)) < 1e-9);
  assert.equal(sessions.filter((s) => s.live).length, 2);
});
