"use strict";

// Plan limits, and the list of ChatGPT's cloud sessions, read from the tools' websites with the
// sign-in the user made inside Token Guardian (see src/webSignIn.js). `getJson(path, headers)` returns `{ status, body }` and is injected, so
// tests never touch the network. Nothing here stores or returns ids, tokens or emails: the
// organization id and the short-lived access token are used for the next request and dropped.

const { createHash } = require("node:crypto");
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

// ---- Cloud sessions ----
// ChatGPT chats and Codex cloud tasks run on OpenAI's servers and leave no log on this Mac. The
// website lists them with a title and times but reports no token count or cost for them (checked
// 2026-12-03), so a row has neither: unknown stays unknown. Only the two list endpoints are read,
// never a conversation itself. The server's ids are hashed on the way in: a row needs a stable key
// and nothing needs the id.
const CHAT_PAGE = 28; // what the website itself asks for
const TASK_PAGE = 20;
const RUNNING = new Set(["in_progress", "running"]);
const TITLE_MAX = 200;

// Seconds since 1970 (tasks) or an ISO string (chats); anything else is unknown.
function toMs(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.round(value < 1e12 ? value * 1000 : value);
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function cloudRow(kind, item, updated, created, live) {
  if (typeof item?.id !== "string" || !item.id) return null;
  const lastActivityAt = toMs(updated);
  if (lastActivityAt === null) return null;
  const title = typeof item.title === "string" && item.title.trim() ? item.title.trim().slice(0, TITLE_MAX) : null;
  return {
    id: `cloud-${createHash("sha256").update(`${kind}:${item.id}`).digest("hex").slice(0, 16)}`,
    tool: "codex", cloud: true, kind, title, live, statusSince: null, startedAt: toMs(created), lastActivityAt,
  };
}

// The status of a task's latest turn; the key that holds it is not relied on.
function taskRunning(task) {
  const display = task?.task_status_display;
  const turn = display && typeof display === "object" ? Object.values(display).find((value) => value && typeof value === "object" && "turn_status" in value) : null;
  return RUNNING.has(turn?.turn_status);
}

// `since`: only sessions used at or after this time (the Sessions tab's 7 days).
async function fetchCodexCloudSessions({ getJson, since = -Infinity, now = Date.now }) {
  const failed = (status) => ({ status: failure(status).status, list: [] });
  const get = (path, headers) => getJson(path, headers).catch(() => ({ status: 0, body: null }));
  const auth = await get("/api/auth/session");
  if (auth.status !== 200) return failed(auth.status);
  const token = auth.body?.accessToken;
  if (typeof token !== "string" || !token) return { status: STATUS.expired, list: [] };
  const headers = { Authorization: `Bearer ${token}` };
  const [chats, tasks] = await Promise.all([
    get(`/backend-api/conversations?offset=0&limit=${CHAT_PAGE}&order=updated`, headers),
    get(`/backend-api/wham/tasks/list?limit=${TASK_PAGE}`, headers),
  ]);
  if (chats.status !== 200 && tasks.status !== 200) return failed(chats.status);
  const items = (response) => (response.status === 200 && Array.isArray(response.body?.items) ? response.body.items : []);
  const rows = [
    ...items(chats).filter((chat) => chat?.is_archived !== true).map((chat) => cloudRow("chat", chat, chat.update_time, chat.create_time, null)),
    ...items(tasks).filter((task) => task?.archived !== true).map((task) => cloudRow("task", task, task.updated_at, task.created_at, taskRunning(task) ? "working" : null)),
  ].filter(Boolean);
  const list = rows.filter((row) => row.live || row.lastActivityAt >= since)
    .sort((a, b) => Number(Boolean(b.live)) - Number(Boolean(a.live)) || b.lastActivityAt - a.lastActivityAt);
  // A full page that is all inside the window means older chats of the window may be missing.
  const chatRows = rows.filter((row) => row.kind === "chat");
  const truncated = items(chats).length >= CHAT_PAGE && chatRows.every((row) => row.lastActivityAt >= since);
  return { status: STATUS.ok, list, truncated, fetchedAt: new Date(now()).toISOString() };
}

module.exports = { fetchClaudeWebLimits, fetchCodexWebLimits, fetchCodexCloudSessions };
