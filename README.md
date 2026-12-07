# Token Guardian

**Final project submission.** A small macOS menu-bar app for people who use Claude Code and Codex on a
subscription.

To install it on an Apple Silicon Mac, paste this into Terminal (details in
[Setup and running](#setup-and-running)):

```sh
curl -fsSL https://raw.githubusercontent.com/JunyiZhou-Conny/token-guardian/main/scripts/install.sh | bash
```

## Summary

**The problem.** I usually have several Claude Code and Codex sessions open at once. Then I hit my plan
limit and have no idea which session used it up, and the tools only tell me after I have hit the wall.

**What Token Guardian does.** It sits in the menu bar and shows, in one glance, how much of each plan
is left and which session is spending it. It reads only numbers the tools already keep (usage
percentages, and the token counts in their local log files), never the conversations.

| View | What it shows |
| --- | --- |
| **Limits** | For Claude Code and Codex: the plan, how much of each window (5-hour, weekly) is left, and a countdown to the reset. On top: tokens used today and what they would cost at API prices. |
| **Sessions** | The last 7 days of sessions, running ones first: working or idle and for how long, cost, how full the conversation is, cost per hour, cache countdown. Buttons to copy a resume command or bring the session's window forward. |
| **Assistant** | Which session needs attention and what to do about it, worked out by fixed rules with no AI. Optionally, answers to questions from your own Claude Code (off by default), with a preview of exactly what would be sent. |

| Limits | Sessions | Assistant | An answer |
| --- | --- | --- | --- |
| ![The Limits view with demo data](docs/screenshot-demo.png) | ![The Sessions view with demo data](docs/screenshot-sessions-demo.png) | ![The Assistant view with demo data](docs/screenshot-assistant-demo.png) | ![An answer in the Assistant view, demo data](docs/screenshot-assistant-answer-demo.png) |

*The screenshots use labeled demo data, not real usage.*

Three decisions shaped the project:

1. **Unknown stays unknown.** If the app cannot read or price a number, it says so ("not priced",
   "context unknown", "no usage data") instead of showing a guess.
2. **Alert on how full a conversation is and what it costs, not on raw tokens.** On one real day, 93% of
   my Claude tokens were the model re-reading old conversation, so a token-count alarm would fire constantly.
3. **Everything stays on the Mac unless I switch it on.** The app only suggests and copies text; it never
   types into a session, and the AI part is optional and shows what it would send.

## Repository structure

| Path | Contents |
| --- | --- |
| `src/main.js` | Menu-bar icon and the popover window (Electron main process) |
| `src/refresher.js` | When to refresh: every 5 minutes, after a limit resets, manual at most once a minute |
| `src/preload.js` | The page's only bridge to the main process |
| `src/providers/` | One reader per source: `claude.js` and `codex.js` (the sign-in each tool saved on the Mac), `web.js` (optional website sign-in, and the list of ChatGPT cloud sessions) |
| `src/limits.js`, `src/status.js` | The shared card shape; collecting every provider so one failure never hides the others |
| `src/usage/` | Tokens, cost and sessions from the local logs (`claudeLogs.js`, `codexLogs.js`, `sessions.js`, `live.js`), with dated price and context-window tables (`prices.js`, `models.js`) |
| `src/assistant/` | The rules behind "Needs attention" (`insights.js`), the table that may be sent and the on-Mac answers (`snapshot.js`), the optional Claude Code call (`ask.js`) |
| `src/sessionActions.js` | Resume command, clipboard texts and "Go to session" |
| `src/webSignIn.js`, `src/settings.js` | The app's own browser profile for the optional website sign-in; saved switches and first-run state |
| `src/ui/` | The window: plain HTML, CSS and JavaScript; all on-screen text is in `COPY` in `app.js` |
| `src/demo.js` | Labeled demo data for `npm run demo` and the screenshots |
| `test/` | 19 `node:test` suites with made-up fixtures (`test/fixtures/`) |
| `scripts/` | `install.sh` (the Terminal install line), `package.sh` (build the `.dmg`), `usage-check.js` and `sessions-check.js` (print the numbers for cross-checking), `alert-replay.js` (replay alert rules over past logs), `capture.js` (render the window to a PNG), `web-probe.js`, `make-icon.js`, `make-tray-icon.cjs` (development aids) |
| `docs/` | The screenshots used in this README |
| `journals/` | Project journals |
| `CLAUDE.md` | Rules for contributors and coding agents (layout, privacy rules) |
| `THIRD_PARTY_NOTICES.md` | Credits and licenses for the projects this one learned from |

## Setup and running

**Install the app (easiest, no Node needed)**

Open Terminal and paste this line (Apple Silicon Macs):

```sh
curl -fsSL https://raw.githubusercontent.com/JunyiZhou-Conny/token-guardian/main/scripts/install.sh | bash
```

It downloads the latest release, puts Token Guardian in Applications and opens it. A gauge icon appears
in the menu bar and a welcome screen says what the app reads. Nothing is read before you press
"Get started". The script is [`scripts/install.sh`](scripts/install.sh): about 50 lines, no `sudo`. Run
the same line again later to update.

To see real numbers you need to be signed in to the tools you use (run `claude` once; open Codex and
sign in with ChatGPT).

*Or download it in the browser.* Get `Token-Guardian-<version>-arm64.dmg` from the
[latest release](https://github.com/JunyiZhou-Conny/token-guardian/releases/latest), open it and drag
Token Guardian to Applications. This way macOS blocks the first launch with "Apple could not verify
Token Guardian is free of malware": every app downloaded in a browser gets this unless its developer
pays for an Apple Developer ID, which this project does not have yet. Click "Done", open System
Settings > Privacy & Security, scroll down to the message about Token Guardian and click "Open Anyway".
This is needed once. The Terminal line above installs the same file and does not hit this step,
because macOS only checks files that a browser marked as downloaded.

**Requirements**

- macOS (built and tested on Apple Silicon).
- [Node.js 22.15 or newer](https://nodejs.org/) and npm, only to run from source, run the tests or
  build the app. The downloaded app needs neither.
- No API key. To see real numbers you need to be signed in to the tools you use: run `claude` once,
  and open Codex and sign in with ChatGPT. Without any sign-in, use the demo mode below.

**Run from source**

```sh
git clone https://github.com/JunyiZhou-Conny/token-guardian.git
cd token-guardian
npm install
npm start
```

A gauge icon and a percentage appear in the menu bar. Click it to open the window; right-click for
**Refresh now** and **Quit**. The first launch shows a [welcome screen](docs/screenshot-welcome-demo.png) that says what is read; nothing is
read before you press "Get started", and "Show plan limits" can be turned off to use local logs only.
The menu-bar number is your most-used window across both tools; a dot after it (`61% •`) means the
Assistant has a warning for you. The window has three views, switched at the bottom; the big number at
the top is the tokens used today, and **7 days** switches it to the sum of the sessions list.

On macOS, Claude Code keeps its sign-in in the Keychain item "Claude Code-credentials", which Token
Guardian reads with the built-in `security` tool. macOS may ask whether to allow that; choose
**Always Allow** so later refreshes stay quiet. If access is denied, the Claude card says so instead of
showing numbers.

**Try it without any sign-in (demo data)**

```sh
npm run demo
```

**Run the tests** (any OS, no install needed)

```sh
npm test
```

**Build the app (unsigned `.dmg`)**

```sh
npm install && npm run dist      # makes dist/Token-Guardian-<version>-<arch>.dmg
```

Open the `.dmg` and drag Token Guardian to Applications. A copy you build yourself opens directly. The
app is not signed with an Apple Developer ID, so a copy that someone else downloads in a browser needs
"Open Anyway" once (see above).

### Website sign-in (optional)

By default the plan limits are read with the sign-in Claude Code and Codex saved on the Mac. If you
would rather not allow that, open the Assistant tab, scroll to "Website sign-in" and sign in to
claude.ai or chatgpt.com in the window that opens (or paste the session cookie value, for advanced
use; chatgpt.com keeps it in two parts, `.0` and `.1`: paste one after the other). That tool's limits are then read from the website and its saved sign-in on the Mac is not read.
The sign-in lives in Token Guardian's own browser profile; "Sign out" deletes it. Sign-in with a
Google account may be refused by Google inside an app window, and passkeys do not work there; use an
email code or the cookie instead.

#### Cloud sessions

ChatGPT chats and Codex cloud tasks run on OpenAI's servers and leave no log on your Mac, so the
Sessions tab cannot see them on its own. While you are signed in to chatgpt.com here, Token Guardian
also asks the website for its list of chats and cloud tasks and shows the ones used in the last 7 days
under "On OpenAI's servers" (the **Cloud** filter): title and time only.

- OpenAI reports no token count or cost per chat or task, so these rows have none and are not part of
  any total. Their use still shows in the plan limits. Estimating from the text was measured against
  local Codex sessions and came to 2-5% of the real usage, so no estimate is shown.
- Only the two lists are requested (with the limits, at most every 5 minutes), never a conversation
  itself. The list is every ChatGPT chat on the account; the website does not mark which are Codex.
- Titles are shown in the window and nowhere else: they are not saved, not logged, and not part of
  what the Assistant may send. Signing out of chatgpt.com here removes the rows.
- Claude's cloud sessions are not listed yet.

## How it works

Token Guardian reads the sign-in each tool already saved on your Mac and asks that tool's own usage
service for the numbers its app shows you:

- **Claude Code:** the OAuth token from `CLAUDE_CODE_OAUTH_TOKEN`, the macOS Keychain, or
  `~/.claude/.credentials.json`, sent to `api.anthropic.com/api/oauth/usage`.
- **Codex:** the ChatGPT sign-in in `~/.codex/auth.json`, sent to `chatgpt.com/backend-api/wham/usage`.
  Only if there is no `auth.json` (Codex can keep its sign-in in the system keyring instead) does it
  ask the local Codex CLI (`codex app-server`), which manages its own sign-in.

It refreshes every 5 minutes, and again shortly after a window resets. **Refresh** is limited to
once a minute.

These are the endpoints the tools' own apps use. **They are not documented public APIs** and can change
without notice; when one does, that card shows "Couldn't load usage" instead of a guess.

### Today's tokens and cost

Token Guardian also reads the session logs the tools keep on your Mac, and only the number fields in
them (token counts, model name, time). It never reads or keeps your conversation text.

- **Claude Code:** `~/.claude/projects/**/*.jsonl` (or `$CLAUDE_CONFIG_DIR/projects`). Claude Code writes
  each response on several lines, and subagents repeat their parent's turns, so each response is
  counted once. Only requests billed to your Claude plan count: requests sent through AWS Bedrock or
  Google Vertex are left out.
- **Codex:** `~/.codex/sessions/` and `~/.codex/archived_sessions/` (or `$CODEX_HOME`), including the
  compressed `.jsonl.zst` files. Each model response is counted once, including the calls Codex makes
  to compact long sessions. Sessions Codex imported from other tools are skipped.

"Today" is your local calendar day. Cost is the **API-equivalent**: what the standard API would charge
for the same requests (cache reads and writes, fast mode, and long-prompt rates included), from a
dated price table in `src/usage/prices.js`. You don't pay this on a subscription; it shows what your
usage is worth. A model missing from the table is shown as "tokens not priced", never guessed.

Only files changed in the last 7 days are read (once, for both "Today" and the Sessions tab), and later
refreshes read just the new lines, so a refresh is fast even with hundreds of megabytes of logs. While
the window is open or a session is live, the local logs are rescanned every 30 seconds; the usage
services are still asked at most every 5 minutes. To see the numbers behind the window:
`node scripts/usage-check.js` (add `--all-routes` to include Bedrock/Vertex requests).

### Sessions

The **Sessions** tab lists your Claude Code and Codex sessions from the last 7 days, from the same scan
as "Today" (session totals cover each session's whole history in those log files). Each row shows:

- the tool's icon (it turns slowly while that session is working), the session's title (or its
  project folder), and its cost;
- the model, project folder name and what the session is doing: "working 4m", "idle 12m" (Claude Code
  records when a session last switched between busy and idle), "active 3m ago" for Codex, or "5h ago";
- a thin context bar: how full the model's context window was on the session's last main-thread
  request, plus the cost per hour over the last 10 minutes (live sessions only) and an estimated
  prompt-cache countdown (Claude only: last request + 1 hour or 5 minutes, depending on the cache it wrote).

Live sessions come first. Filter with **All / Live / Claude / Codex / Cloud** or search by title, project,
model, tool or the first characters of the session id; search runs only on your Mac. Click a row for
details (start time, replies, tokens by type, subagents, compactions, models) and buttons:

- **Copy resume command**: `cd '<folder>' && claude --resume <id>` or `codex resume <id>`.
- **Go to session** (live Claude Code sessions): brings the Terminal or iTerm2 tab forward, or the app
  that runs the session (for example the Claude desktop app, VS Code or Cursor).
- **Copy /compact** and **Copy hand-off prompt**, to paste into the session yourself.

Token Guardian never types into a session; it only copies text and brings windows forward.

What it reads for this tab, besides the token counts above:

- **Claude Code:** `~/.claude/sessions/<pid>.json` (one small file per running session: id, folder,
  busy/idle, name), checked against the running process (`ps`) so a stale file or a reused process id
  never shows as live; and the title (`custom-title`, `agent-name`, `ai-title`), working folder and
  compaction lines of each session log. Subagent logs count toward their session.
- **Codex:** each rollout's `session_meta` (folder, originating app, parent thread for subagents), the
  context window and last prompt size it records, `compacted` lines, and thread names from
  `~/.codex/session_index.jsonl`. Codex has no per-process file, so "live" means its log changed in the
  last 2 minutes (working) or 30 minutes (recent), and it has no "Go to session" or cache countdown.
- Context windows for Claude models come from a dated table in `src/usage/models.js`; an unknown model
  shows "context unknown".

**macOS permission:** the first "Go to session" for a Terminal or iTerm2 session asks for Automation
permission ("Token Guardian wants to control Terminal"). If you decline, the button still brings the
app forward but can't pick the tab. If the prompt is left unanswered for two minutes, the button says
it is still waiting for permission instead. To compare the
numbers with ccusage: `node scripts/sessions-check.js` or `--json` (both redacted: sessions are
numbered, with no titles, folders or ids).

### Assistant

The **Assistant** view watches the sessions for you, so you don't have to open each chat:

- **Now:** one row per running session: working or idle and for how long, cost per hour, context fullness.
- **Needs attention:** short notes worked out from the numbers by fixed rules, on your Mac, with no AI
  and no network. Each has the buttons that help (copy `/compact`, copy a hand-off prompt, go to the session).

  | Note | When |
  | --- | --- |
  | Context nearly full (warning) | a running session's context is 80% full or more |
  | Limit nearly used (warning) | a plan window has 10% or less left |
  | Spending fast (warning) | a running session costs $60 per hour or more (API-equivalent, measured over the last 10 minutes) |
  | Cache about to expire | an idle Claude Code session at 40% context or more whose prompt cache ends within 5 minutes |
  | Cold and full | a running session at 60% context or more whose prompt cache has expired, so the next reply re-reads everything at full price |
  | Top spender | one session is at least half of today's cost and at least $5 (silent on a day with tokens that could not be priced) |

  Unknown numbers never produce a note. The thresholds are `DEFAULT_THRESHOLDS` in `src/assistant/insights.js`.
- **Ask:** three ready questions ("Which session should I wrap up?", "How long has each one been
  running?", "Where did today's spend go?") and a box for your own.

**AI answers are off by default.** With them off, the three ready questions are answered on your Mac
from the same numbers, a typed question only tells you how to turn AI answers on, and nothing is sent
anywhere.

**To turn AI answers on,** scroll to the bottom of the Assistant view and switch on **AI answers**.
From then on, pressing a ready question, **Ask** or Enter runs your own Claude Code once ("How long
has each one been running?" is the exception: it is always worked out on your Mac)
(`claude -p --model haiku`, with no tools, no MCP servers, no settings and no saved session) and shows
its answer. It uses your Claude Code sign-in and a small amount of your plan (one test call took about
6 seconds and cost under a tenth of a cent at API prices). It never runs on a timer or in the
background, only when you ask, one question at a time. If Claude Code is missing, signed out or slow,
the view says so, and a ready question is still answered on your Mac. The run uses your Claude Code
sign-in only: environment variables that would send it to another backend, account or model
(`ANTHROPIC_*`, `CLAUDE_CODE_USE_*`) are not passed on.

What is sent with a question is a small table, and **See exactly what's sent** shows it word for word
before you ask: the time, the plan limits, today's totals, and for up to 12 sessions the title, project
folder name, tool, model, state, durations, request and token counts, cost, context fullness, cache
countdown, compactions and subagents, plus the notes above. Email addresses, folder paths, ids and
things shaped like keys or tokens inside a title are replaced, and a model name that does not look like
a model id is left out. Switch **Include session titles** off to send "Session 1", "Session 2" with no
project names; answers shown in the window still use the real titles, which are put back on your Mac.
A cost that leaves out unpriced tokens is marked as a lower bound. Never sent: conversation text, session ids, working folders, sign-in tokens.

The two switches are saved in `~/Library/Application Support/Token Guardian/settings.json`.

## Privacy

- Read-only: Token Guardian never rewrites or refreshes your sign-ins. If one has expired, it says so
  and you open the tool once to refresh it.
- Your tokens go only to each tool's own service (Anthropic, OpenAI). There is no server, telemetry, or
  analytics. Token Guardian keeps no usage history or credentials of its own; like any Electron app it
  has a standard folder in `~/Library/Application Support/Token Guardian` for browser settings and caches.
- The window gets percentages, reset times, plan names, token counts and model names, and for the
  Sessions tab each session's title, project folder name and id. It never gets sign-in tokens, account
  IDs, conversation text, or full folder paths; the full folder appears only in a resume command you
  choose to copy. Titles, folders and ids are never logged, and never sent anywhere, with one exception
  that is off by default:
- With the optional ChatGPT website sign-in, the titles and times of your ChatGPT chats and Codex
  cloud tasks are read from chatgpt.com and shown in the window. They are not saved, not logged and
  never part of what the Assistant may send.
- With **AI answers** turned on in the Assistant view, each question you ask goes to Anthropic through
  your own Claude Code, together with the table shown under **See exactly what's sent** (numbers,
  session titles and project folder names; titles and names can be switched off). Conversation text,
  session ids and folder paths are never part of it. With AI answers off, the Assistant works entirely
  on your Mac.

## Testing

- **Automated tests:** 179 tests in 19 suites (`npm test`), all passing. They use made-up responses, a
  fake Codex CLI and a fake Claude Code, so they need no sign-in and no network. They cover the limit
  readers, log parsing (duplicates, midnight, compressed files, unknown models), pricing, sessions,
  the alert rules, the refresh timing, the buttons, and privacy: fixtures contain fake tokens, emails,
  ids and folder paths, and the tests assert that none of them appear in any output or in what the
  Assistant may send. GitHub Actions runs the suite on every push.
- **Checked against an independent tool:** the app's token and cost totals were compared with
  [ccusage](https://ccusage.com), which counts the same logs. Claude Code, one day: 27,412,607 tokens
  and $19.48 in both. Codex, two days: 65,845,873 tokens / $12.78 and 16,005,904 tokens / $3.03 in both.
- **Checked against the live services:** the limit readers were run against the real Claude and
  ChatGPT usage services, not only against fixtures. This caught a real change: Anthropic had moved the
  weekly limit into a new field, and the app had been silently missing it.
- **Alert thresholds picked from real use:** `scripts/alert-replay.js` replays the rules over the last
  7 days of logs and counts how often each threshold would have fired. The "spending fast" warning
  moved from $15 to $60 per hour because of it.
- **On a real Mac (mine, with my own accounts):** the menu-bar number and warning dot; the window
  opening on the current desktop; "Go to session" finding the right app for sessions that run in the
  Claude desktop app and in Cursor; settings surviving a restart; the website sign-in for claude.ai and
  chatgpt.com; and the cloud-session list (18 chats read).
- **An experiment that decided a feature:** cloud sessions report no token counts, so I measured
  whether usage could be estimated from the conversation text instead. On 133 local Codex sessions
  with known usage, the estimate came to 2.2% of the real tokens and 4.5% of the real cost. So the app
  shows "no usage data" for cloud sessions instead of an estimate.
- **Review:** for the larger milestones, several AI reviewers looked for mistakes and a second
  reviewer had to confirm each finding before it counted. For the tokens-and-cost milestone this
  found seven real problems, all fixed.

## Known limitations and bugs

- **Undocumented endpoints.** The plan limits come from the same services the tools' own apps use.
  They are not public APIs and can change without notice; when one does, that card says
  "Couldn't load usage" until the app is updated.
- **Tested on one Mac.** Everything above was checked on my own machine and my own accounts. Other
  plans, Intel Macs and other people's setups are untested.
- **Unsigned app.** There is no Apple Developer ID, so a copy downloaded in a browser is blocked on
  first launch ("Apple could not verify...") until you choose "Open Anyway". The Terminal install
  line avoids that step, but it asks people to paste a command instead.
- **ChatGPT website sign-in.** The in-app login window cannot use passkeys and Google may refuse to
  sign in inside an app, so ChatGPT usually needs the "Paste cookie" fallback, and a pasted cookie
  expires after about a month.
- **Cloud sessions have no usage.** ChatGPT chats and Codex cloud tasks are listed by title and time
  only, because OpenAI reports no tokens or cost per session. The list is every ChatGPT chat on the
  account (the website does not mark which are Codex). Claude's cloud sessions are not listed. A
  running cloud task should show "working", but I have only seen finished ones on my account.
- **Codex "live" is inferred.** Codex keeps no per-process status file, so a Codex session counts as
  working if its log changed in the last 2 minutes, and it has no "Go to session" or cache countdown.
- **"Go to session" in Terminal and iTerm2** (picking the exact tab, and the macOS Automation
  permission prompt) has automated tests but has not been checked end to end on a real Mac.
- **Cost is an estimate of value, not a bill.** It is what the standard API would charge for the same
  requests, from a price table dated 2026-11-19 that has to be updated by hand. A model missing from
  the table is shown as "not priced".
- **Seven days only.** Sessions and totals cover files changed in the last 7 days.

## Next steps

1. Have two or three other people install it, and fix what their Macs and plans turn up.
2. Sign and notarize the app with an Apple Developer ID so a browser download opens without "Open Anyway".
3. Make the alert thresholds adjustable in the window, with snooze and optional notifications.
4. Probe Claude's cloud sessions the same way as ChatGPT's, and list them if the website allows it.
5. Fetch the price and context-window tables from a dated file instead of editing the code.
6. Find a ChatGPT sign-in that does not need a pasted cookie.

## Credits and citations

- **[Javis603/token-monitor](https://github.com/Javis603/token-monitor) (MIT).** The approach to
  reading each tool's limits and the look of the window are adapted from it, and the two provider
  icons are copied from it.
- **[ryoppippi/ccusage](https://github.com/ryoppippi/ccusage) (MIT).** How tokens are counted from the
  local logs follows the approach it documents; it was also used to cross-check the totals.
- **AI coding assistants.** The code was written with Claude Code (and, early on, Codex) under my
  direction: I chose the problem, the features, the privacy rules and the checks, and reviewed the
  results. Commits written this way are marked `Co-Authored-By: Claude`.
- **Pricing and model data** come from Anthropic's and OpenAI's public pricing and model pages (dates
  are in `src/usage/prices.js` and `src/usage/models.js`).
- The earlier, larger Token Guardian prototype (built on xiufengsun/TokenTracker, MIT) is kept on the
  [`archive/guardian-v1`](https://github.com/JunyiZhou-Conny/token-guardian/tree/archive/guardian-v1)
  branch; none of it is in this version.

Full notices and license texts: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
License: [MIT](LICENSE).
