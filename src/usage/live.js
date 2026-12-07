"use strict";

// Which Claude Code sessions are running right now, from ~/.claude/sessions/<pid>.json (one file per
// running Claude Code process; a file can outlive its process).
//
// A file counts as live only when its process exists and the process start time matches the one the
// file recorded, so a reused pid never makes an old session look live. `procStart` is the process
// start as `ps -o lstart=` prints it in UTC with the C locale ("Sun Nov 22 20:20:00 2026"); checked on
// macOS against real sessions. Files without `procStart` fall back to `startedAt`, which must lie
// within a minute after the real process start.
//
// The result stays in the main process: it holds the working folder, pid and tty, which are used for
// the resume command and "Go to session" and are never sent to the window.

const fsp = require("node:fs/promises");
const path = require("node:path");
const { execFile } = require("node:child_process");

const PS_TIMEOUT_MS = 3000;
const STARTED_AT_SLACK_MS = 60_000;
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

function runPs(args) {
  return new Promise((resolve, reject) => {
    execFile("ps", args, { timeout: PS_TIMEOUT_MS, encoding: "utf8", env: { ...process.env, TZ: "UTC", LC_ALL: "C" } }, (error, stdout) => {
      // ps exits 1 when some pids are gone but still prints the others.
      if (error && !stdout) reject(error);
      else resolve(stdout || "");
    });
  });
}

function defaultIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

const normalize = (text) => String(text).replace(/\s+/g, " ").trim();

// "Sun Nov 22 20:20:00 2026" (UTC) -> ms, or null.
function parseLstart(text) {
  const match = /^\w{3} (\w{3}) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/.exec(normalize(text));
  if (!match || !(match[1] in MONTHS)) return null;
  return Date.UTC(Number(match[6]), MONTHS[match[1]], Number(match[2]), Number(match[3]), Number(match[4]), Number(match[5]));
}

// `ps -o pid=,lstart=,tty= -p a,b` -> Map(pid -> { lstart, tty })
function parsePs(stdout) {
  const out = new Map();
  for (const raw of stdout.split("\n")) {
    const parts = raw.trim().split(/\s+/);
    if (parts.length < 7) continue;
    const pid = Number(parts[0]);
    if (!Number.isInteger(pid)) continue;
    const tty = parts[6];
    out.set(pid, { lstart: parts.slice(1, 6).join(" "), tty: /^ttys?\d+$/.test(tty) ? `/dev/${tty}` : null });
  }
  return out;
}

function startMatches(file, actual) {
  if (typeof file.procStart === "string" && file.procStart.trim()) return normalize(file.procStart) === normalize(actual);
  const real = parseLstart(actual);
  if (real === null || !Number.isFinite(file.startedAt)) return false;
  return file.startedAt >= real - 2000 && file.startedAt - real <= STARTED_AT_SLACK_MS;
}

function claudeSessionsDir({ env, home }) {
  return path.join(env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"), "sessions");
}

// Map(sessionId -> { pid, status, statusSince, entrypoint, name, startedAt, cwd, tty }) for verified live
// sessions. `statusSince` is when the session last switched between busy and idle (ms), or null.
// Token Guardian's own assistant runs Claude Code headlessly from a folder with this name; that
// short-lived process is not a session the user opened, so it is never listed as live.
const ASSISTANT_DIR_NAME = "token-guardian-assistant";

async function readLiveSessions({ env = process.env, home, fs = fsp, ps = runPs, isAlive = defaultIsAlive } = {}) {
  const dir = claudeSessionsDir({ env, home });
  const names = await fs.readdir(dir).catch(() => []);
  const candidates = [];
  for (const name of names) {
    if (!/^\d+\.json$/.test(name)) continue;
    const text = await fs.readFile(path.join(dir, name), "utf8").catch(() => null);
    let file;
    try {
      file = JSON.parse(text);
    } catch {
      continue;
    }
    if (!file || !Number.isInteger(file.pid) || file.pid <= 1 || typeof file.sessionId !== "string" || !file.sessionId) continue;
    if (typeof file.cwd === "string" && path.basename(file.cwd) === ASSISTANT_DIR_NAME) continue; // our own assistant call
    if (!isAlive(file.pid)) continue; // stale file: the process is gone
    candidates.push(file);
  }
  const live = new Map();
  if (!candidates.length) return live;
  let table;
  try {
    table = parsePs(await ps(["-o", "pid=,lstart=,tty=", "-p", candidates.map((file) => file.pid).join(",")]));
  } catch {
    return live; // cannot verify start times: claim nothing is live rather than guess
  }
  for (const file of candidates) {
    const proc = table.get(file.pid);
    if (!proc || !startMatches(file, proc.lstart)) continue; // gone, or the pid now belongs to another process
    const previous = live.get(file.sessionId);
    if (previous && previous.startedAt > file.startedAt) continue;
    live.set(file.sessionId, {
      pid: file.pid,
      status: file.status === "busy" || file.status === "idle" ? file.status : null,
      statusSince: Number.isFinite(file.statusUpdatedAt) ? file.statusUpdatedAt : null,
      entrypoint: typeof file.entrypoint === "string" ? file.entrypoint : null,
      name: typeof file.name === "string" && file.name.trim() ? file.name.trim() : null,
      startedAt: Number.isFinite(file.startedAt) ? file.startedAt : null,
      cwd: typeof file.cwd === "string" && file.cwd ? file.cwd : null,
      tty: proc.tty,
    });
  }
  return live;
}

module.exports = { readLiveSessions, parseLstart, parsePs, claudeSessionsDir, ASSISTANT_DIR_NAME };
