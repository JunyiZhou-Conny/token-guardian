"use strict";

// All user-facing text lives here.
const COPY = {
  title: "Token Guardian",
  refresh: "Refresh",
  quit: "Quit",
  demo: "Demo data — not your real usage.",
  loading: "Checking usage…",
  providers: { claude: "Claude Code", codex: "Codex" },
  status: {
    notConfigured: { claude: "Not signed in. Run `claude` and log in.", codex: "Not signed in. Open Codex and log in with ChatGPT." },
    expired: { claude: "Sign-in expired. Run `claude` once to refresh it.", codex: "Sign-in expired. Open Codex once to refresh it." },
    throttled: "Usage service is busy. Showing again at the next refresh.",
    unavailable: "Couldn't load usage",
  },
  sources: { oauth: "via Claude Code sign-in", chatgpt: "via Codex sign-in", "codex-cli": "via Codex app", demo: "demo" },
  used: (pct) => `${pct}% used`,
  left: (pct) => `${pct}% left`,
  resetsIn: (text) => `Reset ${text}`,
  resetUnknown: "Reset time unknown",
  resetPassed: "Reset — updating soon",
  notStarted: "Not started",
  updated: (text) => `Updated ${text}`,
  justNow: "just now",
  minutesAgo: (m) => `${m} min ago`,
  today: {
    title: "Today",
    tokens: (text) => `${text} tokens`,
    cost: (text) => `≈ ${text} at API prices`,
    costUnknown: "Cost unknown for these models",
    unpriced: (text) => ` + ${text} tokens not priced`,
    loading: "Counting today's tokens…",
    noLogs: "No Claude Code or Codex logs on this Mac yet.",
    unavailable: "Couldn't read today's logs.",
    card: (tokens, cost) => (cost ? `Today: ${tokens} tokens · ${cost}` : `Today: ${tokens} tokens`),
    cardUnpriced: (text) => ` + ${text} not priced`,
    cardNoLogs: "Today: no local logs found",
    cardUnavailable: "Today: couldn't read the logs",
    footnote: (date) => `Cost at standard API prices as of ${date}. Claude counts plan requests only.`,
  },
  tabs: { label: "Views", limits: "Limits", sessions: "Sessions" },
  sessions: {
    filterLabel: "Filter sessions",
    filters: { all: "All", live: "Live", claude: "Claude", codex: "Codex" },
    search: "Search sessions",
    searchPlaceholder: "Search title, project, model or id",
    loading: "Reading sessions…",
    empty: "No sessions in the last 7 days.",
    noMatch: "No sessions match.",
    noLogs: "No Claude Code or Codex logs on this Mac yet.",
    unavailable: "Couldn't read the session logs.",
    untitled: "Untitled session",
    live: { busy: "Working", idle: "Idle", working: "Working", recent: "Active in the last 30 min" },
    notLive: "Not running",
    ago: { minutes: (n) => `${n} min ago`, hours: (n) => `${n} h ago`, days: (n) => `${n} d ago` },
    justNow: "just now",
    context: (pct) => `${pct}% context`,
    contextUnknown: "context unknown",
    perHour: (text) => `${text}/h`,
    perHourUnknown: "cost/h unknown",
    cacheLeft: (minutes) => `cache ~${minutes} min`,
    cacheExpired: "cache expired",
    costUnknown: "cost unknown",
    // A partial sum: some tokens have no price.
    costPartial: (money) => `${money}+`,
    costPartialLabel: (money, tokens) => `at least ${money}; ${tokens} tokens not priced`,
    noActivity: "no requests in the last 7 days",
    totalsUnknown: "usage unknown: couldn't read the logs",
    toolUnavailable: { claude: "Couldn't read the Claude Code logs.", codex: "Couldn't read the Codex logs." },
    // "Runs in", per tool. Values not listed here are not shown.
    entrypoints: {
      claude: {
        cli: "Command line", "claude-vscode": "VS Code or Cursor", "claude-desktop": "Claude desktop app",
        "sdk-cli": "Agent SDK", "sdk-ts": "Agent SDK", "sdk-py": "Agent SDK",
      },
      codex: {
        "Codex Desktop": "Codex app", codex_work_desktop: "Codex app", "codex-tui": "Codex CLI", codex_cli_rs: "Codex CLI",
        codex_exec: "Codex CLI (codex exec)", codex_vscode: "Codex in VS Code",
      },
    },
    details: {
      started: "Started",
      replies: "Replies",
      tokens: "Tokens",
      tokenTypes: (t) => `${t.input} input · ${t.output} output · ${t.cacheRead} cache read · ${t.cacheWrite} cache write`,
      cost: "Cost (API prices)",
      unpriced: (text) => ` + ${text} tokens not priced`,
      context: "Context",
      contextOf: (used, window, pct) => `${used} of ${window} tokens (${pct}%)`,
      contextNoWindow: (used) => `${used} tokens; window unknown`,
      unknown: "unknown",
      subagents: "Subagents",
      compactions: "Compactions",
      models: "Models",
      where: "Runs in",
      id: "Session id",
    },
    buttons: { resume: "Copy resume command", focus: "Go to session", compact: "Copy /compact", handoff: "Copy hand-off prompt" },
    handoffPrompt: "Summarize what we've done in this session, the current state, open decisions and the next steps, so I can continue in a fresh session.",
    results: {
      copied: "Copied to the clipboard",
      tab: (app) => `Brought ${app} forward`,
      permissionPending: (app) => `Still waiting for permission to control ${app}. Answer the macOS prompt, then try again.`,
      app: (app) => `Brought ${app} forward`,
      appOnly: (app) => `Brought ${app} forward (couldn't pick the tab)`,
      notFound: "Couldn't find the window",
      notLive: "This session isn't running",
      unsupported: "Codex sessions can only be resumed",
      demo: "Not available with demo data",
      invalid: "Couldn't copy that",
    },
    footnote: (date) => `Last 7 days · cost at standard API prices as of ${date}. Claude counts plan requests only.`,
  },
};

const $ = (id) => document.getElementById(id);
const { formatModel, visibleSessions, costState, entrypointLabel } = window.SessionsModel;
let status = null;
let sessions = null;
// busy: "<id>:<action>" of buttons waiting on the main process. results: the last button result
// per session id, so it survives the list being rebuilt.
const view = { tab: "limits", filter: "all", query: "", expanded: new Set(), busy: new Set(), results: new Map() };

function formatDuration(ms) {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function formatTokens(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}K`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(n);
}

function formatMoney(usd) {
  if (usd > 0 && usd < 0.01) return "< $0.01";
  return usd >= 100 ? `$${Math.round(usd)}` : `$${usd.toFixed(2)}`;
}

function ageText(iso) {
  const age = Date.now() - Date.parse(iso);
  return age < 60_000 ? COPY.justNow : COPY.minutesAgo(Math.floor(age / 60_000));
}

function resetText(window) {
  if (!window.resetsAt) return window.usedPercent === 0 ? COPY.notStarted : COPY.resetUnknown;
  const remaining = Date.parse(window.resetsAt) - Date.now();
  // The app refreshes shortly after a reset; until then, don't present the old number as current.
  return remaining <= 0 ? COPY.resetPassed : COPY.resetsIn(formatDuration(remaining));
}

function statusText(provider) {
  const entry = COPY.status[provider.status];
  if (!entry) return "";
  const text = typeof entry === "string" ? entry : entry[provider.provider];
  return provider.detail ? `${text} (${provider.detail})` : text;
}

function level(pct) {
  if (pct >= 90) return "high";
  if (pct >= 70) return "mid";
  return "low";
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderWindow(window) {
  const row = el("div", "window");
  const head = el("div", "window-head");
  head.append(el("span", "window-label", window.label), el("span", "window-left", COPY.left(Math.round(window.remainingPercent))));
  const bar = el("div", "bar");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-label", `${window.label} usage`);
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-valuenow", String(Math.round(window.usedPercent)));
  const fill = el("div", `fill ${level(window.usedPercent)}`);
  fill.style.width = `${window.usedPercent}%`;
  bar.append(fill);
  const foot = el("div", "window-foot");
  foot.append(el("span", "", COPY.used(Math.round(window.usedPercent))), el("span", "reset", resetText(window)));
  row.append(head, bar, foot);
  return row;
}

function cardTodayText(today) {
  if (!today) return null;
  if (today.status === "ok") {
    // A partial cost must say what it leaves out.
    const unpriced = today.unpricedTokens && today.costUSD !== null ? COPY.today.cardUnpriced(formatTokens(today.unpricedTokens)) : "";
    return COPY.today.card(formatTokens(today.tokens), today.costUSD === null ? "" : `≈ ${formatMoney(today.costUSD)}${unpriced}`);
  }
  if (today.status === "noLogs") return COPY.today.cardNoLogs;
  if (today.status === "unavailable") return COPY.today.cardUnavailable;
  return null;
}

function renderCard(provider, today) {
  const card = el("article", `card ${provider.status}`);
  const head = el("div", "card-head");
  head.append(el("h2", "", COPY.providers[provider.provider] || provider.provider));
  if (provider.plan) head.append(el("span", "plan", provider.plan));
  card.append(head);
  const meta = [COPY.updated(ageText(provider.fetchedAt)), COPY.sources[provider.source]].filter(Boolean).join(" · ");
  card.append(el("p", "meta", meta));
  for (const window of provider.windows) card.append(renderWindow(window));
  if (provider.status !== "ok" || !provider.windows.length) card.append(el("p", "note", statusText(provider)));
  const todayText = cardTodayText(today);
  if (todayText) card.append(el("p", "card-today", todayText));
  return card;
}

function costText(usage) {
  if (usage.costUSD === null) return usage.tokens ? COPY.today.costUnknown : "";
  const unpriced = usage.unpricedTokens ? COPY.today.unpriced(formatTokens(usage.unpricedTokens)) : "";
  return COPY.today.cost(formatMoney(usage.costUSD)) + unpriced;
}

function renderToday(usage) {
  const box = $("today");
  box.replaceChildren();
  box.hidden = !usage;
  if (!usage) return;
  if (usage.status !== "ok") {
    box.append(el("p", "note", COPY.today[usage.status] || COPY.today.unavailable));
    return;
  }
  const head = el("div", "today-head");
  head.append(el("span", "today-title", COPY.today.title), el("span", "today-tokens", COPY.today.tokens(formatTokens(usage.tokens))));
  box.append(head);
  const cost = costText(usage);
  if (cost) box.append(el("p", "today-cost", cost));
}

function render() {
  const cards = $("cards");
  cards.replaceChildren();
  if (!status) {
    cards.append(el("p", "note", COPY.loading));
    return;
  }
  $("demo").hidden = !status.demo;
  renderToday(status.usage);
  const perTool = status.usage?.status === "ok" ? status.usage.providers : {};
  for (const provider of status.providers) cards.append(renderCard(provider, perTool[provider.provider]));
  $("updated").textContent = status.usage?.status === "ok" ? COPY.today.footnote(status.usage.pricesAsOf) : "";
}

// Busy buttons are marked aria-disabled instead of disabled: disabling the focused button would
// drop keyboard focus to the page.
const isBusy = (button) => button.getAttribute("aria-disabled") === "true";
function setBusy(button, busy) {
  if (busy) button.setAttribute("aria-disabled", "true");
  else button.removeAttribute("aria-disabled");
}

async function load(force = false) {
  setBusy($("refresh"), true);
  try {
    status = await window.tokenMonitor.getStatus({ force });
  } finally {
    setBusy($("refresh"), false);
    render();
  }
}

// ---- Sessions tab ----

function agoText(ms) {
  if (!Number.isFinite(ms)) return null;
  const age = Math.max(0, Date.now() - ms);
  if (age < 60_000) return COPY.sessions.justNow;
  if (age < 3_600_000) return COPY.sessions.ago.minutes(Math.floor(age / 60_000));
  if (age < 86_400_000) return COPY.sessions.ago.hours(Math.floor(age / 3_600_000));
  return COPY.sessions.ago.days(Math.floor(age / 86_400_000));
}

function sessionTitle(session) {
  return session.title || session.project || COPY.sessions.untitled;
}

function sessionCost(session) {
  const cost = el("span", "s-cost");
  const state = costState(session);
  if (state === "unknown") cost.textContent = COPY.sessions.costUnknown;
  if (state === "full") cost.textContent = formatMoney(session.costUSD);
  if (state === "partial") {
    // Never show a partial sum as the whole cost.
    const money = formatMoney(session.costUSD);
    const label = COPY.sessions.costPartialLabel(money, formatTokens(session.unpricedTokens));
    const shown = el("span", "", COPY.sessions.costPartial(money));
    shown.setAttribute("aria-hidden", "true");
    cost.title = label;
    cost.append(shown, el("span", "sr-only", label));
  }
  return cost;
}

function isLive(session) {
  return Boolean(session.live);
}

function contextText(session) {
  return Number.isFinite(session.contextPct) ? COPY.sessions.context(Math.round(session.contextPct)) : COPY.sessions.contextUnknown;
}

function cacheText(session) {
  if (!session.cache) return null;
  const left = session.cache.expiresAt - Date.now();
  if (left > 0) return COPY.sessions.cacheLeft(Math.ceil(left / 60_000));
  return isLive(session) ? COPY.sessions.cacheExpired : null;
}

function rateText(session) {
  if (!isLive(session)) return null;
  return session.costPerHour === null ? COPY.sessions.perHourUnknown : COPY.sessions.perHour(formatMoney(session.costPerHour));
}

function contextBar(session) {
  const bar = el("span", "ctx-bar");
  bar.setAttribute("aria-hidden", "true");
  if (Number.isFinite(session.contextPct)) {
    const fill = el("span", `ctx-fill ${level(session.contextPct)}`);
    fill.style.width = `${Math.min(100, Math.max(0, session.contextPct))}%`;
    bar.append(fill);
  } else {
    bar.classList.add("unknown");
  }
  return bar;
}

function detailRow(list, label, value) {
  list.append(el("dt", "", label), el("dd", "", value));
}

function renderDetails(session, index) {
  const D = COPY.sessions.details;
  const box = el("div", "s-details");
  box.id = `s-details-${index}`;
  const list = el("dl", "s-facts");
  const known = (value, format = String) => (value === null || value === undefined ? D.unknown : format(value));
  if (Number.isFinite(session.startedAt)) detailRow(list, D.started, new Date(session.startedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }));
  detailRow(list, D.replies, known(session.requests));
  const types = session.tokensByType;
  detailRow(list, D.tokens, session.tokens === null || !types ? D.unknown
    : `${formatTokens(session.tokens)} — ${D.tokenTypes({ input: formatTokens(types.input), output: formatTokens(types.output), cacheRead: formatTokens(types.cacheRead), cacheWrite: formatTokens(types.cacheWrite) })}`);
  const unpriced = session.unpricedTokens && session.costUSD !== null ? D.unpriced(formatTokens(session.unpricedTokens)) : "";
  detailRow(list, D.cost, session.costUSD === null ? D.unknown : `${formatMoney(session.costUSD)}${unpriced}`);
  let context = D.unknown;
  if (Number.isFinite(session.contextTokens)) {
    context = session.contextWindow
      ? D.contextOf(formatTokens(session.contextTokens), formatTokens(session.contextWindow), Math.round(session.contextPct))
      : D.contextNoWindow(formatTokens(session.contextTokens));
  }
  detailRow(list, D.context, context);
  detailRow(list, D.subagents, known(session.subagents));
  detailRow(list, D.compactions, known(session.compactions));
  if (session.models.length) detailRow(list, D.models, session.models.map(formatModel).join(", "));
  const where = entrypointLabel(session, COPY.sessions.entrypoints);
  if (where) detailRow(list, D.where, where);
  detailRow(list, D.id, `${session.id.slice(0, 8)}…`);
  box.append(list);

  const buttons = el("div", "s-buttons");
  const B = COPY.sessions.buttons;
  // Announced through #s-announce, which is never rebuilt; this copy is only for the eyes.
  const result = el("p", "s-result", view.results.get(session.id) || "");
  const action = (name, text, run) => {
    const key = `${session.id}:${name}`;
    const button = el("button", "", text);
    button.type = "button";
    button.dataset.action = name;
    button.dataset.id = session.id;
    setBusy(button, view.busy.has(key));
    button.addEventListener("click", async () => {
      if (view.busy.has(key) || isBusy(button)) return;
      view.busy.add(key);
      setBusy(button, true);
      let text;
      try {
        text = resultText(await run());
      } catch {
        text = COPY.sessions.results.notFound;
      } finally {
        view.busy.delete(key);
        setBusy(button, false);
      }
      showResult(session.id, text);
    });
    buttons.append(button);
  };
  action("resume", B.resume, () => window.tokenMonitor.copySessionText({ sessionId: session.id, kind: "resume" }));
  if (session.tool === "claude" && session.canFocus && isLive(session)) action("focus", B.focus, () => window.tokenMonitor.focusSession(session.id));
  action("compact", B.compact, () => window.tokenMonitor.copySessionText({ sessionId: session.id, kind: "compact" }));
  action("handoff", B.handoff, () => window.tokenMonitor.copySessionText({ sessionId: session.id, kind: "handoff", text: COPY.sessions.handoffPrompt }));
  box.append(buttons, result);
  return box;
}

// The list may have been rebuilt while the action ran (every 30 s, or after a rescan), so the result
// is kept per session and the list is redrawn; focus stays on the same button.
function showResult(id, text) {
  view.results.set(id, text);
  if (view.tab === "sessions") renderSessions();
  announce(text);
}

function announce(text) {
  const box = $("s-announce");
  box.textContent = "";
  setTimeout(() => { box.textContent = text; }, 50); // a fresh change, so a repeated text is read again
}

function resultText(outcome) {
  const entry = COPY.sessions.results[outcome?.code] || COPY.sessions.results.notFound;
  return typeof entry === "function" ? entry(outcome.app || "") : entry;
}

function renderSessionRow(session, index) {
  const item = el("li", `s-item${isLive(session) ? " live" : ""}`);
  const row = el("button", "s-row");
  row.type = "button";
  row.dataset.id = session.id;
  row.dataset.action = "toggle";
  const open = view.expanded.has(session.id);
  row.setAttribute("aria-expanded", String(open));
  row.setAttribute("aria-controls", `s-details-${index}`);

  const title = sessionTitle(session);
  const line1 = el("span", "s-line1");
  const dot = el("span", `dot ${session.live || "off"}`);
  dot.setAttribute("aria-hidden", "true");
  const state = session.live ? COPY.sessions.live[session.live] : COPY.sessions.notLive;
  line1.append(dot, el("span", "sr-only", `${state}: `), el("span", "s-title", title), sessionCost(session));

  const parts = [COPY.providers[session.tool] || session.tool, formatModel(session.model), session.project, agoText(session.lastActivityAt)].filter(Boolean);
  const line2 = el("span", "s-line2", parts.join(" · "));

  const line3 = el("span", "s-line3");
  let stats = [contextText(session), rateText(session), cacheText(session)];
  if (session.requests === null) stats = [COPY.sessions.totalsUnknown];
  else if (!session.requests) stats = [COPY.sessions.noActivity];
  line3.append(contextBar(session), el("span", "s-stats", stats.filter(Boolean).join(" · ")));
  row.append(line1, line2, line3);
  row.addEventListener("click", () => {
    if (view.expanded.has(session.id)) {
      view.expanded.delete(session.id);
      view.results.delete(session.id);
    } else {
      view.expanded.add(session.id);
    }
    renderSessions();
  });
  item.append(row);
  if (open) item.append(renderDetails(session, index));
  return item;
}

function renderChips() {
  const chips = $("chips");
  if (chips.childElementCount) {
    for (const chip of chips.children) chip.setAttribute("aria-pressed", String(chip.dataset.filter === view.filter));
    return;
  }
  for (const [filter, label] of Object.entries(COPY.sessions.filters)) {
    const chip = el("button", "chip", label);
    chip.type = "button";
    chip.dataset.filter = filter;
    chip.setAttribute("aria-pressed", String(filter === view.filter));
    chip.addEventListener("click", () => {
      view.filter = filter;
      renderSessions();
    });
    chips.append(chip);
  }
}

// Re-rendering keeps keyboard focus on the same control of the same session.
function renderSessions() {
  renderChips();
  const listBox = $("s-list");
  const note = $("s-note");
  const active = document.activeElement;
  const focusKey = active && listBox.contains(active) ? { id: active.dataset.id, action: active.dataset.action } : null;
  listBox.replaceChildren();
  note.hidden = true;
  $("s-foot").textContent = "";
  if (!sessions || sessions.status === "loading") {
    note.hidden = false;
    note.textContent = COPY.sessions.loading;
    return;
  }
  if (sessions.status !== "ok") {
    note.hidden = false;
    note.textContent = COPY.sessions[sessions.status] || COPY.sessions.unavailable;
    return;
  }
  const shown = visibleSessions(sessions.list, view);
  // One tool's logs failing must not look like that tool had no sessions.
  const messages = Object.entries(sessions.tools || {}).filter(([, value]) => value === "unavailable").map(([tool]) => COPY.sessions.toolUnavailable[tool]).filter(Boolean);
  if (!shown.length) messages.push(sessions.list.length ? COPY.sessions.noMatch : COPY.sessions.empty);
  if (messages.length) {
    note.hidden = false;
    note.textContent = messages.join(" ");
  }
  shown.forEach((session, index) => listBox.append(renderSessionRow(session, index)));
  $("s-foot").textContent = COPY.sessions.footnote(sessions.pricesAsOf);
  if (focusKey?.id) {
    const again = [...listBox.querySelectorAll("button")].find((b) => b.dataset.id === focusKey.id && b.dataset.action === focusKey.action);
    again?.focus();
  }
}

// force: rescan the logs now instead of showing the last scan (the Refresh button).
async function loadSessions({ force = false } = {}) {
  try {
    sessions = await window.tokenMonitor.getSessions({ force });
  } catch {
    sessions = { status: "unavailable", list: [] };
  }
  $("demo").hidden = !(status?.demo || sessions?.demo);
  renderSessions();
}

// ---- Tabs ----

function selectTab(tab, { focus = false } = {}) {
  view.tab = tab;
  for (const name of ["limits", "sessions"]) {
    const button = $(`tab-${name}`);
    const selected = name === tab;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
    $(`view-${name}`).hidden = !selected;
    if (selected && focus) button.focus();
  }
  if (tab === "sessions") loadSessions();
}

$("title").textContent = COPY.title;
$("refresh").textContent = COPY.refresh;
$("quit").textContent = COPY.quit;
$("demo").textContent = COPY.demo;
$("tabs").setAttribute("aria-label", COPY.tabs.label);
$("tab-limits").textContent = COPY.tabs.limits;
$("tab-sessions").textContent = COPY.tabs.sessions;
$("chips").setAttribute("aria-label", COPY.sessions.filterLabel);
$("search").setAttribute("aria-label", COPY.sessions.search);
$("search").placeholder = COPY.sessions.searchPlaceholder;
$("refresh").addEventListener("click", () => {
  if (isBusy($("refresh"))) return;
  load(true);
  if (view.tab === "sessions") loadSessions({ force: true });
});
$("quit").addEventListener("click", () => window.tokenMonitor.quit());
$("tab-limits").addEventListener("click", () => selectTab("limits"));
$("tab-sessions").addEventListener("click", () => selectTab("sessions"));
$("tabs").addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const next = event.key === "Home" ? "limits" : event.key === "End" ? "sessions" : view.tab === "limits" ? "sessions" : "limits";
  selectTab(next, { focus: true });
});
$("search").addEventListener("input", (event) => {
  view.query = event.target.value;
  renderSessions();
});
window.tokenMonitor.onShown(() => load());
window.tokenMonitor.onSessionsUpdated(() => {
  if (view.tab === "sessions") loadSessions();
});
setInterval(() => {
  render(); // keep the countdowns current
  if (view.tab === "sessions") renderSessions();
}, 30_000);
render();
load();
