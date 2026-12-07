"use strict";

const { STATUS, providerResult } = require("./limits");
const { fetchClaudeLimits } = require("./providers/claude");
const { fetchCodexLimits } = require("./providers/codex");

const PROVIDERS = [
  ["claude", fetchClaudeLimits],
  ["codex", fetchCodexLimits],
];

// One provider failing never hides the others. `deps.override` ({ claude?: fn, codex?: fn }) replaces a
// tool's reader, e.g. with the website sign-in; the replaced reader is then not called at all. Today's token usage comes from `deps.getUsage`
// (a usage tracker that never waits long on the local logs); without it, `usage` is null.
async function collectStatus(deps = {}) {
  const now = deps.now || Date.now;
  const usage = deps.getUsage
    ? Promise.resolve().then(deps.getUsage).catch(() => ({ status: "unavailable" }))
    : Promise.resolve(null);
  const providers = await Promise.all(PROVIDERS.map(async ([name, fetchLimits]) => {
    try {
      return await (deps.override?.[name] || fetchLimits)({ ...deps, now });
    } catch {
      return providerResult(name, { status: STATUS.unavailable, detail: "unexpected error" }, now);
    }
  }));
  return { providers, usage: await usage, generatedAt: new Date(now()).toISOString() };
}

module.exports = { collectStatus };
