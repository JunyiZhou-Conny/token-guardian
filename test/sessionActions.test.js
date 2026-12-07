"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { shellQuote, resumeCommand, clipboardText, focusSession, findOwningApp, appBundleOf, makeTools, TIMEOUTS_MS, TERMINAL_SCRIPT, ITERM_SCRIPT } = require("../src/sessionActions");

const SECRET_CWD = "/Users/someone/it's a \"private\" $HOME folder";

const claude = (extra = {}) => ({ id: "0f6c2a1e-1111-4222-8333-944455556666", tool: "claude", live: "busy", private: { cwd: SECRET_CWD, pid: 500, tty: "/dev/ttys005" }, ...extra });

test("resume commands are shell-quoted: spaces, single quotes and $ stay literal", () => {
  assert.equal(shellQuote("a b"), "'a b'");
  assert.equal(shellQuote("it's"), "'it'\\''s'");
  assert.equal(resumeCommand(claude()), `cd '/Users/someone/it'\\''s a "private" $HOME folder' && claude --resume 0f6c2a1e-1111-4222-8333-944455556666`);
  assert.equal(resumeCommand(claude({ private: { cwd: null } })), "claude --resume 0f6c2a1e-1111-4222-8333-944455556666");
  assert.equal(resumeCommand({ id: "thread-1", tool: "codex", private: { cwd: SECRET_CWD } }), "codex resume thread-1");
  assert.equal(resumeCommand({ id: "x; rm y", tool: "codex", private: {} }), "codex resume 'x; rm y'");
});

test("copy texts: resume needs a known session, /compact is fixed, the hand-off text is bounded", () => {
  assert.equal(clipboardText(null, "resume"), null);
  assert.equal(clipboardText(claude(), "compact"), "/compact");
  assert.equal(clipboardText(null, "handoff", "Summarize what we've done."), "Summarize what we've done.");
  assert.equal(clipboardText(null, "handoff", "x".repeat(5000)), null);
  assert.equal(clipboardText(null, "handoff", ""), null);
  assert.equal(clipboardText(claude(), "something-else", "text"), null);
});

function tools({ chain, osascript = async () => "ok", open = async () => "" }) {
  const calls = { ps: [], osascript: [], open: [] };
  return {
    calls,
    ps: async (args) => {
      calls.ps.push(args);
      const pid = Number(args.at(-1));
      const row = chain[pid];
      if (!row) throw new Error("no such process");
      return `${row[0]} ${row[1]}\n`;
    },
    osascript: async (args) => { calls.osascript.push(args); return osascript(args); },
    open: async (args) => { calls.open.push(args); return open(args); },
  };
}

const TERMINAL_CHAIN = {
  500: [499, "claude"],
  499: [498, "-zsh"],
  498: [400, "login"],
  400: [1, "/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal"],
};

test("Terminal: a fixed script picks the tab by tty, passed as an argument", async () => {
  const t = tools({ chain: TERMINAL_CHAIN });
  assert.deepEqual(await focusSession(claude(), t), { ok: true, code: "tab", app: "Terminal" });
  assert.deepEqual(t.calls.osascript, [["-e", TERMINAL_SCRIPT, "/dev/ttys005"]]);
  assert.ok(!TERMINAL_SCRIPT.includes("ttys") && !ITERM_SCRIPT.includes("ttys"), "the tty is never part of the script");
  assert.ok(TERMINAL_SCRIPT.startsWith("on run argv") && ITERM_SCRIPT.startsWith("on run argv"));
  assert.deepEqual(t.calls.open, []);
});

test("Terminal without Automation permission or a matching tab: the app comes forward without picking a tab", async () => {
  const denied = tools({ chain: TERMINAL_CHAIN, osascript: async () => { throw new Error("Not authorized to send Apple events"); } });
  assert.deepEqual(await focusSession(claude(), denied), { ok: true, code: "appOnly", app: "Terminal" });
  assert.deepEqual(denied.calls.open, [["-a", "/System/Applications/Utilities/Terminal.app"]]);
  const missing = tools({ chain: TERMINAL_CHAIN, osascript: async () => "missing\n" });
  assert.equal((await focusSession(claude(), missing)).code, "appOnly");
});

test("an unanswered Automation prompt is reported as pending, without bringing the app over it", async () => {
  // execFile's error after it killed a slow osascript.
  const slow = async () => { throw Object.assign(new Error("Command failed"), { killed: true, signal: "SIGTERM" }); };
  const t = tools({ chain: TERMINAL_CHAIN, osascript: slow });
  assert.deepEqual(await focusSession(claude(), t), { ok: false, code: "permissionPending", app: "Terminal" });
  assert.deepEqual(t.calls.open, []);
});

test("osascript gets long enough for the Automation prompt; ps and open stay short", async () => {
  const seen = {};
  const fakeExecFile = (command, args, options, done) => { seen[command] = options.timeout; done(null, "ok\n"); };
  const made = makeTools(fakeExecFile);
  for (const command of ["ps", "osascript", "open"]) assert.equal(await made[command](["x"]), "ok\n");
  assert.equal(seen.ps, 5000);
  assert.equal(seen.open, 5000);
  assert.ok(seen.osascript >= 60_000, "the first-use consent prompt needs well over 5 s");
  assert.equal(seen.osascript, TIMEOUTS_MS.osascript);
});

test("iTerm2 uses its own script", async () => {
  const t = tools({ chain: { 500: [450, "claude"], 450: [1, "/Applications/iTerm.app/Contents/MacOS/iTerm2"] } });
  assert.deepEqual(await focusSession(claude(), t), { ok: true, code: "tab", app: "iTerm" });
  assert.equal(t.calls.osascript[0][1], ITERM_SCRIPT);
});

test("editors and other terminals: walk up to the owning app and bring it forward", async () => {
  const t = tools({ chain: {
    500: [480, "claude"],
    480: [470, "/Applications/Cursor.app/Contents/Frameworks/Cursor Helper (Plugin).app/Contents/MacOS/Cursor Helper (Plugin)"],
  } });
  assert.deepEqual(await focusSession(claude({ private: { cwd: SECRET_CWD, pid: 500, tty: null } }), t), { ok: true, code: "app", app: "Cursor" });
  assert.deepEqual(t.calls.open, [["-a", "/Applications/Cursor.app"]]);
  assert.deepEqual(t.calls.osascript, []);
});

test("labeled failures: no owning app, not live, Codex, unknown session; nothing leaks the folder", async () => {
  const tmux = tools({ chain: { 500: [300, "claude"], 300: [1, "tmux"] } });
  const results = [
    await focusSession(claude(), tmux),
    await focusSession(claude({ live: null, private: { cwd: SECRET_CWD, pid: null, tty: null } }), tmux),
    await focusSession({ id: "thread-1", tool: "codex", live: "working", private: { cwd: SECRET_CWD } }, tmux),
    await focusSession(null, tmux),
    await focusSession(claude(), tools({ chain: {} })),
  ];
  assert.deepEqual(results.map((r) => r.code), ["notFound", "notLive", "unsupported", "notFound", "notFound"]);
  assert.ok(!JSON.stringify(results).includes("someone"));
});

test("app bundles are taken from absolute paths only", () => {
  assert.equal(appBundleOf("/Applications/Visual Studio Code.app/Contents/Frameworks/Code Helper (Plugin).app/Contents/MacOS/Code Helper (Plugin)"), "/Applications/Visual Studio Code.app");
  assert.equal(appBundleOf("Terminal.app/Contents/MacOS/Terminal"), null);
  assert.equal(appBundleOf("/usr/bin/login"), null);
});

test("the owning app is a parent, never the session's own packed program", async () => {
  const table = {
    500: "400 /Users/someone/Library/Application Support/Claude/claude-code/2.1.0/claude.app/Contents/MacOS/claude",
    400: "300 /Applications/Claude.app/Contents/Helpers/disclaimer",
    300: "1 /Applications/Claude.app/Contents/MacOS/Claude",
  };
  const ps = async (args) => table[args.at(-1)] || "";
  assert.equal(await findOwningApp(500, { ps }), "/Applications/Claude.app");
  assert.equal(await findOwningApp(300, { ps }), null);
});
