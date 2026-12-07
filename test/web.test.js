"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { fetchClaudeWebLimits, fetchCodexWebLimits, fetchCodexCloudSessions } = require("../src/providers/web");
const { plainUserAgent, cleanCookieValue, createWebSignIn } = require("../src/webSignIn");
const { collectStatus } = require("../src/status");

const NOW = Date.parse("2026-12-03T12:00:00Z");
const now = () => NOW;
const ORG = "11111111-2222-3333-4444-555555555555";
const TOKEN = "fake-access-token-do-not-leak";
const EMAIL = "someone@example.com";

function site(routes) {
  const calls = [];
  const getJson = async (path, headers = {}) => {
    calls.push({ path, headers });
    const hit = routes[path];
    if (hit instanceof Error) throw hit;
    return hit || { status: 404, body: null };
  };
  return { getJson, calls };
}
const noSecrets = (value) => {
  const text = JSON.stringify(value);
  for (const secret of [ORG, TOKEN, EMAIL]) assert.ok(!text.includes(secret), "result must not contain ids, tokens or emails");
};

test("claude.ai: organization, then usage windows; nothing private in the result", async () => {
  const { getJson, calls } = site({
    "/api/organizations": { status: 200, body: [{ uuid: "other", capabilities: ["api"] }, { uuid: "free", capabilities: ["chat"] }, { uuid: ORG, name: EMAIL, capabilities: ["chat", "claude_max"] }] },
    [`/api/organizations/${ORG}/usage`]: { status: 200, body: { five_hour: { utilization: 42, resets_at: "2026-12-03T15:00:00Z" }, seven_day: { utilization: 10, resets_at: null } } },
  });
  const result = await fetchClaudeWebLimits({ getJson, now });
  assert.equal(result.status, "ok");
  assert.equal(result.source, "claude-web");
  assert.equal(result.plan, "Max");
  assert.deepEqual(result.windows.map((w) => [w.label, w.usedPercent]), [["5-hour", 42], ["Weekly", 10]]);
  assert.equal(calls.length, 2);
  noSecrets(result);
});

test("claude.ai: a team or enterprise organization is named from its type", async () => {
  const { getJson } = site({
    "/api/organizations": { status: 200, body: [{ uuid: ORG, capabilities: ["raven", "chat"], raven_type: "enterprise" }] },
    [`/api/organizations/${ORG}/usage`]: { status: 200, body: { five_hour: { utilization: 5, resets_at: null } } },
  });
  assert.equal((await fetchClaudeWebLimits({ getJson, now })).plan, "Enterprise");
});

test("claude.ai: failures become labeled statuses, never numbers", async () => {
  const run = (routes) => fetchClaudeWebLimits({ getJson: site(routes).getJson, now });
  assert.equal((await run({ "/api/organizations": { status: 401, body: null } })).status, "expired");
  assert.equal((await run({ "/api/organizations": { status: 403, body: null } })).status, "unavailable");
  assert.equal((await run({ "/api/organizations": { status: 429, body: null } })).status, "throttled");
  assert.equal((await run({ "/api/organizations": { status: 200, body: [] } })).detail, "no account found");
  assert.equal((await run({ "/api/organizations": { status: 200, body: [{ uuid: "../../x", capabilities: ["chat"] }] } })).detail, "no account found");
  const empty = await run({ "/api/organizations": { status: 200, body: [{ uuid: ORG, capabilities: ["chat"] }] }, [`/api/organizations/${ORG}/usage`]: { status: 200, body: {} } });
  assert.deepEqual([empty.status, empty.plan, empty.windows], ["unavailable", null, []]);
  const offline = await run({ "/api/organizations": Object.assign(new Error("x"), { name: "TimeoutError" }) });
  assert.deepEqual([offline.status, offline.detail], ["unavailable", "timeout"]);
});

test("chatgpt.com: session document, then usage with the short-lived token", async () => {
  const { getJson, calls } = site({
    "/api/auth/session": { status: 200, body: { accessToken: TOKEN, user: { email: EMAIL } } },
    "/backend-api/wham/usage": { status: 200, body: { plan_type: "plus", rate_limit: { primary_window: { used_percent: 30, limit_window_seconds: 18000, reset_after_seconds: 600 } } } },
  });
  const result = await fetchCodexWebLimits({ getJson, now });
  assert.equal(result.status, "ok");
  assert.equal(result.source, "chatgpt-web");
  assert.deepEqual(result.windows.map((w) => [w.label, w.usedPercent]), [["5-hour", 30]]);
  assert.equal(calls[1].headers.Authorization, `Bearer ${TOKEN}`);
  noSecrets(result);
});

test("chatgpt.com: a signed-out session document means expired", async () => {
  const result = await fetchCodexWebLimits({ getJson: site({ "/api/auth/session": { status: 200, body: {} } }).getJson, now });
  assert.equal(result.status, "expired");
  assert.deepEqual(result.windows, []);
});

// Cloud sessions: made-up chats and tasks. The server ids and the token must not come back out.
const CHATS = "/backend-api/conversations?offset=0&limit=28&order=updated";
const TASKS = "/backend-api/wham/tasks/list?limit=20";
const CHAT_ID = "aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb";
const TASK_ID = "task_e_0123456789abcdef0123456789abcdef";
const DAY = 86_400_000;
const SINCE = NOW - 7 * DAY;
const iso = (ms) => new Date(ms).toISOString();
const cloudSite = (extra = {}) => site({
  "/api/auth/session": { status: 200, body: { accessToken: TOKEN, user: { email: EMAIL } } },
  [CHATS]: { status: 200, body: { total: 4, items: [
    { id: CHAT_ID, title: "  Plan the parser rewrite  ", create_time: iso(NOW - 10 * DAY), update_time: iso(NOW - 3_600_000), is_archived: false, workspace_id: ORG },
    { id: "chat-old", title: "Older than the window", create_time: iso(NOW - 30 * DAY), update_time: iso(NOW - 8 * DAY) },
    { id: "chat-archived", title: "Archived", create_time: iso(NOW - DAY), update_time: iso(NOW - DAY), is_archived: true },
    { id: "chat-untitled", title: null, create_time: iso(NOW - 2 * DAY), update_time: iso(NOW - 2 * DAY) },
    { id: "chat-no-time", title: "No time" },
  ] } },
  [TASKS]: { status: 200, body: { items: [
    { id: TASK_ID, title: "Add retry to the upload worker", created_at: (NOW - 9 * DAY) / 1000, updated_at: (NOW - 9 * DAY) / 1000, archived: false, task_status_display: { latest_turn_status_display: { turn_id: "turn-secret", turn_status: "in_progress" }, environment_label: "acme/api" } },
    { id: "task-done", title: "Finished long ago", created_at: (NOW - 60 * DAY) / 1000, updated_at: (NOW - 60 * DAY) / 1000, task_status_display: { latest_turn_status_display: { turn_status: "completed" } } },
  ] } },
  ...extra,
});

test("chatgpt.com cloud sessions: titles and times from the two lists, ids hashed, nothing private", async () => {
  const { getJson, calls } = cloudSite();
  const result = await fetchCodexCloudSessions({ getJson, since: SINCE, now });
  assert.equal(result.status, "ok");
  assert.deepEqual(result.list.map((row) => [row.kind, row.title, row.live]), [
    ["task", "Add retry to the upload worker", "working"], // running: listed first, even though it started before the window
    ["chat", "Plan the parser rewrite", null],
    ["chat", null, null],
  ]);
  assert.equal(result.list[1].lastActivityAt, NOW - 3_600_000);
  assert.equal(result.list[0].startedAt, NOW - 9 * DAY);
  for (const row of result.list) {
    assert.deepEqual(Object.keys(row).sort(), ["cloud", "id", "kind", "lastActivityAt", "live", "startedAt", "statusSince", "title", "tool"]);
    assert.match(row.id, /^cloud-[0-9a-f]{16}$/);
    assert.equal(row.tool, "codex");
  }
  assert.equal(new Set(result.list.map((row) => row.id)).size, 3);
  assert.equal(result.truncated, false);
  // Only the session document and the two lists are asked for: never a conversation itself.
  assert.deepEqual(calls.map((call) => call.path), ["/api/auth/session", CHATS, TASKS]);
  assert.equal(calls[1].headers.Authorization, `Bearer ${TOKEN}`);
  noSecrets(result);
  const text = JSON.stringify(result);
  for (const secret of [CHAT_ID, TASK_ID, "chat-untitled", "turn-secret", "acme/api"]) assert.ok(!text.includes(secret), "no server ids or labels in the result");
});

test("chatgpt.com cloud sessions: the same id gives the same row key on every read", async () => {
  const first = await fetchCodexCloudSessions({ getJson: cloudSite().getJson, since: SINCE, now });
  const second = await fetchCodexCloudSessions({ getJson: cloudSite().getJson, since: SINCE, now });
  assert.deepEqual(first.list.map((row) => row.id), second.list.map((row) => row.id));
});

test("chatgpt.com cloud sessions: failures are labeled and never throw", async () => {
  const read = (routes) => fetchCodexCloudSessions({ getJson: site(routes).getJson, since: SINCE, now });
  assert.deepEqual(await read({ "/api/auth/session": { status: 200, body: {} } }), { status: "expired", list: [] });
  assert.deepEqual(await read({ "/api/auth/session": { status: 401, body: null } }), { status: "expired", list: [] });
  assert.deepEqual(await read({ "/api/auth/session": new Error("offline") }), { status: "unavailable", list: [] });
  const auth = { "/api/auth/session": { status: 200, body: { accessToken: TOKEN } } };
  assert.deepEqual(await read({ ...auth, [CHATS]: { status: 429, body: null }, [TASKS]: { status: 500, body: null } }), { status: "throttled", list: [] });
  assert.deepEqual(await read({ ...auth, [CHATS]: new Error("offline"), [TASKS]: new Error("offline") }), { status: "unavailable", list: [] });
  // One list failing still shows the other.
  const half = await fetchCodexCloudSessions({ getJson: cloudSite({ [TASKS]: { status: 500, body: null } }).getJson, since: SINCE, now });
  assert.deepEqual([half.status, half.list.map((row) => row.kind)], ["ok", ["chat", "chat"]]);
  // An unexpected body is an empty list, not a crash.
  const odd = await read({ ...auth, [CHATS]: { status: 200, body: { items: "nope" } }, [TASKS]: { status: 200, body: null } });
  assert.deepEqual([odd.status, odd.list], ["ok", []]);
});

test("chatgpt.com cloud sessions: a full page inside the window is marked as cut off", async () => {
  const items = Array.from({ length: 28 }, (_, i) => ({ id: `chat-${i}`, title: `Chat ${i}`, create_time: iso(NOW - DAY), update_time: iso(NOW - i * 60_000) }));
  const full = await fetchCodexCloudSessions({ getJson: cloudSite({ [CHATS]: { status: 200, body: { items } } }).getJson, since: SINCE, now });
  assert.equal(full.truncated, true);
  assert.equal(full.list.filter((row) => row.kind === "chat").length, 28);
});

test("collectStatus: an override replaces a tool's reader, which is then not called", async () => {
  const status = await collectStatus({
    now,
    override: { claude: async () => ({ provider: "claude", status: "ok", source: "claude-web", windows: [] }) },
    readFile: async () => { throw Object.assign(new Error("none"), { code: "ENOENT" }); },
    run: async () => { throw new Error("the saved Claude sign-in must not be read"); },
    exists: async () => false,
    env: {},
    home: "/nonexistent",
    fetch: async () => { throw new Error("no network in tests"); },
  });
  assert.equal(status.providers[0].source, "claude-web");
  assert.equal(status.providers[1].provider, "codex");
});

test("pasted cookie values and the user agent are cleaned", () => {
  assert.equal(cleanCookieValue("  sessionKey=abc-123_x  "), "abc-123_x");
  assert.equal(cleanCookieValue("__Secure-next-auth.session-token=abc.def"), "abc.def");
  assert.equal(cleanCookieValue("part-one \n part-two\n"), "part-onepart-two");
  for (const bad of ["", "   ", "a;b=c", "a,b", 'a"b', null, 12, "x".repeat(9000)]) assert.equal(cleanCookieValue(bad), null);
  assert.equal(plainUserAgent("Mozilla/5.0 (Macintosh) Chrome/140.0 token-guardian/0.1.0 Electron/44.0.0 Safari/537.36"), "Mozilla/5.0 (Macintosh) Chrome/140.0 Safari/537.36");
});

test("web sign-in: checks the cookie by name only, denies permissions, clears on sign-out", async () => {
  const jar = [{ name: "__Secure-next-auth.session-token.0", value: TOKEN }];
  const record = { cleared: 0, set: [], removed: [], permission: null };
  const ses = {
    cookies: { get: async () => jar, set: async (cookie) => { record.set.push(cookie); }, remove: async (_url, name) => { record.removed.push(name); } },
    setPermissionRequestHandler: (handler) => { record.permission = handler; },
    getUserAgent: () => "Mozilla/5.0 Electron/44.0.0",
    setUserAgent: () => {},
    clearStorageData: async () => { record.cleared += 1; },
    fetch: async () => ({ status: 200, json: async () => ({ ok: true }) }),
  };
  let changes = 0;
  const web = createWebSignIn({ session: { fromPartition: () => ses }, BrowserWindow: class {}, onChange: () => { changes += 1; } });
  assert.equal(await web.signedIn("codex"), true);
  assert.equal(await web.signedIn("claude"), false);
  let allowed = null;
  record.permission(null, "media", (answer) => { allowed = answer; });
  assert.equal(allowed, false);
  assert.deepEqual(await web.getJson("claude", "/api/organizations"), { status: 200, body: { ok: true } });
  assert.equal(await web.setCookie("claude", "bad;value"), false);
  assert.equal(await web.setCookie("claude", "good-value"), true);
  assert.deepEqual([record.set[0].name, record.set[0].url, record.set[0].domain, record.set[0].httpOnly, record.set[0].secure], ["sessionKey", "https://claude.ai", ".claude.ai", true, true]);
  // A long value replaces the old parts and is stored in numbered parts again.
  assert.equal(await web.setCookie("codex", "a".repeat(5000)), true);
  assert.deepEqual(record.removed, ["__Secure-next-auth.session-token.0"]);
  assert.deepEqual(record.set.slice(1).map((cookie) => [cookie.name, cookie.value.length]), [["__Secure-next-auth.session-token.0", 3933], ["__Secure-next-auth.session-token.1", 1067]]);
  await web.signOut("claude");
  assert.equal(record.cleared, 1);
  assert.equal(changes, 3);
  assert.throws(() => web.open("cursor"), /unknown tool/);
});
