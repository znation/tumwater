# tumwater

## Getting Started

```bash
npm install -g tumwater
cd your-project
tumwater init "Build a tiny markdown-to-html converter CLI in Python."
tumwater start --gui
```

Then open http://127.0.0.1:7180 to watch the team work. Requires Node 20.3+ on macOS or Linux.

![The tumwater web dashboard running tumwater's own team: a sidebar with the project, its team status, and the Team, History, Usage, Failures, Pending, and Settings views, with today's spend against the cap and the pause and stop-later controls; the director prompt box; and today's progress (roles running, commits merged, runs, open backlog) above the roles grouped by what they are doing, each with its status, current work or last result, spend, and controls](docs/gui.png)

> ### ⚠️ Warning: tumwater eats tokens
>
> tumwater runs models continuously, all day, on every role. A busy team can burn through
> **on the order of a billion tokens a day or more**. On pay-per-token API keys that is real,
> unbounded money; on subscription backends it burns through your plan's usage windows just as
> fast. Set `maxDailyCostUsd` before you start, and watch actual spend with `tumwater report`
> and `tumwater status`.

tumwater is an opinionated development team running on a pluggable agent
backend — [pi](https://github.com/badlogic/pi-mono) is the default, and Claude Code, OpenCode
and Codex are selectable with `backend`. A team of roles (feature, bugfix, planning, tests,
cleanup, docs, and more) does the volume work, one small, reviewed commit at a time, and you
steer it: mainly by curating the backlog in `PLANS.md` and `BUGS.md` with a strong model in your
own interactive harness (`claude`, `codex`, or `omp`) — see [docs/steering.md](docs/steering.md).
Each role owns one concern, merges one change per run,
sleeps when it has nothing to do, and wakes when main moves. All project state lives in the
local git repo, and tumwater's git operations never contact a remote. Anything tumwater does
against GitHub runs your own `gh` login, never a token tumwater holds — including the issues
mirror, which reads the repo's open issues hourly and closes the ones a finished entry fixed (the
`githubIssues` row in [docs/config.md](docs/config.md)). The words used here (team, role, run,
merge) are defined in [docs/glossary.md](docs/glossary.md).

## Install

Requires Node 20.3 or later on macOS or Linux.

```bash
npm install -g tumwater
```

Or run any command without installing: `npx tumwater`. To run from a checkout of this repo
instead: `npm install && npm run build && npm link`.

With `claude` installed and logged in, `npm run smoke:claude` is an opt-in live check of the
claude backend: it drives the real CLI through a throwaway repo (a few cents of API-equivalent
spend on a subscription) and is not part of `npm test`, which stays green without claude. `npm run
smoke:opencode` is the same live check for the opencode backend, driving the real `opencode` CLI
against its free DeepSeek tier; it needs an OpenCode V2 install (`brew install opencode`) and is
also outside `npm test`. `npm run smoke:codex` is the same live check for the codex backend,
driving the real `codex` CLI against a logged-in ChatGPT subscription; it needs a Codex install
and is also outside `npm test`. `npm run smoke:codex -- --tier strong` runs that check on the
strong tier's default model instead of the default tier's. `npm run smoke:paseo` is the same live
check for the Paseo side: it drives a real `tumwater acp` session in a throwaway opencode-free-tier
repo — open, `/status`, a director prompt, `/stop` — and, when the `paseo` CLI is on PATH with a
tumwater provider configured, one `paseo run` round-trip; it is also outside `npm test`.

## How you work with tumwater

The team does the volume work; you decide what it works on. There are three ways to steer, in the
order they are worth doing:

1. **Your own agent — the primary way.** Open `claude`, `codex`, or `omp` in the repo in a second
   terminal and have it work the backlog: file, sharpen, reorder, and retire entries in `PLANS.md`
   and `BUGS.md`. It has your conversation, your judgment, and the whole repo.
2. **The director prompt** — `tumwater prompt "<text>"`, or the dashboard's prompt box, puts a
   message in the director's inbox and the director acts on it in its next run. Good for a quick
   nudge without leaving the UI.
3. **Answering questions** — `tumwater questions` lists the forks the roles would not guess at;
   `tumwater questions answer <n> "<text>"` records your answer and wakes the role that asked.
   The `autoDecide` config key (default off) switches the team to no-decision mode: the director
   answers every open question itself and records each decision as its own, so the team stays
   steered by you until you turn the mode on.

The loop in one line: start the team, open your agent in the repo, tell it to run
`tumwater guide` first.

Paseo is a fourth way to steer: with one provider entry in `~/.paseo/config.json`, Paseo runs the
team and streams its activity to the desktop, the phone app or the web over the Agent Client
Protocol — [docs/paseo.md](docs/paseo.md) covers the setup and what an agent can do. The
Paseo plugin (`paseo-plugin/`) goes further — team badges, a dashboard panel, usage and
notifications — [docs/paseo.md](docs/paseo.md#the-tumwater-plugin) covers that too.

Running hands-off works (`tumwater start --for 2h`, `tumwater start --once`) — it is how you try a
project or run a scheduled round — but a backlog you wrote is where tumwater does its best work.
[docs/steering.md](docs/steering.md) is the full guide: what makes a good entry, and how to land
your own hand-made commit on main with `tumwater land`.

## Status

<!-- tumwater:status:start -->
**v0.21.2**: working tumwater. The director and 15 of the 17 roles are enabled by default; `selfcheck`,
which files tumwater bugs from tumwater's own event log, and `feedback`, which files them as GitHub
issues on znation/tumwater, are opt-in (`roles.selfcheck.enabled`, `roles.feedback.enabled`).
`feature` and `bugfix` each run 3 parallel work instances unless `tumwater.json` sets
`roles.<id>.instances` lower, and the GitHub-issues mirror is on by default.

Open work: [PLANS.md](PLANS.md) (planned), [BUGS.md](BUGS.md) (open bugs),
[QUESTIONS.md](QUESTIONS.md) (open questions).
<!-- tumwater:status:end -->

## Usage

```bash
cd your-project                 # a new or existing directory
tumwater init "Build a tiny markdown-to-html converter CLI in Python."
                                # --template, --file, and --adopt pick a starting point (see docs/cli.md)
tumwater start                  # start the team (Ctrl+C to stop)
tumwater start --gui            # ... and serve the browser dashboard at http://127.0.0.1:7180
tumwater start --for 2h         # run for a bounded window, then finish current work, summarize, and exit
tumwater start --once           # one round of runs for cron/CI; exits 3 if a run failed
tumwater start --detach         # launch the team in the background: the terminal exits once the team is up, output appends to .tumwater/log/start.log, `tumwater logs --start-log` reads it, and `tumwater stop` stops it
```

A fresh or empty project is seeded with `"bootstrap": {"untilPlansDone": 5}`, which holds the
maintenance roles until 5 plans are done; remove it from `tumwater.json` to end that early.

From another terminal, steer with your own agent: run `tumwater guide` and hand its output to your
claude, codex, or omp sitting in the repo, so it can work the backlog in `PLANS.md` and `BUGS.md`
([docs/steering.md](docs/steering.md)). To watch and nudge the team yourself, the browser
dashboard watches it, `tumwater status`
and `tumwater logs -f` check it, `tumwater brief --file <path>` replaces the brief,
`tumwater prompt "<text>"` sends a message to the director's inbox, `tumwater plan` and
`tumwater bug` file backlog entries, `tumwater land` puts your own hand-made commit on main
under the team's merge lock, `tumwater revert <sha>` undoes one merged change on main,
and `tumwater pause`, `resume`, `wake`, and `stop` control the roles. `tumwater doctor` audits the
team, `tumwater report` shows usage and cost, and `tumwater issues` shows what the GitHub-issues
mirror last saw and what tumwater did about each issue. `tumwater acp` speaks the Agent Client
Protocol so a Paseo agent can drive the team from its own clients (see
[docs/cli.md](docs/cli.md)). `gui --all-interfaces` exposes the
dashboard, and with it the director prompt, to your whole network,
so pair it with `--token <secret>`.

`tumwater prompt --attach <image>` gives a role an image to read at its next run. When a role's
model cannot read images, the command refuses the attachment up front (naming the fix) unless
the role reroutes a blind read to a vision model, in which case it says where the message will
run; the browser dashboard and `tumwater role <id>` say which roles read images and where a blind
run reroutes.

Every command and flag is in [docs/cli.md](docs/cli.md); `tumwater help` prints the
same list, and `tumwater completion bash|zsh|fish` prints shell completion. Settings live in
`tumwater.json` and edits apply live while the team runs; see [docs/config.md](docs/config.md).

**Backends:** any OpenAI-compatible model pi can reach works, chosen by `model` in `tumwater.json`
with a `fallback` the team switches to when `maxDailyCostUsd` is reached (the budget gate). `backend` beside `model` picks who runs it:
`"backend": "claude"` runs a model id on Claude Code, `"backend": "opencode"` on the OpenCode CLI — its free
DeepSeek tier needs no login or API key — and `"backend": "codex"` on the Codex CLI's ChatGPT subscription
(no API key; its two usage windows behave like a claude subscription's). Requirements, the fallback, free-ness, and usage-window
behavior, and how subscription runs are billed (as estimated spend, outside the daily cap) are in
[docs/backends.md](docs/backends.md).

**Default models by backend:** when a tier or job resolves no `model`, the backend's own tier
defaults fill in (an explicit `model` always wins over them; a tier left out of a `model` map
first inherits `default`):

| backend | small | default | strong |
| --- | --- | --- | --- |
| `pi` | its saved default | its saved default (`pi default` in `tumwater status`) | its saved default |
| `claude` | `claude-haiku-5-5` | `claude-haiku-5-5` | `claude-opus-5-5` |
| `opencode` | its own default | its own default | its own default |
| `codex` | `gpt-6-luna` | `gpt-6-luna` | `gpt-6.2-sol` |

pi and OpenCode carry no tier defaults of their own, so their own saved/default model applies
when a job names no model; the others resolve the concrete model shown. The director runs the
strong tier, so with no model configured it is `claude-opus-5-5` on claude and `gpt-6.2-sol` on
codex.

**Mixing providers:** `model` says which model, `backend` says which program runs it (`pi`, the
default, `claude`, `opencode` or `codex`). A tier entry, a role, a review and a fallback step each take an
object with both, so one config can mix a Claude strong tier with pi providers:

```json
{
  "model": {
    "default": "huggingface/deepseek-ai/DeepSeek-V4.1-Flash:deepinfra",
    "strong": { "backend": "claude", "model": "claude-opus-5-5" }
  },
  "fallback": "omlx/Qwen3.8-27B-MLX-oQ4e-mtp"
}
```

The default tier runs on pi through Hugging Face, the strong model jobs (the director, the plan
role, the reviewer, and the conflict resolver) run on the claude CLI's included usage, and the fallback runs on pi through
oMLX — all concurrently, under the team's `maxConcurrent` cap, which the director's runs count
toward (its message goes first in line when the team is full). An OpenCode tier is
`{ "backend": "opencode", "model": "deepseek-v4.1-flash-free" }`, so its free tier can sit beside pi
and claude in one config; a codex tier is `{ "backend": "codex", "model": "gpt-6.2-sol" }`, so a ChatGPT
subscription can cover the team's default tier beside pi and claude. A Claude model that should stay on pi (billed per token) is the plain
`anthropic/claude-…` selector. See [plans/agent-backends.md §3](plans/agent-backends.md).

For how the roles, review gate, scheduling, and updates work, see
[docs/how-it-works.md](docs/how-it-works.md). For a measured comparison of tumwater's own
code against human-written open source, see [docs/code-metrics.md](docs/code-metrics.md).

## Appendix: the brief

The brief this repository was started from, amended 2026-11-16 where the original vision proved
impractical and 2026-11-23 when the TUI was removed. tumwater still reads the brief from between
the markers below on every run.

<!-- tumwater:prompt:start -->
Idea: agentic harness

Opinionated. Built on pi. Lots of autonomous loops. You write the markdown/initial prompt, then
steer: you, usually through your own interactive agent on a strong model, write and sharpen the
entries in PLANS.md and BUGS.md, and the loops build them. (Amended 2026-11-16: the original "you
only write the initial prompt" proved impractical; steering through the backlog is the intended
use.) It builds the project with immense effort. First puts the initial prompt and project status into
README.md. Background loops are observable by gui/log. The GUI also gives user a main prompt.
(Amended 2026-11-23: the terminal UI was removed on 2026-11-20.)
Loop sleeps a while when the prompt results in no further changes. Starts again after a while to
see if the answer has changed due to the new state of the world. Each run attempts to find
something to do, do one thing, commit, merge to main. The find-something-to-do part is role
specific. Each loop has a role:

- Make the code more organized
- Increase unit test code coverage
- Make the code cleaner
- Make the code less repetitive
- Implement a planned feature (tracked in PLANS.md)
- Fix a bug (tracked in BUGS.md in repo)
- Plan a feature (write markdown plan, add to PLANS.md)
- Keep the README up to date
- Make an improvement to the code

Assumptions: run within a git repo dir. Each loop uses a persistent git workspace and branch.
Each loop keeps itself synced up with git main. Don't involve git remotes at all; do everything
locally and keep all project state within the git repo.
<!-- tumwater:prompt:end -->
