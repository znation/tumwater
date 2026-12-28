# Running and steering tumwater from Paseo

Paseo can run the tumwater team and steer it from the desktop app, the phone app or the web, over
the Agent Client Protocol (ACP). `tumwater acp` speaks ACP v1 on stdin/stdout — one JSON-RPC
message per line — so any ACP client can drive it; this page covers Paseo, the client tested
against it. Every fact here was read from **Paseo 0.18.2**, the version tested; a newer Paseo
should work but is untested, and `npm run smoke:paseo` (below) is the standing regression check.

## Setup

Add one provider entry to `~/.paseo/config.json` on the host that runs the team, then reload:

```json
{
  "agents": {
    "providers": {
      "tumwater": {
        "extends": "acp",
        "label": "Tumwater",
        "command": ["tumwater", "acp"]
      }
    }
  }
}
```

```bash
paseo reload
```

Then create a Paseo workspace on the repository and start a Tumwater agent there. The workspace can
be the local checkout or a Paseo worktree workspace:

- **Local checkout** — the team runs in your working checkout and merges into its branch.
- **Worktree workspace** — the team merges into that worktree's branch, so the experiment stays off
  main. One catch: `tumwater init` leaves `tumwater.json` gitignored, so a fresh worktree has no
  config. Either list the file in Paseo's `.worktreeinclude` so it is copied into the worktree, or
  send `/init --copy` in the agent to copy the main checkout's `tumwater.json` in.

## The Tumwater plugin

The plugin builds on the provider entry above: it registers the same `tumwater` provider, so a
message is a prompt and the slash commands work, and adds the team's surfaces to Paseo itself —

- a badge on each team's workspace row: the team's state, open questions waiting;
- a "Tumwater team" panel on the dashboard that pauses, resumes, wakes and stops the team, and aborts every running role's current run;
- a Usage card with the team's spend;
- the team's activity appended to an agent's timeline while the agent is closed — the next open
  catches up on what ran, merged, went wrong and got asked;
- notifications when the team posts a question, crosses a budget limit, runs low on disk, or goes
  down — mute the plugin's notifications in Paseo to silence them;
- context and four tools (status, open questions, file a bug, file a plan) for any other agent
  opened on a team's repository.

The daemon runs plugins only when its `config.json` sets `pluginsEnabled: true`, and a plugin is
trusted, unsandboxed code inside the daemon. Install it from the registry, or from a checkout of
this repository with `paseo plugin install` naming its `paseo-plugin/` directory. When the plugin
is installed, remove the hand-written `agents.providers.tumwater` entry from `~/.paseo/config.json`
above — both register the same provider id, and the entry is the older way.

At start the plugin runs `tumwater paseo status --contract 1` as a handshake. When tumwater is not
on the daemon's PATH, too old to have the `paseo` command, or not answering contract 1, it logs
the reason and names what to update; the provider stays registered and its installation section
points at the fix, and the badges, panel and hooks stay off until the next reload.

## What opening an agent does

Opening a Tumwater agent on a workspace opens a session against that checkout's team:

- **Team down** — the agent starts it, detached, and attaches: the first message reports the
  supervisor's pid and the branch the team merges into. A session that only reads the model and
  mode lists (Paseo's discovery) starts nothing: the team starts once the session sends a prompt,
  picks Running or Paused (Paused then pauses the team it started), or stays connected for a
  short grace period.
- **Team running in this checkout** — the agent attaches to it; nothing is restarted.
- **Team running in another checkout of the same repository** — refused with the one-team-per-
  repository sentence (`this repository's team is already running in <root> on <branch> (pid <n>) —
  stop it there first`). A repository has one team; stop it there, or open the agent on that
  checkout's workspace.
- **Checkout not initialized** — the session opens with no team and no modes: send `/init <brief>`
  (or `/init --adopt`, `/init --copy`) to initialize it.

## Talking to the team

A plain message is a prompt for the role the `send to` option picks — the director by default —
and a director prompt can wait minutes (and queue behind other work), by design. Later prompts
queue in order. Images ride a plain message as attachments; the picked role's run reads them.

The `send to` config option picks whose queue that is: the director (the default) or any role
enabled in the checkout's `tumwater.json`, choices read fresh on every answer. If the picked role
stops being enabled, the message follows the director and one message says so: `<role> is no
longer enabled — plain messages go to the director until you pick another role.`
`/prompt <role> <text>` still routes one message regardless of the picker.

The mode picker (`session/set_mode`) is the team's power switch: `running` launches the team when
it is down and resumes it when paused, `paused` pauses it, and `stopped` stops it now.

## Commands

Slash commands run their core immediately and answer once — `/help` lists the offered commands in
Paseo's composer:

| Command | What it does |
| --- | --- |
| `/help` | list the available commands |
| `/status [--role <id>[,<id>...]]` | team liveness, roles, spend, inbox, open questions, merge queue, scheduled wakes, stops, last merges — `--role` narrows the role count to the listed roles and adds each one's state |
| `/init <brief> \| --adopt \| --copy` | initialize this checkout |
| `/start [for <duration>]` | start the team when it is down, for a window when given one |
| `/stop [in <duration> \| --cancel]` | stop the team now, or at a time, or drop the scheduled stop |
| `/pause [<role…>] [for <duration>] [--reason <text>]` | pause the team or the named roles, with --reason <text> stating why the whole team is paused |
| `/resume [<role…>]` | resume the team or the named roles |
| `/wake [--list \| --cancel [<n>]] [--role <id>[,<id>...]] \| <role…> \| all [in <duration>]` | wake roles now, or at a time, or list the pending scheduled wakes or drop one or all, narrowed by role |
| `/abort <role…> \| all` | abort the named roles' runs, or every role's |
| `/prompt <role> <text>` | queue a prompt for one role |
| `/inbox [--grep <text>] [--role <id>[,<id>...]] \| cancel <role> <n> \| top <role> <n> \| bottom <role> <n> \| edit <role> <n> <text...>` | list the prompts queued for every role — narrowed by --grep or --role — or cancel one, or move one to the front or back, or edit one's text in place |
| `/plan [--list [--grep <text> \| --ready \| --held \| --older-than <days> \| --done [-n <count>]] \| --show <n> [--done] \| --retire <n> [--reason <text>] \| --release <n> \| --cancel <n> \| --top <n> \| --bottom <n> \| --edit <n> <title>] \| <title> + body lines` | file a plan under PLANS.md ## Planned, or --list the queue (its finished entries with --done), or --show one in full (--show <n> --done for a finished one), or --retire one as closed without being built, or release a held one, or --cancel one as deleted with no record kept, or move one to the top or bottom of its section, or --edit one in place |
| `/bug [--list [--grep <text> \| --ready \| --held \| --older-than <days> \| --done [-n <count>]] \| --show <n> [--done] \| --retire <n> [--reason <text>] \| --release <n> \| --cancel <n> \| --top <n> \| --bottom <n> \| --edit <n> <title>] \| <title> + body lines` | file a bug under BUGS.md ## Open, or --list the queue (its finished entries with --done), or --show one in full (--show <n> --done for a finished one), or --retire one as closed without being fixed, or release a held one, or --cancel one as deleted with no record kept, or move one to the top or bottom of its section, or --edit one in place |
| `/backlog [--grep <text>] [--ready \| --held] \| --done [-n <count>] [--grep <text>]` | show the planned features, open bugs and open questions in one view, or the newest finished plans and bugs with --done |
| `/questions [--show <n>] \| [--grep <text>] [--role <id>[,<id>...]] \| --answered [-n <count>] [--grep <text>] [--role <id>[,<id>...]]` | list the open questions — narrowed by --grep or --role — or show one in full, or list the answered questions newest-first, narrowed by --grep or --role with -n <count> (--show <n> --answered shows one in full) |
| `/answer <n> <decision> + later lines` | answer the nth open question, keeping the lines of a multi-line decision |
| `/reviews [--show <n>] \| --accept <n> [--expect-commit <sha>] \| [--role <id>[,<id>...]] [--status <state>[,<state>...]] [--grep <text>]` | list the post-merge review queue — narrowed by --role, --status or --grep — show one entry in full, or accept one unreviewed |
| `/report [--days <n> \| --since <duration> [--until <duration>]] [--role <id>[,<id>...]] [--failures]` | the usage report — tokens, runs, cost and commits per day over the last 14 days or --days <n>, or a trailing window with --since/--until, narrowed by --role, or the failure digest with --failures |
| `/doctor [<check>...] [--problems]` | the health report — every check, or only the named ones, with the routing table and verdict, or only the warn and fail rows with --problems |
| `/history [--role <id>[,<id>...]] [-n <count>] [--since <duration> [--until <duration>]] [--grep <text>] [--result <class>[,<class>...]] [--model <selector>[,...]] [--summary] [--by role\|model]` | completed runs, newest first — one row per run with outcome, tokens/cost and summary, narrowed by role, count, trailing window, text, result class or model, or a per-role or per-model tally with --summary |

Availability follows the team: an uninitialized session offers `/help`, `/init` and `/status`; an
initialized one offers everything but `/init`, and `/start` only while the team is down.

## The model name

An initialized checkout's session and its New Agent form name the model the team's default tier
runs, through a `model` config option in Paseo's model category. The value is
`<backend>:<model>` (for example `pi:anthropic/claude-opus-5-6`), and the name is the model id
without its provider prefix. The model comes from `tumwater.json` through the same rules the team
uses to start its roles: the default tier's `model` (or the tier map's `default`), the entry's own
`backend` when it names one, and the backend's default model when none is named. A pi team that
names no model shows pi's saved default from `settings.json`, and the description says so. The
description also lists `small` and `strong` when they differ from `default`.

With no nameable model, and in a folder without `tumwater.json`, the option is absent and Paseo
keeps its "Default" label. Each folder has its own list (the plugin registers the provider with
`workspaceOnlyCatalog`), so one project's model never shows in another's New Agent form. An edit to
`tumwater.json` during an open session sends the new value once, on the feed's poll.

The picker lists the models Paseo knows for tumwater's four backends — pi, Claude, Codex and
OpenCode — labelled `<backend> · <model>`; `omp` and custom Paseo providers are left out. Each
model's thinking choices are limited to tumwater's levels, and a current model Paseo does not list
stays in the list. Beside the model, a `thought_level` picker offers tumwater's levels and shows
the default tier's thinking level.

Picking a model or a thinking level saves it as the team's default tier in `tumwater.json`
through `tumwater paseo set-model`, and changes the whole team: the running team applies the new
default through its normal live reload. Paseo re-sends the agent's saved values on every open and
resume, and fills a new agent's form with the last model used for the provider; the plugin ignores
a pick before the session's first config snapshot, so those re-sends write nothing and cannot
overwrite a change made from the CLI or the dashboard. A plain ACP client's
`session/set_config_option` for `model` or `thought_level` also answers the current options and
writes nothing. If `set-model` refuses a pick, Paseo shows its message and the picker stays on the
current value.

## The activity feed

From the moment a session opens on an initialized checkout, the team's activity shows in the Paseo
timeline between prompts — no prompt needed. The `feed` config option (switchable live in Paseo, and
persisted per session) sets how much:

- `quiet` — team state changes and budget/question alerts.
- `merges` (the default) — plus merges, problem runs and director runs.
- `all` — every run as its own card.

The follow starts at the event log's end (no history replay), and a burst of more than 20 updates
per 10 seconds folds into one "N more events — /status" message.

## Idle cleanup and catching up

Paseo releases an idle agent runtime after one hour with no foreground turn, queued message or
client terminal. The tumwater team does not stop when that happens — the supervisor and the roles
keep working, detached from Paseo. A closed agent reopens through `session/load` (the agent
advertises `loadSession`; other ACP clients can reconnect with `session/resume`), and the reopened
session opens with one catch-up message: what ran, merged, went wrong and got asked while the
agent was closed, plus the outcome of any prompt that was still pending. If nothing happened, the
message says "While the agent was closed, nothing changed in the team."

To keep the runtime warm instead — at the cost of a resident process per agent for as long as the
workspace lives — set `agents.idleRuntimeCleanup: false` in Paseo's host settings. It turns
cleanup off for every provider, not just tumwater.

## State is per checkout

A team's state — history, inbox, event log — lives in its own checkout, and its daily spend counts
from that checkout's own events. A team started in a second checkout of the repository begins with
that checkout's own (possibly empty) history, so moving a team between checkouts on one day can add
up past the daily cost cap in total. For v1 that is accepted; run the team from one checkout when
you care about the budget.

## When something looks wrong

The detached launch appends its output to `.tumwater/log/start.log` in the team's checkout — a
session that opens with a launch failure quotes that log's evidence, and `tumwater status` reports
the team's liveness. `tumwater doctor` in the checkout checks the install itself, and `/doctor`
answers the same report from the session.

## The opt-in live check

`npm run smoke:paseo` drives a real session outside `npm test`: a throwaway repository initialized
on the opencode free tier, then `tumwater acp` opened, `/status`, a director prompt (a ten-minute
cap on its turn) and `/stop`, asserting the update shapes on the way — and, when the `paseo` CLI is
on PATH with a tumwater provider configured, one `paseo run --provider tumwater "/status"`
round-trip. Run the build first (`npm run build`). It reaches the real model and the real CLI, so
it is not part of `npm test`.
