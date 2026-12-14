# tumwater 0.19.0

## Highlights

- The operator is notified when the budget cap switches the team to its fallback model.
- Status, `logs`, `history` and the dashboard carry the high-friction streak and flag.
- The Paseo plugin's team panel and cards use Paseo's theme and UI kit.

## Fixes

- Future `checkedAt` stamps are rejected when baseline verdicts are restored.
- Event and state stamps are validated at load and read through one guard, so bad ones no longer show as NaN times.
- ACP prompt turns end when the team goes down instead of hanging.
- The Paseo plugin registers its RPCs and hooks synchronously and keeps Node's `fs` out of its shared bundle.
- `help` lists `askedBy` and the `fixed` review state.
- `ci-parity` ignores an empty recorded tip.

## CLI

- Help's `--json` field lists are pinned to the keys the commands emit.
- The test runner's no-match error is short and actionable.

## Build and tests

- The unused-export scan covers the Paseo plugin; the invariants-register scan is a gate scan.
- The Release workflow publishes `tumwater-paseo` in its own job.

211 files changed, +6722 / −2399 over 138 commits since v0.18.0
