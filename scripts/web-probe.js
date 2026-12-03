"use strict";

// Development aid: sign in on claude.ai and chatgpt.com in the app's own web profiles and print
// the SHAPE of the usage responses (key names, numbers, dates; every other string is hidden).
//
//   npx electron scripts/web-probe.js [claude|codex]
//
// Uses the same profile folder as the app, so the sign-in carries over. Quit the app first.

const path = require("node:path");
const { app, session, BrowserWindow } = require("electron");
const { createWebSignIn, SITES } = require("../src/webSignIn");

app.setPath("userData", path.join(app.getPath("appData"), "Token Guardian"));
const only = process.argv.slice(2).find((arg) => arg === "claude" || arg === "codex");

function shape(value, depth = 0) {
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return /^\d{4}-\d{2}-\d{2}T/.test(value) ? "<date>" : `<text ${value.length}>`;
  if (depth > 6) return "<deep>";
  if (Array.isArray(value)) return value.length ? [shape(value[0], depth + 1), `<${value.length} items>`] : [];
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner, depth + 1)]));
}
const show = (label, value) => console.log(`${label}: ${JSON.stringify(value)}`);

async function waitForSignIn(web, tool) {
  if (await web.signedIn(tool)) return true;
  web.open(tool);
  console.log(`${tool}: waiting for you to sign in (up to 5 minutes)`);
  for (let i = 0; i < 150; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    if (await web.signedIn(tool)) {
      await new Promise((resolve) => setTimeout(resolve, 4000));
      web.close(tool);
      return true;
    }
  }
  // Names only, to tell "never signed in" from "the sign-in cookie has another name".
  const names = (await session.fromPartition(SITES[tool].partition).cookies.get({ url: SITES[tool].origin })).map((cookie) => cookie.name).sort();
  show(`${tool} cookie names after waiting`, names);
  web.close(tool);
  return false;
}

async function probeClaude(web) {
  const orgs = await web.getJson("claude", "/api/organizations");
  show("claude organizations status", orgs.status);
  if (!Array.isArray(orgs.body)) return show("claude organizations body", shape(orgs.body));
  orgs.body.forEach((org, index) => {
    show(`claude org ${index} keys`, Object.keys(org).sort());
    show(`claude org ${index} capabilities`, org.capabilities);
    show(`claude org ${index} rate_limit_tier`, org.rate_limit_tier ?? null);
  });
  const org = orgs.body.find((entry) => Array.isArray(entry.capabilities) && entry.capabilities.includes("chat")) || orgs.body[0];
  if (!org?.uuid) return show("claude", "no organization id");
  const usage = await web.getJson("claude", `/api/organizations/${org.uuid}/usage`);
  show("claude usage status", usage.status);
  show("claude usage shape", shape(usage.body));
}

async function probeCodex(web) {
  const auth = await web.getJson("codex", "/api/auth/session");
  show("codex session status", auth.status);
  show("codex session keys", auth.body && typeof auth.body === "object" ? Object.keys(auth.body).sort() : null);
  const token = auth.body?.accessToken;
  if (typeof token !== "string") return show("codex", "no access token in the session document");
  const usage = await web.getJson("codex", "/backend-api/wham/usage", { Authorization: `Bearer ${token}` });
  show("codex usage status", usage.status);
  show("codex usage shape", shape(usage.body));
}

app.whenReady().then(async () => {
  const web = createWebSignIn({ session, BrowserWindow });
  app.on("window-all-closed", () => {});
  for (const [tool, probe] of [["claude", probeClaude], ["codex", probeCodex]]) {
    if (only && only !== tool) continue;
    try {
      if (await waitForSignIn(web, tool)) await probe(web);
      else show(tool, "not signed in");
    } catch (error) {
      show(`${tool} failed`, error?.name || "error");
    }
  }
  app.quit();
});
