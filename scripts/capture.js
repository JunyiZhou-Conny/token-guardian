"use strict";

// Dev helper: render the usage window off-screen and save it as a PNG (no Screen Recording
// permission needed). Not part of the app.
//
//   npx electron scripts/capture.js --demo --out docs/screenshot-demo.png
//   npx electron scripts/capture.js --out /tmp/real.png     # real data; may show the Keychain prompt

const path = require("node:path");
const fs = require("node:fs");
const { app, BrowserWindow, ipcMain, nativeTheme } = require("electron");
const { collectStatus } = require("../src/status");
const { demoStatus } = require("../src/demo");
const { createUsageCollector } = require("../src/usage/today");

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1];
};
const DEMO = args.includes("--demo");
const OUT = path.resolve(option("--out") || "capture.png");
const THEME = option("--theme") || "light";
const SIZE = { width: 360, height: 620 };

app.whenReady().then(async () => {
  nativeTheme.themeSource = THEME;
  const collect = createUsageCollector();
  const status = DEMO ? demoStatus() : await collectStatus({ getUsage: collect });
  ipcMain.handle("status:get", () => status);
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
  const image = await win.webContents.capturePage();
  fs.writeFileSync(OUT, image.toPNG());
  console.log(`saved ${OUT} (${image.getSize().width}x${image.getSize().height})`);
  app.quit();
});
