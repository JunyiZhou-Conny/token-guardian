# Token Guardian contributor and agent guidance

Token Guardian is a deliberately small macOS menu-bar app (Electron) that shows Claude Code and Codex
(ChatGPT plan) subscription limits: used/remaining percent per window, reset time, and plan.
It also shows today's tokens and API-equivalent cost from the tools' local logs, and a Sessions tab
(last 7 days of Claude Code and Codex sessions). Keep it small: no analytics, characters, chat, or
extra views unless the user asks. Cursor is out of scope by decision; do not add it back.

The earlier Token Guardian prototype lives on the `archive/guardian-v1` branch; do not bring its code back.

## Layout

- `src/main.js`: tray icon and popover window. `src/refresher.js`: 5-minute refresh, refresh shortly
  after a window resets, 60-second manual-refresh floor, shared in-flight request.
  `main.js` also rescans the local logs every 30 s while the window is open or a session is live
  (otherwise with the 5-minute refresh); the limit endpoints keep the 5-minute rule.
- `src/preload.js`: the only renderer bridge (`getStatus`, `onShown`, `getSessions`, `onSessionsUpdated`,
  `copySessionText`, `focusSession`, `quit`). The page sends session ids only. Keep `contextIsolation`,
  `sandbox`, no `nodeIntegration`, blocked navigation, and denied permissions.
- `src/sessionActions.js`: the Sessions buttons, run in the main process: resume command (shell-quoted),
  `/compact` and hand-off text for the clipboard, and "Go to session" (fixed AppleScript for Terminal/iTerm2
  with the tty passed as an `on run argv` argument, else `open -a` on the owning app found by walking
  parent pids). `ps`, `osascript` and `open` are injectable.
- `src/ui/`: plain HTML/CSS/JS. User-facing text lives in the `COPY` object in `src/ui/app.js`.
  `sessionsModel.js` holds the pure filter/search helpers (loaded by the page and by tests).
- `src/providers/*.js`: one file per tool. Each exports `fetch<Tool>Limits(deps)` returning the shape built
  by `providerResult` in `src/limits.js`. All I/O (`fetch`, `readFile`, `run`, `spawnFn`, `exists`, `now`)
  is injectable so tests never touch the network, Keychain, or real home directory.
- `src/status.js`: collects all providers; a failing provider becomes `unavailable`, never hides others.
- `src/usage/`: today's tokens and cost, and the Sessions view, from one incremental scan of the local logs
  (`claudeLogs.js`, `codexLogs.js` keep per-request events, tagged with their session, for files changed in
  the last 7 calendar days; `today.js` `createLocalCollector` filters "Today" (since local midnight) from the
  same events and never makes the limit cards wait). `prices.js` is a dated price table; `models.js` is a
  dated Claude context-window table (`CONTEXT_AS_OF`). `sessions.js` groups events by session (Claude
  `sessionId`, subagents included; Codex subagent threads join their parent) and adds context fullness,
  cost per hour, cache countdown, compactions and titles. `live.js` reads `~/.claude/sessions/<pid>.json` and
  trusts a file only if the pid is alive and its `procStart` equals `TZ=UTC LC_ALL=C ps -o lstart=`.
  Claude counts plan requests only (Bedrock/Vertex are excluded); Codex sessions imported from other tools
  are skipped. Unknown models or pricing modes give a `null` cost or context, never a guess. Update
  `PRICES_AS_OF` / `CONTEXT_AS_OF` with their tables.
- `test/`: `node:test` suites with synthetic fixtures in `test/fixtures/`.

## Commands

```sh
npm test          # Node 22.15+ (zstd in node:zlib), no install needed
npm install && npm start      # macOS
npm run demo      # labeled demo data, opens the window immediately
node scripts/usage-check.js      # today's totals per tool and model (numbers only)
node scripts/sessions-check.js   # per-session numbers, redacted (Session N)
```

## Rules

- Read-only: never write, refresh, or rotate a tool's credentials. Expired sign-ins show `expired` with a
  hint to open the tool once.
- Never put tokens, refresh tokens, account IDs, emails, or JWTs in results, logs, errors, fixtures, or
  screenshots. Tests assert this; keep those assertions.
- Session titles, project folder names, session ids and working folders are private too. They never go
  into logs, console output, error messages, test fixtures (use fake ones), committed screenshots
  (`scripts/capture.js --redact`), or anything sent over the network. Where they may go:
  - the window (renderer) gets only `publicSession` fields: `id`, `tool`, `title`, `project` (folder
    name only), `entrypoint`, `live`, `model(s)`, times, counts, cost, context, cache, `canFocus`.
    Never the working folder (`cwd`), pid or tty; those stay in the main process.
  - the clipboard gets the resume command (the only place the full folder appears), `/compact`, or the
    hand-off prompt, and only when the user clicks Copy.
- Token Guardian never types into a session. It only suggests and copies text, and brings windows
  forward.
- Unknown values stay `null`/unknown; never invent a percentage, reset time, or plan.
- Endpoints are undocumented; poll at most every 5 minutes and map failures to a labeled status.
- Credit Javis603/token-monitor (MIT) in `THIRD_PARTY_NOTICES.md` when adapting more of its approach.
- Linux/CI checks do not prove macOS behavior; say what still needs a real-Mac check.
