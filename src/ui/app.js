"use strict";

// All user-facing text lives here.
const COPY = {
  title: "Token Guardian",
  refresh: "Refresh",
  quit: "Quit",
  demo: "Demo data — not your real usage.",
  ranges: { label: "Total for", day: "Day", week: "7 days" },
  unknownNumber: "—",
  loading: "Checking usage…",
  providers: { claude: "Claude Code", codex: "Codex" },
  status: {
    notConfigured: { claude: "Not signed in. Run `claude` and log in.", codex: "Not signed in. Open Codex and log in with ChatGPT." },
    expired: { claude: "Sign-in expired. Run `claude` once to refresh it.", codex: "Sign-in expired. Open Codex once to refresh it." },
    off: "Plan limits are off. Turn them on under Assistant.",
    throttled: "Usage service is busy. Showing again at the next refresh.",
    unavailable: "Couldn't load usage",
  },
  welcome: {
    title: "Welcome to Token Guardian",
    lead: "See what you have left in Claude Code and Codex, and which session is using it.",
    points: [
      ["list", "Reads usage numbers from the logs these tools keep on this Mac."],
      ["check", "Never reads your conversations."],
      ["external", "Sends nothing anywhere, unless you turn on plan limits or AI answers."],
    ],
    limitsLabel: "Show plan limits",
    limitsHint: "Uses the sign-ins Claude Code and Codex keep on this Mac to ask how much is left. macOS may ask once for permission. Nothing is changed.",
    loginLabel: "Open at login",
    start: "Get started",
    foot: "It lives in the menu bar. You can change these later under Assistant.",
  },
  web: {
    label: "Website sign-in (optional)",
    hint: "Off by default: limits come from the sign-in Claude Code and Codex saved on this Mac. Sign in here to read them from claude.ai or chatgpt.com instead. With ChatGPT signed in, the Sessions tab also lists your ChatGPT chats and Codex cloud tasks of the last 7 days (titles and times only, shown here and not saved or sent anywhere).",
    names: { claude: "Claude", codex: "ChatGPT" },
    on: "in use", off: "off",
    signIn: "Sign in", signOut: "Sign out", paste: "Paste cookie", save: "Save", cancel: "Cancel",
    pasteLabel: (name) => `${name} session cookie value (advanced)`,
    pasteFailed: "That value can't be used.",
    expired: "Website sign-in expired. Sign in again in the Assistant tab.",
  },
  limitsSwitch: { label: "Plan limits", hint: "Off: local logs only, no sign-ins are read." },
  sources: { oauth: "via Claude Code sign-in", chatgpt: "via Codex sign-in", "codex-cli": "via Codex app", "claude-web": "via claude.ai sign-in", "chatgpt-web": "via chatgpt.com sign-in", demo: "demo" },
  left: (pct) => `${pct}% left`,
  resetsIn: (text) => `Reset ${text}`,
  resetUnknown: "Reset time unknown",
  resetPassed: "Reset — updating soon",
  notStarted: "Not started",
  updated: (text) => `Updated ${text}`,
  justNow: "just now",
  minutesAgo: (m) => `${m}m ago`,
  today: {
    label: "Total tokens",
    unread: (n) => (n === 1 ? "1 session couldn't be read" : `${n} sessions couldn't be read`),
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
  tabs: { label: "Views", limits: "Limits", sessions: "Sessions", assistant: "Assistant" },
  assistant: {
    now: "Now",
    attention: "Needs attention",
    ask: "Ask",
    loading: "Checking sessions…",
    unavailable: "Couldn't check the sessions.",
    nowEmpty: "No sessions are running.",
    nowMore: (n) => `+ ${n} open but idle for over an hour`,
    nowQuiet: (n) => `Nothing active in the last hour. ${n} open ${n === 1 ? "session is" : "sessions are"} idle.`,
    attentionEmpty: "Nothing needs attention.",
    contextShort: (pct) => `${pct}%`,
    contextLabel: (pct) => `${pct}% of the context is used`,
    severity: { warn: "Warning: ", info: "Note: " },
    limitName: (tool, label) => `${tool} ${label} limit`,
    // Each sentence continues after the session's title (or the limit's name).
    insights: {
      contextFull: (d) => ` is ${d.pct}% full. Compact it or hand off.`,
      burnRate: (d) => ` is spending ${d.rate}/h right now.`,
      cacheExpiring: (d) => ` is idle and its cache ends in ${d.minutes}m. Reply before then, or the next one costs full price.`,
      coldAndFull: (d) => ` went cold at ${d.pct}% full. The next reply costs full price. Hand off instead.`,
      limitLow: (d) => (d.reset ? ` has ${d.left}% left. Resets in ${d.reset}.` : ` has ${d.left}% left.`),
      topSpender: (d) => ` is ${d.share}% of today's spend (${d.cost} of ${d.total}).`,
    },
    // Short labels for the buttons on a card; the full text is the button's title and aria-label.
    buttons: { compact: "/compact", handoff: "Hand-off", focus: "Go to session", resume: "Resume" },
    presetLabel: "Questions answered from the numbers",
    presets: { wrapUp: "What to wrap up?", howLong: "How long?", spend: "Today's spend?" },
    questions: { wrapUp: "Which session should I wrap up?", howLong: "How long has each one been running?", spend: "Where did today's spend go?" },
    inputLabel: "Ask about your sessions",
    inputOff: "Typed questions need AI answers",
    send: "Ask",
    thinking: "Working it out…",
    thinkingAi: "Asking Claude Haiku…",
    sources: {
      local: "Answered on this Mac",
      ai: "Answered by Claude Haiku via your Claude Code",
      demo: "Demo answer, nothing was sent",
    },
    fallback: (reason) => `${reason} This answer was worked out on this Mac instead.`,
    errors: {
      aiOff: "Typed questions need AI answers.",
      empty: "Type a question first.",
      busy: "Still answering the last question.",
      notInstalled: "Couldn't find Claude Code on this Mac.",
      notSignedIn: "Claude Code isn't signed in. Run `claude` once and log in.",
      timeout: "Claude Code took longer than 60 seconds.",
      failed: "Claude Code couldn't answer.",
    },
    turnOn: "Turn on AI answers",
    aiLabel: (on) => `AI answers: ${on ? "on" : "off"}`,
    aiHint: "Uses your Claude Code sign-in and a little of your plan, only when you press Ask.",
    namesLabel: "Include session titles",
    namesHint: "Off: sent as “Session 1”, no project names.",
    sentLabel: "See exactly what's sent",
    sentNote: (on) => (on ? "Numbers and titles only, never chat text." : "Nothing is sent while AI answers are off."),
    previewLabel: "The data that is sent",
  },
  windowUsage: (label, used) => `${label}: ${used}% used`,
  sessions: {
    filterLabel: "Filter sessions",
    filters: { all: "All", live: "Live", claude: "Claude", codex: "Codex", cloud: "Cloud" },
    searchLabel: "Search title, project, model or id",
    searchPlaceholder: "Search",
    loading: "Reading sessions…",
    empty: "No sessions in the last 7 days.",
    noMatch: "No sessions match.",
    cloudNote: "Cloud sessions (the ones that run on OpenAI's or Anthropic's servers) leave no log on this Mac. Sign in to chatgpt.com in the Assistant tab to list ChatGPT's by title and time. Their use still shows in Limits.",
    // Sessions that run on OpenAI's servers, listed from chatgpt.com: a title and a time, nothing more.
    cloud: {
      heading: (n) => `On OpenAI's servers · ${n}`,
      hint: "From chatgpt.com: titles and times only. OpenAI reports no tokens or cost per session, so these are not in the totals.",
      truncated: "Only the most recent chats are listed.",
      kinds: { chat: "ChatGPT chat", task: "Codex cloud task" },
      noUsage: "no usage data",
      failed: {
        expired: "The chatgpt.com sign-in expired, so cloud sessions can't be listed.",
        throttled: "chatgpt.com asked to slow down; cloud sessions will be listed again shortly.",
        unavailable: "Couldn't read the cloud sessions from chatgpt.com.",
      },
    },
    noLogs: "No Claude Code or Codex logs on this Mac yet.",
    unavailable: "Couldn't read the session logs.",
    untitled: "Untitled session",
    // The state at the end of a row's second line; `time` is null when the start isn't known.
    state: {
      working: (time) => (time ? `working ${time}` : "working"),
      idle: (time) => (time ? `idle ${time}` : "idle"),
      recent: (time) => (time ? `active ${time} ago` : "active recently"),
      ended: (time) => (time ? `${time} ago` : "not running"),
    },
    underMinute: "<1m",
    summary: {
      working: (n) => `${n} working`,
      idle: (n) => `${n} idle`,
      recent: (n) => `${n} recent`,
      rate: (money) => `${money}/h now`,
      none: "No sessions are running",
    },
    context: (pct) => `${pct}% context`,
    contextUnknown: "context unknown",
    perHour: (text) => `${text}/h`,
    perHourUnknown: "cost/h unknown",
    cacheLeft: (time) => `cache ${time}`,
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
const { formatModel, visibleSessions, costState, entrypointLabel, sessionState, liveSummary, sumSessions } = window.SessionsModel;
let status = null;
let sessions = null;
// busy: "<id>:<action>" of buttons waiting on the main process. results: the last button result
// per session id, so it survives the list being rebuilt.
// states: each row's last drawn state (working, idle…), to fade a change in.
const view = { tab: "limits", range: "day", filter: "all", query: "", expanded: new Set(), busy: new Set(), results: new Map(), states: new Map() };

function formatDuration(ms) {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function formatAge(ms) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes}m`;
  return minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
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
  if (provider.status === "expired" && /-web$/.test(provider.source || "")) return COPY.web.expired;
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

function icon(name, extra) {
  const node = el("span", `icon icon-${name}${extra ? ` ${extra}` : ""}`);
  node.setAttribute("aria-hidden", "true");
  return node;
}

// The provider icon of a session. While the session is working it turns and breathes; rows are
// rebuilt often (search, 30 s tick), so the animation is started at the place the wall clock says it
// should be at, not from zero each time. The two delays match "spin, breathe" in styles.css.
function sessionIcon(tool, working) {
  const node = icon(tool, `s-icon${working ? " working" : ""}`);
  if (working) {
    const t = Date.now();
    node.style.animationDelay = `-${t % (tool === "codex" ? 12000 : 9000)}ms, -${t % 2600}ms`;
  }
  return node;
}

// The bar shows what is left; it turns amber under 30% left and red under 10% left.
function leftLevel(left) {
  if (left < 10) return "high";
  if (left < 30) return "mid";
  return "";
}

function renderWindow(window) {
  const row = el("div", "window");
  const left = Math.max(0, Math.min(100, window.remainingPercent));
  const head = el("div", "window-head");
  const label = el("span", "window-label", window.label);
  label.title = window.label;
  head.append(label, el("span", "window-left", COPY.left(Math.round(window.remainingPercent))));
  const bar = el("div", "bar");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-label", COPY.windowUsage(window.label, Math.round(window.usedPercent)));
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-valuenow", String(Math.round(window.usedPercent)));
  const fill = el("div", `fill ${leftLevel(left)}`.trim());
  fill.style.width = `${left}%`;
  bar.append(fill);
  row.append(head, bar, el("div", "window-foot", resetText(window)));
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

const TWO_COLUMN_LABEL = 12;

function renderCard(provider, today) {
  const card = el("article", `prov ${provider.provider} ${provider.status}`);
  const head = el("div", "prov-head");
  head.append(icon(provider.provider, "prov-icon"), el("h2", "", COPY.providers[provider.provider] || provider.provider));
  if (provider.plan) head.append(el("span", "plan", provider.plan));
  card.append(head);
  const meta = [COPY.updated(ageText(provider.fetchedAt)), COPY.sources[provider.source]].filter(Boolean).join(" · ");
  card.append(el("p", "meta", meta));
  if (provider.windows.length) {
    // Side by side only when both labels are short enough to be read in half the width.
    const two = provider.windows.length === 2 && provider.windows.every((window) => String(window.label).length <= TWO_COLUMN_LABEL);
    const windows = el("div", `windows${two ? " two" : ""}`);
    for (const window of provider.windows) windows.append(renderWindow(window));
    card.append(windows);
  }
  if (provider.status !== "ok" || !provider.windows.length) card.append(el("p", "note", statusText(provider)));
  const todayText = cardTodayText(today);
  if (todayText) card.append(el("p", "prov-today", todayText));
  return card;
}

function costText(usage) {
  if (usage.costUSD === null) return usage.tokens ? COPY.today.costUnknown : "";
  const unpriced = usage.unpricedTokens ? COPY.today.unpriced(formatTokens(usage.unpricedTokens)) : "";
  return COPY.today.cost(formatMoney(usage.costUSD)) + unpriced;
}

// The big number: today's usage (from the status) or the sum of the 7-day sessions list. Anything
// not loaded or not readable shows a dash and says why; never a made-up number.
function totalState() {
  if (view.range === "week") {
    if (!sessions || sessions.status === "loading") return { tokens: null, note: COPY.sessions.loading };
    if (sessions.status !== "ok") return { tokens: null, note: COPY.sessions[sessions.status] || COPY.sessions.unavailable };
    const sum = sumSessions(sessions.list);
    const notes = [costText(sum), sum.unread ? COPY.today.unread(sum.unread) : ""].filter(Boolean);
    return { tokens: sum.tokens, note: notes.join(" · ") };
  }
  if (!status) return { tokens: null, note: COPY.loading };
  const usage = status.usage;
  if (!usage) return { tokens: null, note: "" };
  if (usage.status !== "ok") return { tokens: null, note: COPY.today[usage.status] || COPY.today.unavailable };
  return { tokens: usage.tokens, note: costText(usage) };
}

function renderTotal() {
  const total = totalState();
  const known = Number.isFinite(total.tokens);
  const text = known ? Math.round(total.tokens).toLocaleString("en-US") : COPY.unknownNumber;
  const number = $("total-number");
  number.textContent = text;
  // Long totals step down a size so the full digits always fit the window.
  number.className = `total-number${text.length > 13 ? " small" : text.length > 11 ? " medium" : ""}${known ? "" : " unknown"}`;
  $("total-label").textContent = COPY.today.label;
  $("total-cost").textContent = total.note;
  for (const button of $("range").children) button.setAttribute("aria-pressed", String(button.dataset.range === view.range));
}

function render() {
  renderTotal();
  const cards = $("cards");
  cards.replaceChildren();
  if (!status) {
    cards.append(el("p", "note", COPY.loading));
    return;
  }
  $("demo").hidden = !(status.demo || sessions?.demo);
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

// "working 4m", "idle 1h 20m", "active 3m ago", "2d 3h ago"; without a known start just "working".
function stateText(session) {
  const state = sessionState(session, Date.now());
  // A running state counts up ("1h 20m"); time since the last activity is rounded down to one unit ("5h").
  const running = state.kind === "working" || state.kind === "idle";
  const time = state.ms === null ? null : state.ms < 60_000 ? COPY.sessions.underMinute : running ? formatDuration(state.ms) : formatAge(state.ms);
  return { kind: state.kind, text: COPY.sessions.state[state.kind](time) };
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
  if (left > 0) return COPY.sessions.cacheLeft(formatDuration(Math.ceil(left / 60_000) * 60_000));
  return isLive(session) ? COPY.sessions.cacheExpired : null;
}

function rateText(session) {
  // An idle session that spent nothing in the last hour needs no "$0.00/h".
  if (!isLive(session) || session.costPerHour === 0) return null;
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
  const action = (name, glyph, text, run) => {
    const key = `${session.id}:${name}`;
    const button = el("button", "act");
    button.append(icon(glyph), el("span", "", text));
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
  action("resume", "copy", B.resume, () => window.tokenMonitor.copySessionText({ sessionId: session.id, kind: "resume" }));
  if (session.tool === "claude" && session.canFocus && isLive(session)) action("focus", "external", B.focus, () => window.tokenMonitor.focusSession(session.id));
  action("compact", "compress", B.compact, () => window.tokenMonitor.copySessionText({ sessionId: session.id, kind: "compact" }));
  action("handoff", "handoff", B.handoff, () => window.tokenMonitor.copySessionText({ sessionId: session.id, kind: "handoff", text: COPY.sessions.handoffPrompt }));
  box.append(buttons, result);
  return box;
}

// The list may have been rebuilt while the action ran (every 30 s, or after a rescan), so the result
// is kept per session and the list is redrawn; focus stays on the same button.
function showResult(id, text) {
  view.results.set(id, text);
  renderSessions();
  announce(text);
}

function announce(text, boxId = "s-announce") {
  const box = $(boxId);
  box.textContent = "";
  setTimeout(() => { box.textContent = text; }, 50); // a fresh change, so a repeated text is read again
}

function resultText(outcome) {
  const entry = COPY.sessions.results[outcome?.code] || COPY.sessions.results.notFound;
  return typeof entry === "function" ? entry(outcome.app || "") : entry;
}

function renderSessionRow(session, index) {
  const item = el("li", `s-item ${session.tool}${isLive(session) ? " live" : ""}${view.expanded.has(session.id) ? " open" : ""}`);
  const row = el("button", "s-row");
  row.type = "button";
  row.dataset.id = session.id;
  row.dataset.action = "toggle";
  const open = view.expanded.has(session.id);
  row.setAttribute("aria-expanded", String(open));
  row.setAttribute("aria-controls", `s-details-${index}`);

  const toolName = COPY.providers[session.tool] || session.tool;
  const state = stateText(session);
  // Remember each row's state so a change (working -> idle) can fade in instead of jumping.
  const before = view.states.get(session.id);
  view.states.set(session.id, state.kind);

  const line1 = el("span", "s-line1");
  line1.append(sessionIcon(session.tool, state.kind === "working"), el("span", "sr-only", `${toolName}: `),
    el("span", "s-title", sessionTitle(session)), sessionCost(session));

  const line2 = el("span", "s-line2");
  const about = el("span", "s-about");
  const lead = [formatModel(session.model), session.project].filter(Boolean).join(" · ");
  // The state stays whole; a long model or folder name is what gets shortened.
  if (lead) about.append(el("span", "s-lead", lead), el("span", "s-sep", " · "));
  about.append(el("span", `s-state ${state.kind}${before && before !== state.kind ? " changed" : ""}`, state.text));
  line2.append(about, el("span", "s-tokens", Number.isFinite(session.tokens) && session.requests ? formatTokens(session.tokens) : ""));

  const line3 = el("span", "s-line3");
  let left = [contextText(session), rateText(session)].filter(Boolean).join(" · ");
  let right = cacheText(session) || "";
  if (session.requests === null) [left, right] = [COPY.sessions.totalsUnknown, ""];
  else if (!session.requests) [left, right] = [COPY.sessions.noActivity, ""];
  line3.append(el("span", "s-ctx", left), el("span", "s-cache", right));
  row.append(line1, line2, line3, contextBar(session));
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

// A session that runs on OpenAI's servers: there is nothing to open, copy or bring forward, and no
// usage to show, so the row is plain text.
function renderCloudRow(session) {
  const C = COPY.sessions.cloud;
  const item = el("li", `s-item cloud ${session.tool}`);
  const row = el("div", "s-row");
  const state = stateText(session);
  const line1 = el("span", "s-line1");
  line1.append(sessionIcon(session.tool, state.kind === "working"), el("span", "sr-only", `${C.kinds[session.kind] || ""}: `),
    el("span", "s-title", session.title || COPY.sessions.untitled));
  const line2 = el("span", "s-line2");
  const about = el("span", "s-about");
  if (C.kinds[session.kind]) about.append(el("span", "s-lead", C.kinds[session.kind]), el("span", "s-sep", " · "));
  about.append(el("span", `s-state ${state.kind}`, state.text));
  line2.append(about, el("span", "s-tokens", C.noUsage));
  row.append(line1, line2);
  item.append(row);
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
  const summary = $("s-summary");
  summary.hidden = true;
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
  const live = liveSummary(sessions.list);
  const S = COPY.sessions.summary;
  const parts = [live.working ? S.working(live.working) : "", live.idle ? S.idle(live.idle) : "", live.recent ? S.recent(live.recent) : "",
    live.costPerHour > 0 ? S.rate(formatMoney(live.costPerHour)) : ""].filter(Boolean);
  summary.hidden = false;
  summary.textContent = live.working + live.idle + live.recent ? parts.join(" · ") : S.none;
  const shown = visibleSessions(sessions.list, view);
  // Cloud sessions come from chatgpt.com (only while signed in there) and are listed after the local ones.
  const cloud = sessions.cloud || null;
  const cloudList = cloud?.status === "ok" ? cloud.list : [];
  const cloudShown = visibleSessions(cloudList, view);
  const nothing = !shown.length && !cloudShown.length;
  // One tool's logs failing must not look like that tool had no sessions.
  const messages = Object.entries(sessions.tools || {}).filter(([, value]) => value === "unavailable").map(([tool]) => COPY.sessions.toolUnavailable[tool]).filter(Boolean);
  if (nothing) messages.push(sessions.list.length + cloudList.length ? COPY.sessions.noMatch : COPY.sessions.empty);
  const wantsCloud = !["live", "claude"].includes(view.filter) && !view.query;
  // The usual reason a session someone just used is missing.
  if (nothing && !cloud && wantsCloud) messages.push(COPY.sessions.cloudNote);
  if (cloud && cloud.status !== "ok" && wantsCloud) messages.push(COPY.sessions.cloud.failed[cloud.status] || COPY.sessions.cloud.failed.unavailable);
  if (messages.length) {
    note.hidden = false;
    note.textContent = messages.join(" ");
  }
  shown.forEach((session, index) => listBox.append(renderSessionRow(session, index)));
  if (cloudShown.length) {
    const C = COPY.sessions.cloud;
    const group = el("li", "s-group");
    group.append(el("span", "s-group-title", C.heading(cloudShown.length)), el("span", "s-group-hint", cloud.truncated ? `${C.hint} ${C.truncated}` : C.hint));
    listBox.append(group, ...cloudShown.map(renderCloudRow));
  }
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
  renderTotal();
  renderSessions();
  if (view.tab === "assistant") renderNow();
}

// ---- Assistant view ----

// data: the last "assistant:get" reply. asking: the question being answered. answer: the last
// question and its reply. results: the last button result per card, as in the Sessions view.
const helper = { data: null, failed: false, asking: null, answer: null, open: false, busy: new Set(), results: new Map() };
const INSIGHT_ICONS = { contextFull: "gauge", burnRate: "alert", cacheExpiring: "clock", coldAndFull: "clock", limitLow: "alert", topSpender: "dollar" };
const ACTION_ICONS = { compact: "copy", handoff: "copy", focus: "external", resume: "copy" };

function runAction(sessionId, name) {
  if (name === "focus") return window.tokenMonitor.focusSession(sessionId);
  return window.tokenMonitor.copySessionText({ sessionId, kind: name, text: name === "handoff" ? COPY.sessions.handoffPrompt : undefined });
}

// Redraws part of the view and puts keyboard focus back on the same button.
function keepFocus(box, draw) {
  const active = document.activeElement;
  const key = active && box.contains(active) ? active.dataset.key : null;
  draw();
  if (key) [...box.querySelectorAll("button")].find((button) => button.dataset.key === key)?.focus();
}

// The buttons under an insight or an answer. `scope` keeps one result line per card.
function actionRow(scope, sessionId, actions, redraw) {
  const box = el("div", "a-actions");
  for (const name of actions) {
    if (!ACTION_ICONS[name]) continue;
    const key = `${scope}:${sessionId}:${name}`;
    const button = el("button", "act");
    button.type = "button";
    button.dataset.key = key;
    button.title = COPY.sessions.buttons[name];
    button.setAttribute("aria-label", COPY.sessions.buttons[name]);
    button.append(icon(ACTION_ICONS[name]), el("span", "", COPY.assistant.buttons[name]));
    setBusy(button, helper.busy.has(key));
    button.addEventListener("click", async () => {
      if (helper.busy.has(key)) return;
      helper.busy.add(key);
      setBusy(button, true);
      let text;
      try {
        text = resultText(await runAction(sessionId, name));
      } catch {
        text = COPY.sessions.results.notFound;
      } finally {
        helper.busy.delete(key);
      }
      helper.results.set(scope, text);
      redraw();
      announce(text, "a-announce");
    });
    box.append(button);
  }
  return box;
}

const NOW_RECENT_MS = 60 * 60_000;
function renderNow() {
  const list = $("a-now");
  const note = $("a-now-note");
  list.replaceChildren();
  note.hidden = true;
  const say = (text) => {
    note.hidden = false;
    note.textContent = text;
  };
  if (!sessions || sessions.status === "loading") return say(COPY.assistant.loading);
  if (sessions.status !== "ok") return say(COPY.sessions[sessions.status] || COPY.sessions.unavailable);
  const live = sessions.list.filter(isLive);
  if (!live.length) return say(COPY.assistant.nowEmpty);
  // "Now" is what is working or was touched in the last hour; older open sessions are only counted
  // (the Sessions tab lists them).
  const at = Date.now();
  const recent = live.filter((session) => session.live === "busy" || at - (session.statusSince ?? session.lastActivityAt ?? 0) < NOW_RECENT_MS);
  const rest = live.length - recent.length;
  if (rest) say(recent.length ? COPY.assistant.nowMore(rest) : COPY.assistant.nowQuiet(rest));
  for (const session of recent) {
    const state = stateText(session);
    const row = el("li", `a-row ${session.tool}`);
    const line1 = el("div", "a-row-line");
    line1.append(sessionIcon(session.tool, state.kind === "working"),
      el("span", "sr-only", `${COPY.providers[session.tool] || session.tool}: `), el("span", "a-row-title", sessionTitle(session)));
    const rate = rateText(session);
    if (rate) line1.append(el("span", "a-row-rate", rate));
    const line2 = el("div", "a-row-line a-row-sub");
    line2.append(el("span", `s-state ${state.kind}`, state.text));
    if (Number.isFinite(session.contextPct)) {
      const pct = Math.round(session.contextPct);
      const number = el("span", "a-row-pct", COPY.assistant.contextShort(pct));
      number.setAttribute("aria-hidden", "true");
      line2.append(contextBar(session), number, el("span", "sr-only", COPY.assistant.contextLabel(pct)));
    } else {
      line2.append(el("span", "a-row-pct", COPY.sessions.contextUnknown));
    }
    row.append(line1, line2);
    list.append(row);
  }
}

// The words an insight needs: who it is about and its numbers, already formatted.
function insightParts(insight) {
  const d = insight.data || {};
  if (insight.kind === "limitLow") {
    const left = Date.parse(d.resetsAt) - Date.now();
    return {
      name: COPY.assistant.limitName(COPY.providers[d.provider] || d.provider, d.label),
      values: { left: Math.round(d.left), reset: left > 0 ? formatDuration(left) : null },
    };
  }
  const known = sessions?.list?.find((item) => item.id === insight.sessionId);
  return {
    name: insight.session?.title || (known ? sessionTitle(known) : COPY.sessions.untitled),
    values: {
      pct: Math.round(d.contextPct),
      rate: Number.isFinite(d.costPerHour) ? formatMoney(d.costPerHour) : "",
      minutes: d.expiresInMin,
      share: d.sharePct,
      cost: Number.isFinite(d.costUSD) ? formatMoney(d.costUSD) : "",
      total: Number.isFinite(d.totalUSD) ? formatMoney(d.totalUSD) : "",
    },
  };
}

function renderInsights() {
  const list = $("a-insights");
  const note = $("a-attn-note");
  keepFocus(list, () => {
    list.replaceChildren();
    note.hidden = true;
    note.replaceChildren();
    if (!helper.data) {
      note.hidden = false;
      note.textContent = helper.failed ? COPY.assistant.unavailable : COPY.assistant.loading;
      return;
    }
    const shown = helper.data.insights.filter((insight) => COPY.assistant.insights[insight.kind]);
    if (!shown.length) {
      note.hidden = false;
      note.append(icon("check", "a-ok"), el("span", "", COPY.assistant.attentionEmpty));
      return;
    }
    for (const insight of shown) {
      const scope = `insight:${insight.id}`;
      const parts = insightParts(insight);
      const card = el("li", `a-card ${insight.severity === "warn" ? "warn" : "info"}`);
      const main = el("div", "a-card-main");
      const text = el("p", "a-card-text");
      text.append(el("span", "sr-only", COPY.assistant.severity[insight.severity] || ""), el("strong", "", parts.name),
        COPY.assistant.insights[insight.kind](parts.values));
      main.append(icon(INSIGHT_ICONS[insight.kind] || "alert", "a-card-icon"), text);
      card.append(main);
      const actions = insight.session ? (insight.actions || []) : [];
      if (actions.length) card.append(actionRow(scope, insight.session.id, actions, renderInsights));
      if (helper.results.has(scope)) card.append(el("p", "a-result", helper.results.get(scope)));
      list.append(card);
    }
  });
}

function renderAnswer() {
  const box = $("a-answer");
  const A = COPY.assistant;
  setBusy($("a-send"), Boolean(helper.asking));
  for (const chip of $("a-presets").children) setBusy(chip, Boolean(helper.asking));
  keepFocus(box, () => {
    box.replaceChildren();
    box.hidden = !helper.asking && !helper.answer;
    if (helper.asking) {
      const wait = el("div", "a-wait");
      wait.append(icon("sparkles", "pulse"), el("span", "", helper.asking.ai ? A.thinkingAi : A.thinking));
      box.append(el("p", "a-question", helper.asking.question), wait);
      return;
    }
    if (!helper.answer) return;
    const { question, result } = helper.answer;
    box.append(el("p", "a-question", question));
    if (!result.ok) {
      // AI answers being off is not a failure: a hint with the way to turn them on, not an alert.
      const off = result.code === "aiOff";
      const error = el("p", `a-error${off ? " hint" : ""}`);
      error.append(icon(off ? "sparkles" : "alert"), el("span", "", A.errors[result.code] || A.errors.failed));
      box.append(error);
      if (result.code === "aiOff") {
        const button = el("button", "act a-turn-on");
        button.type = "button";
        button.dataset.key = "turn-on";
        button.append(icon("sparkles"), el("span", "", A.turnOn));
        button.addEventListener("click", () => setSetting({ aiEnabled: true }).then(() => $("a-input").focus()));
        box.append(button);
      }
      return;
    }
    box.append(el("p", "a-text", result.answer || ""));
    for (const item of result.sessions || []) {
      if (!item.actions?.length) continue;
      const scope = `answer:${item.id}`;
      const known = sessions?.list?.find((entry) => entry.id === item.id);
      const row = el("div", `a-answer-session ${item.tool}`);
      const name = el("p", "a-answer-name");
      name.append(icon(item.tool, "s-icon"), el("span", "a-row-title", item.title || (known ? sessionTitle(known) : COPY.sessions.untitled)));
      row.append(name, actionRow(scope, item.id, item.actions, renderAnswer));
      if (helper.results.has(scope)) row.append(el("p", "a-result", helper.results.get(scope)));
      box.append(row);
    }
    // A preset the AI couldn't answer was worked out here instead; say why.
    if (result.code && A.errors[result.code]) box.append(el("p", "a-fallback", A.fallback(A.errors[result.code])));
    const source = el("p", "a-source");
    source.append(icon(result.source === "ai" ? "sparkles" : "check"), el("span", "", A.sources[result.source] || A.sources.local));
    box.append(source);
  });
}

function renderSettings() {
  const A = COPY.assistant;
  const settings = helper.data?.settings || { aiEnabled: false, shareNames: true };
  $("a-ai").setAttribute("aria-checked", String(settings.aiEnabled));
  $("a-ai-label").textContent = A.aiLabel(settings.aiEnabled);
  $("a-names").setAttribute("aria-checked", String(settings.shareNames));
  $("a-limits").setAttribute("aria-checked", String(limitsOn));
  $("a-limits-label").textContent = COPY.limitsSwitch.label;
  $("a-limits-hint").textContent = COPY.limitsSwitch.hint;
  if (webView.state) renderWeb();
  // With AI answers off the input says so and the send button steps back; the chips still work.
  $("a-input").placeholder = settings.aiEnabled ? A.inputLabel : A.inputOff;
  $("a-send").classList.toggle("muted", !settings.aiEnabled);
  $("a-sent-note").textContent = A.sentNote(settings.aiEnabled);
  $("a-sent-toggle").setAttribute("aria-expanded", String(helper.open));
  $("a-sent").hidden = !helper.open;
  const preview = helper.data?.preview || "";
  if ($("a-preview").textContent !== preview) $("a-preview").textContent = preview;
}

// ---- Website sign-in (optional source for the plan limits) ----
const webView = { state: null, pasting: null, failed: false };

async function loadWeb() {
  try {
    webView.state = await window.tokenMonitor.getWeb();
  } catch {
    webView.state = null;
  }
  renderWeb();
}

function renderWeb() {
  const W = COPY.web;
  const box = $("a-web");
  const state = webView.state;
  box.hidden = !state?.available || !limitsOn;
  if (box.hidden) return box.replaceChildren();
  const button = (text, onClick) => {
    const node = el("button", "a-web-btn", text);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  };
  const apply = (next) => { if (next) webView.state = { ...webView.state, ...next }; renderWeb(); };
  const rows = ["claude", "codex"].map((tool) => {
    const row = el("div", "a-web-row");
    const name = el("span", "a-web-name");
    name.append(el("span", "", W.names[tool]), el("span", "a-web-state", state[tool] ? W.on : W.off));
    row.append(name);
    if (state[tool]) {
      row.append(button(W.signOut, async () => apply(await window.tokenMonitor.signOutWeb(tool).catch(() => null))));
    } else {
      row.append(
        button(W.signIn, () => window.tokenMonitor.openWebSignIn(tool).catch(() => null)),
        button(W.paste, () => { webView.pasting = tool; webView.failed = false; renderWeb(); }),
      );
    }
    return row;
  });
  box.replaceChildren(el("span", "a-setting-label", W.label), el("span", "a-setting-hint", W.hint), ...rows);
  if (webView.pasting && !state[webView.pasting]) {
    const tool = webView.pasting;
    const form = el("div", "a-web-paste");
    const input = document.createElement("input");
    input.type = "password";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", W.pasteLabel(W.names[tool]));
    input.placeholder = W.pasteLabel(W.names[tool]);
    form.append(input, button(W.save, async () => {
      const result = await window.tokenMonitor.pasteWebCookie(tool, input.value).catch(() => null);
      input.value = "";
      webView.failed = !result?.ok;
      if (result?.ok) webView.pasting = null;
      apply(result && { claude: result.claude, codex: result.codex });
    }), button(W.cancel, () => { webView.pasting = null; webView.failed = false; renderWeb(); }));
    box.append(form);
    if (webView.failed) box.append(el("span", "a-setting-hint", W.pasteFailed));
    input.focus();
  }
}

// ---- Welcome (first launch) and the plan-limits switch ----

let limitsOn = true;

function renderWelcome(info) {
  const W = COPY.welcome;
  $("w-title").textContent = W.title;
  $("w-lead").textContent = W.lead;
  const points = W.points.map(([name, text]) => {
    const item = el("li", "w-point");
    item.append(icon(name), el("span", "", text));
    return item;
  });
  $("w-points").replaceChildren(...points);
  $("w-limits-label").textContent = W.limitsLabel;
  $("w-limits-hint").textContent = W.limitsHint;
  $("w-login-label").textContent = W.loginLabel;
  $("w-login-row").hidden = !info.packaged;
  $("w-start").textContent = W.start;
  $("w-foot").textContent = W.foot;
  $("welcome").hidden = false;
  $("w-start").focus();
}

async function checkWelcome() {
  let info = null;
  try {
    info = await window.tokenMonitor.getWelcome();
  } catch {
    return;
  }
  limitsOn = info.limits !== false;
  if (info.show) renderWelcome(info);
}

for (const id of ["w-limits", "w-login"]) {
  $(id).addEventListener("click", (event) => {
    const button = event.currentTarget;
    button.setAttribute("aria-checked", String(button.getAttribute("aria-checked") !== "true"));
  });
}
$("w-start").addEventListener("click", async () => {
  const choice = { limits: $("w-limits").getAttribute("aria-checked") === "true" };
  if (!$("w-login-row").hidden) choice.openAtLogin = $("w-login").getAttribute("aria-checked") === "true";
  try {
    const result = await window.tokenMonitor.finishWelcome(choice);
    limitsOn = result.limits !== false;
  } catch {
    return; // stay on the welcome screen
  }
  $("welcome").hidden = true;
  load();
});
$("a-limits").addEventListener("click", async () => {
  try {
    const result = await window.tokenMonitor.setLimits(!limitsOn);
    limitsOn = result.limits !== false;
  } catch {
    // keep showing the setting that is in force
  }
  renderSettings();
  load();
});

function renderAssistant() {
  renderNow();
  renderInsights();
  renderAnswer();
  renderSettings();
}

// Reads the insights, the two settings and the preview. This never asks the AI anything.
async function loadAssistant() {
  try {
    helper.data = await window.tokenMonitor.getAssistant();
    helper.failed = false;
  } catch {
    helper.failed = true;
  }
  renderInsights();
  renderSettings();
}

async function setSetting(patch) {
  try {
    const settings = await window.tokenMonitor.setAssistantSettings(patch);
    if (helper.data && settings) helper.data.settings = settings;
  } catch {
    // The switches keep showing the setting that is really in force.
  }
  renderSettings();
  await loadAssistant(); // the preview follows the titles setting
}

// The only place a question leaves the page: a preset chip, the Ask button or Enter.
async function ask({ preset = null, question = "" }) {
  if (helper.asking) return;
  const text = preset ? COPY.assistant.questions[preset] : question.trim();
  if (!text) {
    $("a-input").focus();
    return;
  }
  const settings = helper.data?.settings;
  // "How long" is always worked out on this Mac, with AI answers on or off.
  helper.asking = { question: text, ai: Boolean(settings?.aiEnabled) && !status?.demo && preset !== "howLong" };
  for (const scope of [...helper.results.keys()]) if (scope.startsWith("answer:")) helper.results.delete(scope);
  renderAnswer();
  announce(helper.asking.ai ? COPY.assistant.thinkingAi : COPY.assistant.thinking, "a-announce");
  $("a-answer").scrollIntoView({ block: "nearest" });
  let result;
  try {
    result = await window.tokenMonitor.askAssistant(preset ? { preset } : { question: text });
  } catch {
    result = null;
  }
  if (!result || typeof result !== "object") result = { ok: false, code: "failed", sessions: [] };
  helper.asking = null;
  helper.answer = { question: text, result };
  if (result.ok && !preset) $("a-input").value = "";
  renderAnswer();
  // Show the whole answer; when it is taller than the space left, start the view at "Ask".
  const box = $("a-answer");
  if (box.getBoundingClientRect().bottom > document.querySelector(".views").getBoundingClientRect().bottom) $("a-ask-head").scrollIntoView({ block: "start" });
  announce(result.ok ? result.answer : COPY.assistant.errors[result.code] || COPY.assistant.errors.failed, "a-announce");
}

function setUpAssistant() {
  const A = COPY.assistant;
  $("a-now-head").textContent = A.now;
  $("a-attn-head").textContent = A.attention;
  $("a-ask-head").textContent = A.ask;
  for (const [preset, label] of Object.entries(A.presets)) {
    const chip = el("button", "chip", label);
    chip.type = "button";
    chip.title = A.questions[preset];
    chip.setAttribute("aria-label", A.questions[preset]);
    chip.dataset.preset = preset;
    chip.addEventListener("click", () => ask({ preset }));
    $("a-presets").append(chip);
  }
  $("a-input").placeholder = A.inputLabel;
  $("a-input").setAttribute("aria-label", A.inputLabel);
  $("a-send").setAttribute("aria-label", A.send);
  $("a-send").title = A.send;
  $("a-form").addEventListener("submit", (event) => {
    event.preventDefault();
    ask({ question: $("a-input").value });
  });
  $("a-ai-hint").textContent = A.aiHint;
  $("a-names-label").textContent = A.namesLabel;
  $("a-names-hint").textContent = A.namesHint;
  $("a-ai").setAttribute("aria-labelledby", "a-ai-label");
  $("a-names").setAttribute("aria-labelledby", "a-names-label");
  $("a-ai").addEventListener("click", () => setSetting({ aiEnabled: $("a-ai").getAttribute("aria-checked") !== "true" }));
  $("a-names").addEventListener("click", () => setSetting({ shareNames: $("a-names").getAttribute("aria-checked") !== "true" }));
  $("a-sent-label").textContent = A.sentLabel;
  $("a-preview").setAttribute("aria-label", A.previewLabel);
  $("a-sent-toggle").addEventListener("click", () => {
    helper.open = !helper.open;
    renderSettings();
    if (helper.open) $("a-sent").scrollIntoView({ block: "nearest" });
  });
}

// ---- Views ----

// The bottom bar's views, in order. A view needs a #tab-<name> button and a #view-<name> section;
// VIEW_SHOWN[name] (optional) runs each time the view is opened.
const VIEWS = ["limits", "sessions", "assistant"];
const VIEW_SHOWN = {
  sessions: () => loadSessions(),
  assistant: () => {
    renderAssistant();
    loadSessions();
    loadAssistant();
  },
};

function selectTab(tab, { focus = false } = {}) {
  if (!VIEWS.includes(tab)) return;
  view.tab = tab;
  for (const name of VIEWS) {
    const button = $(`tab-${name}`);
    const selected = name === tab;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
    $(`view-${name}`).hidden = !selected;
    if (selected && focus) button.focus();
  }
  document.querySelector(".views").scrollTop = 0;
  VIEW_SHOWN[tab]?.();
}

// The sessions list feeds the Sessions view, the Assistant's "Now" rows and the 7-day total.
const needsSessions = () => view.tab !== "limits" || view.range === "week";

function selectRange(range) {
  view.range = range;
  renderTotal();
  if (range === "week") loadSessions();
}

$("title").textContent = COPY.title;
for (const [id, text] of [["refresh", COPY.refresh], ["quit", COPY.quit]]) {
  $(id).setAttribute("aria-label", text);
  $(id).title = text;
}
$("demo").textContent = COPY.demo;
$("range").setAttribute("aria-label", COPY.ranges.label);
for (const button of $("range").children) {
  button.textContent = COPY.ranges[button.dataset.range];
  button.addEventListener("click", () => selectRange(button.dataset.range));
}
$("tabs").setAttribute("aria-label", COPY.tabs.label);
for (const name of VIEWS) {
  const button = $(`tab-${name}`);
  button.querySelector(".tab-label").textContent = COPY.tabs[name];
  button.addEventListener("click", () => selectTab(name));
}
setUpAssistant();
$("chips").setAttribute("aria-label", COPY.sessions.filterLabel);
$("search").setAttribute("aria-label", COPY.sessions.searchLabel);
$("search").placeholder = COPY.sessions.searchPlaceholder;
$("refresh").addEventListener("click", () => {
  if (isBusy($("refresh"))) return;
  load(true).catch(() => {}).then(() => view.tab === "assistant" && loadAssistant());
  if (needsSessions()) loadSessions({ force: true }).then(() => view.tab === "assistant" && loadAssistant());
});
$("quit").addEventListener("click", () => window.tokenMonitor.quit());
$("tabs").addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const at = VIEWS.indexOf(view.tab);
  const next = event.key === "Home" ? 0 : event.key === "End" ? VIEWS.length - 1 : (at + (event.key === "ArrowRight" ? 1 : -1) + VIEWS.length) % VIEWS.length;
  selectTab(VIEWS[next], { focus: true });
});
$("search").addEventListener("input", (event) => {
  view.query = event.target.value;
  renderSessions();
});
// Bars grow in once when the window opens ("status:shown"), never on a background refresh
// ("status:updated", "sessions:updated", the 30 s tick). A background update that lands while they
// are still growing waits until they are done, so the new bars it draws do not grow a second time.
const ARRIVE_MS = 900;
let arriveUntil = 0;
function arrive() {
  if (document.documentElement.classList.contains("arrive")) return;
  document.documentElement.classList.add("arrive");
  arriveUntil = Date.now() + ARRIVE_MS;
  setTimeout(() => document.documentElement.classList.remove("arrive"), ARRIVE_MS);
}
const afterArrive = (run) => {
  const wait = arriveUntil - Date.now();
  if (wait > 0) setTimeout(run, wait + 20);
  else run();
};
const reload = () => load().catch(() => {}).then(() => view.tab === "assistant" && loadAssistant());
arrive();
window.tokenMonitor.onShown(() => {
  arrive();
  reload();
});
window.tokenMonitor.onUpdated(() => { loadWeb(); afterArrive(reload); });
loadWeb();
window.tokenMonitor.onSessionsUpdated(() => afterArrive(() => {
  if (needsSessions()) loadSessions();
  if (view.tab === "assistant") loadAssistant();
}));
setInterval(() => {
  render(); // keep the countdowns current
  if (view.tab === "sessions") renderSessions();
  // The insights are rules over numbers this Mac already has; re-reading them asks no AI.
  if (view.tab === "assistant") {
    renderNow();
    loadAssistant();
  }
}, 30_000);
render();
checkWelcome();
load();
