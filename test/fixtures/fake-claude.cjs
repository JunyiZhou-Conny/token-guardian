#!/usr/bin/env node
"use strict";
// Stands in for `claude -p ... --output-format json` in tests. Reads the prompt from stdin, writes
// what it was given (args, prompt, env names) to FAKE_CLAUDE_RECORD, and answers per FAKE_CLAUDE_MODE.
const fs = require("node:fs");
const mode = process.env.FAKE_CLAUDE_MODE || "ok";
let prompt = "";
process.stdin.on("data", (chunk) => { prompt += chunk; });
process.stdin.on("end", () => {
  if (process.env.FAKE_CLAUDE_RECORD) {
    fs.writeFileSync(process.env.FAKE_CLAUDE_RECORD, JSON.stringify({ args: process.argv.slice(2), prompt, envNames: Object.keys(process.env), cwd: process.cwd() }));
  }
  const reply = (result, extra = {}) => process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result, total_cost_usd: 0.0002, ...extra }));
  const answer = { answer: "Wrap up the parser session: its context is 84% full.", sessions: [{ ref: "S1", actions: ["compact", "handoff", "delete"] }, { ref: "S9", actions: ["focus"] }, { ref: "S1", actions: ["focus"] }] };
  if (mode === "hang") { setInterval(() => {}, 1000); return; }
  if (mode === "tree") {
    // A wrapper that does not exec: it starts another process and waits. Both must go at a timeout.
    const { spawn } = require("node:child_process");
    const grandchild = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    fs.writeFileSync(`${process.env.FAKE_CLAUDE_RECORD}.pid`, String(grandchild.pid));
    setInterval(() => {}, 1000);
    return;
  }
  if (mode === "split") {
    // A valid reply written in two pieces that cut one multi-byte character in half.
    const bytes = Buffer.from(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify({ answer: "上下文已用 84%。", sessions: [] }), total_cost_usd: 0.0002 }));
    const cut = bytes.indexOf(Buffer.from("下")) + 1;
    process.stdout.write(bytes.subarray(0, cut));
    setTimeout(() => process.stdout.write(bytes.subarray(cut)), 150);
    return;
  }
  if (mode === "ok") reply(JSON.stringify(answer));
  else if (mode === "fenced") reply(`\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``);
  else if (mode === "numbered") reply(JSON.stringify({ answer: 'Session 1 is the fullest; "Session 2" and Session 3 are fine. Session 9 is not known.', sessions: [] }));
  else if (mode === "plain") reply("I don't know which session that is.");
  else if (mode === "signedOut") { reply("Invalid API key · Please run /login", { is_error: true }); process.exitCode = 1; }
  else if (mode === "modelError") { reply("The model is overloaded", { is_error: true }); process.exitCode = 1; }
  else if (mode === "garbage") process.stdout.write("Segmentation fault");
  else if (mode === "crash") { process.stderr.write("boom"); process.exitCode = 2; }
});
