"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildSnapshot, localAnswer, cleanText, cleanModel, PRESETS } = require("../src/assistant/snapshot");
const { buildInsights } = require("../src/assistant/insights");

// Local-time anchor so the "now" string is the same in every timezone.
const NOW = new Date(2026, 10, 19, 15, 4, 30).getTime();
const MIN = 60_000;

// Fake private data: none of it may appear in a snapshot, with or without names.
const SECRET_ID = "0f6c2a1e-1111-4222-8333-944455556666";
const SECRET_CWD = "/Users/someone/clients/acme-invoices";
const FORBIDDEN = [SECRET_ID, "thread-secret-2", "/Users/someone", "acme-invoices/", "ttys009", "4242", "claude-vscode", "carol@example.com", "hunter2"];

const sessions = () => [
  {
    id: SECRET_ID, tool: "claude", title: "Fix the export for carol@example.com in /Users/someone/clients/acme-invoices/src", project: "acme",
    entrypoint: "claude-vscode", live: "busy", statusSince: NOW - 4 * MIN + 1000, model: "claude-opus-5-5", models: ["claude-opus-5-5"],
    startedAt: NOW - 185 * MIN, lastActivityAt: NOW - 30_000, requests: 148, tokens: 2_410_000, costUSD: 3.1234, costTodayUSD: 3.004, unpricedTokens: 0,
    contextTokens: 840_000, contextWindow: 1_000_000, contextPct: 84.4, costPerHour: 3.14159, cache: { ttlMs: 3600_000, expiresAt: NOW + 41 * MIN },
    compactions: 1, subagents: 3, canFocus: true, private: { cwd: SECRET_CWD, pid: 4242, tty: "/dev/ttys009" },
  },
  {
    id: "thread-secret-2", tool: "codex", title: null, project: "site", entrypoint: "Codex Desktop", live: null, statusSince: null, model: "gpt-6.1-sol",
    startedAt: NOW - 600 * MIN, lastActivityAt: NOW - 300 * MIN, requests: 48, tokens: 1_260_000, costUSD: 9.5, costTodayUSD: 2.57, contextPct: 46.4,
    costPerHour: null, cache: null, compactions: 0, subagents: 0, canFocus: false, private: { cwd: SECRET_CWD, pid: null, tty: null },
  },
  {
    id: "sess-idle-3", tool: "claude", title: "Write tests", project: "app", entrypoint: "cli", live: "idle", statusSince: null, model: "claude-sonnet-5-5",
    startedAt: null, lastActivityAt: NOW - 12 * MIN, requests: null, tokens: null, costUSD: null, costTodayUSD: null, contextPct: null,
    costPerHour: null, cache: { ttlMs: 300_000, expiresAt: NOW - 7 * MIN }, compactions: null, subagents: null, canFocus: true, private: { cwd: "hunter2", pid: 1, tty: null },
  },
];
const status = () => ({
  usage: { status: "ok", tokens: 4_380_000.4, costUSD: 9.4211 },
  providers: [
    { provider: "claude", status: "ok", plan: "Max", windows: [
      { label: "5-hour", usedPercent: 42, remainingPercent: 58, resetsAt: new Date(NOW + 90 * MIN).toISOString() },
      { label: "Weekly", usedPercent: 61, remainingPercent: 39, resetsAt: null },
      { label: "Extra usage", usedPercent: 5, remainingPercent: 95, resetsAt: null, kind: "spend" },
    ] },
    { provider: "codex", status: "expired", plan: null, windows: [] },
  ],
});
const build = (extra = {}) => buildSnapshot({ sessions: { list: sessions() }, status: status(), insights: buildInsights({ sessions: sessions(), status: status(), now: NOW }), now: NOW, ...extra });

test("the snapshot has exactly the documented shape, live sessions first, then by cost", () => {
  const { snapshot, refs } = build();
  assert.deepEqual(Object.keys(snapshot), ["now", "limits", "today", "sessions", "insights"]);
  assert.equal(snapshot.now, "2026-11-19T15:04");
  assert.deepEqual(snapshot.limits, [
    { tool: "claude", window: "5-hour", leftPct: 58, resetsInMin: 90 },
    { tool: "claude", window: "Weekly", leftPct: 39, resetsInMin: null },
  ]);
  assert.deepEqual(snapshot.today, { logs: "read", tokens: 4_380_000, costUSD: 9.42, unpricedTokens: null });
  assert.deepEqual(snapshot.sessions.map((s) => [s.ref, s.state]), [["S1", "working"], ["S2", "idle"], ["S3", "ended"]]);
  assert.deepEqual(snapshot.sessions[0], {
    ref: "S1", title: "Fix the export for [email] in [path]", project: "acme", tool: "claude", model: "claude-opus-5-5", state: "working",
    stateForMin: 3, openForMin: 185, lastActiveMinAgo: 0, requests: 148, tokens: 2_410_000, costUSD: 3.12, unpricedTokens: 0, costTodayUSD: 3, unpricedTodayTokens: null, costPerHour: 3.14,
    contextPct: 84, cacheExpiresInMin: 41, compactions: 1, subagents: 3,
  });
  assert.deepEqual(refs, { S1: SECRET_ID, S2: "sess-idle-3", S3: "thread-secret-2" });
  assert.deepEqual(snapshot.insights, ["S1: context is 84% full"]);
  // Unknown stays null, never zero.
  const idle = snapshot.sessions[1];
  for (const key of ["stateForMin", "openForMin", "requests", "tokens", "costUSD", "costTodayUSD", "costPerHour", "contextPct", "compactions", "subagents"]) assert.equal(idle[key], null, key);
  assert.equal(idle.cacheExpiresInMin, -7);
  assert.equal(snapshot.sessions[2].stateForMin, null);
  assert.equal(snapshot.sessions[2].openForMin, null, "an ended session is not open, however long ago it started");
  assert.equal(snapshot.sessions[2].lastActiveMinAgo, 300);
  assert.equal(snapshot.sessions[2].title, null);
});

test("no ids, folders, pids, ttys, entrypoints or emails are in the snapshot; refs stay outside it", () => {
  for (const shareNames of [true, false]) {
    const text = JSON.stringify(build({ shareNames }).snapshot);
    for (const secret of FORBIDDEN) assert.ok(!text.includes(secret), `${secret} (shareNames ${shareNames})`);
    for (const key of ["id", "cwd", "pid", "tty", "entrypoint", "private", "refs"]) assert.ok(!text.includes(`"${key}"`), key);
  }
});

test("without names, titles become Session N and projects are dropped", () => {
  const { snapshot } = build({ shareNames: false });
  assert.deepEqual(snapshot.sessions.map((s) => [s.title, s.project]), [["Session 1", null], ["Session 2", null], ["Session 3", null]]);
  const text = JSON.stringify(snapshot);
  for (const name of ["Fix the export", "Write tests", "acme", "site", "app\""]) assert.ok(!text.includes(name), name);
});

test("at most 12 sessions; insights about sessions that are not listed are left out; missing data gives an empty snapshot", () => {
  const many = Array.from({ length: 15 }, (_, index) => ({ id: `s-${index}`, tool: "claude", title: `T${index}`, live: null, costUSD: index, contextPct: 5 }));
  many.push({ id: "s-live", tool: "claude", title: "Live", live: "idle", costUSD: 0, contextPct: 5 });
  const { snapshot, refs } = buildSnapshot({ sessions: many, status: null, now: NOW, insights: [{ kind: "contextFull", sessionId: "s-0", data: { contextPct: 90 } }, { kind: "limitLow", sessionId: null, data: { provider: "codex", label: "Weekly", left: 4 } }] });
  assert.equal(snapshot.sessions.length, 12);
  assert.equal(snapshot.sessions[0].title, "Live");
  assert.equal(snapshot.sessions[1].title, "T14");
  assert.equal(Object.keys(refs).length, 12);
  assert.deepEqual(snapshot.insights, ["codex Weekly limit: 4% left"]);
  assert.deepEqual(snapshot.today, { logs: "unknown", tokens: null, costUSD: null, unpricedTokens: null });
  assert.deepEqual(buildSnapshot({ now: NOW }).snapshot, { now: "2026-11-19T15:04", limits: [], today: { logs: "unknown", tokens: null, costUSD: null, unpricedTokens: null }, sessions: [], insights: [] });
});

test("cleanText shortens, and removes emails and absolute paths but not ordinary slashes", () => {
  assert.equal(cleanText("  Fix src/ui/app.js and/or tests\n"), "Fix src/ui/app.js and/or tests");
  assert.equal(cleanText("see ~/work/secret/notes.md"), "see [path]");
  assert.equal(cleanText("mail bob.smith+x@example.co.uk now"), "mail [email] now");
  assert.equal(cleanText("x".repeat(200)).length, 80);
  assert.equal(cleanText(""), null);
  assert.equal(cleanText(42), null);
});

test("cleanText removes a path however it is written, and ids and secrets (all values here are fake)", () => {
  const cases = {
    "@/Users/fakeuser/Desktop/secret-proj/notes.md fix this": "@[path]",
    "see file:///Users/fakeuser/secret-proj/a.js": "see [path]",
    "see file:///srv/data/a.js now": "see [path] now",
    "run `/Users/fakeuser/secret-proj/x`": "run `[path]",
    "[/Users/fakeuser/secret-proj/x]": "[[path]",
    "open ~/secretdir": "open [path]",
    "in /Users/fakeuser/My Project/deep/file.txt": "in [path]",
    "C:\\Users\\fakeuser\\secret-proj": "[path]",
    "<D:/work/secret-proj/x> fails": "<[path] fails",
    "logs in /var/log/secretd and /tmp": "logs in [path] and [path]",
    "{/opt/secret-tool/bin/run,/srv/secret/x}": "{[path]",
    "resume 0f6c2a1e-1111-4222-8333-944455556666 please": "resume [id] please",
    "key sk-ant-fake01-AbCdEfGhIjKlMnOpQrSt in env": "key [secret] in env",
    "token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.c2lnbmF0dXJlLWZha2U ok": "token [secret] ok",
    "hash 0123456789abcdef0123456789abcdef0123 x": "hash [secret] x",
    "blob Zm9vYmFyMTIzNDU2Nzg5MGFiY2RlZmdoaWprbG1ub3BxcnN0dXZ3eHl6 x": "blob [secret] x",
  };
  for (const [title, cleaned] of Object.entries(cases)) assert.equal(cleanText(title), cleaned, title);
  for (const title of Object.keys(cases)) {
    const text = JSON.stringify(buildSnapshot({ sessions: [{ id: "s", tool: "claude", title, live: "idle" }], status: null, now: NOW }).snapshot).replaceAll("[secret]", "");
    for (const secret of ["fakeuser", "secret", "0f6c2a1e", "sk-ant", "eyJ", "0123456789abcdef", "Zm9v"]) assert.ok(!text.includes(secret), `${secret} in ${title}`);
  }
  // Ordinary text keeps its slashes, tildes and long words.
  for (const plain of ["a/b ratio", "and/or", "Fix src/ui/app.js and/or tests", "~5 minutes and 3/4 done", "use https://example.com/docs/page", "TCP/IP", "x".repeat(60), "version 2026-12-03 build 12345678"]) {
    assert.equal(cleanText(plain), plain, plain);
  }
});

test("a model name is sent only when it looks like a model id; limit names are cleaned too", () => {
  assert.equal(cleanModel("claude-opus-5-5"), "claude-opus-5-5");
  assert.equal(cleanModel("openai/gpt-6.1-sol:high"), "openai/gpt-6.1-sol:high");
  for (const bad of ["claude-MODEL\n/Users/fakeuser/MODELSECRET/x fake@example.com", "/Users/fakeuser/models/local.gguf", "~/models/local", "fake@example.com", "C:/Users/fakeuser/m", "team model", "x".repeat(61), "", null, 7]) {
    assert.equal(cleanModel(bad), null, String(bad));
  }
  for (const shareNames of [true, false]) {
    const { snapshot } = buildSnapshot({
      sessions: [{ id: "s", tool: "codex", title: "T", live: "working", model: "claude-MODEL\n/Users/fakeuser/MODELSECRET/x fake@example.com" }],
      status: { providers: [{ provider: "claude /Users/fakeuser/x", windows: [{ label: "Weekly fake@example.com\n", remainingPercent: 4, resetsAt: null }] }] },
      insights: [{ kind: "limitLow", sessionId: null, data: { provider: "claude", label: "Weekly /Users/fakeuser/x", left: 4 } }],
      now: NOW, shareNames,
    });
    assert.equal(snapshot.sessions[0].model, null);
    assert.deepEqual(snapshot.limits, [{ tool: "claude [path]", window: "Weekly [email]", leftPct: 4, resetsInMin: null }]);
    assert.deepEqual(snapshot.insights, ["claude Weekly [path] limit: 4% left"]);
    const text = JSON.stringify(snapshot);
    for (const secret of ["fakeuser", "MODELSECRET", "example.com", "\\n"]) assert.ok(!text.includes(secret), `${secret} (shareNames ${shareNames})`);
  }
});

test("a cache with seconds left is not expired: minutes round up while it lives", () => {
  const one = (expiresAt) => buildSnapshot({ sessions: [{ id: "s", tool: "claude", title: "T1", live: "idle", contextPct: 65, cache: { ttlMs: 300_000, expiresAt } }], status: null, now: NOW }).snapshot;
  const alive = one(NOW + 25_000);
  assert.equal(alive.sessions[0].cacheExpiresInMin, 1);
  const answer = localAnswer("wrapUp", alive).answer;
  assert.ok(!answer.includes("expired"), answer);
  assert.match(answer, /^Wrap up "T1": it is idle with 65% of its context used\./);
  assert.equal(one(NOW + 61_000).sessions[0].cacheExpiresInMin, 2);
  assert.equal(one(NOW).sessions[0].cacheExpiresInMin, 0);
  assert.ok(Object.is(one(NOW).sessions[0].cacheExpiresInMin, 0), "not -0");
  const gone = one(NOW - 25_000);
  assert.equal(gone.sessions[0].cacheExpiresInMin, -1);
  assert.match(localAnswer("wrapUp", gone).answer, /its cache has expired/);
});

test("localAnswer: wrapUp picks the fullest context and offers compact and hand-off", () => {
  const { snapshot } = build();
  const result = localAnswer("wrapUp", snapshot);
  assert.match(result.answer, /^Wrap up "Fix the export for \[email\] in \[path\]": its context is 84% full\./);
  assert.deepEqual(result.sessions, [{ ref: "S1", actions: ["compact", "handoff", "focus"] }]);
  const calm = { ...snapshot, sessions: snapshot.sessions.map((s) => ({ ...s, contextPct: s.ref === "S1" ? 30 : s.contextPct })) };
  assert.match(localAnswer("wrapUp", calm).answer, /^Nothing needs wrapping up right now\. The fullest is .* at 30% context\.$/);
  const cold = { ...snapshot, sessions: [{ ...snapshot.sessions[1], contextPct: 65 }] };
  assert.deepEqual(localAnswer("wrapUp", cold).sessions, [{ ref: "S2", actions: ["handoff", "compact"] }]);
  const unknown = { ...snapshot, sessions: [snapshot.sessions[1]] };
  assert.deepEqual(localAnswer("wrapUp", unknown), { answer: "Nothing needs wrapping up right now. Context size is unknown for the running sessions.", sessions: [] });
  assert.deepEqual(localAnswer("wrapUp", { ...snapshot, sessions: [snapshot.sessions[2]] }), { answer: "No sessions are running, so there is nothing to wrap up.", sessions: [] });
});

test("localAnswer: howLong lists the running sessions and says so when a time is unknown", () => {
  const { snapshot } = build();
  const result = localAnswer("howLong", snapshot);
  assert.deepEqual(result.answer.split("\n"), [
    "\"Fix the export for [email] in [path]\": open for 3h 5m, working for 3m.",
    "\"Write tests\": open for an unknown time, idle.",
  ]);
  assert.deepEqual(result.sessions, [{ ref: "S1", actions: ["focus"] }, { ref: "S2", actions: ["focus"] }]);
  assert.equal(localAnswer("howLong", { ...snapshot, sessions: [] }).answer, "No sessions are running.");
});

test("localAnswer: spend uses today's cost per session, and admits when it is unknown", () => {
  const { snapshot } = build();
  const result = localAnswer("spend", snapshot);
  assert.deepEqual(result.answer.split("\n"), ["Today so far: $9.42 at API prices.", "\"Fix the export for [email] in [path]\": $3.00 (32%)", "the session in site: $2.57 (27%)"]);
  assert.deepEqual(result.sessions, [{ ref: "S1", actions: ["focus"] }, { ref: "S3", actions: ["resume"] }]);
  const empty = buildSnapshot({ sessions: [], status: null, now: NOW }).snapshot;
  assert.equal(localAnswer("spend", empty).answer, "Today's spend is unknown: the local logs have not been read yet.");
});

test("localAnswer: spend says why the spend is unknown instead of blaming unread logs", () => {
  const list = [{ id: "s", tool: "claude", title: "T1", live: "idle", costTodayUSD: null, unpricedTodayTokens: null }];
  const ask = (usage) => localAnswer("spend", buildSnapshot({ sessions: list, status: { usage, providers: [] }, now: NOW }).snapshot);
  assert.deepEqual(ask({ status: "ok", tokens: 5000, costUSD: null, unpricedTokens: 5000 }), { answer: "Today's spend is unknown: today's 5.0K tokens are on a model or pricing mode with no known price.", sessions: [] });
  assert.equal(ask({ status: "noLogs" }).answer, "Today's spend is unknown: no local logs were found.");
  assert.equal(ask({ status: "loading" }).answer, "Today's spend is unknown: the local logs have not been read yet.");
  assert.equal(ask({ status: "ok", tokens: 0, costUSD: 0, unpricedTokens: 0 }).answer, "Today so far: $0.00 at API prices. No single session accounts for it in the last 7 days of logs.");
});

test("a partly priced cost is a lower bound everywhere: marked in the snapshot, no shares, no top spender", () => {
  const list = [
    { id: "a", tool: "claude", title: "Small", live: "busy", tokens: 2_000_000, costUSD: 6, costTodayUSD: 6, unpricedTokens: 0, unpricedTodayTokens: 0 },
    { id: "b", tool: "claude", title: "Huge unpriced", live: "idle", tokens: 90_000_000, costUSD: 0.4, costTodayUSD: 0.4, unpricedTokens: 89_000_000, unpricedTodayTokens: 89_000_000 },
    { id: "c", tool: "codex", title: "No price at all", live: null, tokens: 1500, costUSD: null, costTodayUSD: null, unpricedTokens: 1500, unpricedTodayTokens: 1500 },
  ];
  const partly = { usage: { status: "ok", tokens: 92_001_500, costUSD: 6.4, unpricedTokens: 89_001_500 }, providers: [] };
  const insights = buildInsights({ sessions: list, status: partly, now: NOW });
  assert.deepEqual(insights, [], "no top spender from a partial total");
  const { snapshot } = buildSnapshot({ sessions: list, status: partly, insights, now: NOW });
  assert.deepEqual(snapshot.today, { logs: "read", tokens: 92_001_500, costUSD: 6.4, unpricedTokens: 89_001_500 });
  assert.deepEqual(snapshot.sessions.map((s) => [s.title, s.costTodayUSD, s.unpricedTodayTokens, s.unpricedTokens]),
    [["Small", 6, 0, 0], ["Huge unpriced", 0.4, 89_000_000, 89_000_000], ["No price at all", null, 1500, 1500]]);
  const result = localAnswer("spend", snapshot);
  assert.deepEqual(result.answer.split("\n"), [
    "Today so far: at least $6.40 at API prices; 89.0M tokens could not be priced.",
    "\"Small\": $6.00",
    "\"Huge unpriced\": $0.40+ (89.0M tokens not priced)",
    "\"No price at all\": cost unknown (1.5K tokens not priced)",
  ]);
  assert.ok(!result.answer.includes("%"), "no shares of a total that is only a lower bound");
  assert.deepEqual(result.sessions, [{ ref: "S1", actions: ["focus"] }, { ref: "S2", actions: ["focus"] }, { ref: "S3", actions: ["resume"] }]);
});

test("localAnswer is deterministic and knows only the three presets", () => {
  const { snapshot } = build();
  for (const preset of PRESETS) assert.deepEqual(localAnswer(preset, snapshot), localAnswer(preset, snapshot));
  assert.deepEqual(PRESETS, ["wrapUp", "howLong", "spend"]);
  assert.equal(localAnswer("other", snapshot), null);
  assert.equal(localAnswer("wrapUp", null), null);
});

test("cloud sessions are never part of what may be sent", () => {
  const cloud = { status: "ok", list: [{ id: "cloud-0123456789abcdef", tool: "codex", cloud: true, kind: "chat", title: "Private chat about hunter2", live: null, lastActivityAt: NOW - MIN }] };
  for (const shareNames of [true, false]) {
    const { snapshot, refs } = buildSnapshot({ sessions: { list: sessions(), cloud }, status: status(), insights: [], now: NOW, shareNames });
    const text = JSON.stringify({ snapshot, refs: [...(refs instanceof Map ? refs : Object.entries(refs || {}))] });
    assert.ok(!text.includes("Private chat") && !text.includes("cloud-0123456789abcdef"));
    assert.equal(snapshot.sessions.length, sessions().length);
  }
});
