# Token Guardian

A small macOS menu-bar app that answers one question: **how much of my AI coding subscription is
left, and when does it reset?**

For each tool it shows the plan, how much of each usage window is left, a countdown to the reset, and
how many tokens you used today with what they would have cost at API prices:

| Tool | What it shows | Status |
| --- | --- | --- |
| Claude Code | 5-hour window, weekly windows (including model-scoped ones such as "Weekly (Fable)"), monthly extra usage when turned on | Built; checked against the live endpoint |
| Codex (ChatGPT plan) | 5-hour window, weekly window | Built; checked against the live endpoint |
| Tokens and API-equivalent cost | Today, per tool and model, from local logs | Built; totals match [ccusage](https://ccusage.com) |
| Sessions | Last 7 days of Claude Code and Codex sessions: working or idle and for how long, cost, context fullness, cache countdown | Built; needs the real-Mac checks below |
| Assistant | What is running now, which session needs attention and what to do about it, and answers to questions about your sessions | Built; needs the real-Mac checks below |

| Limits | Sessions | Assistant | An answer |
| --- | --- | --- | --- |
| ![The Limits view with demo data](docs/screenshot-demo.png) | ![The Sessions view with demo data](docs/screenshot-sessions-demo.png) | ![The Assistant view with demo data](docs/screenshot-assistant-demo.png) | ![An answer in the Assistant view, demo data](docs/screenshot-assistant-answer-demo.png) |

*The screenshots use labeled demo data, not real usage.*

## Run it

You need macOS, [Node.js 22.15 or newer](https://nodejs.org/), and to be signed in to the tools you
want to see (run `claude` once, open Codex and sign in with ChatGPT).

```sh
git clone https://github.com/JunyiZhou-Conny/token-guardian.git
cd token-guardian
npm install
npm start
```

A gauge icon and a percentage appear in the menu bar. Click it to open the usage window; right-click
for **Refresh now** and **Quit**. The menu-bar number is your most-used window across all tools; a
dot after it (`61% •`) means the Assistant has a warning for you.

The window has three views, switched at the bottom: **Limits**, **Sessions** and **Assistant**. The big
number at the top is the tokens used today; **7 days** switches it to the sum of the sessions list.

On macOS, Claude Code keeps its sign-in in the Keychain item "Claude Code-credentials", which Token
Guardian reads with the built-in `security` tool. macOS may ask whether to allow that; choose
**Always Allow** so later refreshes stay quiet. If access is denied, the Claude card says so instead of
showing numbers. *(Whether and how this prompt appears still needs a real-Mac check.)*

To look at the interface without any sign-in: `npm run demo`.

## Website sign-in (optional)

By default the plan limits are read with the sign-in Claude Code and Codex saved on the Mac. If you
would rather not allow that, open the Assistant tab, scroll to "Website sign-in" and sign in to
claude.ai in the window that opens (or paste the session cookie value, for advanced
use). Claude's limits are then read from the website and its saved sign-in on the Mac is not read.
Codex has no website sign-in: chatgpt.com asks for a passkey, which an app window cannot use, and does
not accept a pasted session cookie.
The sign-in lives in Token Guardian's own browser profile; "Sign out" deletes it. Sign-in with a
Google account may be refused by Google inside an app window; use an email code or the cookie instead.

## Download build (unsigned)

```sh
npm install && npm run dist      # makes dist/Token-Guardian-<version>-<arch>.dmg
```

Open the `.dmg` and drag Token Guardian to Applications. The app is not signed with an Apple Developer
ID yet, so on first launch macOS blocks it: open System Settings > Privacy & Security and click
"Open Anyway". The first launch shows a welcome screen that says what is read; nothing is read before you
press "Get started", and "Show plan limits" can be turned off to use local logs only.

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

Live sessions come first. Filter with **All / Live / Claude / Codex** or search by title, project,
model, tool or the first characters of the session id; search runs only on your Mac. Click a row for
details (start time, replies, tokens by type, subagents, compactions, models) and buttons:

- **Copy resume command**: `cd '<folder>' && claude --resume <id>` or `codex resume <id>`.
- **Go to session** (live Claude Code sessions): brings the Terminal or iTerm2 tab forward, or the app
  that runs the session (for example VS Code or Cursor).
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
it is still waiting for permission instead. *(This still needs a real-Mac check.)* To compare the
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
  | Spending fast | a running session costs $15 per hour or more (API-equivalent); a note, not a warning, so it does not set the menu-bar dot |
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
*(The menu-bar dot, the saved settings and the signed-out message still need a real-Mac check.)*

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
- With **AI answers** turned on in the Assistant view, each question you ask goes to Anthropic through
  your own Claude Code, together with the table shown under **See exactly what's sent** (numbers,
  session titles and project folder names; titles and names can be switched off). Conversation text,
  session ids and folder paths are never part of it. With AI answers off, the Assistant works entirely
  on your Mac.

## Develop

```sh
npm test
```

Tests use synthetic responses and a fake Codex CLI, so they need no sign-in, network, or Electron
download. They run on any OS; the real endpoints, the Keychain prompt, and menu-bar placement can only
be checked on a Mac with real accounts.

| File | Purpose |
| --- | --- |
| `src/main.js` | Menu-bar icon and window |
| `src/refresher.js` | When to refresh: every 5 minutes, after resets, manual at most once a minute |
| `src/preload.js` | The page's only bridge: read status and sessions, refresh, copy, go to session, the assistant, quit |
| `src/sessionActions.js` | Resume command, clipboard texts and "Go to session" (main process only) |
| `src/ui/` | The usage window (plain HTML, CSS, JS) |
| `src/providers/claude.js`, `codex.js` | Read a sign-in, call one usage endpoint, map the answer |
| `src/limits.js` | The shared card shape and small helpers |
| `src/status.js` | Collects every provider; one failure never hides the others |
| `src/assistant/` | The Assistant: rules for the notes (`insights.js`), the table that may be sent and the on-Mac answers (`snapshot.js`), the Claude Code call (`ask.js`) |
| `src/settings.js` | The two Assistant switches, saved as JSON |
| `src/usage/` | Today's tokens and cost and the Sessions view from local logs; dated price and context-window tables; live-session lookup |
| `scripts/usage-check.js` | Prints today's totals per tool and model, for cross-checking |
| `scripts/sessions-check.js` | Prints per-session numbers (always redacted), for cross-checking |
| `scripts/capture.js` | Renders the window off-screen to a PNG (`--demo`, `--tab sessions\|assistant`, `--ask wrapUp`, `--redact` for shareable real-data shots); it never asks Claude |
| `test/` | `node:test` suites and synthetic fixtures |

## Roadmap

1. ~~Menu-bar skeleton~~ and ~~Claude Code limits~~
2. ~~Codex limits~~
3. ~~Cursor limits~~ (dropped: not pursuing Cursor)
4. ~~Clearer limits; tokens used today and API-equivalent cost~~
5. Searchable Sessions view (built; real-Mac checks pending)
6. Assistant: notes on sessions that need attention, and answers (built; real-Mac checks pending)
7. Gentle alerts when a session gets expensive
8. Website sign-in fallback
9. Double-click launcher, real-Mac checklist, polish

## Credits

The approach to reading each tool's limits and the look of the window are adapted from
[Javis603/token-monitor](https://github.com/Javis603/token-monitor) (MIT). See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The earlier, larger Token Guardian prototype is kept
on the [`archive/guardian-v1`](https://github.com/JunyiZhou-Conny/token-guardian/tree/archive/guardian-v1) branch.

License: [MIT](LICENSE).
