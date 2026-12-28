# Tumwater

Run a tumwater team as a Paseo agent. A tumwater team develops one repository: a director routes
the work, work roles implement it, a reviewer judges each change, and the team merges what passes
review. This plugin registers that team as a provider in Paseo, follows its state and activity,
and hands the team's repository to every other agent Paseo opens on it.

## Setup

- Tumwater 0.16.0 or later is installed on the host that runs the Paseo daemon, and the
  `tumwater` command is on that host's PATH. A daemon started from the desktop app can search a
  shorter PATH than a terminal does.
- The repository a Tumwater agent opens on has a `tumwater.json` — the team's config, written by
  `tumwater init` in that checkout.
- Accounts with the model providers the team's roles use, configured for tumwater.
- macOS or Linux; the team does not run on Windows.
- Paseo 0.18.2 or later, with plugins enabled on the daemon.

## What it does

- Registers **Tumwater** as a provider and runs it over the Agent Client Protocol: a message is a
  prompt for the role you pick, slash commands steer the team, and the team's activity streams
  into the agent's timeline.
- Its model picker lists the models Paseo knows for tumwater's pi, Claude, Codex and OpenCode
  backends, with tumwater's thinking levels; picking a model or thinking level sets the team's
  default tier in `tumwater.json` and changes the whole team. Saving a pick needs tumwater 0.24.0
  or later.
- Shows each team's state on its workspace row — `team running`, `team paused`, `team down`, or
  `N open questions` — and in a Usage card that reports the team's spend.
- Adds a panel to the dashboard that pauses, resumes, wakes and stops the team — and aborts
  every running role's current run; a posted question carries an Answer button.
- Appends the team's activity to an agent's timeline while the agent is closed, so the next open
  catches up on what ran, merged, went wrong and got asked.
- Sends a notification when the team posts a question, crosses a budget limit, pauses a role,
  runs low on disk, goes down, or when main is red, remote CI fails, a merge fails, a review is
  dropped, an update is blocked, a refusal merges, the issues mirror goes dark, or a provider
  hold opens — and on a notify test; Paseo can mute this plugin's notifications.
- Tells every other agent opened on a team's repository that the team is there, and gives it four
  tools: read the team's status, read its open questions, file a bug, file a plan.

## Data access and execution

- Reads the team's checkout: the `.tumwater/` state directory (history, inbox, event log and
  config) and the backlog files PLANS.md and BUGS.md at the repository root.
- Runs `tumwater`, which runs coding-agent roles. Those roles change the repository and send
  prompts to the configured model provider accounts.
- Asks npm for the newest published tumwater version with `npm view` and reports whether an
  update is available. The plugin never installs or updates software itself.
- Appends its context and the four tools above to agents other providers open on a team's
  repository; the tools run `tumwater paseo tool` against that checkout.

## Limits

- One team per repository, and a team's state lives in one checkout.
- macOS and Linux only.
- Plugins run as trusted, unsandboxed code inside the Paseo daemon; enable them only for
  plugins you trust.
- The update check reports the newest version; updating tumwater is yours to do.
