# tumwater-paseo

The Paseo plugin for [tumwater](https://github.com/znation/tumwater): run a tumwater team as a
Paseo agent and follow it from Paseo's desktop, phone and web apps.

A tumwater team develops one repository: a director routes the work, work roles implement it, a
reviewer judges each change, and the team merges what passes review. This plugin registers that
team as a Paseo provider and adds:

- a badge on each team's workspace row with its state and open questions;
- a dashboard panel that pauses, resumes, wakes and stops the team, and aborts every running
  role's current run; a Usage card with its spend;
- the team's activity in an agent's timeline, including what ran while the agent was closed;
- notifications when the team asks a question, hits a budget limit, goes down, or main turns red;
- context and four tools (status, open questions, file a bug, file a plan) for any other agent
  opened on a team's repository.

## Requirements

- Paseo 0.18.2 or later, with plugins enabled on the daemon (`"pluginsEnabled": true` in its
  `config.json`).
- tumwater 0.16.0 or later on the daemon's PATH (`npm install -g tumwater`), and a repository
  initialized with `tumwater init`.
- macOS or Linux.

## Install

```bash
paseo plugin install npm:tumwater-paseo
```

Then open a Tumwater agent on a workspace whose repository has a `tumwater.json`. Plugins run as
trusted, unsandboxed code inside the Paseo daemon.

## Learn more

- [Running tumwater from Paseo](https://github.com/znation/tumwater/blob/main/docs/paseo.md):
  setup, slash commands, and what opening an agent does.
- [OVERVIEW.md](https://github.com/znation/tumwater/blob/main/paseo-plugin/OVERVIEW.md): the
  plugin's listing, including the data it reads and the commands it runs.

The plugin talks to tumwater only through `tumwater paseo … --contract 1` and is versioned on its
own; see the [tumwater releases](https://github.com/znation/tumwater/releases) for each
`tumwater-paseo-v*` release.

## License

MIT — see [LICENSE](LICENSE).
