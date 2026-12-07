"use strict";
// Dev helper: draws the app icon (a ring gauge on a dark rounded square) to assets/icon-1024.png.
//   npx electron scripts/make-icon.js
const path = require("node:path");
const fs = require("node:fs");
const { app, BrowserWindow } = require("electron");

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<rect x="100" y="100" width="824" height="824" rx="185" fill="#262b33"/>
<circle cx="512" cy="512" r="230" fill="none" stroke="#3a414c" stroke-width="72"/>
<circle cx="512" cy="512" r="230" fill="none" stroke="#9be7c4" stroke-width="72" stroke-linecap="round"
  stroke-dasharray="940 1445" transform="rotate(-90 512 512)"/>
<circle cx="512" cy="512" r="46" fill="#c9785c"/>
</svg>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, webPreferences: { offscreen: true } });
  await win.loadURL(`data:text/html,<body style="margin:0;background:transparent">${encodeURIComponent(SVG)}</body>`);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const image = await win.webContents.capturePage();
  const out = path.join(__dirname, "..", "assets", "icon-1024.png");
  fs.writeFileSync(out, image.resize({ width: 1024, height: 1024 }).toPNG());
  console.log(`saved ${out}`);
  app.quit();
});
