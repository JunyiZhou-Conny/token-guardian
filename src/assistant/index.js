"use strict";

// The assistant as the main process (and scripts/capture.js) uses it:
//
//   const assistant = createAssistant({ getSessions, getStatus, settings, demo, deps });
//
//   getSessions()  the current sessions, `{ list: [...] }` or an array (may return a promise). The
//                  internal list is fine: only public fields and ids are read here.
//   getStatus()    the latest status (`{ providers, usage }`) or null (may return a promise)
//   settings       { get(), set(patch) } from src/settings.js; left out = in memory only
//   demo           true: never start Claude; answers come from `demoAssistant` with source "demo"
//   deps           { now, spawn, exists, env, home, timeoutMs } passed on to askClaude; tests only
//
// It returns three async functions whose results are exactly the IPC replies:
//
//   state()  ->  "assistant:get"
//     { insights: [{ id, severity, kind, sessionId, actions, data, session: { id, title, tool } | null }],
//       settings: { aiEnabled, shareNames },
//       preview }            // pretty-printed snapshot JSON: exactly what an Ask would send
//
//   ask({ question?, preset? })  ->  "assistant:ask"       preset: "wrapUp" | "howLong" | "spend"
//     { ok, source: "ai" | "local" | "demo", answer, sessions: [{ id, title, tool, actions }], sent,
//       code?, costUSD? }
//     - `sent` is true only when the snapshot was handed to Claude Code for this request (also when
//       that call then failed or timed out).
//     - `actions` are from "compact", "handoff", "focus", "resume" ("focus" only if it can work).
//     - ok false: `answer` is null and `code` says why: "aiOff" (typed question while AI answers are
//       off), "empty" (nothing asked), "busy" (another request is running), or askClaude's
//       "notInstalled" | "notSignedIn" | "timeout" | "failed".
//     - The "howLong" preset is always answered on this Mac, with AI answers on or off.
//     - Answers made on this Mac use the real titles even when titles are not shared (nothing is
//       sent); in an AI answer "Session N" is turned back into the title before it is returned.
//     - A preset whose AI call failed is still answered on this Mac: ok true, source "local", and
//       `code` carries the failure so the page can mention it.
//     - `costUSD` (AI answers only) is what Claude Code reported for the call, or null.
//
//   set({ aiEnabled?, shareNames? })  ->  "assistant:set"
//     { aiEnabled, shareNames }
//
// A Claude call happens only inside ask(), only with AI answers on, one at a time; never on a timer.
// What is sent is the snapshot from buildSnapshot and the question, nothing else. The ref -> id map
// stays in this process.

const { buildInsights } = require("./insights");
const { buildSnapshot, localAnswer, PRESETS, PRESET_QUESTIONS } = require("./snapshot");
const { askClaude, cleanQuestion } = require("./ask");
const { createSettings } = require("../settings");
const { demoAssistant } = require("../demo");

const CAN_ACT = {
  compact: () => true,
  handoff: () => true,
  resume: () => true,
  focus: (session) => session.canFocus === true,
};

function createAssistant({ getSessions = () => null, getStatus = () => null, settings = createSettings(), demo = false, deps = {} } = {}) {
  const now = deps.now || Date.now;
  let asking = false;

  async function gather() {
    const [sessions, status] = await Promise.all([
      Promise.resolve().then(getSessions).catch(() => null),
      Promise.resolve().then(getStatus).catch(() => null),
    ]);
    const list = (Array.isArray(sessions) ? sessions : Array.isArray(sessions?.list) ? sessions.list : []).filter((item) => item && typeof item.id === "string");
    const at = now();
    const current = settings.get();
    const insights = buildInsights({ sessions: list, status, now: at });
    const { snapshot, refs } = buildSnapshot({ sessions: list, status, insights, now: at, shareNames: current.shareNames });
    // Answers worked out on this Mac are never sent, so they use the real titles even when titles are
    // not shared. Same sessions, same order, same refs; only `snapshot` is ever sent or previewed.
    const named = current.shareNames ? snapshot : buildSnapshot({ sessions: list, status, insights, now: at, shareNames: true }).snapshot;
    return { list, insights, snapshot, named, refs, settings: current };
  }

  const brief = (session) => ({ id: session.id, title: session.title ?? null, tool: session.tool });

  // [{ ref | id, actions }] -> [{ id, title, tool, actions }] for sessions that still exist.
  function resolve(items, { list, refs }) {
    const out = [];
    for (const item of Array.isArray(items) ? items : []) {
      const id = item.id || refs[item.ref];
      const session = list.find((candidate) => candidate.id === id);
      if (!session || out.some((seen) => seen.id === session.id)) continue;
      const actions = (Array.isArray(item.actions) ? item.actions : []).filter((action) => CAN_ACT[action]?.(session));
      out.push({ ...brief(session), actions });
    }
    return out;
  }

  async function state() {
    const context = await gather();
    return {
      insights: context.insights.map((insight) => {
        const session = insight.sessionId ? context.list.find((item) => item.id === insight.sessionId) : null;
        return { ...insight, session: session ? brief(session) : null };
      }),
      settings: context.settings,
      preview: JSON.stringify(context.snapshot, null, 2),
    };
  }

  // With titles not shared the model only knows "Session N". Its answer is shown on this Mac, so the
  // real names go back in here (N is the ref number); the model never sees them.
  function restoreNames(text, { named, settings: current }) {
    if (current.shareNames) return text;
    return text.replace(/"?\bSession (\d+)\b"?/g, (match, number) => {
      const row = named.sessions[Number(number) - 1];
      if (!row) return match;
      return row.title ? `"${row.title}"` : row.project ? `the session in ${row.project}` : match;
    });
  }

  const refused = (code, source = "local") => ({ ok: false, source, answer: null, sessions: [], sent: false, code });

  async function answer(request) {
    const preset = PRESETS.includes(request?.preset) ? request.preset : null;
    const question = preset ? PRESET_QUESTIONS[preset] : cleanQuestion(request?.question);
    if (!question) return refused("empty");
    const context = await gather();

    if (demo) {
      const canned = demoAssistant({ preset, question });
      return { ok: true, source: "demo", answer: canned.answer, sessions: resolve(canned.sessions, context), sent: false };
    }
    const local = () => {
      const result = localAnswer(preset, context.named);
      return { ok: true, source: "local", answer: result.answer, sessions: resolve(result.sessions, context), sent: false };
    };
    if (!context.settings.aiEnabled) return preset ? local() : refused("aiOff");
    // "How long" is plain arithmetic on times this Mac already has: nothing to ask a model for.
    if (preset === "howLong") return local();

    const reply = await askClaude({ question, snapshot: context.snapshot, deps });
    if (reply.ok) {
      return { ok: true, source: "ai", answer: restoreNames(reply.answer, context), sessions: resolve(reply.sessions, context), sent: true, costUSD: reply.costUSD };
    }
    const sent = reply.code !== "notInstalled"; // nothing left this Mac if Claude Code never started
    if (preset) return { ...local(), sent, code: reply.code };
    return { ...refused(reply.code, "ai"), sent };
  }

  async function ask(request) {
    if (asking) return refused("busy");
    asking = true;
    try {
      return await answer(request);
    } catch {
      return refused("failed");
    } finally {
      asking = false;
    }
  }

  async function set(patch) {
    return settings.set(patch);
  }

  return { state, ask, set };
}

module.exports = { createAssistant };
