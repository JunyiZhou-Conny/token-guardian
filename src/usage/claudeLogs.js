"use strict";

// Token usage from Claude Code's local session logs (~/.claude/projects/**/*.jsonl).
//
// Only `assistant` lines carry billable usage, at `message.usage`. Claude Code writes one line per
// content block of a response, so the same `message.id` appears several times, and earlier copies
// can carry a partial `output_tokens`. Forked sessions and subagent/workflow files also repeat parent
// turns. So usage is deduplicated by `message.id` across every file, keeping the largest output count
// (on a tie, the main-thread copy wins over a subagent copy).
// Dedup approach follows ryoppippi/ccusage (MIT); see THIRD_PARTY_NOTICES.md.
//
// Each event carries its session id and whether it came from a subagent (`isSidechain`), so the
// Sessions view can group the same events "Today" sums. Per session the reader also keeps the
// working folder, the title lines (`custom-title` from a rename, `agent-name`, `ai-title`), the
// compaction markers and the subagent files. Message text never leaves this module; titles, folders
// and session ids go only to `sessions.js`.

const fsp = require("node:fs/promises");
const path = require("node:path");
const { readLines, parseJson, listChangedFiles, planRead } = require("./lines");

const ASSISTANT = Buffer.from('"assistant"');
const USAGE = Buffer.from('"usage"');
const SESSION_NEEDLES = ['"custom-title"', '"agent-name"', '"ai-title"', '"compact_boundary"'].map((text) => Buffer.from(text));
// Cloud-provider inference profiles and ARNs mean the request was billed by AWS, not the plan.
const BEDROCK_MODEL = /^(?:us|eu|apac|global|jp|au|ca)\.anthropic\.|^arn:aws:bedrock:/;
const TITLE_FIELDS = { "custom-title": "customTitle", "agent-name": "agentName", "ai-title": "aiTitle" };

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
    session: typeof line.sessionId === "string" && line.sessionId ? line.sessionId : null,
    sidechain: line.isSidechain === true,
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

// <project>/<session>.jsonl is the session's own file; <project>/<session>/subagents/**/agent-*.jsonl
// belong to that session's subagents. A forked session's file also holds copies of the original
// session's lines, which keep the original's sessionId.
function fileOwner(file) {
  const marker = `${path.sep}subagents${path.sep}`;
  const at = file.indexOf(marker);
  if (at === -1) return { owner: path.basename(file, ".jsonl"), inSubagentDir: false, subagent: false };
  return { owner: path.basename(file.slice(0, at)), inSubagentDir: true, subagent: path.basename(file).startsWith("agent-") };
}

function emptySession() {
  // lastCompaction: { ts, postTokens } of the newest compact_boundary (postTokens null when unknown).
  return { cwd: null, cwdOwn: false, titles: {}, compactions: new Set(), lastCompaction: null, subagentFiles: new Set() };
}

// Keeps per-file read offsets, the dedup map and the per-session details between scans, so later
// scans only read new bytes. Callers create a fresh reader to drop old state (e.g. once a day).
function createClaudeLogReader({ env = process.env, home, fs = fsp } = {}) {
  const root = claudeProjectsDir({ env, home });
  const files = new Map();
  const events = new Map();
  const sessions = new Map();

  function sessionOf(id) {
    if (!sessions.has(id)) sessions.set(id, emptySession());
    return sessions.get(id);
  }

  // Details from the session's own file win over copies found in a fork. Titles and compactions in a
  // subagent's file would describe the subagent, not the session, so only the folder is taken there.
  function noteSessionLine(owner, inSubagentDir, line) {
    const id = typeof line.sessionId === "string" && line.sessionId ? line.sessionId : null;
    if (!id) return;
    const own = id === owner;
    const info = sessionOf(id);
    if (typeof line.cwd === "string" && line.cwd && (own || !info.cwdOwn)) {
      info.cwd = line.cwd;
      info.cwdOwn = own;
    }
    if (inSubagentDir) return;
    const field = TITLE_FIELDS[line.type];
    if (field && typeof line[field] === "string" && line[field].trim()) {
      const seen = info.titles[line.type];
      if (own || !seen?.own) info.titles[line.type] = { text: line[field].trim(), own };
    }
    if (line.type === "system" && line.subtype === "compact_boundary") {
      info.compactions.add(typeof line.uuid === "string" ? line.uuid : String(line.timestamp));
      // The prompt size right after compacting, so the context bar doesn't keep the old size until
      // the next request.
      const ts = Date.parse(line.timestamp);
      const post = line.compactMetadata?.postTokens;
      if (Number.isFinite(ts) && (!info.lastCompaction || ts >= info.lastCompaction.ts)) {
        info.lastCompaction = { ts, postTokens: Number.isFinite(post) && post >= 0 ? post : null };
      }
    }
  }

  function onLine(owner, inSubagentDir, buffer) {
    const isUsage = buffer.includes(ASSISTANT) && buffer.includes(USAGE);
    if (!isUsage && !SESSION_NEEDLES.some((needle) => buffer.includes(needle))) return;
    const line = parseJson(buffer);
    if (!line || typeof line !== "object") return;
    noteSessionLine(owner, inSubagentDir, line);
    if (!isUsage) return;
    const event = claudeEvent(line);
    if (!event) return;
    if (!event.session) event.session = owner;
    const key = dedupKey(line);
    const seen = events.get(key);
    // Later copies of a streamed response carry the final output count.
    if (!seen || event.output > seen.output || (event.output === seen.output && seen.sidechain && !event.sidechain)) events.set(key, event);
  }

  async function scan(sinceMs) {
    const exists = await fs.stat(root).then((info) => info.isDirectory(), () => false);
    if (!exists) return { found: false, events: [], all: [], sessions: new Map() };
    const changed = await listChangedFiles(root, { fs, accept: (name) => name.endsWith(".jsonl"), sinceMs });
    const live = new Set();
    for (const file of changed) {
      live.add(file.path);
      const { owner, inSubagentDir, subagent } = fileOwner(file.path);
      if (subagent) sessionOf(owner).subagentFiles.add(file.path);
      const plan = planRead(file, files.get(file.path), false);
      if (!plan) continue;
      try {
        const { offset } = await readLines(file.path, { start: plan.start, fs, onLine: (buffer) => onLine(owner, inSubagentDir, buffer) });
        files.set(file.path, { size: file.size, mtimeMs: file.mtimeMs, ino: file.ino, offset });
      } catch {
        files.delete(file.path); // vanished or unreadable mid-scan; try again next time
      }
    }
    for (const known of files.keys()) if (!live.has(known)) files.delete(known);
    const all = [...events.values()];
    return { found: true, events: all.filter((event) => event.ts >= sinceMs), all, sessions };
  }

  return { scan };
}

module.exports = { createClaudeLogReader, claudeEvent, routeOf, claudeProjectsDir };
