"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { tempDir } = require("./helpers");
const { createLocalCollector } = require("../src/usage/today");
const { buildSessions, publicSessions, PUBLIC_FIELDS } = require("../src/usage/sessions");
const { claudeContextWindow, CONTEXT_AS_OF } = require("../src/usage/models");

// Local-time anchors so "today" means the same thing in every timezone.
const NOW = new Date(2026, 10, 19, 15, 0).getTime();
const MIN = 60_000;
const ago = (minutes) => new Date(NOW - minutes * MIN).toISOString();
const YESTERDAY = new Date(2026, 10, 18, 22, 0).toISOString();

// Fake private data: none of it may reach logs, errors or the window except where stated.
const SECRET_TITLE = "Fix the invoice export for carol@example.com";
const SECRET_CWD = "/Users/someone/clients/acme invoices";
const SECRET_TEXT = "the password is hunter2, email dave@example.com";

const lines = (...items) => `${items.join("\n")}\n`;

function assistant({ id, session = "sess-main-1", ts = ago(5), model = "claude-opus-5-5", input = 10, output = 5, cacheRead = 0, write5m = 0, write1h = 0, sidechain = false, cwd = SECRET_CWD, requestedModel }) {
  return JSON.stringify({
    type: "assistant", timestamp: ts, sessionId: session, cwd, gitBranch: "main", isSidechain: sidechain, requestId: `req_${id}`,
    ...(requestedModel ? { requestedModel } : {}),
    message: {
      id, model, role: "assistant", content: [{ type: "text", text: SECRET_TEXT }],
      usage: {
        input_tokens: input, output_tokens: output, cache_read_input_tokens: cacheRead,
        cache_creation_input_tokens: write5m + write1h,
        cache_creation: { ephemeral_5m_input_tokens: write5m, ephemeral_1h_input_tokens: write1h },
      },
    },
  });
}
const title = (type, field, text, session = "sess-main-1") => JSON.stringify({ type, [field]: text, sessionId: session });
const compact = (uuid, session = "sess-main-1") => JSON.stringify({ type: "system", subtype: "compact_boundary", uuid, sessionId: session, timestamp: ago(30), cwd: SECRET_CWD });
const userText = (session = "sess-main-1") => JSON.stringify({ type: "user", sessionId: session, timestamp: ago(6), cwd: SECRET_CWD, message: { role: "user", content: SECRET_TEXT } });

async function claudeHome() {
  const home = await tempDir("tg-sessions-");
  const project = path.join(home, ".claude", "projects", "-Users-someone-clients-acme-invoices");
  await fs.mkdir(project, { recursive: true });
  return { home, project };
}

function collector(home, extra = {}) {
  return createLocalCollector({ home, env: {}, now: () => NOW, readLive: async () => new Map(), ...extra });
}

const byId = (result, id) => result.sessions.list.find((session) => session.id === id);

test("one session across two days: Today counts only today, the session counts both", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(
    assistant({ id: "msg_y", ts: YESTERDAY, input: 100, output: 0 }),
    assistant({ id: "msg_t", ts: ago(20), input: 10, output: 0 }),
  ));
  const result = await collector(home)();
  assert.equal(result.usage.providers.claude.tokens, 10);
  const session = byId(result, "sess-main-1");
  assert.equal(session.tokens, 110);
  assert.equal(session.requests, 2);
  assert.equal(session.startedAt, Date.parse(YESTERDAY));
  assert.equal(session.lastActivityAt, NOW - 20 * MIN);
});

test("subagent files are grouped into their session, and a copied line counts once", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(assistant({ id: "msg_1", output: 100 })));
  const subagents = path.join(project, "sess-main-1", "subagents");
  await fs.mkdir(path.join(subagents, "workflows", "w1"), { recursive: true });
  await fs.writeFile(path.join(subagents, "agent-a1.jsonl"), lines(assistant({ id: "msg_1", output: 100, sidechain: true }), assistant({ id: "msg_a", output: 7, sidechain: true })));
  await fs.writeFile(path.join(subagents, "agent-a2.jsonl"), lines(
    title("agent-name", "agentName", "A subagent's own name"), compact("sub-compaction"), assistant({ id: "msg_b", output: 8, sidechain: true }),
  ));
  await fs.writeFile(path.join(subagents, "workflows", "w1", "agent-a3.jsonl"), lines(assistant({ id: "msg_c", output: 9, sidechain: true })));
  await fs.writeFile(path.join(subagents, "workflows", "w1", "journal.jsonl"), lines(JSON.stringify({ type: "note" })));
  const result = await collector(home)();
  assert.equal(result.sessions.list.length, 1);
  const session = result.sessions.list[0];
  assert.equal(session.subagents, 3);
  assert.equal(session.title, null, "a subagent's name is not the session's title");
  assert.equal(session.compactions, 0, "a subagent's compaction is not the session's");
  assert.equal(session.requests, 4);
  assert.equal(session.tokensByType.output, 100 + 7 + 8 + 9);
  assert.equal(result.usage.providers.claude.requests, 4, "Today and Sessions read the same events");
});

test("a forked session's copy of the original's lines stays with the original", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "sess-orig.jsonl"), lines(
    title("custom-title", "customTitle", "Original name", "sess-orig"),
    assistant({ id: "msg_o1", session: "sess-orig", ts: ago(50) }),
  ));
  await fs.writeFile(path.join(project, "sess-fork.jsonl"), lines(
    title("custom-title", "customTitle", "Stale copy of the name", "sess-orig"),
    assistant({ id: "msg_o1", session: "sess-orig", ts: ago(50) }),
    title("custom-title", "customTitle", "Fork name", "sess-fork"),
    assistant({ id: "msg_f1", session: "sess-fork", ts: ago(3) }),
  ));
  const result = await collector(home)();
  assert.equal(byId(result, "sess-orig").requests, 1);
  assert.equal(byId(result, "sess-fork").requests, 1);
  assert.equal(byId(result, "sess-orig").title, "Original name", "the session's own file wins over a fork's copy");
  assert.equal(byId(result, "sess-fork").title, "Fork name");
});

test("titles: a rename beats the agent name and the AI title; no title falls back to the live name, then null", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "sess-a.jsonl"), lines(
    title("ai-title", "aiTitle", "AI title", "sess-a"), title("agent-name", "agentName", "Agent name", "sess-a"),
    title("custom-title", "customTitle", "Renamed", "sess-a"), assistant({ id: "m1", session: "sess-a" }),
  ));
  await fs.writeFile(path.join(project, "sess-b.jsonl"), lines(title("ai-title", "aiTitle", "Only AI", "sess-b"), assistant({ id: "m2", session: "sess-b" })));
  await fs.writeFile(path.join(project, "sess-c.jsonl"), lines(assistant({ id: "m3", session: "sess-c" })));
  await fs.writeFile(path.join(project, "sess-d.jsonl"), lines(assistant({ id: "m4", session: "sess-d" })));
  const live = new Map([["sess-c", { pid: 42, status: "idle", entrypoint: "cli", name: "Live name", startedAt: NOW - 60 * MIN, cwd: SECRET_CWD, tty: "/dev/ttys004" }]]);
  const result = await collector(home, { readLive: async () => live })();
  assert.equal(byId(result, "sess-a").title, "Renamed");
  assert.equal(byId(result, "sess-b").title, "Only AI");
  assert.equal(byId(result, "sess-c").title, "Live name");
  assert.equal(byId(result, "sess-d").title, null);
  assert.equal(byId(result, "sess-d").project, "acme invoices", "folder name only");
});

test("context comes from the last main-thread request; a later subagent request does not count", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(
    assistant({ id: "m1", ts: ago(9), input: 1000, cacheRead: 200_000, write1h: 40_000 }),
    assistant({ id: "m2", ts: ago(8), input: 5, cacheRead: 600_000, write5m: 0, sidechain: true }),
  ));
  const session = byId(await collector(home)(), "sess-main-1");
  assert.equal(session.contextTokens, 241_000);
  assert.equal(session.contextWindow, 1_000_000);
  assert.equal(session.contextPct, 24.1);
});

test("an unknown model gives an unknown context window, never a guess", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(assistant({ id: "m1", model: "claude-future-9", input: 50_000 })));
  const session = byId(await collector(home)(), "sess-main-1");
  assert.equal(session.contextTokens, 50_000);
  assert.equal(session.contextWindow, null);
  assert.equal(session.contextPct, null);
  assert.equal(session.costUSD, null);
  assert.equal(claudeContextWindow("claude-opus-5-5[1m]"), 1_000_000);
  assert.equal(claudeContextWindow("claude-haiku-4-5-20251001"), 200_000);
  assert.match(CONTEXT_AS_OF, /^\d{4}-\d{2}-\d{2}$/);
});

test("cache countdown: 1 hour after a 1-hour write, 5 minutes after a 5-minute write, none without writes", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "s-1h.jsonl"), lines(
    assistant({ id: "a1", session: "s-1h", ts: ago(30), write1h: 500 }),
    assistant({ id: "a2", session: "s-1h", ts: ago(19), cacheRead: 500 }),
  ));
  await fs.writeFile(path.join(project, "s-5m.jsonl"), lines(
    assistant({ id: "b1", session: "s-5m", ts: ago(30), write1h: 500 }),
    assistant({ id: "b2", session: "s-5m", ts: ago(2), write5m: 100 }),
  ));
  await fs.writeFile(path.join(project, "s-old.jsonl"), lines(assistant({ id: "c1", session: "s-old", ts: ago(20), write5m: 100 })));
  await fs.writeFile(path.join(project, "s-none.jsonl"), lines(assistant({ id: "d1", session: "s-none", ts: ago(1) })));
  const result = await collector(home)();
  assert.deepEqual(byId(result, "s-1h").cache, { ttlMs: 60 * MIN, expiresAt: NOW + 41 * MIN });
  assert.deepEqual(byId(result, "s-5m").cache, { ttlMs: 5 * MIN, expiresAt: NOW + 3 * MIN });
  assert.ok(byId(result, "s-old").cache.expiresAt < NOW, "expired");
  assert.equal(byId(result, "s-none").cache, null);
});

test("cost per hour uses only the last 10 minutes and only while the session is live", async () => {
  const { home, project } = await claudeHome();
  // Opus 5.5 output: $20 per million tokens.
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(
    assistant({ id: "m1", ts: ago(30), input: 0, output: 1_000_000 }),
    assistant({ id: "m2", ts: ago(4), input: 0, output: 50_000 }),
  ));
  const live = new Map([["sess-main-1", { pid: 7, status: "busy", entrypoint: "cli", name: null, startedAt: NOW - 40 * MIN, cwd: SECRET_CWD, tty: null }]]);
  assert.equal(byId(await collector(home, { readLive: async () => live })(), "sess-main-1").costPerHour, 6);
  assert.equal(byId(await collector(home)(), "sess-main-1").costPerHour, null, "not shown when not live");
});

test("order: live and working, live and idle, then by last activity; live sessions without logs still show", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "s-recent.jsonl"), lines(assistant({ id: "r", session: "s-recent", ts: ago(1) })));
  await fs.writeFile(path.join(project, "s-older.jsonl"), lines(assistant({ id: "o", session: "s-older", ts: ago(90) })));
  await fs.writeFile(path.join(project, "s-idle.jsonl"), lines(assistant({ id: "i", session: "s-idle", ts: ago(120) })));
  await fs.writeFile(path.join(project, "s-busy.jsonl"), lines(assistant({ id: "b", session: "s-busy", ts: ago(200) })));
  const entry = (status) => ({ pid: 9, status, entrypoint: "cli", name: null, startedAt: NOW - 300 * MIN, cwd: SECRET_CWD, tty: null });
  const live = new Map([["s-idle", entry("idle")], ["s-busy", entry("busy")], ["s-new", entry("busy")]]);
  const result = await collector(home, { readLive: async () => live })();
  assert.deepEqual(result.sessions.list.map((s) => [s.id, s.live]), [
    ["s-busy", "busy"], ["s-new", "busy"], ["s-idle", "idle"], ["s-recent", null], ["s-older", null],
  ]);
  assert.equal(byId(result, "s-new").requests, 0);
});

const compactAt = (uuid, ts, postTokens, session = "sess-main-1") => JSON.stringify({
  type: "system", subtype: "compact_boundary", uuid, sessionId: session, timestamp: ts, cwd: SECRET_CWD,
  compactMetadata: { trigger: "manual", preTokens: 800_010, ...(postTokens === undefined ? {} : { postTokens }) },
});

test("context after /compact: the size after compacting, not the size before, until the next request", async () => {
  const { home, project } = await claudeHome();
  const live = new Map([["sess-main-1", { pid: 7, status: "idle", entrypoint: "cli", name: null, startedAt: NOW - 60 * MIN, cwd: SECRET_CWD, tty: null }]]);
  const read = (extra) => collector(home, { readLive: async () => live, ...extra })();
  const big = assistant({ id: "m1", ts: ago(20), input: 10, cacheRead: 800_000 });
  assert.equal(claudeContextWindow("claude-opus-5-5"), 1_000_000);

  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(big, compactAt("c1", ago(5), 60_000)));
  let session = byId(await read(), "sess-main-1");
  assert.equal(session.contextTokens, 60_000);
  assert.equal(session.contextPct, 6);
  assert.equal(session.compactions, 1);

  // No size recorded after compacting: unknown, never the old size.
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(big, compactAt("c1", ago(5))));
  session = byId(await read(), "sess-main-1");
  assert.equal(session.contextTokens, null);
  assert.equal(session.contextPct, null);

  // A request after the compaction is the newest prompt size again.
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(big, compactAt("c1", ago(5), 60_000), assistant({ id: "m2", ts: ago(2), input: 5, cacheRead: 70_000 })));
  session = byId(await read(), "sess-main-1");
  assert.equal(session.contextTokens, 70_005);

  // A compaction before the last request changes nothing.
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(compactAt("c0", ago(30), 50_000), big));
  assert.equal(byId(await read(), "sess-main-1").contextTokens, 800_010);
});

test("context after /compact also updates on an incremental rescan", async () => {
  const { home, project } = await claudeHome();
  const file = path.join(project, "sess-main-1.jsonl");
  await fs.writeFile(file, lines(assistant({ id: "m1", ts: ago(20), input: 10, cacheRead: 800_000 })));
  const collect = collector(home);
  assert.equal(byId(await collect(), "sess-main-1").contextPct, 80);
  await fs.appendFile(file, lines(compactAt("c1", ago(5), 60_000)));
  assert.equal(byId(await collect(), "sess-main-1").contextPct, 6);
});

test("compactions are counted once, even when a fork copies the marker", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(compact("u1"), compact("u2"), assistant({ id: "m1" })));
  await fs.writeFile(path.join(project, "sess-fork.jsonl"), lines(compact("u1"), assistant({ id: "m2", session: "sess-fork" })));
  const result = await collector(home)();
  assert.equal(byId(result, "sess-main-1").compactions, 2);
  assert.equal(byId(result, "sess-fork").compactions, 0);
});

test("Bedrock and Vertex requests stay out of sessions, like Today", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(
    assistant({ id: "msg_plan", output: 1 }),
    assistant({ id: "msg_bdrk_x", output: 2 }),
    assistant({ id: "msg_y", output: 4, requestedModel: "us.anthropic.claude-opus-5-5" }),
  ));
  assert.equal(byId(await collector(home)(), "sess-main-1").requests, 1);
});

test("sessions older than the 7-day window are not listed", async () => {
  const { home, project } = await claudeHome();
  const old = new Date(2026, 10, 10, 12).toISOString();
  const file = path.join(project, "sess-old.jsonl");
  await fs.writeFile(file, lines(assistant({ id: "m1", session: "sess-old", ts: old })));
  await fs.utimes(file, new Date(old), new Date(old));
  const result = await collector(home)();
  assert.deepEqual(result.sessions.list, []);
  assert.equal(result.sessions.since, new Date(2026, 10, 13).toISOString());
});

// ---- Codex ----

let ordinal = 0;
const cline = (timestamp, type, payload) => JSON.stringify({ timestamp, ordinal: ordinal++, type, payload });
const usage = (input, cached, output) => ({ input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0, output_tokens: output, reasoning_output_tokens: 0, total_tokens: input + output });
const cmeta = (thread, { parent = null, ts = ago(60) } = {}) => cline(ts, "session_meta", {
  id: thread, timestamp: ts, cwd: SECRET_CWD, originator: "Codex Desktop", base_instructions: SECRET_TEXT,
  source: parent ? { subagent: { thread_spawn: { parent_thread_id: parent, depth: 1 } } } : "vscode",
});
const cturn = (turnId, ts = ago(59)) => cline(ts, "turn_context", { turn_id: turnId, model: "gpt-6.1-sol" });
const ctier = (ts = ago(59)) => cline(ts, "event_msg", { type: "thread_settings_applied", thread_settings: { service_tier: "default" } });
const crecord = (thread, turnId, responseId, u, ts = ago(10)) => cline(ts, "token_usage_record", { thread_id: thread, turn_id: turnId, response_id: responseId, usage: u });
const ccount = (last, window, ts = ago(10)) => cline(ts, "event_msg", { type: "token_count", info: { total_token_usage: last, last_token_usage: last, model_context_window: window } });
const ccompacted = (ts = ago(30)) => cline(ts, "compacted", { message: SECRET_TEXT });

async function codexHome() {
  const home = await tempDir("tg-codex-sessions-");
  const day = path.join(home, ".codex", "sessions", "2026", "11", "19");
  await fs.mkdir(day, { recursive: true });
  return { home, day };
}

test("Codex: subagent rollouts join their parent, the context window comes from the log, and names from the index", async () => {
  const { home, day } = await codexHome();
  await fs.writeFile(path.join(day, "rollout-parent.jsonl"), lines(
    cmeta("thread-parent"), ctier(), cturn("t1"), ccompacted(),
    crecord("thread-parent", "t1", "r1", usage(1000, 800, 100)), ccount(usage(129_200, 0, 0), 258_400),
  ));
  await fs.writeFile(path.join(day, "rollout-child.jsonl"), lines(
    cmeta("thread-child", { parent: "thread-parent" }), cmeta("thread-parent"), ccompacted(ago(29)), ctier(), cturn("t2"),
    crecord("thread-child", "t2", "r2", usage(500, 0, 50)), ccount(usage(400_000, 0, 0), 475_000),
  ));
  await fs.writeFile(path.join(home, ".codex", "session_index.jsonl"), lines(
    JSON.stringify({ id: "thread-parent", thread_name: "Old name", updated_at: ago(50) }),
    JSON.stringify({ id: "thread-parent", thread_name: SECRET_TITLE, updated_at: ago(40) }),
  ));
  const result = await collector(home)();
  assert.equal(result.sessions.list.length, 1);
  const session = result.sessions.list[0];
  assert.equal(session.id, "thread-parent");
  assert.equal(session.tool, "codex");
  assert.equal(session.title, SECRET_TITLE);
  assert.equal(session.subagents, 1);
  assert.equal(session.requests, 2);
  assert.equal(session.tokens, 1650);
  assert.equal(session.contextWindow, 258_400);
  assert.equal(session.contextPct, 50);
  assert.equal(session.compactions, 1, "the child's inherited history is not a compaction");
  assert.equal(session.cache, null);
  assert.equal(session.entrypoint, "Codex Desktop");
  assert.equal(session.canFocus, false);
});

test("Codex: live means the rollout changed in the last 2 minutes (working) or 30 minutes (recent)", async () => {
  const { home, day } = await codexHome();
  const write = async (name, thread, mtimeMinutesAgo) => {
    const file = path.join(day, name);
    await fs.writeFile(file, lines(cmeta(thread), ctier(), cturn(`t-${thread}`), crecord(thread, `t-${thread}`, `r-${thread}`, usage(10, 0, 1), ago(mtimeMinutesAgo))));
    const at = new Date(NOW - mtimeMinutesAgo * MIN);
    await fs.utimes(file, at, at);
  };
  await write("rollout-a.jsonl", "thread-a", 1);
  await write("rollout-b.jsonl", "thread-b", 20);
  await write("rollout-c.jsonl", "thread-c", 45);
  const result = await collector(home)();
  assert.deepEqual(result.sessions.list.map((s) => [s.id, s.live]), [["thread-a", "working"], ["thread-b", "recent"], ["thread-c", null]]);
  assert.deepEqual(result.sessions.list.map((s) => s.statusSince), [null, null, null], "Codex does not record when a thread went idle");
  assert.equal(byId(result, "thread-c").costPerHour, null);
});

// ---- Privacy ----

test("privacy: titles, folders and ids never reach Today, the window gets no folder path, and nothing is logged", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(
    title("custom-title", "customTitle", SECRET_TITLE), userText(), assistant({ id: "msg_private" }),
  ));
  const logged = [];
  const originals = {};
  for (const method of ["log", "info", "warn", "error", "debug"]) {
    originals[method] = console[method];
    console[method] = (...args) => logged.push(args.join(" "));
  }
  let result;
  try {
    const live = new Map([["sess-main-1", { pid: 3, status: "busy", entrypoint: "cli", name: null, startedAt: NOW - 9 * MIN, cwd: SECRET_CWD, tty: "/dev/ttys009" }]]);
    result = await collector(home, { readLive: async () => live })();
  } finally {
    Object.assign(console, originals);
  }
  assert.deepEqual(logged, []);

  const today = JSON.stringify(result.usage);
  for (const secret of [SECRET_TITLE, "acme invoices", SECRET_CWD, "sess-main-1", "carol@example.com", "dave@example.com", "hunter2"]) {
    assert.ok(!today.includes(secret), `Today leaked ${secret}`);
  }

  const forWindow = JSON.stringify(publicSessions(result.sessions));
  assert.ok(forWindow.includes(SECRET_TITLE), "the title is shown on this Mac");
  assert.ok(forWindow.includes("acme invoices"), "the folder name is shown");
  for (const secret of [SECRET_CWD, "/Users/someone", "ttys009", "dave@example.com", "hunter2", "msg_private", "req_msg_private"]) {
    assert.ok(!forWindow.includes(secret), `window payload leaked ${secret}`);
  }
  for (const session of publicSessions(result.sessions).list) assert.deepEqual(Object.keys(session).sort(), [...PUBLIC_FIELDS].sort());
});

test("buildSessions says when there are no logs or they could not be read", () => {
  const base = { now: NOW, windowStart: NOW - 7 * 86_400_000 };
  assert.equal(buildSessions({ ...base, claude: { status: "noLogs" }, codex: { status: "noLogs" } }).status, "noLogs");
  assert.equal(buildSessions({ ...base, claude: { status: "unavailable" }, codex: { status: "noLogs" } }).status, "unavailable");
  assert.deepEqual(publicSessions(null), { status: "loading", list: [] });
});

test("live Claude sessions with unreadable logs show unknown totals, never zeros, and the tab says why", () => {
  const live = new Map([["sess-live", { pid: 4, status: "busy", entrypoint: "cli", name: null, startedAt: NOW - 60 * MIN, cwd: SECRET_CWD, tty: null }]]);
  const codex = { status: "ok", all: [], threads: new Map(), names: new Map() };
  const result = buildSessions({ now: NOW, windowStart: NOW - 7 * 86_400_000, claude: { status: "unavailable" }, codex, live });
  assert.equal(result.status, "ok");
  assert.deepEqual(result.tools, { claude: "unavailable", codex: "ok" });
  const [session] = result.list;
  assert.equal(session.live, "busy");
  for (const field of ["requests", "tokens", "costUSD", "unpricedTokens", "tokensByType", "compactions", "subagents", "costPerHour", "contextTokens", "contextPct"]) {
    assert.equal(session[field], null, `${field} must be unknown`);
  }
  assert.deepEqual(publicSessions(result).tools, { claude: "unavailable", codex: "ok" });
});

test("sessions-check.js prints numbered rows only: no session id, title or folder, even with --json", async () => {
  const { execFile } = require("node:child_process");
  const { home, project } = await claudeHome();
  const id = "0f6c2a1e-secret-session-id-9999";
  const recent = new Date(Date.now() - 5 * MIN).toISOString();
  await fs.writeFile(path.join(project, `${id}.jsonl`), lines(title("custom-title", "customTitle", SECRET_TITLE, id), assistant({ id: "m1", session: id, ts: recent, output: 7 })));
  const script = path.join(__dirname, "..", "scripts", "sessions-check.js");
  const env = { PATH: process.env.PATH, HOME: home };
  const run = (args) => new Promise((resolve, reject) => {
    execFile(process.execPath, [script, ...args], { env, encoding: "utf8" }, (error, stdout, stderr) => (error ? reject(error) : resolve(stdout + stderr)));
  });
  const json = await run(["--json"]);
  const table = await run([]);
  assert.equal(JSON.parse(json).sessions[0].session, "Session 1");
  assert.equal(JSON.parse(json).sessions[0].tokens, 17);
  for (const output of [json, table]) {
    for (const secret of [id, id.slice(0, 8), SECRET_TITLE, SECRET_CWD, "acme"]) assert.ok(!output.includes(secret), `printed ${secret}`);
  }
});

test("statusSince comes from the live entry; cost today counts only the events since local midnight", async () => {
  const { home, project } = await claudeHome();
  await fs.writeFile(path.join(project, "sess-main-1.jsonl"), lines(
    assistant({ id: "msg_y", ts: YESTERDAY, output: 300_000 }), assistant({ id: "msg_t", ts: ago(20), output: 100_000 }),
  ));
  await fs.writeFile(path.join(project, "sess-old.jsonl"), lines(assistant({ id: "msg_o", session: "sess-old", ts: YESTERDAY, output: 100_000 })));
  const entry = (extra) => ({ pid: 7, status: "busy", entrypoint: "cli", name: null, startedAt: NOW - 60 * MIN, cwd: SECRET_CWD, tty: null, ...extra });
  const read = async (live) => collector(home, { readLive: async () => new Map(live) })();
  const result = await read([["sess-main-1", entry({ statusSince: NOW - 4 * MIN })]]);
  const session = byId(result, "sess-main-1");
  assert.equal(session.statusSince, NOW - 4 * MIN);
  assert.ok(session.costTodayUSD > 0);
  assert.equal(Math.round((session.costUSD / session.costTodayUSD) * 100) / 100, 4, "a quarter of the output was today");
  assert.equal(session.costTodayUSD, result.usage.providers.claude.costUSD, "the same number as Today");
  assert.equal(byId(result, "sess-old").costTodayUSD, 0);
  assert.equal(byId(result, "sess-old").statusSince, null, "not live");
  assert.equal(publicSessions(result.sessions).list[0].statusSince, NOW - 4 * MIN, "the window may see it");
  // Unknown stays unknown: no time recorded, or a status this app does not know.
  assert.equal(byId(await read([["sess-main-1", entry()]]), "sess-main-1").statusSince, null);
  assert.equal(byId(await read([["sess-main-1", entry({ statusSince: null })]]), "sess-main-1").statusSince, null);
  assert.equal(byId(await read([["sess-main-1", entry({ status: null, statusSince: NOW - MIN })]]), "sess-main-1").statusSince, null);
  // Logs unreadable: today's cost is unknown, never zero.
  const unread = buildSessions({ now: NOW, windowStart: NOW - 7 * 86_400_000, claude: { status: "unavailable" }, codex: { status: "noLogs" }, live: new Map([["sess-live", entry({ statusSince: NOW - MIN })]]) });
  assert.equal(unread.list[0].costTodayUSD, null);
  assert.equal(unread.list[0].statusSince, NOW - MIN);
});
