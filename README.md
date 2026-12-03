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
| Sessions | Last 7 days of Claude Code and Codex sessions: live status, cost, context fullness, cache countdown | Built; needs the real-Mac checks below |

![Token Guardian showing demo data](docs/screenshot-demo.png)
![The Sessions tab with demo data](docs/screenshot-sessions-demo.png)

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
for **Refresh now** and **Quit**. The menu-bar number is your most-used window across all tools.

On macOS, Claude Code keeps its sign-in in the Keychain item "Claude Code-credentials", which Token
Guardian reads with the built-in `security` tool. macOS may ask whether to allow that; choose
**Always Allow** so later refreshes stay quiet. If access is denied, the Claude card says so instead of
showing numbers. *(Whether and how this prompt appears still needs a real-Mac check.)*

To look at the interface without any sign-in: `npm run demo`.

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

- a live dot (green: working, grey: idle), the session's title (or its project folder), and its cost;
- the tool, model, project folder name and when it was last active;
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

## Privacy

- Read-only: Token Guardian never rewrites or refreshes your sign-ins. If one has expired, it says so
  and you open the tool once to refresh it.
- Your tokens go only to each tool's own service (Anthropic, OpenAI). There is no server, telemetry, or
  analytics. Token Guardian keeps no usage history or credentials of its own; like any Electron app it
  has a standard folder in `~/Library/Application Support/Token Guardian` for browser settings and caches.
- The window gets percentages, reset times, plan names, token counts and model names, and for the
  Sessions tab each session's title, project folder name and id. It never gets sign-in tokens, account
  IDs, conversation text, or full folder paths; the full folder appears only in a resume command you
  choose to copy. Titles, folders and ids are never logged or sent anywhere.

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
| `src/preload.js` | The page's only bridge: read status and sessions, refresh, copy, go to session, quit |
| `src/sessionActions.js` | Resume command, clipboard texts and "Go to session" (main process only) |
| `src/ui/` | The usage window (plain HTML, CSS, JS) |
| `src/providers/claude.js`, `codex.js` | Read a sign-in, call one usage endpoint, map the answer |
| `src/limits.js` | The shared card shape and small helpers |
| `src/status.js` | Collects every provider; one failure never hides the others |
| `src/usage/` | Today's tokens and cost and the Sessions view from local logs; dated price and context-window tables; live-session lookup |
| `scripts/usage-check.js` | Prints today's totals per tool and model, for cross-checking |
| `scripts/sessions-check.js` | Prints per-session numbers (always redacted), for cross-checking |
| `scripts/capture.js` | Renders the window off-screen to a PNG (`--demo`, `--tab sessions`, `--redact` for shareable real-data shots) |
| `test/` | `node:test` suites and synthetic fixtures |

## Roadmap

1. ~~Menu-bar skeleton~~ and ~~Claude Code limits~~
2. ~~Codex limits~~
3. ~~Cursor limits~~ (dropped: not pursuing Cursor)
4. ~~Clearer limits; tokens used today and API-equivalent cost~~
5. Searchable Sessions view (built; real-Mac checks pending)
6. Gentle alerts when a session gets expensive
7. Website sign-in fallback
8. Double-click launcher, real-Mac checklist, polish

## Credits

The approach to reading each tool's limits is adapted from
[Javis603/token-monitor](https://github.com/Javis603/token-monitor) (MIT). See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The earlier, larger Token Guardian prototype is kept
on the [`archive/guardian-v1`](https://github.com/JunyiZhou-Conny/token-guardian/tree/archive/guardian-v1) branch.

License: [MIT](LICENSE).
