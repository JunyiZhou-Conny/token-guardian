"use strict";

const { contextBridge, ipcRenderer } = require("electron");

// The only bridge the page gets: read the latest status and sessions, ask for a refresh, copy a
// session's text, bring a session's window forward, or quit. The page sends session ids only; the
// main process looks up everything else and never hands the page a folder path.
contextBridge.exposeInMainWorld("tokenMonitor", {
  getStatus: (options = {}) => ipcRenderer.invoke("status:get", { force: Boolean(options.force) }),
  onShown: (callback) => ipcRenderer.on("status:shown", () => callback()),
  getSessions: (options = {}) => ipcRenderer.invoke("sessions:get", { force: Boolean(options.force) }),
  onSessionsUpdated: (callback) => ipcRenderer.on("sessions:updated", () => callback()),
  copySessionText: (request = {}) => ipcRenderer.invoke("sessions:copy", {
    sessionId: String(request.sessionId || ""),
    kind: String(request.kind || ""),
    text: typeof request.text === "string" ? request.text : undefined,
  }),
  focusSession: (sessionId) => ipcRenderer.invoke("sessions:focus", { sessionId: String(sessionId || "") }),
  quit: () => ipcRenderer.invoke("app:quit"),
});
