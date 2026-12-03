"use strict";

// Optional sign-in on the tool's own website (claude.ai only, see below) as another way to read plan
// limits, for people who would rather not let the app read the tools' saved sign-ins on the Mac.
//
// Each site gets its own browser profile ("partition") that only this module touches. The sign-in
// cookie stays inside that profile: this module checks that it exists, lets Chromium attach it to
// requests, and can delete it. It never reads the value back, logs it, or hands it to the window.
// The advanced fallback (`setCookie`) writes a value the user pasted into the same profile.

// chatgpt.com is not offered: its sign-in asks for a passkey, which an app window cannot use, and a
// pasted session cookie was not accepted there (tried 2026-12-03). Codex keeps its saved sign-in.
const SITES = Object.freeze({
  claude: Object.freeze({ partition: "persist:web-claude", origin: "https://claude.ai", loginPath: "/login", cookie: "sessionKey", title: "Sign in to Claude" }),
});
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_COOKIE_LENGTH = 8192;

// Websites refuse or challenge browsers that announce themselves as embedded apps.
function plainUserAgent(userAgent) {
  return String(userAgent || "").replace(/\s(?:Electron|token-guardian|TokenGuardian)\/\S+/gi, "");
}

// A pasted cookie value: one token, no separators that could smuggle in other cookies.
function cleanCookieValue(value) {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/^sessionKey=/, "");
  if (!text || text.length > MAX_COOKIE_LENGTH || /[\s;,"\\]/.test(text)) return null;
  return text;
}

function createWebSignIn({ session, BrowserWindow, onChange = () => {} }) {
  const prepared = new Map();
  const windows = new Map();

  function site(tool) {
    const found = SITES[tool];
    if (!found) throw new Error("unknown tool");
    return found;
  }

  function profile(tool) {
    const { partition } = site(tool);
    if (!prepared.has(tool)) {
      const ses = session.fromPartition(partition);
      ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
      ses.setUserAgent(plainUserAgent(ses.getUserAgent()));
      prepared.set(tool, ses);
    }
    return prepared.get(tool);
  }

  // The session cookie can be split into numbered parts ("name.0", "name.1").
  async function signedIn(tool) {
    const { origin, cookie } = site(tool);
    const cookies = await profile(tool).cookies.get({ url: origin });
    return cookies.some((entry) => entry.name === cookie || entry.name.startsWith(`${cookie}.`));
  }

  function open(tool) {
    const { origin, loginPath, title } = site(tool);
    if (windows.has(tool)) {
      windows.get(tool).focus();
      return;
    }
    const win = new BrowserWindow({
      width: 520,
      height: 760,
      title,
      autoHideMenuBar: true,
      webPreferences: { session: profile(tool), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    const httpsOnly = (event, url) => { if (!/^https:\/\//i.test(url)) event.preventDefault(); };
    win.webContents.on("will-navigate", httpsOnly);
    win.webContents.on("will-redirect", httpsOnly);
    // Sign-in with another account provider opens a pop-up; it stays in the same profile.
    win.webContents.setWindowOpenHandler(({ url }) => (/^https:\/\//i.test(url) ? { action: "allow" } : { action: "deny" }));
    win.on("page-title-updated", (event) => event.preventDefault());
    win.on("closed", () => {
      windows.delete(tool);
      onChange(tool);
    });
    windows.set(tool, win);
    win.loadURL(origin + loginPath);
  }

  function close(tool) {
    windows.get(tool)?.close();
  }

  // GET a JSON document from the site with the profile's cookies. Returns { status, body }.
  async function getJson(tool, path, headers = {}) {
    const { origin } = site(tool);
    const response = await profile(tool).fetch(origin + path, {
      headers: { Accept: "application/json", ...headers },
      credentials: "include",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  }

  async function signOut(tool) {
    close(tool);
    await profile(tool).clearStorageData();
    onChange(tool);
  }

  async function setCookie(tool, value) {
    const { origin, cookie } = site(tool);
    const text = cleanCookieValue(value);
    if (!text) return false;
    await profile(tool).cookies.set({
      url: origin, name: cookie, value: text, secure: true, httpOnly: true, sameSite: "lax",
      expirationDate: Math.floor(Date.now() / 1000) + 30 * 24 * 3600,
    });
    onChange(tool);
    return true;
  }

  return { signedIn, open, close, getJson, signOut, setCookie };
}

module.exports = { createWebSignIn, plainUserAgent, cleanCookieValue, SITES };
