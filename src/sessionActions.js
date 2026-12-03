"use strict";

// The Sessions view's buttons, run in the main process. The window only sends a session id and an
// action; the working folder, pid and tty never leave this process except inside a copied resume
// command. Token Guardian never types into a session: it copies text and brings windows forward.
//
// "Go to session" for Claude Code: walk the session process's parents to the app that owns it.
// Terminal.app and iTerm2 get a fixed AppleScript that selects the tab whose tty matches (the tty is
// passed as an argument, never pasted into the script); if that fails (for example Automation
// permission was declined) or for any other app, the app is brought forward without picking a tab.
// Codex has no process-to-session mapping, so it only offers the resume command.

const path = require("node:path");
const { execFile } = require("node:child_process");

// ps and open answer at once. osascript waits while macOS asks "Token Guardian wants to control
// Terminal" the first time, which people take a while to read, so it gets about as long as an
// AppleScript Apple event would (2 minutes) before it is treated as unanswered.
const TIMEOUTS_MS = { ps: 5000, open: 5000, osascript: 120_000 };
const MAX_PARENT_HOPS = 30;

// Single-quote for POSIX shells: 'it'\''s'.
function shellQuote(text) {
  return `'${String(text).replace(/'/g, "'\\''")}'`;
}

const SAFE_ID = /^[A-Za-z0-9._-]+$/;

function resumeCommand(session) {
  const id = SAFE_ID.test(session.id) ? session.id : shellQuote(session.id);
  if (session.tool === "codex") return `codex resume ${id}`;
  const cwd = session.private?.cwd;
  return cwd ? `cd ${shellQuote(cwd)} && claude --resume ${id}` : `claude --resume ${id}`;
}

const MAX_CLIPBOARD_TEXT = 1000;

// Text for a Copy button, or null when the request is not one we build.
function clipboardText(session, kind, text) {
  if (kind === "resume") return session ? resumeCommand(session) : null;
  if (kind === "compact") return "/compact";
  // The hand-off wording lives with the rest of the window's text (COPY in src/ui/app.js).
  if (kind === "handoff" && typeof text === "string" && text.trim() && text.length <= MAX_CLIPBOARD_TEXT) return text;
  return null;
}

const TERMINAL_SCRIPT = `on run argv
  set target to item 1 of argv
  tell application id "com.apple.Terminal"
    repeat with w in windows
      repeat with t in tabs of w
        if tty of t is target then
          set selected of t to true
          set index of w to 1
          activate
          return "ok"
        end if
      end repeat
    end repeat
  end tell
  return "missing"
end run`;

const ITERM_SCRIPT = `on run argv
  set target to item 1 of argv
  tell application id "com.googlecode.iterm2"
    repeat with w in windows
      repeat with t in tabs of w
        repeat with s in sessions of t
          if tty of s is target then
            select w
            tell t to select
            tell s to select
            activate
            return "ok"
          end if
        end repeat
      end repeat
    end repeat
  end tell
  return "missing"
end run`;

const TAB_SCRIPTS = { "Terminal.app": TERMINAL_SCRIPT, "iTerm.app": ITERM_SCRIPT, "iTerm2.app": ITERM_SCRIPT };

function runTool(command, timeout, run = execFile) {
  return (args) => new Promise((resolve, reject) => {
    run(command, args, { timeout, encoding: "utf8" }, (error, stdout) => (error ? reject(error) : resolve(stdout || "")));
  });
}

function makeTools(run = execFile) {
  const tools = {};
  for (const [command, timeout] of Object.entries(TIMEOUTS_MS)) tools[command] = runTool(command, timeout, run);
  return tools;
}

const DEFAULT_TOOLS = makeTools();

// execFile kills a command that outlives its timeout and reports `killed` on the error.
const timedOut = (error) => Boolean(error?.killed) || error?.code === "ETIMEDOUT";

// "/Applications/Cursor.app/Contents/Frameworks/Cursor Helper (Plugin).app/Contents/MacOS/..." -> "/Applications/Cursor.app"
function appBundleOf(command) {
  if (typeof command !== "string" || !command.startsWith("/")) return null;
  const at = command.indexOf(".app/Contents/");
  return at === -1 ? null : command.slice(0, at + 4);
}

async function findOwningApp(pid, { ps }) {
  let current = pid;
  for (let hop = 0; hop < MAX_PARENT_HOPS && Number.isInteger(current) && current > 1; hop++) {
    const match = /^\s*(\d+)\s+(.+)$/.exec((await ps(["-o", "ppid=,comm=", "-p", String(current)])).trim());
    if (!match) return null;
    // The session's own program can itself be packed as "claude.app" (the copy the Claude desktop
    // app runs); that is not a window, so only its parents count.
    const app = hop === 0 ? null : appBundleOf(match[2].trim());
    if (app) return app;
    current = Number(match[1]);
  }
  return null;
}

// Result codes the window turns into text: tab (the exact tab), appOnly (the app, tab not picked),
// app (the app), permissionPending (the Automation prompt went unanswered), notFound, notLive,
// unsupported (Codex).
async function focusSession(session, tools = DEFAULT_TOOLS) {
  if (!session) return { ok: false, code: "notFound" };
  if (session.tool !== "claude") return { ok: false, code: "unsupported" };
  const pid = session.private?.pid;
  if (!pid || !session.live) return { ok: false, code: "notLive" };
  let appPath;
  try {
    appPath = await findOwningApp(pid, tools);
  } catch {
    appPath = null;
  }
  if (!appPath) return { ok: false, code: "notFound" };
  const bundle = path.basename(appPath);
  const app = bundle.replace(/\.app$/, "");
  const script = TAB_SCRIPTS[bundle];
  const tty = session.private?.tty;
  if (script && tty) {
    try {
      if ((await tools.osascript(["-e", script, tty])).trim() === "ok") return { ok: true, code: "tab", app };
    } catch (error) {
      // Still waiting on the Automation prompt: don't bring the app over it.
      if (timedOut(error)) return { ok: false, code: "permissionPending", app };
      // Automation permission declined or the app is busy: fall back to the app itself.
    }
  }
  try {
    await tools.open(["-a", appPath]);
    return { ok: true, code: script ? "appOnly" : "app", app };
  } catch {
    return { ok: false, code: "notFound" };
  }
}

module.exports = { shellQuote, resumeCommand, clipboardText, focusSession, findOwningApp, appBundleOf, makeTools, TIMEOUTS_MS, TERMINAL_SCRIPT, ITERM_SCRIPT };
