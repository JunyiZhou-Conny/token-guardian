"use strict";

// The two assistant switches, kept in <userData>/settings.json:
//   aiEnabled   false until the user turns AI answers on
//   shareNames  whether session titles and project folder names may be part of what is sent
// A missing or damaged file means the defaults. Writes go to a temporary file first and are then
// renamed over the old one, so a crash never leaves half a file. If the folder cannot be written,
// the change still holds until the app quits.

const nodeFs = require("node:fs");
const path = require("node:path");

const DEFAULT_SETTINGS = Object.freeze({ aiEnabled: false, shareNames: true });
// First-run choices, in <userData>/first-run.json:
//   welcomed  false until the welcome screen was answered; nothing is read before that
//   limits    whether to read the tools' sign-ins to show plan limits (off = local logs only)
const FIRST_RUN = Object.freeze({ file: "first-run.json", defaults: Object.freeze({ welcomed: false, limits: true }) });

function clean(value, defaults) {
  const out = { ...defaults };
  if (value && typeof value === "object") {
    for (const key of Object.keys(defaults)) if (typeof value[key] === "boolean") out[key] = value[key];
  }
  return out;
}

// `file` and `defaults` let the same store keep the first-run choices in their own file (FIRST_RUN).
function createSettings({ dir = null, fs = nodeFs, file = "settings.json", defaults = DEFAULT_SETTINGS } = {}) {
  const target = dir ? path.join(dir, file) : null; // no folder: in memory only (demo, tests)
  let current = null;

  function load() {
    if (current) return current;
    let stored = null;
    if (target) {
      try {
        stored = JSON.parse(fs.readFileSync(target, "utf8"));
      } catch {
        stored = null;
      }
    }
    current = clean(stored, defaults);
    return current;
  }

  function get() {
    return { ...load() };
  }

  // Only known keys with boolean values are taken; everything else in the patch is ignored.
  function set(patch) {
    const next = { ...load() };
    if (patch && typeof patch === "object") {
      for (const key of Object.keys(defaults)) if (typeof patch[key] === "boolean") next[key] = patch[key];
    }
    current = next;
    if (target) {
      const tmp = `${target}.${process.pid}.tmp`;
      try {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
        fs.renameSync(tmp, target);
      } catch {
        try { fs.unlinkSync(tmp); } catch { /* nothing to clean up */ }
      }
    }
    return { ...next };
  }

  return { get, set };
}

module.exports = { createSettings, DEFAULT_SETTINGS, FIRST_RUN };
