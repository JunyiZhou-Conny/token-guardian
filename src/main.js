"use strict";

// Menu-bar host: a tray icon that opens a small window with the plan limits, a Sessions tab and an
// Assistant tab. The renderer has no Node access; it can only ask this process for the latest
// status, sessions and insights, ask it to copy a session's resume command or bring the session's
// window forward, and send a question for the assistant.

const path = require("node:path");
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, screen, session, clipboard } = require("electron");
const { collectStatus } = require("./status");
const { createWebSignIn } = require("./webSignIn");
const { fetchClaudeWebLimits, fetchCodexWebLimits, fetchCodexCloudSessions } = require("./providers/web");
const { demoStatus, demoSessions } = require("./demo");
const { createRefresher } = require("./refresher");
const { createLocalCollector, createUsageTracker, nextLocalMidnight, historyStart } = require("./usage/today");
const { publicSessions } = require("./usage/sessions");
const { clipboardText, focusSession } = require("./sessionActions");
const { createAssistant } = require("./assistant");
const { buildInsights } = require("./assistant/insights");
const { createSettings, FIRST_RUN } = require("./settings");
const { providerResult, STATUS } = require("./limits");

const WINDOW_SIZE = { width: 380, height: 700 };
// Local logs have no rate limit: rescan them often while someone is looking or a session is live.
// The limit endpoints keep the refresher's 5-minute cadence.
const LOCAL_RESCAN_MS = 30_000;
const DEMO = process.env.TOKEN_GUARDIAN_DEMO === "1";
const SHOW_ON_START = process.argv.includes("--show");
// A tray click first blurs (and hides) the open window; don't let that same click reopen it.
const BLUR_CLICK_GRACE_MS = 300;

let tray = null;
let win = null;
let quitting = false;
let lastBlurHideAt = 0;

// Reads today's tokens and the sessions from the local logs in one scan; a slow first scan never
// holds back the limit cards.
const local = createUsageTracker({
  collect: createLocalCollector(),
  placeholder: (status) => ({ usage: { status }, sessions: { status, list: [] } }),
  onLate: (result) => showLocal(result),
});
const getUsage = () => local.get().then((result) => result.usage);

// Whatever usage the status was built with, prefer the newest finished scan: a scan that outlived
// its deadline may have finished while the limit endpoints were still answering.
// First-run choices. Until the welcome screen is answered nothing is read: no logs, no sign-ins.
const WELCOME_FLAG = process.argv.includes("--welcome"); // show the welcome screen again (for demos)
let firstRun = null;
let started = false;
const welcomePending = () => WELCOME_FLAG ? !started : !DEMO && !firstRun?.get().welcomed;
const limitsOn = () => DEMO || firstRun?.get().limits !== false;
const PENDING_STATUS = { providers: [], usage: null, pending: true };

async function loadStatus() {
  if (DEMO) return demoStatus();
  if (!limitsOn()) {
    // Local logs only: the tools' sign-ins are not touched.
    const off = ["claude", "codex"].map((name) => providerResult(name, { status: STATUS.off }, Date.now));
    const usage = await getUsage().catch(() => ({ status: "unavailable" }));
    refreshCloud(false);
    return { providers: off, usage: local.latest ? local.latest.usage : usage, generatedAt: new Date().toISOString() };
  }
  const override = await webReaders();
  refreshCloud(Boolean(override.codex)); // not awaited: the limit cards never wait for it
  const status = await collectStatus({ getUsage, override });
  return local.latest ? { ...status, usage: local.latest.usage } : status;
}

// Website sign-ins (optional). A tool that is signed in on its website is read from there, and the
// sign-in that tool saved on this Mac is then not read at all.
const WEB_TOOLS = { claude: fetchClaudeWebLimits, codex: fetchCodexWebLimits };
let web = null;
async function webState() {
  const state = {};
  for (const tool of Object.keys(WEB_TOOLS)) state[tool] = Boolean(web) && !DEMO && await web.signedIn(tool).catch(() => false);
  return state;
}
async function webReaders() {
  const state = await webState();
  const override = {};
  for (const [tool, fetchLimits] of Object.entries(WEB_TOOLS)) {
    if (state[tool]) override[tool] = ({ now }) => fetchLimits({ now, getJson: (path, headers) => web.getJson(tool, path, headers) });
  }
  return override;
}

// Cloud sessions (ChatGPT chats, Codex cloud tasks): listed only while chatgpt.com is signed in
// here, and asked for with the limits (same cadence), never with the 30 s log rescan. They are kept
// apart from the local sessions, so the assistant never sees them and their titles are never sent.
let cloud = null;
let cloudRun = 0;
let cloudBusy = false;
const tellSessions = () => { if (win?.isVisible()) win.webContents.send("sessions:updated"); };
function refreshCloud(signedIn) {
  if (!signedIn) {
    cloudRun += 1; // an answer still on its way belongs to a sign-in that is gone
    cloudBusy = false;
    if (cloud) {
      cloud = null;
      tellSessions();
    }
    return;
  }
  if (cloudBusy) return;
  cloudBusy = true;
  const run = cloudRun;
  fetchCodexCloudSessions({ getJson: (path, headers) => web.getJson("codex", path, headers), since: historyStart(Date.now()) })
    .catch(() => ({ status: STATUS.unavailable, list: [] }))
    .then((result) => {
      if (run !== cloudRun) return;
      cloudBusy = false;
      cloud = result;
      tellSessions();
    });
}

const refresher = createRefresher({
  load: loadStatus,
  onUpdate: (status) => updateTray(status),
});

// A finished local scan updates today's line on the cards and the Sessions tab.
function showLocal(result) {
  if (!result?.usage || result.usage.status === "loading") return;
  if (win?.isVisible()) win.webContents.send("sessions:updated");
  if (!refresher.amend({ usage: result.usage })) return; // the first load will pick it up
  // Not "status:shown": that one means the window was just opened (and lets the bars grow in).
  if (win?.isVisible()) win.webContents.send("status:updated");
}

async function rescanLocal() {
  const result = await local.get();
  if (result.usage.status !== "loading") showLocal(result);
  return result;
}

const anyLive = () => Boolean(local.latest?.sessions?.list?.some((item) => item.live));

// Every 30 s while the window is open or a session is live; otherwise the 5-minute status refresh
// rescans the logs on its own.
let localTimer = null;
function scheduleLocal() {
  if (DEMO) return;
  localTimer = setTimeout(async () => {
    if (win?.isVisible() || anyLive()) await rescanLocal().catch(() => {});
    scheduleLocal();
  }, LOCAL_RESCAN_MS);
}

// Roll "today" over just after local midnight by rescanning the logs only; the limit endpoints
// keep their own 5-minute cadence.
let midnightTimer = null;
function scheduleMidnight() {
  if (DEMO) return;
  midnightTimer = setTimeout(async () => {
    await rescanLocal().catch(() => {});
    scheduleMidnight();
  }, nextLocalMidnight(Date.now()) - Date.now() + 5_000);
}

// Sessions as the window may see them: no folder paths, pids or ttys. `force` (the Refresh button)
// rescans the logs first; a scan slower than the tracker's deadline answers with the last scan and
// reports through showLocal when it finishes.
async function getSessions({ force = false } = {}) {
  if (DEMO) return publicSessions(demoSessions());
  const result = force ? await rescanLocal() : local.latest || await local.get();
  return { ...publicSessions(result.sessions), cloud };
}

function findSession(id) {
  const list = DEMO ? demoSessions().list : local.latest?.sessions?.list;
  return typeof id === "string" ? list?.find((item) => item.id === id) || null : null;
}

function copyForSession(request) {
  const kind = request?.kind;
  const target = kind === "resume" ? findSession(request?.sessionId) : null;
  const text = clipboardText(target, kind, request?.text);
  if (text === null) return { ok: false, code: kind === "resume" ? "notFound" : "invalid" };
  clipboard.writeText(text);
  return { ok: true, code: "copied" };
}

async function focusForSession(request) {
  if (DEMO) return { ok: false, code: "demo" };
  return focusSession(findSession(request?.sessionId));
}

// The assistant sees the same sessions and status as the window. It is created once the app is
// ready (the settings file lives in the userData folder) and calls Claude only from "assistant:ask".
let assistant = null;
const currentSessions = async () => (DEMO ? demoSessions() : (local.latest || await local.get()).sessions);
const currentStatus = () => (DEMO ? demoStatus() : refresher.latest);

// True when a rule-based insight of severity "warn" holds right now (no AI involved).
function needsAttention(status) {
  const sessions = DEMO ? demoSessions() : local.latest?.sessions;
  return buildInsights({ sessions, status, now: Date.now() }).some((insight) => insight.severity === "warn");
}

// Menu-bar text: the most-used plan limit across providers, e.g. "61%", followed by " •" while
// something needs attention. Spend (extra usage) is not a limit.
function updateTray(status) {
  if (!tray || !status) return;
  const lines = [];
  let highest = null;
  for (const provider of status.providers) {
    for (const window of provider.windows) {
      lines.push(`${provider.provider} ${window.label}: ${Math.round(window.usedPercent)}% used`);
      if (window.kind === "spend") continue;
      if (highest === null || window.usedPercent > highest) highest = window.usedPercent;
    }
  }
  tray.setToolTip(lines.length ? lines.join("\n") : "Token Guardian");
  if (process.platform !== "darwin") return;
  const percent = highest === null ? "" : `${Math.round(highest)}%`;
  tray.setTitle(needsAttention(status) ? `${percent} •`.trim() : percent);
}

function positionWindow() {
  const trayBounds = tray?.getBounds();
  const display = trayBounds?.width
    ? screen.getDisplayNearestPoint({ x: trayBounds.x, y: trayBounds.y })
    : screen.getPrimaryDisplay();
  const area = display.workArea;
  let x = area.x + area.width - WINDOW_SIZE.width - 12;
  let y = area.y + 8;
  if (trayBounds?.width) {
    x = Math.round(trayBounds.x + trayBounds.width / 2 - WINDOW_SIZE.width / 2);
    y = trayBounds.y < area.y + area.height / 2 ? area.y + 4 : trayBounds.y - WINDOW_SIZE.height - 4;
  }
  x = Math.min(Math.max(x, area.x + 4), area.x + area.width - WINDOW_SIZE.width - 4);
  win.setPosition(x, y, false);
}

function createWindow() {
  win = new BrowserWindow({
    ...WINDOW_SIZE,
    show: false,
    frame: false,
    resizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: "#00000000",
    transparent: process.platform === "darwin",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  // Open on whichever desktop (Space) is in front, also over a full-screen app, instead of pulling
  // the user back to the desktop where the window was first shown.
  if (process.platform === "darwin") win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  win.loadFile(path.join(__dirname, "ui", "index.html"));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.on("blur", () => {
    if (SHOW_ON_START || welcomePending() || !win.isVisible()) return; // the welcome screen stays put
    win.hide();
    lastBlurHideAt = Date.now();
  });
  // Cmd+W hides instead of destroying, so the tray can always reopen the window.
  win.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
  });
}

function toggleWindow() {
  if (win.isVisible()) {
    win.hide();
    return;
  }
  if (Date.now() - lastBlurHideAt < BLUR_CLICK_GRACE_MS) return;
  positionWindow();
  win.show();
  win.focus();
  win.webContents.send("status:shown");
  if (!DEMO) rescanLocal().catch(() => {});
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, "..", "assets", "trayTemplate.png"));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip("Token Guardian");
  const menu = Menu.buildFromTemplate([
    { label: "Show usage", click: () => toggleWindow() },
    { label: "Refresh now", click: () => refresher.refresh({ force: true }).then(() => win.webContents.send("status:updated")) },
    { type: "separator" },
    { label: "Quit Token Guardian", role: "quit" },
  ]);
  tray.on("click", toggleWindow);
  tray.on("right-click", () => tray.popUpContextMenu(menu));
  // Linux trays usually only open a context menu.
  if (process.platform === "linux") tray.setContextMenu(menu);
}

// Starts reading (limits, logs, timers) once; held back until the welcome screen is answered.
function startData() {
  if (started) return;
  started = true;
  refresher.refresh(); // also schedules every later automatic refresh
  scheduleMidnight();
  scheduleLocal();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => win && toggleWindow());
  app.on("before-quit", () => {
    quitting = true;
    refresher.stop();
    clearTimeout(midnightTimer);
    clearTimeout(localTimer);
  });
  app.whenReady().then(() => {
    if (process.platform === "darwin") app.dock?.hide();
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    firstRun = createSettings({ dir: DEMO ? null : app.getPath("userData"), ...FIRST_RUN });
    ipcMain.handle("status:get", (_event, options) => welcomePending() ? PENDING_STATUS : refresher.refresh({ force: Boolean(options?.force) }));
    ipcMain.handle("welcome:get", () => ({ show: welcomePending(), limits: limitsOn(), packaged: app.isPackaged }));
    ipcMain.handle("welcome:done", (_event, choice) => {
      firstRun.set({ welcomed: true, limits: choice?.limits !== false });
      if (app.isPackaged && typeof choice?.openAtLogin === "boolean") app.setLoginItemSettings({ openAtLogin: choice.openAtLogin });
      startData();
      return { show: false, limits: limitsOn() };
    });
    ipcMain.handle("limits:set", (_event, request) => {
      firstRun.set({ limits: Boolean(request?.on) });
      refresher.refresh({ changed: true }).then(() => win?.webContents.send("status:updated")).catch(() => {});
      return { limits: limitsOn() };
    });
    if (!DEMO) {
      web = createWebSignIn({
        session,
        BrowserWindow,
        onChange: () => refresher.refresh({ changed: true }).then(() => win?.webContents.send("status:updated")).catch(() => {}),
      });
    }
    const webTool = (request) => (Object.hasOwn(WEB_TOOLS, request?.tool) ? request.tool : null);
    ipcMain.handle("web:get", async () => ({ available: Boolean(web), ...(await webState()) }));
    ipcMain.handle("web:open", (_event, request) => {
      if (web && webTool(request) && !welcomePending()) web.open(webTool(request));
      return webState();
    });
    ipcMain.handle("web:signOut", async (_event, request) => {
      if (web && webTool(request)) await web.signOut(webTool(request)).catch(() => {});
      return webState();
    });
    ipcMain.handle("web:paste", async (_event, request) => {
      const ok = Boolean(web && webTool(request) && !welcomePending()) && await web.setCookie(webTool(request), request?.value).catch(() => false);
      return { ok, ...(await webState()) };
    });
    ipcMain.handle("app:quit", () => app.quit());
    ipcMain.handle("sessions:get", (_event, options) => welcomePending() ? { status: "loading", list: [] } : getSessions({ force: Boolean(options?.force) }));
    ipcMain.handle("sessions:copy", (_event, request) => copyForSession(request));
    ipcMain.handle("sessions:focus", (_event, request) => focusForSession(request));
    assistant = createAssistant({
      getSessions: currentSessions,
      getStatus: currentStatus,
      settings: createSettings({ dir: DEMO ? null : app.getPath("userData") }),
      demo: DEMO,
    });
    ipcMain.handle("assistant:get", () => assistant.state());
    ipcMain.handle("assistant:ask", (_event, request) => assistant.ask({ question: request?.question, preset: request?.preset }));
    ipcMain.handle("assistant:set", (_event, patch) => assistant.set({ aiEnabled: patch?.aiEnabled, shareNames: patch?.shareNames }));
    createWindow();
    createTray();
    // A menu-bar app is easy to miss: on the very first launch the window opens by itself.
    if (welcomePending()) win.once("ready-to-show", () => toggleWindow());
    else {
      startData();
      if (SHOW_ON_START) win.once("ready-to-show", () => toggleWindow());
    }
  });
  // Keep running in the menu bar when the window is closed.
  app.on("window-all-closed", (event) => event.preventDefault?.());
}
