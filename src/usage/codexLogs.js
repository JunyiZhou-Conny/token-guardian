"use strict";

// Token usage from Codex's local session logs (~/.codex/sessions/**/rollout-*.jsonl[.zst] and
// ~/.codex/archived_sessions/). Finished rollouts are zstd-compressed.
//
// Preferred source: `token_usage_record` lines, one per model response (keyed by `response_id`),
// which also cover compaction calls. Sessions written before that record existed fall back to the
// cumulative `token_count.info.total_token_usage`, counting only increases; a session that started
// before midnight is measured from its last total before midnight. Usage is attributed to the model
// of its turn (`turn_context`) and to the service tier set by `thread_settings_applied`. Codex writes
// that setting after the first turn, so usage read before it takes the first tier the file applies;
// if the file never applies one, the tier stays unknown and the cost is left unpriced.
// ("priority" is Codex fast mode).
//
// Sessions imported from other tools (e.g. Cursor transcripts) carry synthetic totals and are
// skipped. Each event carries its thread id. Per thread the reader also keeps what the Sessions
// view needs: the parent thread of a subagent (`session_meta.source.subagent.thread_spawn`), the
// working folder, the originating app, compactions (`compacted` lines in a top-level thread), the
// latest context size (`token_count.info.last_token_usage` and `model_context_window`) and when its
// rollout last changed; plus thread names from `session_index.jsonl`. Message text never leaves this
// module; names, folders and thread ids go only to `sessions.js`.

const fsp = require("node:fs/promises");
const path = require("node:path");
const { readLines, parseJson, listChangedFiles, planRead } = require("./lines");

const NEEDLES = ["token_usage_record", "token_count", "turn_context", "session_meta", "thread_settings_applied", "compacted"].map((text) => Buffer.from(`"${text}"`));
const ROLLOUT = /^rollout-.*\.jsonl(?:\.zst)?$/;

const count = (value) => (Number.isFinite(value) && value > 0 ? value : 0);

function readUsage(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    input: count(raw.input_tokens), // includes cached input
    cachedInput: count(raw.cached_input_tokens),
    cacheWrite: count(raw.cache_write_input_tokens),
    output: count(raw.output_tokens), // includes reasoning
    reasoning: count(raw.reasoning_output_tokens),
    total: count(raw.total_tokens),
  };
}

function subtractUsage(a, b) {
  const out = {};
  for (const key of Object.keys(a)) out[key] = Math.max(0, a[key] - (b?.[key] || 0));
  return out;
}

function codexEvent({ ts, model, tier, usage, thread = null }) {
  return {
    provider: "codex",
    ts,
    model: model || null,
    tier: tier || null, // unknown tier: priced as unknown, never assumed standard
    input: usage.input,
    cachedInput: Math.min(usage.cachedInput, usage.input),
    cacheWrite: usage.cacheWrite,
    output: usage.output,
    reasoning: usage.reasoning,
    session: typeof thread === "string" && !thread.includes("/") ? thread : null, // never a file path
  };
}

function codexHomeDir({ env, home }) {
  return env.CODEX_HOME || path.join(home, ".codex");
}

function parentOf(payload) {
  const spawn = payload.source?.subagent?.thread_spawn;
  if (typeof spawn?.parent_thread_id === "string") return spawn.parent_thread_id;
  return typeof payload.parent_thread_id === "string" ? payload.parent_thread_id : null;
}

// Latest thread name per thread id from session_index.jsonl (later lines win).
async function readThreadNames(codexHome, fs) {
  const text = await fs.readFile(path.join(codexHome, "session_index.jsonl"), "utf8").catch(() => null);
  const names = new Map();
  if (!text) return names;
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    try {
      const entry = JSON.parse(raw);
      if (typeof entry?.id === "string" && typeof entry.thread_name === "string" && entry.thread_name.trim()) {
        const at = Date.parse(entry.updated_at);
        const seen = names.get(entry.id);
        if (!seen || !Number.isFinite(seen.at) || !(at < seen.at)) names.set(entry.id, { name: entry.thread_name.trim(), at });
      }
    } catch {
      // skip a damaged line
    }
  }
  return new Map([...names].map(([id, value]) => [id, value.name]));
}

async function readImportedThreads(codexHome, fs) {
  const text = await fs.readFile(path.join(codexHome, "external_agent_session_imports.json"), "utf8").catch(() => null);
  const ids = new Set();
  if (!text) return ids;
  try {
    for (const record of JSON.parse(text)?.records || []) {
      if (typeof record?.imported_thread_id === "string") ids.add(record.imported_thread_id);
    }
  } catch {
    // Unreadable import list: fall back to the "no turn context, no breakdown" check below.
  }
  return ids;
}

function createCodexLogReader({ env = process.env, home, fs = fsp } = {}) {
  const codexHome = codexHomeDir({ env, home });
  const dirs = [path.join(codexHome, "sessions"), path.join(codexHome, "archived_sessions")];

  const files = new Map(); // path -> read state, including the parse context for appended reads
  const turnModels = new Map(); // turn_id -> model
  const records = new Map(); // response_id -> event fields
  const threadsWithRecords = new Set();
  const threadsWithTurns = new Set();
  const totals = new Map(); // thread -> Map("ts|total" -> observation), fallback source only
  const threads = new Map(); // thread -> details for the Sessions view

  function threadOf(id) {
    if (!threads.has(id)) threads.set(id, { parent: null, cwd: null, originator: null, startedAt: null, compactions: new Set(), context: null, window: null, files: new Map() });
    return threads.get(id);
  }

  function handleLine(context, buffer) {
    if (!NEEDLES.some((needle) => buffer.includes(needle))) return;
    const line = parseJson(buffer);
    const payload = line?.payload;
    if (!payload || typeof payload !== "object") return;
    const ts = Date.parse(line.timestamp);

    if (line.type === "session_meta") {
      // Subagent rollouts repeat the parent's meta on a later line; the first one is this thread.
      if (!context.thread && typeof payload.id === "string") {
        context.thread = payload.id;
        const info = threadOf(payload.id);
        info.files.set(context.path, context.mtimeMs);
        info.parent = parentOf(payload);
        if (typeof payload.cwd === "string" && payload.cwd) info.cwd = payload.cwd;
        if (typeof payload.originator === "string") info.originator = payload.originator;
        const started = Date.parse(payload.timestamp);
        info.startedAt = Number.isFinite(started) ? started : Number.isFinite(ts) ? ts : null;
      }
      return;
    }
    if (line.type === "compacted") {
      // A subagent's rollout starts with its parent's compacted history; only count a top-level
      // thread's own compactions.
      if (context.thread && !threadOf(context.thread).parent) threadOf(context.thread).compactions.add(String(line.timestamp));
      return;
    }
    if (line.type === "turn_context") {
      if (typeof payload.model === "string") {
        context.model = payload.model;
        if (typeof payload.turn_id === "string") turnModels.set(payload.turn_id, payload.model);
      }
      if (context.thread) threadsWithTurns.add(context.thread);
      return;
    }
    if (line.type === "token_usage_record") {
      const usage = readUsage(payload.usage);
      const id = payload.response_id;
      if (!usage || typeof id !== "string" || !Number.isFinite(ts)) return;
      const thread = typeof payload.thread_id === "string" ? payload.thread_id : context.thread;
      if (thread) threadsWithRecords.add(thread);
      if (records.has(id)) {
        // Same response seen in a moved/compressed copy: let it supply a tier the first copy lacked.
        const seen = records.get(id);
        if (!seen.tier && !seen.context.firstTier) seen.context = context;
        return;
      }
      const model = turnModels.get(payload.turn_id) || context.model;
      records.set(id, { thread, ts, model, tier: context.tier, context, usage });
      return;
    }
    if (line.type === "event_msg" && payload.type === "thread_settings_applied") {
      const tier = payload.thread_settings?.service_tier;
      if (typeof tier === "string") {
        context.tier = tier;
        if (!context.firstTier) context.firstTier = tier;
      }
      return;
    }
    if (line.type === "event_msg" && payload.type === "token_count") {
      if (context.thread && Number.isFinite(ts)) noteContext(threadOf(context.thread), ts, payload.info);
      const total = readUsage(payload.info?.total_token_usage);
      if (!total || !Number.isFinite(ts)) return;
      const thread = context.thread || context.path;
      if (!totals.has(thread)) totals.set(thread, new Map());
      totals.get(thread).set(`${ts}|${total.total}`, { ts, total, model: context.model, tier: context.tier, context });
    }
  }

  // The prompt size of the latest response and the model's window, both from the log itself.
  function noteContext(info, ts, raw) {
    const window = Number.isFinite(raw?.model_context_window) && raw.model_context_window > 0 ? raw.model_context_window : null;
    if (window) info.window = window;
    const last = readUsage(raw?.last_token_usage);
    if (!last || (info.context && info.context.ts > ts)) return;
    info.context = { ts, tokens: last.total || last.input + last.output, window: window || info.window };
  }

  // Fallback for threads without token_usage_record: increases of the cumulative total.
  function fallbackEvents(sinceMs, isImported) {
    const out = [];
    for (const [thread, observations] of totals) {
      if (threadsWithRecords.has(thread) || isImported(thread)) continue;
      const ordered = [...observations.values()].sort((a, b) => a.ts - b.ts || a.total.total - b.total.total);
      let previous = null;
      for (const observation of ordered) {
        if (previous && observation.total.total <= previous.total.total) continue; // repeated total
        if (observation.ts >= sinceMs) {
          const delta = subtractUsage(observation.total, previous?.total);
          if (delta.total > 0) out.push(codexEvent({ ts: observation.ts, model: observation.model, tier: observation.tier || observation.context.firstTier, usage: delta, thread }));
        }
        previous = observation;
      }
    }
    return out;
  }

  async function scan(sinceMs) {
    const present = [];
    for (const dir of dirs) {
      if (await fs.stat(dir).then((info) => info.isDirectory(), () => false)) present.push(dir);
    }
    if (!present.length) return { found: false, events: [], all: [], threads: new Map(), names: new Map() };

    const live = new Set();
    for (const dir of present) {
      const changed = await listChangedFiles(dir, { fs, accept: (name) => ROLLOUT.test(name), sinceMs });
      for (const file of changed) {
        live.add(file.path);
        const compressed = file.path.endsWith(".zst");
        const previous = files.get(file.path);
        const plan = planRead(file, previous, compressed);
        if (!plan) continue;
        const context = plan.fresh
          ? { path: file.path, thread: null, model: null, tier: null, firstTier: null, mtimeMs: file.mtimeMs }
          : previous.context;
        context.mtimeMs = file.mtimeMs;
        if (context.thread) threadOf(context.thread).files.set(file.path, file.mtimeMs);
        try {
          const { offset } = await readLines(file.path, { start: plan.start, compressed, fs, onLine: (buffer) => handleLine(context, buffer) });
          files.set(file.path, { size: file.size, mtimeMs: file.mtimeMs, ino: file.ino, offset, context });
        } catch {
          files.delete(file.path);
        }
      }
    }
    for (const known of files.keys()) if (!live.has(known)) files.delete(known);
    for (const info of threads.values()) for (const known of info.files.keys()) if (!live.has(known)) info.files.delete(known);

    const imported = await readImportedThreads(codexHome, fs);
    // Imported transcripts have no turn context and only a synthetic total with an empty breakdown.
    const isImported = (thread) => imported.has(thread) || (!threadsWithTurns.has(thread) && [...(totals.get(thread)?.values() || [])]
      .every((o) => o.total.input === 0 && o.total.output === 0));

    const all = [];
    for (const record of records.values()) {
      if (record.thread && imported.has(record.thread)) continue;
      all.push(codexEvent({ ...record, tier: record.tier || record.context.firstTier }));
    }
    all.push(...fallbackEvents(-Infinity, isImported));
    const visibleThreads = new Map([...threads].filter(([id]) => !imported.has(id) && (threadsWithTurns.has(id) || threadsWithRecords.has(id))));
    return { found: true, events: all.filter((event) => event.ts >= sinceMs), all, threads: visibleThreads, names: await readThreadNames(codexHome, fs) };
  }

  return { scan };
}

module.exports = { createCodexLogReader, codexHomeDir, readUsage };
