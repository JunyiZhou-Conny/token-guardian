"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn: nodeSpawn } = require("node:child_process");
const { FIXTURES, tempDir } = require("./helpers");
const { askClaude, parseReply, findClaude, claudeArgs, cleanQuestion, childEnv, SYSTEM } = require("../src/assistant/ask");
const { buildSnapshot } = require("../src/assistant/snapshot");

const FAKE_CLAUDE = path.join(FIXTURES, "fake-claude.cjs");
const NOW = new Date(2026, 10, 19, 15, 0).getTime();
const MIN = 60_000;

// Fake private data: none of it may reach the command's arguments or its input.
const SECRET_ID = "0f6c2a1e-1111-4222-8333-944455556666";
const SECRET_CWD = "/Users/someone/clients/acme-invoices";
const FORBIDDEN = [SECRET_ID, SECRET_CWD, "/Users/someone", "ttys009", "4242", "claude-vscode", "carol@example.com"];

const sessions = [{
  id: SECRET_ID, tool: "claude", title: "Refactor parser for carol@example.com", project: "parser", entrypoint: "claude-vscode", live: "busy",
  statusSince: NOW - 4 * MIN, model: "claude-opus-5-5", startedAt: NOW - 180 * MIN, lastActivityAt: NOW - MIN, requests: 148, tokens: 2_410_000,
  costUSD: 3.12, costTodayUSD: 3.12, contextPct: 84, costPerHour: 3.1, cache: { ttlMs: 3600_000, expiresAt: NOW + 41 * MIN }, compactions: 1, subagents: 3,
  canFocus: true, private: { cwd: SECRET_CWD, pid: 4242, tty: "/dev/ttys009" },
}];
const { snapshot } = buildSnapshot({ sessions, status: null, now: NOW });

// Runs the fake command with node in place of the real `claude`, and records what was asked for.
async function fake(mode, extraEnv = {}) {
  const dir = await tempDir("tg-ask-");
  const record = path.join(dir, "record.json");
  const calls = [];
  const deps = {
    env: { PATH: process.env.PATH, TOKEN_GUARDIAN_CLAUDE_COMMAND: "/fake/bin/claude", FAKE_CLAUDE_MODE: mode, FAKE_CLAUDE_RECORD: record, ...extraEnv },
    home: dir,
    exists: () => false,
    spawn: (command, args, options) => {
      calls.push({ command, args, options });
      return nodeSpawn(process.execPath, [FAKE_CLAUDE, ...args], options);
    },
  };
  return { deps, calls, read: () => JSON.parse(fs.readFileSync(record, "utf8")) };
}

test("runs claude headless with no tools, no MCP, no settings and no saved session; the prompt goes to stdin", async () => {
  const run = await fake("ok", { CLAUDE_CODE_USE_BEDROCK: "1", ANTHROPIC_MODEL: "x", ANTHROPIC_SMALL_FAST_MODEL: "y", CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli" });
  const result = await askClaude({ question: "Which session should I wrap up?", snapshot, deps: run.deps });
  assert.deepEqual(result, {
    ok: true, answer: "Wrap up the parser session: its context is 84% full.",
    sessions: [{ ref: "S1", actions: ["compact", "handoff"] }], // unknown ref S9, unknown action and the repeated ref are dropped
    costUSD: 0.0002,
  });
  assert.equal(run.calls.length, 1);
  assert.equal(run.calls[0].command, "/fake/bin/claude");
  assert.deepEqual(run.calls[0].args, ["-p", "--model", "haiku", "--no-session-persistence", "--tools", "", "--strict-mcp-config", "--setting-sources", "",
    "--system-prompt", SYSTEM, "--output-format", "json"]);
  assert.ok(!run.calls[0].options.shell, "never through a shell");
  const seen = run.read();
  assert.deepEqual(seen.args, claudeArgs());
  assert.equal(seen.prompt, `Question: Which session should I wrap up?\n\nSnapshot (JSON):\n${JSON.stringify(snapshot)}\n`);
  for (const name of ["CLAUDE_CODE_USE_BEDROCK", "ANTHROPIC_MODEL", "ANTHROPIC_SMALL_FAST_MODEL", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"]) {
    assert.ok(!seen.envNames.includes(name), `${name} is not passed on`);
  }
  assert.ok(seen.envNames.includes("PATH"));
});

test("ids, folders, pids, ttys and emails never reach the arguments or the prompt", async () => {
  const run = await fake("ok");
  await askClaude({ question: "How long has each one been running?", snapshot, deps: run.deps });
  const seen = run.read();
  const everything = JSON.stringify([seen.args, seen.prompt, run.calls[0].args]);
  for (const secret of FORBIDDEN) assert.ok(!everything.includes(secret), secret);
  assert.ok(seen.prompt.includes("Refactor parser for [email]"), "the title is what the snapshot holds");
  assert.equal(path.basename(seen.cwd), "token-guardian-assistant", "runs in its own temp folder, not a project folder");
  assert.ok(fs.realpathSync(seen.cwd).startsWith(fs.realpathSync(os.tmpdir())));
});

test("the question is user text: control characters go and it is cut at 500 characters", async () => {
  const run = await fake("ok");
  await askClaude({ question: `  why\n\tso ${"x".repeat(600)}`, snapshot, deps: run.deps });
  const line = run.read().prompt.split("\n")[0];
  assert.equal(line, `Question: why so ${"x".repeat(493)}`);
  assert.equal(cleanQuestion(null), "");
  assert.deepEqual(await askClaude({ question: "   ", snapshot, deps: run.deps }), { ok: false, code: "failed" });
  assert.equal(run.calls.length, 1, "an empty question starts nothing");
});

test("replies are parsed leniently", async () => {
  const fenced = await askClaude({ question: "q", snapshot, deps: (await fake("fenced")).deps });
  assert.deepEqual(fenced.sessions, [{ ref: "S1", actions: ["compact", "handoff"] }]);
  const plain = await askClaude({ question: "q", snapshot, deps: (await fake("plain")).deps });
  assert.deepEqual(plain, { ok: true, answer: "I don't know which session that is.", sessions: [], costUSD: 0.0002 });

  const refs = ["S1", "S2", "S3", "S4"];
  assert.deepEqual(parseReply('Here you go: {"answer":" Hi ","sessions":[{"ref":"S2","actions":["focus","focus","resume"]}]} thanks', refs), { answer: "Hi", sessions: [{ ref: "S2", actions: ["focus", "resume"] }] });
  assert.deepEqual(parseReply('{"answer":"a","sessions":[{"ref":"S1"},{"ref":"S2","actions":"focus"},{"ref":"S3","actions":[]},{"ref":"S4","actions":["focus"]}]}', refs).sessions,
    [{ ref: "S1", actions: [] }, { ref: "S2", actions: [] }, { ref: "S3", actions: [] }], "at most 3 sessions");
  assert.deepEqual(parseReply('{"answer":"a","sessions":"S1"}', refs), { answer: "a", sessions: [] });
  assert.deepEqual(parseReply('{"answer":42}', refs), { answer: '{"answer":42}', sessions: [] });
  assert.deepEqual(parseReply("[1,2]", refs), { answer: "[1,2]", sessions: [] });
  assert.deepEqual(parseReply('{"answer":"a","sessions":[{"ref":"S1","actions":["focus"]}]}', []), { answer: "a", sessions: [] }, "refs that do not exist are dropped");
  assert.equal(parseReply("x".repeat(5000), refs).answer.length, 1500);
});

test("failures map to codes and never carry the command's error text", async () => {
  const ask = async (mode) => askClaude({ question: "q", snapshot, deps: (await fake(mode)).deps });
  assert.deepEqual(await ask("signedOut"), { ok: false, code: "notSignedIn" });
  assert.deepEqual(await ask("modelError"), { ok: false, code: "failed" });
  assert.deepEqual(await ask("garbage"), { ok: false, code: "failed" });
  assert.deepEqual(await ask("crash"), { ok: false, code: "failed" });
  assert.deepEqual(await askClaude({ question: "q", snapshot: null }), { ok: false, code: "failed" });
});

test("a command that hangs is killed at the timeout", async () => {
  const run = await fake("hang");
  let child;
  const spawn = (...args) => (child = run.deps.spawn(...args));
  const started = Date.now();
  assert.deepEqual(await askClaude({ question: "q", snapshot, deps: { ...run.deps, spawn, timeoutMs: 300 } }), { ok: false, code: "timeout" });
  assert.ok(Date.now() - started < 5000);
  await new Promise((resolve) => (child.exitCode !== null || child.signalCode ? resolve() : child.once("exit", resolve)));
  assert.equal(child.signalCode, "SIGKILL");
});

test("a timeout also stops what a wrapper command started", async () => {
  const run = await fake("tree");
  const pidFile = `${run.deps.env.FAKE_CLAUDE_RECORD}.pid`;
  assert.deepEqual(await askClaude({ question: "q", snapshot, deps: { ...run.deps, timeoutMs: 1500 } }), { ok: false, code: "timeout" });
  const pid = Number(fs.readFileSync(pidFile, "utf8"));
  assert.ok(pid > 1);
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let i = 0; i < 40 && alive(); i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  const survived = alive();
  if (survived) process.kill(pid, "SIGKILL"); // do not leave it behind when the assertion fails
  assert.equal(survived, false, "the process the wrapper started is gone too");
  assert.equal(run.calls[0].options.detached, true, "the command leads its own process group");
});

test("a reply that arrives in pieces keeps its multi-byte characters", async () => {
  const result = await askClaude({ question: "哪个会话该收尾？", snapshot, deps: (await fake("split")).deps });
  assert.deepEqual(result, { ok: true, answer: "上下文已用 84%。", sessions: [], costUSD: 0.0002 });
});

test("nothing that picks another backend, account or model reaches the command", async () => {
  const other = {
    CLAUDE_CODE_USE_BEDROCK: "1", CLAUDE_CODE_USE_VERTEX: "1", CLAUDE_CODE_USE_FOUNDRY: "1", ANTHROPIC_BASE_URL: "https://gateway.example", ANTHROPIC_BEDROCK_BASE_URL: "x",
    ANTHROPIC_VERTEX_BASE_URL: "x", ANTHROPIC_FOUNDRY_BASE_URL: "x", ANTHROPIC_API_KEY: "fake-key", ANTHROPIC_AUTH_TOKEN: "fake-token", ANTHROPIC_CUSTOM_HEADERS: "x: y",
    ANTHROPIC_MODEL: "x", ANTHROPIC_SMALL_FAST_MODEL: "y", ANTHROPIC_DEFAULT_HAIKU_MODEL: "z", ANTHROPIC_DEFAULT_SONNET_MODEL: "z", ANTHROPIC_DEFAULT_OPUS_MODEL: "z",
    CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli",
  };
  const run = await fake("ok", { ...other, CLAUDE_CONFIG_DIR: "/fake/config", HTTPS_PROXY: "http://proxy.example" });
  await askClaude({ question: "q", snapshot, deps: run.deps });
  const seen = run.read();
  for (const name of Object.keys(other)) assert.ok(!seen.envNames.includes(name), `${name} is not passed on`);
  for (const name of ["PATH", "CLAUDE_CONFIG_DIR", "HTTPS_PROXY"]) assert.ok(seen.envNames.includes(name), `${name} stays`);
  assert.deepEqual(childEnv({ ANTHROPIC_ANYTHING_NEW: "1", CLAUDE_CODE_USE_SOMETHING: "1", HOME: "/h" }), { HOME: "/h" });
});

test("a missing command is notInstalled; the lookup order is override, known folders, then PATH", async () => {
  const missing = await askClaude({ question: "q", snapshot, deps: { env: { TOKEN_GUARDIAN_CLAUDE_COMMAND: "/nonexistent/bin/claude" }, home: "/nonexistent", exists: () => false } });
  assert.deepEqual(missing, { ok: false, code: "notInstalled" });
  const throwing = await askClaude({ question: "q", snapshot, deps: { env: {}, home: "/h", exists: () => false, spawn: () => { throw Object.assign(new Error("x"), { code: "ENOENT" }); } } });
  assert.deepEqual(throwing, { ok: false, code: "notInstalled" });

  const has = (...paths) => (file) => paths.includes(file);
  assert.equal(findClaude({ env: { TOKEN_GUARDIAN_CLAUDE_COMMAND: " /custom/claude " }, home: "/h", exists: () => true }), "/custom/claude");
  assert.equal(findClaude({ env: {}, home: "/h", exists: () => true }), "/h/.local/bin/claude");
  assert.equal(findClaude({ env: {}, home: "/h", exists: has("/opt/homebrew/bin/claude", "/usr/local/bin/claude") }), "/opt/homebrew/bin/claude");
  assert.equal(findClaude({ env: {}, home: "/h", exists: has("/usr/local/bin/claude") }), "/usr/local/bin/claude");
  assert.equal(findClaude({ env: {}, home: "/h", exists: () => false }), "claude");
});

test("the system prompt sets the rules the model must follow", () => {
  for (const part of ["Token Guardian's assistant", "Answer only from that JSON", "at most 80 words", "language of the question", "don't know", "JSON only", '"compact" | "handoff" | "focus" | "resume"', "at most 3 sessions",
    // what the fields mean: today's cost against the 7-day totals, lower bounds, ended sessions, readable durations and names
    "costTodayUSD is the spend since local midnight", "totals over the last 7 days", "unpricedTokens", "lower bound", "openForMin is null for ended sessions",
    "hours or days", "never by ref", "an untitled Claude Code session"]) {
    assert.ok(SYSTEM.includes(part), part);
  }
});
