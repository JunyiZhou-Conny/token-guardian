"use strict";

// Dev helper: render the usage window off-screen and save it as a PNG (no Screen Recording
// permission needed). Not part of the app.
//
//   npx electron scripts/capture.js --demo --out docs/screenshot-demo.png
//   npx electron scripts/capture.js --demo --tab sessions --expand --out docs/screenshot-sessions-demo.png
//   npx electron scripts/capture.js --demo --range week --out /tmp/week.png
//   npx electron scripts/capture.js --out /tmp/real.png     # real data; may show the Keychain prompt
//   npx electron scripts/capture.js --tab sessions --redact --out /tmp/sessions.png
//
//   npx electron scripts/capture.js --demo --tab assistant --ask wrapUp --out docs/screenshot-assistant-demo.png
//
// --tab limits|sessions|assistant picks the view, --expand opens the first session row,
// --range week switches the total to 7 days. --filter all|live|claude|codex|cloud picks a Sessions
// filter and --cloud adds made-up cloud rows. --ask wrapUp|howLong|spend clicks that question in the
// Assistant view first, and --sent opens "See exactly what's sent". No capture ever asks Claude:
// AI answers stay off here, so questions are answered from the numbers (or the demo text).
// --redact replaces session titles with "Session 1", "Session 2"…, project folders with
// "project-a", "project-b"… and session ids with placeholders before the page or the assistant
// sees them, so a real-data screenshot can be shared: insights, answers and the preview of what
// would be sent are all built from the redacted list. Copy and "Go to session" do nothing here.

const path = require("node:path");
const fs = require("node:fs");
const { app, BrowserWindow, ipcMain } = require("electron");
const { collectStatus } = require("../src/status");
const { demoStatus, demoSessions } = require("../src/demo");
const { createLocalCollector } = require("../src/usage/today");
const { publicSessions } = require("../src/usage/sessions");
const { createAssistant } = require("../src/assistant");
const { PRESETS } = require("../src/assistant/snapshot");

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1];
};
const DEMO = args.includes("--demo");
const REDACT = args.includes("--redact");
const TABS = ["limits", "sessions", "assistant"];
const TAB = TABS.includes(option("--tab")) ? option("--tab") : "limits";
const EXPAND = args.includes("--expand");
const ASK = PRESETS.includes(option("--ask")) ? option("--ask") : null;
const SENT = args.includes("--sent");
const RANGE = option("--range") === "week" ? "week" : "day";
const OUT = path.resolve(option("--out") || "capture.png");
const SIZE = { width: 380, height: 700 };
// The real window is transparent around the rounded panel; a screenshot gets a dark desktop stand-in.
const BACKDROP = "#15181d";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function letters(n) {
  let out = "";
  for (let i = n; i >= 0; i = Math.floor(i / 26) - 1) out = String.fromCharCode(97 + (i % 26)) + out;
  return out;
}

function redact(sessions) {
  const projects = new Map();
  const list = sessions.list.map((session, index) => {
    if (session.project && !projects.has(session.project)) projects.set(session.project, `project-${letters(projects.size)}`);
    return {
      ...session,
      id: `session-${String(index + 1).padStart(4, "0")}-redacted`,
      title: `Session ${index + 1}`,
      project: session.project ? projects.get(session.project) : null,
    };
  });
  return { ...sessions, list };
}

app.whenReady().then(async () => {
  let status;
  let sessions;
  if (DEMO) {
    status = demoStatus();
    sessions = publicSessions(demoSessions());
  } else {
    const collect = createLocalCollector();
    const local = await collect();
    status = await collectStatus({ getUsage: async () => local.usage });
    sessions = publicSessions(local.sessions);
  }
  if (REDACT) sessions = redact(sessions);
  ipcMain.handle("status:get", () => status);
  // --cloud adds made-up cloud rows (the real ones need the chatgpt.com sign-in, which captures never use).
  if (args.includes("--cloud")) {
    const at = Date.now();
    const row = (n, kind, title, minutesAgo, live = null) => ({ id: `cloud-fake-${n}`, tool: "codex", cloud: true, kind, title, live, statusSince: null, startedAt: at - 3 * 86_400_000, lastActivityAt: at - minutesAgo * 60_000 });
    sessions = { ...sessions, cloud: { status: "ok", truncated: false, list: [
      row(1, "task", "Add retry to the upload worker", 2, "working"),
      row(2, "chat", "Plan the parser rewrite", 95),
      row(3, "chat", "Explain zstd frame format", 60 * 26),
    ] } };
  }
  ipcMain.handle("sessions:get", () => sessions);
  ipcMain.handle("sessions:copy", () => ({ ok: false, code: "demo" }));
  ipcMain.handle("sessions:focus", () => ({ ok: false, code: "demo" }));
  ipcMain.handle("app:quit", () => app.quit());
  ipcMain.handle("welcome:get", () => ({ show: args.includes("--welcome"), limits: true, packaged: true }));
  ipcMain.handle("welcome:done", () => ({ show: false, limits: true }));
  ipcMain.handle("web:get", () => ({ available: args.includes("--web"), claude: args.includes("--web"), codex: false }));
  ipcMain.handle("limits:set", (_event, request) => ({ limits: Boolean(request?.on) }));
  // The assistant gets the same (possibly redacted) list as the page. Settings stay in memory with
  // AI answers off, so nothing here can start Claude Code.
  const assistant = createAssistant({ getSessions: () => sessions, getStatus: () => status, demo: DEMO });
  ipcMain.handle("assistant:get", () => assistant.state());
  ipcMain.handle("assistant:ask", (_event, request) => assistant.ask({ question: request?.question, preset: request?.preset }));
  ipcMain.handle("assistant:set", (_event, patch) => assistant.set({ shareNames: patch?.shareNames }));

  const win = new BrowserWindow({
    ...SIZE,
    show: false,
    frame: false,
    backgroundColor: BACKDROP,
    webPreferences: {
      preload: path.join(__dirname, "..", "src", "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      offscreen: true,
    },
  });
  await win.loadFile(path.join(__dirname, "..", "src", "ui", "index.html"));
  await wait(800); // let the first getStatus render
  if (RANGE === "week") await win.webContents.executeJavaScript('document.getElementById("range-week").click()');
  if (TAB !== "limits") await win.webContents.executeJavaScript(`document.getElementById("tab-${TAB}").click()`);
  await wait(300);
  const FILTER = args.includes("--filter") ? args[args.indexOf("--filter") + 1] : null; // all | live | claude | codex | cloud
  if (TAB === "sessions" && /^[a-z]+$/.test(FILTER || "")) {
    await win.webContents.executeJavaScript(`document.querySelector('[data-filter="${FILTER}"]')?.click()`);
    await wait(300);
  }
  if (EXPAND) {
    // Open the first row so the details and buttons show up in the screenshot.
    await win.webContents.executeJavaScript('document.querySelector(".s-row")?.click()');
    await wait(300);
  }
  if (TAB === "assistant" && ASK) {
    await win.webContents.executeJavaScript(`document.querySelector('#a-presets [data-preset="${ASK}"]')?.click()`);
    await wait(400);
  }
  if (TAB === "assistant" && SENT) {
    await win.webContents.executeJavaScript('document.getElementById("a-sent-toggle").click()');
    await wait(300);
  }
  if (args.includes("--web")) {
    // Show the settings at the end of the Assistant tab, with the cookie field open.
    await win.webContents.executeJavaScript('document.querySelectorAll("#a-web .a-web-btn")[2]?.click(); document.getElementById("a-web").scrollIntoView({ block: "center" })');
    await wait(300);
  }
  await wait(900); // bars finish growing in
  const image = await win.webContents.capturePage();
  fs.writeFileSync(OUT, image.toPNG());
  console.log(`saved ${OUT} (${image.getSize().width}x${image.getSize().height})`);
  app.quit();
});
