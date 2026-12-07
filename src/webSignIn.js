"use strict";

// Optional sign-in on the tool's own website (claude.ai, chatgpt.com) as another way to read plan
// limits, for people who would rather not let the app read the tools' saved sign-ins on the Mac.
//
// Each site gets its own browser profile ("partition") that only this module touches. The sign-in
// cookie stays inside that profile: this module checks that it exists, lets Chromium attach it to
// requests, and can delete it. It never reads the value back, logs it, or hands it to the window.
// The advanced fallback (`setCookie`) writes a value the user pasted into the same profile.

const SITES = Object.freeze({
  claude: Object.freeze({ partition: "persist:web-claude", origin: "https://claude.ai", domain: ".claude.ai", loginPath: "/login", cookie: "sessionKey", title: "Sign in to Claude" }),
  codex: Object.freeze({ partition: "persist:web-codex", origin: "https://chatgpt.com", domain: ".chatgpt.com", loginPath: "/auth/login", cookie: "__Secure-next-auth.session-token", title: "Sign in to ChatGPT" }),
});
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_COOKIE_LENGTH = 8192;
const COOKIE_PART_LENGTH = 3933; // the size the sites' sign-in library uses for each part

// Websites refuse or challenge browsers that announce themselves as embedded apps.
function plainUserAgent(userAgent) {
  return String(userAgent || "").replace(/\s(?:Electron|token-guardian|TokenGuardian)\/\S+/gi, "");
}

// A pasted cookie value: one token, no separators that could smuggle in other cookies.
function cleanCookieValue(value) {
  if (typeof value !== "string") return null;
  // Spaces and line breaks sneak in when two parts are joined by hand; a cookie never has any.
  const text = value.replace(/\s+/g, "").replace(/^[\w.-]+=/, "");
  if (!text || text.length > MAX_COOKIE_LENGTH || /[;,"\\]/.test(text)) return null;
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

  // A long session cookie is stored by the site in numbered parts ("name.0", "name.1"); the user
  // pastes the parts joined in order and they are split the same way again.
  async function setCookie(tool, value) {
    const { origin, domain, cookie } = site(tool);
    const text = cleanCookieValue(value);
    if (!text) return false;
    const cookies = profile(tool).cookies;
    const stale = (await cookies.get({ url: origin })).filter((entry) => entry.name === cookie || entry.name.startsWith(`${cookie}.`));
    for (const entry of stale) await cookies.remove(origin, entry.name);
    const parts = text.length <= COOKIE_PART_LENGTH ? [text] : text.match(new RegExp(`.{1,${COOKIE_PART_LENGTH}}`, "g"));
    const expirationDate = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
    for (const [index, part] of parts.entries()) {
      await cookies.set({
        // Same domain as the site's own cookie, so the site replaces it when it renews the sign-in.
        url: origin, domain, name: parts.length === 1 ? cookie : `${cookie}.${index}`, value: part,
        secure: true, httpOnly: true, sameSite: "lax", expirationDate,
      });
    }
    onChange(tool);
    return true;
  }

  return { signedIn, open, close, getJson, signOut, setCookie };
}

module.exports = { createWebSignIn, plainUserAgent, cleanCookieValue, SITES };
