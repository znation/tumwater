# tumwater 0.17.1

## Fixes

- `tumwater paseo watch` exits on SIGTERM and SIGINT instead of surviving them.
- A failing check-declaration record write can no longer reopen the day gate.
- The Paseo plugin's `checkouts.json` is written atomically.
- Three tracked runtime-state files are ignored.
- Dashboard errors name the endpoint and status when a request returns non-JSON.
- A signal-killed gate wrapper or dev CLI wrapper names the signal.
- The per-poll slot-budget config read is cached.
- `help init` lists `committedFiles`; `docs/cli.md` corrects stale init and Audit-row claims.
- The `qa` role's flow menu grows to 20 flows.

## Build and tests

- New tests pin the claims in `docs/cli.md`, `docs/how-it-works.md`, `docs/backends.md` and `docs/feature-doctor.md`, and more report and refusal arms.
- Shared helpers replace copies of sha abbreviation, doc-row reads and status-render spans.

110 files changed, +13533 / −560 over 101 commits since v0.17.0
