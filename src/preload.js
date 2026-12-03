"use strict";

const { contextBridge, ipcRenderer } = require("electron");

// The only bridge the page gets: read the latest status and sessions, ask for a refresh, copy a
// session's text, bring a session's window forward, use the assistant, or quit. The page sends
// session ids only (and, for the assistant, the question the user typed); the main process looks
// up everything else and never hands the page a folder path.
contextBridge.exposeInMainWorld("tokenMonitor", {
  getStatus: (options = {}) => ipcRenderer.invoke("status:get", { force: Boolean(options.force) }),
  onShown: (callback) => ipcRenderer.on("status:shown", () => callback()),
  onUpdated: (callback) => ipcRenderer.on("status:updated", () => callback()),
  getSessions: (options = {}) => ipcRenderer.invoke("sessions:get", { force: Boolean(options.force) }),
  onSessionsUpdated: (callback) => ipcRenderer.on("sessions:updated", () => callback()),
  copySessionText: (request = {}) => ipcRenderer.invoke("sessions:copy", {
    sessionId: String(request.sessionId || ""),
    kind: String(request.kind || ""),
    text: typeof request.text === "string" ? request.text : undefined,
  }),
  focusSession: (sessionId) => ipcRenderer.invoke("sessions:focus", { sessionId: String(sessionId || "") }),
  getAssistant: () => ipcRenderer.invoke("assistant:get"),
  askAssistant: (request = {}) => ipcRenderer.invoke("assistant:ask", {
    question: typeof request.question === "string" ? request.question.slice(0, 500) : undefined,
    preset: typeof request.preset === "string" ? request.preset : undefined,
  }),
  setAssistantSettings: (patch = {}) => ipcRenderer.invoke("assistant:set", {
    aiEnabled: typeof patch.aiEnabled === "boolean" ? patch.aiEnabled : undefined,
    shareNames: typeof patch.shareNames === "boolean" ? patch.shareNames : undefined,
  }),
  getWelcome: () => ipcRenderer.invoke("welcome:get"),
  finishWelcome: (choice = {}) => ipcRenderer.invoke("welcome:done", {
    limits: choice.limits !== false,
    openAtLogin: typeof choice.openAtLogin === "boolean" ? choice.openAtLogin : undefined,
  }),
  setLimits: (on) => ipcRenderer.invoke("limits:set", { on: Boolean(on) }),
  getWeb: () => ipcRenderer.invoke("web:get"),
  openWebSignIn: (tool) => ipcRenderer.invoke("web:open", { tool: String(tool || "") }),
  signOutWeb: (tool) => ipcRenderer.invoke("web:signOut", { tool: String(tool || "") }),
  pasteWebCookie: (tool, value) => ipcRenderer.invoke("web:paste", { tool: String(tool || ""), value: typeof value === "string" ? value.slice(0, 8192) : "" }),
  quit: () => ipcRenderer.invoke("app:quit"),
});
