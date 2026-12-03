"use strict";

// Pure helpers for the Sessions tab: filtering, search and model names. Loaded by the window as a
// plain script and by the tests through require(). Search runs only on this Mac, over what the
// window already has.
(function expose(root) {
  // Search words for each tool (displayed names live in COPY in app.js).
  const TOOL_WORDS = { claude: "claude code", codex: "codex" };
  const LIVE_STATES = new Set(["busy", "idle", "working", "recent"]);
  const ID_PREFIX_MIN = 3;

  // "claude-opus-5-5" -> "Opus 5.5", "claude-haiku-4-5-20251001" -> "Haiku 4.5"; others unchanged.
  function formatModel(model) {
    if (typeof model !== "string" || !model) return null;
    const match = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[[^\]]*\])?$/.exec(model);
    if (!match) return model;
    const family = match[1][0].toUpperCase() + match[1].slice(1);
    return match[3] ? `${family} ${match[2]}.${match[3]}` : `${family} ${match[2]}`;
  }

  function matchesFilter(session, filter) {
    if (filter === "live") return LIVE_STATES.has(session.live);
    if (filter === "claude" || filter === "codex") return session.tool === filter;
    return true;
  }

  // Every word must match the title, project, a model, the tool, or the start of the session id.
  function matchesSearch(session, query) {
    const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const models = [session.model, ...(session.models || [])].filter(Boolean);
    const haystack = [session.title, session.project, TOOL_WORDS[session.tool], session.tool, ...models, ...models.map(formatModel)]
      .filter(Boolean).join("\n").toLowerCase();
    const id = String(session.id || "").toLowerCase();
    return words.every((word) => haystack.includes(word) || (word.length >= ID_PREFIX_MIN && id.startsWith(word)));
  }

  function visibleSessions(list, { filter = "all", query = "" } = {}) {
    return (list || []).filter((session) => matchesFilter(session, filter) && matchesSearch(session, query));
  }

  // How a row shows its cost: none (no requests, or totals unknown), unknown (nothing priced),
  // partial (some tokens have no price, so the sum is a lower bound) or full.
  function costState(session) {
    if (!session.requests) return "none";
    if (session.costUSD === null) return "unknown";
    return session.unpricedTokens > 0 ? "partial" : "full";
  }

  // Plain-language "Runs in" text from COPY's per-tool labels; null (row hidden) for raw values we
  // don't know, so internal names like "codex_cli_rs" never show.
  function entrypointLabel(session, labels) {
    const own = labels && Object.prototype.hasOwnProperty.call(labels, session.tool) ? labels[session.tool] : null;
    return own && typeof session.entrypoint === "string" && Object.prototype.hasOwnProperty.call(own, session.entrypoint) ? own[session.entrypoint] : null;
  }

  const api = { formatModel, matchesFilter, matchesSearch, visibleSessions, costState, entrypointLabel };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SessionsModel = api;
})(typeof window !== "undefined" ? window : globalThis);
