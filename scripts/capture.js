"use strict";

// Dev helper: render the usage window off-screen and save it as a PNG (no Screen Recording
// permission needed). Not part of the app.
//
//   npx electron scripts/capture.js --demo --out docs/screenshot-demo.png
//   npx electron scripts/capture.js --demo --tab sessions --out docs/screenshot-sessions-demo.png
//   npx electron scripts/capture.js --out /tmp/real.png     # real data; may show the Keychain prompt
//   npx electron scripts/capture.js --tab sessions --redact --out /tmp/sessions.png
//
// --redact replaces session titles with "Session 1", "Session 2"…, project folders with
// "project-a", "project-b"… and session ids with placeholders before the page sees them, so a
// real-data screenshot can be shared. Copy and "Go to session" do nothing here.

const path = require("node:path");
const fs = require("node:fs");
const { app, BrowserWindow, ipcMain, nativeTheme } = require("electron");
const { collectStatus } = require("../src/status");
const { demoStatus, demoSessions } = require("../src/demo");
const { createLocalCollector } = require("../src/usage/today");
const { publicSessions } = require("../src/usage/sessions");

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1];
};
const DEMO = args.includes("--demo");
const REDACT = args.includes("--redact");
const TAB = option("--tab") || "limits";
const OUT = path.resolve(option("--out") || "capture.png");
const THEME = option("--theme") || "light";
const SIZE = { width: 360, height: 660 };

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
  nativeTheme.themeSource = THEME;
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
  ipcMain.handle("sessions:get", () => sessions);
  ipcMain.handle("sessions:copy", () => ({ ok: false, code: "demo" }));
  ipcMain.handle("sessions:focus", () => ({ ok: false, code: "demo" }));
  ipcMain.handle("app:quit", () => app.quit());

  const win = new BrowserWindow({
    ...SIZE,
    show: false,
    frame: false,
    backgroundColor: THEME === "dark" ? "#1c1c1e" : "#f7f7f5",
    webPreferences: {
      preload: path.join(__dirname, "..", "src", "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      offscreen: true,
    },
  });
  await win.loadFile(path.join(__dirname, "..", "src", "ui", "index.html"));
  await new Promise((resolve) => setTimeout(resolve, 800)); // let the first getStatus render
  if (TAB === "sessions") {
    await win.webContents.executeJavaScript('document.getElementById("tab-sessions").click()');
    await new Promise((resolve) => setTimeout(resolve, 300));
    // Open the first row so the details and buttons show up in the screenshot.
    await win.webContents.executeJavaScript('document.querySelector(".s-row")?.click()');
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const image = await win.webContents.capturePage();
  fs.writeFileSync(OUT, image.toPNG());
  console.log(`saved ${OUT} (${image.getSize().width}x${image.getSize().height})`);
  app.quit();
});
