"use strict";

// Plan limits read from the tools' websites with the sign-in the user made inside Token Guardian
// (see src/webSignIn.js). `getJson(path, headers)` returns `{ status, body }` and is injected, so
// tests never touch the network. Nothing here stores or returns ids, tokens or emails: the
// organization id and the short-lived access token are used for the next request and dropped.

const { STATUS, planLabel, providerResult } = require("../limits");
const { mapClaudeUsage } = require("./claude");
const { mapWhamUsage } = require("./codex");

function failure(status) {
  if (status === 401) return { status: STATUS.expired };
  if (status === 403) return { status: STATUS.unavailable, detail: "the website refused the request" };
  if (status === 429) return { status: STATUS.throttled };
  return { status: STATUS.unavailable, detail: `HTTP ${status}` };
}

async function attempt(name, source, now, work) {
  const result = (fields) => providerResult(name, { source, ...fields }, now);
  try {
    return result(await work());
  } catch (error) {
    return result({ status: STATUS.unavailable, detail: error?.name === "TimeoutError" ? "timeout" : "network" });
  }
}

// An account can belong to several organizations (a paid plan, a free personal one, an API one).
// The one with a paid chat plan is the one whose limits matter; otherwise the first with chat.
const PAID = ["claude_max", "claude_pro", "raven"];
const has = (org, capability) => Array.isArray(org?.capabilities) && org.capabilities.includes(capability);
function pickOrganization(list) {
  const chat = list.filter((org) => has(org, "chat"));
  return chat.find((org) => PAID.some((capability) => has(org, capability))) || chat[0] || list[0];
}

// The plan is only named when the site says so in a field we know; otherwise it stays unknown.
function claudePlan(org) {
  if (has(org, "claude_max")) return planLabel("max");
  if (has(org, "claude_pro")) return planLabel("pro");
  if (has(org, "raven")) return planLabel(org.raven_type); // "team" or "enterprise"
  return null;
}

function fetchClaudeWebLimits({ getJson, now = Date.now }) {
  return attempt("claude", "claude-web", now, async () => {
    const orgs = await getJson("/api/organizations");
    if (orgs.status !== 200) return failure(orgs.status);
    const list = Array.isArray(orgs.body) ? orgs.body : [];
    const org = pickOrganization(list);
    if (typeof org?.uuid !== "string" || !/^[0-9a-f-]{8,64}$/i.test(org.uuid)) return { status: STATUS.unavailable, detail: "no account found" };
    const plan = claudePlan(org);
    const usage = await getJson(`/api/organizations/${org.uuid}/usage`);
    if (usage.status !== 200) return { ...failure(usage.status), plan };
    const windows = mapClaudeUsage(usage.body);
    if (!windows.length) return { status: STATUS.unavailable, plan, detail: "no usage windows" };
    return { status: STATUS.ok, plan, windows };
  });
}

function fetchCodexWebLimits({ getJson, now = Date.now }) {
  return attempt("codex", "chatgpt-web", now, async () => {
    const auth = await getJson("/api/auth/session");
    if (auth.status !== 200) return failure(auth.status);
    const token = auth.body?.accessToken;
    // A signed-out browser gets an empty document here, not an error.
    if (typeof token !== "string" || !token) return { status: STATUS.expired };
    const usage = await getJson("/backend-api/wham/usage", { Authorization: `Bearer ${token}` });
    if (usage.status !== 200) return failure(usage.status);
    const windows = mapWhamUsage(usage.body, now);
    if (!windows.length) return { status: STATUS.unavailable, detail: "no usage windows" };
    return { status: STATUS.ok, windows, plan: planLabel(usage.body?.plan_type) };
  });
}

module.exports = { fetchClaudeWebLimits, fetchCodexWebLimits };
