# Token Guardian contributor and agent guidance

Token Guardian is a deliberately small macOS menu-bar app (Electron) that shows Claude Code and Codex
(ChatGPT plan) subscription limits: used/remaining percent per window, reset time, and plan.
It also shows today's tokens and API-equivalent cost from the tools' local logs, a Sessions tab
(last 7 days of Claude Code and Codex sessions), and an Assistant tab (rule-based insights, plus
answers from the user's own Claude Code when they turn that on). Keep it small: no analytics, characters, chat, or
extra views unless the user asks. Cursor is out of scope by decision; do not add it back.

The earlier Token Guardian prototype lives on the `archive/guardian-v1` branch; do not bring its code back.

## Layout

- `src/main.js`: tray icon and popover window. `src/refresher.js`: 5-minute refresh, refresh shortly
  after a window resets, 60-second manual-refresh floor (not applied when what is read changes: limits switch, website sign-in), shared in-flight request.
  `main.js` also rescans the local logs every 30 s while the window is open or a session is live
  (otherwise with the 5-minute refresh); the limit endpoints keep the 5-minute rule.
- `src/preload.js`: the only renderer bridge (`getStatus`, `onShown`, `onUpdated`, `getSessions`, `onSessionsUpdated`,
  `copySessionText`, `focusSession`, `getAssistant`, `askAssistant`, `setAssistantSettings`, `quit`).
  The page sends session ids only (plus the question typed into the Assistant). Keep `contextIsolation`,
  `sandbox`, no `nodeIntegration`, blocked navigation, and denied permissions.
- `src/sessionActions.js`: the Sessions buttons, run in the main process: resume command (shell-quoted),
  `/compact` and hand-off text for the clipboard, and "Go to session" (fixed AppleScript for Terminal/iTerm2
  with the tty passed as an `on run argv` argument, else `open -a` on the owning app found by walking
  parent pids). `ps`, `osascript` and `open` are injectable.
- `src/assistant/`: the Assistant tab's logic, all in the main process. `insights.js` is pure rules
  (`buildInsights`, `DEFAULT_THRESHOLDS`): no AI, no network, unknown inputs stay silent; a `warn`
  insight adds " •" to the menu-bar title (`burnRate` warns from $60/h, a default picked with `scripts/alert-replay.js`). `snapshot.js` builds the one object that may be sent
  (`buildSnapshot` returns `{ snapshot, refs }`; `refs` maps S1… back to session ids and never leaves the
  main process) and the three no-AI preset answers (`localAnswer`). `ask.js` (`askClaude`) runs the
  user's Claude Code headless (`claude -p --model haiku`, no tools, no MCP, no settings, no saved
  session, prompt on stdin, 60 s limit that kills the whole process group, never through a shell, and
  without any `ANTHROPIC_*` / `CLAUDE_CODE_USE_*` variable, so it can only use the Claude Code sign-in); `spawn`, `exists`, `env`, `home` are
  injectable and tests use `test/fixtures/fake-claude.cjs`, never the real command. `index.js`
  (`createAssistant`) ties them together and documents the IPC shapes (`assistant:get`,
  `assistant:ask`, `assistant:set`).
  The view itself is in `src/ui/app.js` ("Assistant view"): Now rows, insight cards (sentences in
  `COPY.assistant.insights`), Ask, the two switches and the "See exactly what's sent" preview.
  `scripts/capture.js` serves the same IPC through `createAssistant` with AI answers always off
  (`--tab assistant`, `--ask wrapUp|howLong|spend`, `--sent`); with `--redact` the assistant only ever
  sees the redacted list.
- `src/settings.js`: `{ aiEnabled: false, shareNames: true }` in `<userData>/settings.json` (atomic write,
  tolerant of a missing or damaged file).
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
  trusts a file only if the pid is alive and its `procStart` equals `TZ=UTC LC_ALL=C ps -o lstart=`; its
  `statusUpdatedAt` becomes `statusSince` ("working 4m"; Codex has none, so null). Sessions also carry
  `costTodayUSD` and `unpricedTodayTokens` (events since local midnight) for the assistant. A cost next
  to unpriced tokens is a lower bound and is always marked as one ("$3.12+", "at least"), never used
  for a share.
  Claude counts plan requests only (Bedrock/Vertex are excluded); Codex sessions imported from other tools
  are skipped. Unknown models or pricing modes give a `null` cost or context, never a guess. Update
  `PRICES_AS_OF` / `CONTEXT_AS_OF` with their tables.
- `test/`: `node:test` suites with synthetic fixtures in `test/fixtures/`.

- First run: `src/settings.js` also keeps `<userData>/first-run.json` (`welcomed`, `limits`). Until the
  welcome screen is answered `main.js` reads nothing (no logs, no sign-ins) and the window opens by
  itself. With `limits` off the providers report `off` and only local logs are read. `--welcome` shows
  the welcome screen again.
- Website sign-in (optional): `src/webSignIn.js` opens claude.ai / chatgpt.com in a separate browser
  profile per site (`persist:web-claude`, `persist:web-codex`); `src/providers/web.js` reads the limits
  there. A tool that is signed in on its website is read from the website and its saved sign-in on the
  Mac is not read (`override` in `collectStatus`). The cookie stays in the profile: code may check that
  it exists, let Chromium send it, delete it, or write a value the user pasted; never read it back, log
  it or pass it to the window. `scripts/web-probe.js` prints response shapes only. IPC: `web:get`,
  `web:open`, `web:signOut`, `web:paste`.
- Cloud sessions: while chatgpt.com is signed in, `fetchCodexCloudSessions` (`src/providers/web.js`)
  reads the website's two lists (ChatGPT chats, Codex cloud tasks; never a conversation itself) and
  `main.js` (`refreshCloud`) keeps the rows of the last 7 days in `cloud`, asked for with the limits
  (5-minute rule), not with the 30 s log rescan. `sessions:get` returns them as `cloud`
  (`{ status, list, truncated }`, or `null` when not signed in), apart from `list`: the Sessions tab
  shows them under their own heading and the **Cloud** filter, and nothing else uses them (no totals,
  no insights, no assistant). The website reports no tokens or cost per session (checked 2026-12-03)
  and an estimate from the text is off by 20-50x, so rows carry a title and times only. Server ids
  are hashed into the row `id`. Claude's cloud sessions are not read.
- Packaging: `scripts/package.sh` (`npm run dist`) copies the Electron app from `node_modules`, adds the
  sources, sets `LSUIElement`, ad-hoc signs it and makes a `.dmg` in `dist/` (ignored by git). There is no
  Apple Developer ID yet, so a copy downloaded in a browser needs "Open Anyway" once. `scripts/install.sh`
  (the Terminal line in the README) fetches the latest release's `.dmg` with `curl`, which leaves no
  download mark, and copies the app to `/Applications`: no `sudo`, and it expects the asset name
  `Token-Guardian-<version>-arm64.dmg` on a `v<version>` tag.

## Commands

```sh
npm test          # Node 22.15+ (zstd in node:zlib), no install needed
npm install && npm start      # macOS
npm run demo      # labeled demo data, opens the window immediately
node scripts/usage-check.js      # today's totals per tool and model (numbers only)
npm run dist      # unsigned .app and .dmg in dist/ (macOS)
node scripts/alert-replay.js     # how often each alert threshold would have fired (numbers only)
node scripts/sessions-check.js   # per-session numbers, redacted (Session N)
```

## Rules

- Read-only: never write, refresh, or rotate a tool's credentials. (The website sign-in is Token
  Guardian's own browser profile, not a tool's credential store.) Expired sign-ins show `expired` with a
  hint to open the tool once.
- Never put tokens, refresh tokens, account IDs, emails, or JWTs in results, logs, errors, fixtures, or
  screenshots. Tests assert this; keep those assertions.
- Session titles, project folder names, session ids and working folders are private too. They never go
  into logs, console output, error messages, test fixtures (use fake ones), committed screenshots
  (`scripts/capture.js --redact`), or anything sent over the network, with the one exception below.
  Where they may go:
  - the window (renderer) gets only `publicSession` fields: `id`, `tool`, `title`, `project` (folder
    name only), `entrypoint`, `live`, `statusSince`, `model(s)`, times, counts, cost, context, cache, `canFocus`.
    Never the working folder (`cwd`), pid or tty; those stay in the main process.
    Cloud rows (`cloud`) carry `id` (a hash, not the server's id), `tool`, `cloud`, `kind`, `title`,
    `live`, `statusSince`, and two times. Their titles go to the window only: never to the assistant,
    `buildSnapshot`, insights, logs or disk.
  - the clipboard gets the resume command (the only place the full folder appears), `/compact`, or the
    hand-off prompt, and only when the user clicks Copy.
  - Anthropic, through the user's own Claude Code sign-in, gets session titles and project folder
    names only when the user has turned AI answers on and presses Ask (or a preset), and only what
    `buildSnapshot` returns, which the window shows under "See exactly what's sent". With "Include
    session titles" off, titles become "Session N" and project names are dropped (answers made on this
    Mac, and the names put back into an AI answer, still use the real titles: they are not sent). Session ids, working
    folders, pids, ttys and conversation text are never sent.
- AI calls happen only inside `assistant:ask`, one at a time, never on a timer and never in demo mode.
  With AI answers off (the default), nothing leaves the Mac: presets are answered by `localAnswer`.
- Token Guardian never types into a session. It only suggests and copies text, and brings windows
  forward.
- Unknown values stay `null`/unknown; never invent a percentage, reset time, or plan.
- Endpoints are undocumented; poll at most every 5 minutes and map failures to a labeled status.
- Credit Javis603/token-monitor (MIT) in `THIRD_PARTY_NOTICES.md` when adapting more of its approach.
- Linux/CI checks do not prove macOS behavior; say what still needs a real-Mac check.
