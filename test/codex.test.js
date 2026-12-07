"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { fetchCodexLimits, USAGE_URL, windowLabel } = require("../src/providers/codex");
const { FIXTURES, NOW, fixture, fakeJwt, fakeFetch, fakeFiles, now } = require("./helpers");

const HOME = "/Users/test";
const AUTH_PATH = `${HOME}/.codex/auth.json`;
const TOKEN = "SYNTHETIC-CODEX-ACCESS-TOKEN";
const FAKE_CODEX = path.join(FIXTURES, "fake-codex.cjs");
const idToken = fakeJwt({ "https://api.openai.com/auth": { chatgpt_plan_type: "plus", chatgpt_account_id: "acct-from-jwt" } });
const authFile = JSON.stringify({ tokens: { access_token: TOKEN, refresh_token: "SYNTHETIC-REFRESH", id_token: idToken, account_id: "acct-123" } });
const noCodexCli = () => { throw Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" }); };

function deps(overrides = {}) {
  return {
    env: {},
    home: HOME,
    platform: "linux",
    readFile: fakeFiles({ [AUTH_PATH]: authFile }),
    exists: () => false,
    spawnFn: noCodexCli,
    fetch: fakeFetch({ body: fixture("codex-wham-usage.json") }),
    now,
    ...overrides,
  };
}

test("reads 5-hour and weekly windows from ChatGPT usage", async () => {
  const fetch = fakeFetch({ body: fixture("codex-wham-usage.json") });
  const result = await fetchCodexLimits(deps({ fetch }));
  assert.equal(result.status, "ok");
  assert.equal(result.source, "chatgpt");
  assert.equal(result.plan, "Plus");
  assert.deepEqual(result.windows, [
    { label: "5-hour", usedPercent: 13, remainingPercent: 87, resetsAt: new Date(1793458800 * 1000).toISOString() },
    { label: "Weekly", usedPercent: 27, remainingPercent: 73, resetsAt: new Date(1793912040 * 1000).toISOString() },
  ]);
  assert.equal(fetch.calls[0].url, USAGE_URL);
  assert.equal(fetch.calls[0].headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(fetch.calls[0].headers["ChatGPT-Account-Id"], "acct-123");
});

test("labels windows by length, so a weekly window in the primary slot stays weekly", async () => {
  const result = await fetchCodexLimits(deps({ fetch: fakeFetch({ body: fixture("codex-wham-usage-free.json") }) }));
  assert.equal(result.plan, "Free");
  assert.deepEqual(result.windows, [
    { label: "Weekly", usedPercent: 80, remainingPercent: 20, resetsAt: new Date(NOW + 3600_000).toISOString() },
  ]);
  assert.equal(windowLabel(undefined, "primary"), "5-hour");
  assert.equal(windowLabel(undefined, "secondary"), "Weekly");
  assert.equal(windowLabel(86400, "primary"), "1-day");
  assert.equal(windowLabel(1200, "primary"), "20-min");
  assert.equal(windowLabel(10, "primary"), "1-min");
});

test("keeps an unknown reset time unknown instead of 'resets now'", async () => {
  const body = { rate_limit: { primary_window: { used_percent: 10, limit_window_seconds: 18000, reset_after_seconds: null } } };
  const result = await fetchCodexLimits(deps({ fetch: fakeFetch({ body }) }));
  assert.equal(result.windows[0].resetsAt, null);
});

test("never puts tokens or account ids in the result", async () => {
  for (const response of [{ body: fixture("codex-wham-usage.json") }, { status: 401 }, { status: 500 }]) {
    const text = JSON.stringify(await fetchCodexLimits(deps({ fetch: fakeFetch(response) })));
    for (const secret of [TOKEN, "SYNTHETIC-REFRESH", "acct-123", "acct-from-jwt", idToken]) {
      assert.ok(!text.includes(secret), secret);
    }
  }
});

test("does not start the Codex CLI to work around a rejected sign-in", async () => {
  const spawned = [];
  const result = await fetchCodexLimits(deps({
    spawnFn: (command) => { spawned.push(command); throw new Error("should not spawn"); },
    fetch: fakeFetch({ status: 401 }),
  }));
  assert.equal(result.status, "expired");
  assert.equal(result.plan, "Plus");
  assert.deepEqual(spawned, []);
});

test("uses the Codex CLI when there is no auth.json at all", async () => {
  const result = await fetchCodexLimits(deps({
    readFile: fakeFiles({}),
    env: { TOKEN_GUARDIAN_CODEX_COMMAND: FAKE_CODEX, PATH: process.env.PATH },
    spawnFn: require("node:child_process").spawn,
  }));
  assert.equal(result.status, "ok");
  assert.equal(result.source, "codex-cli");
  assert.equal(result.plan, "Pro");
  assert.deepEqual(result.windows.map((w) => [w.label, w.usedPercent]), [["5-hour", 5], ["Weekly", 33]]);
});

test("stops a Codex CLI that never answers", async () => {
  const started = Date.now();
  const result = await fetchCodexLimits(deps({
    readFile: fakeFiles({}),
    env: { TOKEN_GUARDIAN_CODEX_COMMAND: FAKE_CODEX, FAKE_CODEX_MODE: "hang", PATH: process.env.PATH },
    spawnFn: require("node:child_process").spawn,
    rpcTimeoutMs: 300,
  }));
  assert.equal(result.status, "notConfigured");
  assert.ok(Date.now() - started < 5000);
});

test("reports notConfigured when there is no sign-in and no Codex CLI", async () => {
  const fetch = fakeFetch();
  const result = await fetchCodexLimits(deps({ readFile: fakeFiles({}), fetch }));
  assert.equal(result.status, "notConfigured");
  assert.equal(fetch.calls.length, 0);
});

test("maps web errors to labeled statuses", async () => {
  const cases = [
    [{ status: 401 }, "expired", null],
    [{ status: 403 }, "unavailable", "no permission to read usage"],
    [{ status: 429 }, "throttled", null],
    [{ status: 502 }, "unavailable", "HTTP 502"],
    [{ error: new TypeError("fetch failed") }, "unavailable", "network"],
    [{ body: { rate_limit: {} } }, "unavailable", "no usage windows"],
  ];
  for (const [response, status, detail] of cases) {
    const result = await fetchCodexLimits(deps({ fetch: fakeFetch(response) }));
    assert.equal(result.status, status, JSON.stringify(response));
    assert.equal(result.detail, detail);
    assert.equal(result.plan, "Plus");
  }
});

test("prefers the Codex binary inside the desktop apps on macOS when present", async () => {
  const chatgpt = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex";
  const legacy = "/Applications/Codex.app/Contents/Resources/codex";
  for (const [installed, expected] of [[[chatgpt], [chatgpt, "codex"]], [[legacy], [legacy, "codex"]], [[], ["codex"]]]) {
    const spawned = [];
    await fetchCodexLimits(deps({
      platform: "darwin",
      readFile: fakeFiles({}),
      exists: (file) => installed.includes(file),
      spawnFn: (command) => {
        spawned.push(command);
        throw Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });
      },
    }));
    assert.deepEqual(spawned, expected);
  }
});
