"use strict";

// Streams complete lines out of a local log file, starting at a byte offset.
//
// Only complete lines (ending in "\n") are handed to `onLine`; a half-written last line is left
// for the next scan, and the returned `offset` points just past the last newline. Compressed
// (.zst) files cannot be resumed mid-stream, so they are always read from the start; a cut-off
// final frame (a file still being written) ends the read without failing it.

const fsp = require("node:fs/promises");
const zlib = require("node:zlib");

const NEWLINE = 0x0a;
const CHUNK_BYTES = 1 << 20;

async function readLines(file, { start = 0, compressed = false, fs = fsp, onLine }) {
  const handle = await fs.open(file, "r");
  let source = handle.createReadStream({ start: compressed ? 0 : start, highWaterMark: CHUNK_BYTES, autoClose: false });
  if (compressed) source = source.pipe(zlib.createZstdDecompress());

  let carry = null;
  let consumed = compressed ? 0 : start;
  try {
    for await (const chunk of source) {
      let from = 0;
      let index;
      while ((index = chunk.indexOf(NEWLINE, from)) !== -1) {
        const piece = chunk.subarray(from, index);
        const line = carry ? Buffer.concat([carry, piece]) : piece;
        carry = null;
        consumed += line.length + 1;
        if (line.length) onLine(line);
        from = index + 1;
      }
      if (from < chunk.length) {
        const rest = chunk.subarray(from);
        carry = carry ? Buffer.concat([carry, rest]) : Buffer.from(rest);
      }
    }
  } catch (error) {
    // A truncated zstd frame means the writer has not finished; keep what was complete.
    if (!compressed) throw error;
  } finally {
    await handle.close().catch(() => {});
  }
  return { offset: consumed };
}

// Cheap pre-filter on the raw bytes before paying for JSON.parse.
function bufferIncludes(buffer, needles) {
  return needles.some((needle) => buffer.includes(needle));
}

function parseJson(buffer) {
  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch {
    return null;
  }
}

// Recursively list files under `dir` whose name passes `accept` and that changed since `sinceMs`.
async function listChangedFiles(dir, { fs = fsp, accept, sinceMs }) {
  const found = [];
  async function walk(current) {
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = `${current}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && accept(entry.name)) {
        const info = await fs.stat(full).catch(() => null);
        if (info && info.mtimeMs >= sinceMs) found.push({ path: full, size: info.size, mtimeMs: info.mtimeMs, ino: info.ino });
      }
    }
  }
  await walk(dir);
  return found;
}

// Decide how much of a file to read this time, given what the previous scan saw.
// Returns null when nothing changed.
function planRead(file, previous, compressed) {
  if (!previous) return { start: 0, fresh: true };
  if (previous.size === file.size && previous.mtimeMs === file.mtimeMs && previous.ino === file.ino) return null;
  if (compressed || previous.ino !== file.ino || file.size < previous.offset) return { start: 0, fresh: true };
  return { start: previous.offset, fresh: false };
}

module.exports = { readLines, bufferIncludes, parseJson, listChangedFiles, planRead };
