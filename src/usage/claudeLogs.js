"use strict";

// Token usage from Claude Code's local session logs (~/.claude/projects/**/*.jsonl).
//
// Only `assistant` lines carry billable usage, at `message.usage`. Claude Code writes one line per
// content block of a response, so the same `message.id` appears several times, and earlier copies
// can carry a partial `output_tokens`. Forked subagent and workflow files also repeat parent turns.
// So usage is deduplicated by `message.id` across every file, keeping the largest output count.
// Dedup approach follows ryoppippi/ccusage (MIT); see THIRD_PARTY_NOTICES.md.
//
// Only numbers, the model name and the timestamp are kept. Message text, paths, and ids never
// leave this module (ids are used only as in-memory dedup keys).

const fsp = require("node:fs/promises");
const path = require("node:path");
const { readLines, parseJson, listChangedFiles, planRead } = require("./lines");

const ASSISTANT = Buffer.from('"assistant"');
const USAGE = Buffer.from('"usage"');
// Cloud-provider inference profiles and ARNs mean the request was billed by AWS, not the plan.
const BEDROCK_MODEL = /^(?:us|eu|apac|global|jp|au|ca)\.anthropic\.|^arn:aws:bedrock:/;

function routeOf(line) {
  const id = typeof line.message?.id === "string" ? line.message.id : "";
  const requested = typeof line.requestedModel === "string" ? line.requestedModel : "";
  if (id.startsWith("msg_bdrk_") || BEDROCK_MODEL.test(requested)) return "bedrock";
  if (id.startsWith("msg_vrtx_") || requested.startsWith("vertex")) return "vertex";
  return "anthropic";
}

const count = (value) => (Number.isFinite(value) && value > 0 ? value : 0);

// One usage event from one log line, or null if the line carries no billable usage.
function claudeEvent(line) {
  if (line?.type !== "assistant") return null;
  const message = line.message;
  const usage = message?.usage;
  if (!usage || typeof usage !== "object") return null;
  const model = typeof message.model === "string" ? message.model : null;
  if (model === "<synthetic>") return null; // local error placeholders, never billed
  const ts = Date.parse(line.timestamp);
  if (!Number.isFinite(ts)) return null;

  const cacheWrite = count(usage.cache_creation_input_tokens);
  const split = usage.cache_creation;
  let write5m = cacheWrite;
  let write1h = 0;
  if (split && typeof split === "object") {
    const fiveMin = count(split.ephemeral_5m_input_tokens);
    const oneHour = count(split.ephemeral_1h_input_tokens);
    if (fiveMin + oneHour === cacheWrite) {
      write5m = fiveMin;
      write1h = oneHour;
    }
  }
  return {
    provider: "claude",
    ts,
    model,
    route: routeOf(line),
    speed: typeof usage.speed === "string" ? usage.speed : "standard",
    geo: typeof usage.inference_geo === "string" ? usage.inference_geo : "",
    input: count(usage.input_tokens),
    output: count(usage.output_tokens),
    cacheRead: count(usage.cache_read_input_tokens),
    cacheWrite5m: write5m,
    cacheWrite1h: write1h,
  };
}

function dedupKey(line) {
  if (typeof line.message?.id === "string" && line.message.id) return `m:${line.message.id}`;
  if (typeof line.requestId === "string" && line.requestId) return `r:${line.requestId}`;
  return `t:${line.sessionId}|${line.timestamp}`;
}

function claudeProjectsDir({ env, home }) {
  return path.join(env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"), "projects");
}

// Keeps per-file read offsets and the dedup map between scans, so later scans only read new bytes.
function createClaudeLogReader({ env = process.env, home, fs = fsp } = {}) {
  const root = claudeProjectsDir({ env, home });
  const files = new Map();
  const events = new Map();

  function onLine(buffer) {
    if (!buffer.includes(ASSISTANT) || !buffer.includes(USAGE)) return;
    const line = parseJson(buffer);
    const event = claudeEvent(line);
    if (!event) return;
    const key = dedupKey(line);
    const seen = events.get(key);
    // Later copies of a streamed response carry the final output count.
    if (!seen || event.output > seen.output) events.set(key, event);
  }

  async function scan(sinceMs) {
    const exists = await fs.stat(root).then((info) => info.isDirectory(), () => false);
    if (!exists) return { found: false, events: [] };
    const changed = await listChangedFiles(root, { fs, accept: (name) => name.endsWith(".jsonl"), sinceMs });
    const live = new Set();
    for (const file of changed) {
      live.add(file.path);
      const plan = planRead(file, files.get(file.path), false);
      if (!plan) continue;
      try {
        const { offset } = await readLines(file.path, { start: plan.start, fs, onLine });
        files.set(file.path, { size: file.size, mtimeMs: file.mtimeMs, ino: file.ino, offset });
      } catch {
        files.delete(file.path); // vanished or unreadable mid-scan; try again next time
      }
    }
    for (const known of files.keys()) if (!live.has(known)) files.delete(known);
    return { found: true, events: [...events.values()].filter((event) => event.ts >= sinceMs) };
  }

  return { scan };
}

module.exports = { createClaudeLogReader, claudeEvent, routeOf, claudeProjectsDir };
