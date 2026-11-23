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
};

const $ = (id) => document.getElementById(id);
let status = null;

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

async function load(force = false) {
  $("refresh").disabled = true;
  try {
    status = await window.tokenMonitor.getStatus({ force });
  } finally {
    $("refresh").disabled = false;
    render();
  }
}

$("title").textContent = COPY.title;
$("refresh").textContent = COPY.refresh;
$("quit").textContent = COPY.quit;
$("demo").textContent = COPY.demo;
$("refresh").addEventListener("click", () => load(true));
$("quit").addEventListener("click", () => window.tokenMonitor.quit());
window.tokenMonitor.onShown(() => load());
setInterval(render, 30_000); // keep the countdowns current
render();
load();
