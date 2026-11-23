"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { tempDir } = require("./helpers");
const path = require("node:path");
const { createClaudeLogReader, claudeEvent } = require("../src/usage/claudeLogs");
const { createUsageCollector } = require("../src/usage/today");

// Local-time anchors so "today" means the same thing in every timezone.
const NOW = new Date(2026, 10, 19, 15, 0).getTime();
const TODAY = new Date(2026, 10, 19).getTime();
const at = (hours, minutes = 0) => new Date(2026, 10, 19, hours, minutes).toISOString();
const YESTERDAY = new Date(2026, 10, 18, 23, 30).toISOString();

const SECRET_TEXT = "please refactor the billing module for alice@example.com";
const SECRET_CWD = "/Users/someone/very-private-project";

function assistant({ id, requestId = `req_${id}`, ts = at(10), model = "claude-opus-5-5", input = 10, output = 5,
  cacheRead = 0, write5m = 0, write1h = 0, requestedModel = model, speed, sessionId = "session-a" }) {
  const usage = {
    input_tokens: input,
    output_tokens: output,
    cache_read_input_tokens: cacheRead,
    cache_creation_input_tokens: write5m + write1h,
    cache_creation: { ephemeral_5m_input_tokens: write5m, ephemeral_1h_input_tokens: write1h },
    service_tier: "standard",
    ...(speed ? { speed } : {}),
  };
  const line = {
    type: "assistant", timestamp: ts, sessionId, cwd: SECRET_CWD, gitBranch: "main", isSidechain: false,
    message: { id, model, role: "assistant", content: [{ type: "text", text: SECRET_TEXT }], usage },
  };
  if (requestId) line.requestId = requestId;
  if (requestedModel) line.requestedModel = requestedModel;
  return JSON.stringify(line);
}

async function makeHome() {
  const home = await tempDir("tg-claude-");
  const project = path.join(home, ".claude", "projects", "-Users-someone-very-private-project");
  await fs.mkdir(path.join(project, "session-a", "subagents"), { recursive: true });
  return { home, project };
}

const lines = (...items) => `${items.join("\n")}\n`;
const sum = (events, key) => events.reduce((total, event) => total + event[key], 0);

test("one response written as several content-block lines counts once, with its final output", async () => {
  const { home, project } = await makeHome();
  await fs.writeFile(path.join(project, "session-a.jsonl"), lines(
    assistant({ id: "msg_1", output: 16 }),
    assistant({ id: "msg_1", output: 16 }),
    assistant({ id: "msg_1", output: 327 }),
    assistant({ id: "msg_2", output: 40, cacheRead: 1000, write5m: 200, write1h: 50 }),
  ));
  // A forked subagent file repeats a parent turn, this time without a requestId.
  await fs.writeFile(path.join(project, "session-a", "subagents", "agent-1.jsonl"), lines(
    assistant({ id: "msg_1", requestId: null, output: 16 }),
    assistant({ id: "msg_3", output: 7 }),
  ));
  const { events } = await createClaudeLogReader({ home, env: {} }).scan(TODAY);
  assert.equal(events.length, 3);
  assert.equal(sum(events, "output"), 327 + 40 + 7);
  assert.equal(sum(events, "cacheRead"), 1000);
  assert.equal(sum(events, "cacheWrite5m"), 200);
  assert.equal(sum(events, "cacheWrite1h"), 50);
});

test("skips error placeholders, other line types, and lines from before local midnight", async () => {
  const { home, project } = await makeHome();
  const userLineMentioningAssistant = JSON.stringify({
    type: "user", timestamp: at(9), message: { role: "user", content: 'look at {"type":"assistant","usage":{"input_tokens":999}}' },
  });
  await fs.writeFile(path.join(project, "session-a.jsonl"), lines(
    assistant({ id: "msg_old", ts: YESTERDAY, output: 1000 }),
    assistant({ id: "msg_err", model: "<synthetic>", input: 0, output: 0 }),
    userLineMentioningAssistant,
    "{not json",
    assistant({ id: "msg_ok", output: 3 }),
  ));
  const { events } = await createClaudeLogReader({ home, env: {} }).scan(TODAY);
  assert.deepEqual(events.map((e) => e.output), [3]);
});

test("labels Bedrock and Vertex requests, even without requestedModel, and the app leaves them out", async () => {
  const { home, project } = await makeHome();
  await fs.writeFile(path.join(project, "session-a.jsonl"), lines(
    assistant({ id: "msg_plan", output: 1 }),
    assistant({ id: "msg_bdrk_a", requestedModel: null, output: 2 }),
    assistant({ id: "msg_b", requestedModel: "us.anthropic.claude-opus-5-5", output: 4 }),
    assistant({ id: "msg_c", requestedModel: "global.anthropic.claude-opus-5-5", output: 8 }),
    assistant({ id: "msg_vrtx_d", output: 16 }),
  ));
  const { events } = await createClaudeLogReader({ home, env: {} }).scan(TODAY);
  assert.deepEqual(events.map((e) => [e.output, e.route]), [[1, "anthropic"], [2, "bedrock"], [4, "bedrock"], [8, "bedrock"], [16, "vertex"]]);

  const usage = await createUsageCollector({ home, env: {}, now: () => NOW })();
  assert.equal(usage.providers.claude.requests, 1);
  const all = await createUsageCollector({ home, env: {}, now: () => NOW, includeAllRoutes: true })();
  assert.equal(all.providers.claude.requests, 5);
});

test("later scans read only appended bytes and wait for a half-written last line", async () => {
  const { home, project } = await makeHome();
  const file = path.join(project, "session-a.jsonl");
  await fs.writeFile(file, lines(assistant({ id: "msg_1", output: 16 })));
  const reader = createClaudeLogReader({ home, env: {} });
  assert.equal(sum((await reader.scan(TODAY)).events, "output"), 16);

  const final = assistant({ id: "msg_1", output: 327 });
  const next = assistant({ id: "msg_2", output: 5 });
  await fs.appendFile(file, `${final}\n${next.slice(0, 40)}`);
  let { events } = await reader.scan(TODAY);
  assert.equal(events.length, 1);
  assert.equal(sum(events, "output"), 327, "the final copy replaces the partial count");

  await fs.appendFile(file, `${next.slice(40)}\n`);
  ({ events } = await reader.scan(TODAY));
  assert.equal(sum(events, "output"), 332);
});

test("a file that got shorter is read again from the start without double counting", async () => {
  const { home, project } = await makeHome();
  const file = path.join(project, "session-a.jsonl");
  await fs.writeFile(file, lines(assistant({ id: "msg_1", output: 10 }), assistant({ id: "msg_2", output: 20 })));
  const reader = createClaudeLogReader({ home, env: {} });
  await reader.scan(TODAY);
  await fs.writeFile(file, lines(assistant({ id: "msg_1", output: 10 })));
  const { events } = await reader.scan(TODAY);
  assert.equal(sum(events, "output"), 30, "msg_2 was already seen today; it is not counted twice");
});

test("honors CLAUDE_CONFIG_DIR and reports when there are no logs", async () => {
  const { home } = await makeHome();
  const other = await tempDir("tg-claude-config-");
  assert.equal((await createClaudeLogReader({ home, env: { CLAUDE_CONFIG_DIR: other } }).scan(TODAY)).found, false);
  await fs.mkdir(path.join(other, "projects", "p"), { recursive: true });
  await fs.writeFile(path.join(other, "projects", "p", "s.jsonl"), lines(assistant({ id: "msg_1" })));
  assert.equal((await createClaudeLogReader({ home, env: { CLAUDE_CONFIG_DIR: other } }).scan(TODAY)).events.length, 1);
});

test("only counts and model names leave the reader: no text, paths, ids or emails", async () => {
  const { home, project } = await makeHome();
  await fs.writeFile(path.join(project, "session-a.jsonl"), lines(assistant({ id: "msg_secretid123" })));
  const usage = await createUsageCollector({ home, env: {}, now: () => NOW })();
  const text = JSON.stringify(usage);
  for (const secret of ["alice@example.com", "billing module", "very-private-project", "msg_secretid123", "req_msg", "session-a"]) {
    assert.ok(!text.includes(secret), `leaked ${secret}`);
  }
  assert.equal(usage.providers.claude.tokens, 15);
});

test("splits cache writes into 5-minute and 1-hour, falling back to 5-minute when the split is missing", () => {
  const line = JSON.parse(assistant({ id: "m", write5m: 30, write1h: 70 }));
  assert.deepEqual([claudeEvent(line).cacheWrite5m, claudeEvent(line).cacheWrite1h], [30, 70]);
  delete line.message.usage.cache_creation;
  assert.deepEqual([claudeEvent(line).cacheWrite5m, claudeEvent(line).cacheWrite1h], [100, 0]);
});
