# Developing tumwater

```bash
npm install && npm run build && npm link   # build from source and put `tumwater` on PATH
npm test                                   # lint + build + the unit suite (what the merge runs)
npm run test:gate                          # build + lint + the nearest tests that fit 20 s
npm run test:rerun -- 'merger.test#a name' # build + only the named tests (file#name filters)
npm run lint                               # just the lint: no-floating-promises (see eslint.config.js)
npm test merge                             # only test files whose name contains "merge"
npm test 'runner#resume'                   # …and inside them, only tests whose name contains "resume"
npm run test:e2e                           # live-orchestrator e2e tier, kept out of the gate
npm run test:coverage [filter]             # the unit suite with node's coverage table
```

Tests fake pi with a shell shim on PATH, so they run offline. `test/test-runner.ts` keeps
tumwater's own variables out of the suite (`TUMWATER_PI_BIN`, which outranks PATH, and the
supervisor's marker), so a suite a team starts sees the same fakes as one run by hand. Drop any
new variable tumwater honors there too. It keeps a run's `TUMWATER_RUN` mark, so the run's exit
sweep reaps a suite the run started, and it makes itself the owner of every node process in the
suite, so killing the runner (`kill $PID`) stops node --test and its workers too. The e2e tier stays out of the gating suite because its
wall-clock waits are not load-proof, and it runs its files one at a time (`--test-concurrency=1` on
node 20.10+), so each waits against a quiet host rather than competing with its siblings. The load-sensitive e2e files (`orchestrator-budget`,
`orchestrator-resize`, `orchestrator-permits`, `orchestrator-once`) gate themselves on that quiet host too: each waits up to ~5 min
(via `awaitQuietHost`) for the host's load-to-cores ratio to drop to <= 1, and when the host stays saturated defers itself with a skip
naming the load rather than fail a verdict a starved host never gave it a fair chance to reach (PLANS.md option-2 isolation). Coverage
runs go through the runner too (`npm run
test:coverage`), never raw `node --test` or a tree compiled elsewhere — the fakes resolve their
shim relative to `dist/` inside the checkout. The root `vitest.config.mjs` is a tripwire, not a
config: it makes `npx vitest` refuse to start here (BUGS.md 2026-10-05). Non-npm projects can
replace the merge's check with `check.command` in tumwater.json (`command`, optional `cwd` and
`timeoutSeconds`).

Comments wrap at 100 columns; code lines have no limit. `test/comment-width.test.ts` enforces it.

Every suite script starts with `scripts/live-checkout-guard.mjs`, which refuses to run in a
checkout a live team runs from (its `.tumwater/state/orchestrator.json` names a live pid): the
suite's first steps recompile and restamp the `dist/` that team executes and its dashboards
watch. Run suites in a worktree. For the same reason a test never writes the running checkout's
own `dist/` or `tumwater.json`. The gui reload test in `test/cli-gui.test.ts` serves a copy of
`dist/src` from a fixture repo instead.

## The gate runs the nearest tests

The team's review gate runs `npm run test:gate` before each model review
(`check.gateCommand` in tumwater.json), and the merge lock runs it again on the rebased tree
(`check.mergeCommand` falls back to it). It is meant to finish in about ten seconds on a loaded
host, so it checks only what is nearest the change:

- the same compile as `npm test`: TypeScript 7's native compiler (`scripts/tsc.mjs`, about half
  a second for a one-file edit), and the same one the harness's self-redeploy rebuilds with
  (`compileStaged` resolves `typescript-native`). `typescript` itself stays on 5.x for the
  type-aware lint;
- the lint, over only the files the change touches (`scripts/lint-changed.mjs`). A change to the
  lint config, the dependencies or `tsconfig.json` lints the whole tree. It runs while the tests
  run (`--alongside`), and its report prints after theirs;
- the test files nearest the change that fit a 20 s budget (`test-runner.js --affected
  --budget=20`, selection in `test/affected-tests.ts`). It ranks the files the change can reach
  by import distance (a changed test file first, then files that import a changed module or name
  a CLI command that loads it, and so on), cheapest first at each distance. It prices each file
  by the durations the repository's runs last recorded (`tumwater-test-durations.json` in the git
  common dir, shared by every worktree, 5 s for a file never timed) and passes over a file that
  does not fit. Its first line of output says how many fit
  and names the left-out files nearest the change: run those by hand (`npm test <name>`) when
  your change is about them.

Everything else runs in the main watch's full check (`npm test`) on main's tip after the merge,
which the team keeps running on every new head. A break that only the full suite catches lands
on main, and the watch hands it to ci's red-main heal, which fixes it forward. Main being red
holds no change back: a change whose gate fails only tests main already fails merges, and one
that fails anything else is handed back to its author. The full suite runs at most once per main
commit. Every other question about main's failures re-runs only the failing tests through
`npm run test:rerun` (the harness's `check.rerunCommand`, detected from that script): the watch
confirming a red, the gate asking whether its failures are main's too, and the ci healer
reproducing and checking its fix. Reachability alone
was not enough to bound the gate: the orchestrator, merge and CLI modules import most of the
tree, so a typical change reached a quarter of the suite and one in ten nearly all of it. Gates
then ran 4–10 minutes under load and timed out. Some single test files take minutes on their
own and never fit the budget; splitting them is how they get back into the gate.

The selection follows the compiled tree. It reads imports, `new URL("…", import.meta.url)` file
references, and, for the CLI, the command each call to the test harness names. So keep these
visible to it:

- Reach another file by import or by `new URL("…", import.meta.url)`, not by assembling a path
  from strings. A test that reads directories or derives paths from `import.meta` itself runs on
  every code change.
- Call the CLI through `test/helpers/cli-harness.ts` with the command as a string literal
  (`cli(repo, "logs", …)`, `spawnCli(repo, ["run", …])`, `[CLI, "status"]`). A computed command
  makes the file depend on every command, one step further from each than a file naming it. On
  the other side, `src/cli.ts` loads a command's module with a literal `import()` in its case or
  in a top-level function the case calls; a test in `test/affected-tests.test.ts` fails on a
  lazy import no command reaches.
- Changes to `package.json`, the lockfile, `tsconfig.json` or the runner itself make every test
  file a candidate, as does any file the selector cannot map, and the budget then takes the
  cheapest. It says so in its first line of output.

## CI

GitHub Actions runs the lint+build+unit gate on every push and pull request, a `package`
job packs tumwater's and the Paseo plugin's npm tarballs on main pushes and uploads each as a
workflow artifact, and a tag
push (`v*`) runs the release workflow, which attaches the packed tarball to a GitHub release
and publishes the Paseo plugin when its version is new (see [The Paseo plugin](#the-paseo-plugin)).

## Releases

Main always carries the **next** version; a release tags the version main already has:

    node scripts/release.mjs <patch|minor|major>        # release: check the level, push main, wait for CI, tag v<version>
    node scripts/release.mjs bump [patch|minor|major]   # set the version to last release + level, commit, push
    node scripts/release.mjs --status                   # report version/level/tag/CI state without acting

A cut, in order:

1. Choose the release's level from what changed since the last release tag (see
   [Choosing the version](#choosing-the-version)).
2. If main's version is not that level over the last release (`--status` prints the level
   it is), re-level it: `node scripts/release.mjs bump <level>`.
3. Bump the Paseo plugin's version too, whenever `paseo-plugin/` changed since its last
   published version, even by an internal cleanup: choose its own level and set it in
   `paseo-plugin/package.json` and its lockfile (see [The Paseo plugin](#the-paseo-plugin)).
   `--status`'s `plugin:` line says whether it is due. Merge it before step 5's tag: the cut
   refuses a plugin that changed since npm got its version, and so does the Release workflow.
4. Write `RELEASE_NOTES.md` for that version (see [Release notes](#release-notes)), with a
   line naming `tumwater-paseo <version>` when step 3 bumped the plugin, and merge it to main.
5. Cut: `node scripts/release.mjs <level>`.
6. Once Release succeeds, `node scripts/release.mjs bump` sets main to the next patch, and
   verify the plugin's install if step 3 bumped it.

The release flow refuses a missing level, a dirty tree, a non-main branch, a version
that is not the named level over the last release tag, or a Paseo plugin that changed since
npm got its version (or whose npm state it cannot read). It then pushes main, waits for CI to
go green, then tags `v<version>` — the tag push triggers Release, which re-runs the suite
on the same Node the CI gate uses (lts/*), publishes to npm with `--provenance` (OIDC
trusted publishing; no token involved), and attaches the tarball to a GitHub release.
The tag always names the exact commit CI green-lit while package.json still said the
released version, so the workflow's tag-vs-version check passes trivially. The bump is a
separate `tumwater(release): <version>` commit made AFTER a release (it replays on a
rejected push, since the team merges commits continuously), keeping main's version
meaning what's next while npm's `latest` means what shipped.
Prerequisites (once): `gh` authenticated locally, and the trusted publisher registered
on npm (`npm trust github tumwater --file release.yml --repo znation/tumwater
--allow-publish`, package must already exist on the registry; first `npm trust`
commands prompt for an interactive 2FA challenge).

### The Paseo plugin

`paseo-plugin/` is its own npm package, `tumwater-paseo`, versioned independently of tumwater.
It talks to tumwater only through `tumwater paseo --contract <n>`, so it is released **after**
the tumwater cut that ships any contract it needs.

Its version follows the opposite convention from tumwater's. Main's `package.json` carries
tumwater's *next* version, but `paseo-plugin/package.json` carries the version npm *last got*
until a cut bumps it. That is what lets every tag run the plugin job without republishing an
unchanged plugin. It also means an unbumped plugin looks exactly like an unchanged one to npm, so
two checks compare `paseo-plugin/` against the commit npm's version was built from: the
version's npm `gitHead`, or else the last commit that set the version. `release.mjs --status`
reports it on its `plugin:` line and the cut refuses to tag over it.

The Release workflow's `publish-paseo-plugin` job does the publishing, after tumwater's own
publish on a tag:

- **npm lacks the version:** it runs the plugin check and `npm publish --provenance` over the
  same OIDC trusted publishing (no token). Then it records a `tumwater-paseo-v<version>` tag and
  GitHub release on that commit, listing the plugin's commits since the previous version. The
  release is never marked latest, and the tag does not match `v*`.
- **npm has the version, plugin unchanged since:** it does nothing.
- **npm has the version, plugin changed since:** it fails, naming the commits. The cut forgot the
  bump, and tumwater has already shipped. Bump the plugin on main and dispatch a plugin-only
  release (below); re-running the job would check the same tag again.

It is a separate job, so a plugin failure never fails the tumwater release. When the tag also
publishes a new plugin version, the tumwater job refuses to start unless `RELEASE_NOTES.md` names
`tumwater-paseo <version>`. That way tumwater's GitHub release says which plugin version shipped
with it.

A plugin-only release needs no tumwater cut: bump the plugin's version, merge it, push main, wait
for CI on that commit, and dispatch the same workflow: `gh workflow run release.yml --ref main`.
On a dispatch only the plugin job runs (tumwater's own publish is a tag's job alone). It first
requires a green CI run on the exact sha it would publish, since nothing else has tested it, and
then plans as above.

What every cut owes the plugin (step 3 of the cut, then step 6):

1. See whether it changed since its last published version — not since the last tumwater
   tag, since a cut that skipped the bump leaves the plugin's changes behind that tag.
   `node scripts/release.mjs --status` says so on its `plugin:` line, and works from any
   branch: `not on npm yet` means it is already bumped, `unchanged since` means there is
   nothing to do, and `changed in N commit(s) since` means bump it.
2. Otherwise, **bump `version` in `paseo-plugin/package.json` and its lockfile's two `version`
   lines before tagging**, in its own `tumwater(release): Release the Paseo plugin as <version>`
   commit. Pick the plugin's own level by the rules in
   [Choosing the version](#choosing-the-version) (user-visible feature → minor, fixes or internal
   changes only → patch; while it is 0.x, a breaking change is minor), and run
   `node scripts/paseo-plugin-check.mjs`. If it now needs a newer contract or Paseo,
   `requirements` in `paseo-plugin/paseo-plugin.json` and OVERVIEW.md's setup section say so.
3. After Release succeeds, confirm `npm view tumwater-paseo version` shows it, and install it on a
   clean daemon: `paseo plugin install npm:tumwater-paseo@<version>`, then `paseo plugin ls`
   shows `running` with no error. (The suite cannot run Paseo's bundler; a bad import only shows
   at install.) A clean daemon is a scratch `paseo start --home <dir>`. Its fresh
   `<dir>/config.json` needs `"pluginsEnabled": true` (plugins start globally off) and a
   `daemon.listen` port other than your own daemon's 6767. A company npm mirror can lag
   npmjs.org by many minutes, so start it with `NPM_CONFIG_REGISTRY=https://registry.npmjs.org/`.
   Without `tumwater` on that daemon's PATH, the plugin logs a not-found notice. That is
   expected.
4. First listing and every media change: submit or update the entry at
   github.com/getpaseo/plugins naming the npm package (screenshots in `paseo-plugin/assets/`,
   listed under `media` in `paseo-plugin.json`, captured with Paseo in English). Later npm
   versions get automatic bump PRs from the registry; answer the review. The plugin is not
   listed yet (plans/paseo-plugin.md hand step HP3), which is why `media` is still empty and
   `assets/` holds only the provider icon. The registry requires English screenshots of a
   visual plugin, so the first listing captures them, commits them, and fills `media` with
   their HTTPS URLs before its PR.

Two early versions predate the workflow: 0.1.0 and 0.1.1 were published by hand, without
provenance, and neither works in Paseo. 0.1.0 fails to install (a `node:` import in
`shared/`), and 0.1.1 registers its RPCs too late for the panel and badges. They stay on npm
because a published version cannot be replaced; deprecating them points installs at 0.1.2 or
later.

Prerequisite (once): register the trusted publisher for the plugin package —
`npm trust github tumwater-paseo --file release.yml --repo znation/tumwater --allow-publish`
(interactive 2FA, like tumwater's own).

### Choosing the version

Every cut decides its version number from what the release carries since the last release
tag. Take the first rule that applies:

1. **Major** (`1.4.2` → `2.0.0`): the release carries a major, remarkable feature. Use this
   very rarely. The feature must be noteworthy enough to change what tumwater is or how
   people use it. Being the biggest thing in this release is not enough.
2. **Minor** (`1.4.2` → `1.5.0`): otherwise, the release carries any feature. A feature is
   something a user can newly do or see: a command, flag, setting, view, backend or
   behavior.
3. **Patch** (`1.4.2` → `1.4.3`): otherwise, the release has only bug fixes. Changes that
   touch only the build, the tests or the docs count as fixes here.

Judge by what a user of the release gets, not by the commit prefixes:
`tumwater(feature): …` commits are often internal cleanups, and a fix can arrive under any
role. If the notes have a feature under Highlights or CLI, the release is at least minor.

The bump right after each cut is a patch placeholder, chosen before anything new has
merged, so main's version is not a decision. The cut is. `release.mjs` takes the level as
a required argument and refuses when main's version is not that step over the last release
tag. `bump <level>` counts from that tag too, not from main's version, so it raises a
placeholder or lowers one, and running it twice changes nothing.

### Release notes

Every release's notes are hand-written in `RELEASE_NOTES.md` at the repo root, headed
`# tumwater <version>`: bullets grouped under `## …` headings (Highlights, Fixes, CLI, Build
and tests), one for each change since the last release.

Write them in a very succinct style. The goal is to mention each change, not to give every
detail about it. A bullet is one short line naming the change, plus why it matters only when
that is not obvious. Leave out the flags, field names, columns, and every command or view a
change reaches; the docs carry those. For example, write `- Prompt-token counts in status,
report, history and the dashboard.`, not a paragraph listing each column, tile and JSON key.

When the cut also publishes a new Paseo plugin version, add a bullet naming it, such as
`- Paseo plugin: tumwater-paseo 0.1.4.` The Release workflow refuses the tag without it.

The Release workflow prepends them to the generated changelog. Write them before cutting,
and re-head the file for the next version after cutting — the workflow refuses a tag whose
notes are missing, empty, or still headed with another version.

## Checking rendered output by hand

Two scripts run the compiled build against a seeded fake team rather than through the
suite, for a change whose point is that the dashboards should look identical:

- `scripts/diff-check.mjs` renders one fixture through the baseline build and the working
  build at three widths (default, 120, 60) and compares the `tumwater status` table and the
  GUI `/api/status` payloads exactly — the safety net for a refactor of
  `src/status/status-data.ts` (and its `status-types.ts` contract), `src/ui/status-render.ts`,
  or the status payload. Stage the
  baseline once from a clean main checkout, then rebuild the worktree after your change:

      TW=$(node -pe "require('node:os').tmpdir()")   # the host's real scratch root ($TMPDIR, or /tmp)
      npm run build && rm -rf "$TW/tw-baseline" && mkdir -p "$TW/tw-baseline" && cp -R dist "$TW/tw-baseline/"   # from a clean main checkout
      npm run build && node scripts/diff-check.mjs                                                         # from the worktree

  It prints `DIFF-CHECK PASS`, or the mismatching status lines and GUI fields, and exits
  nonzero on any difference.
- `scripts/bench-live.mjs` times one dashboard frame (`snapshot` + `renderStatus`) over the
  same fixture, best of three runs; run it before and after a change to the status read or
  render path and compare the `us/frame` number.

Neither is part of `npm test`; both name the `npm run build` fix when `dist/` is missing.
`npm run tumwater <args>` runs the compiled CLI from a checkout (the same `dist/src/cli.js`
build) with its exit code, for trying a change before `npm link`.

## Writing tests

A test catches only the bugs its expected values are independent of. A value computed by the
code under test, or pasted from what it printed, passes whatever that code does, so the test
pins the very bug it should catch. A 2026-11-02 sample of the suite found such an assertion in
about one test in eleven, from every author at about the same rate. The team's prompts carry the
same rule (`TEST_ORACLE_RULE` in `src/prompt/prompt-rules.ts`, review check 3 in
`src/prompt/gate-prompts.ts`), and operator sessions should follow it too:

- Work each expected value out from the inputs or the contract: a number computed by hand, an
  invariant or round-trip, a file on disk, an exit code. Never compare against the function under
  test run on the same input (an endpoint's payload deep-equal to `summarizeRunRows(rows)` checks
  only that the endpoint calls it).
- Against a fake, check what the code does with the fake's reply: the value it derives, the
  decision it makes, the file it writes. A test that only checks a spy was called, or that the
  fake's canned reply came back out, tests the fake.
- Pin exact wording only where the text is the contract: a flag, a file format, a field another
  program reads. Elsewhere match the part that matters.
- Exercise the case the test's name promises. Before finishing, name one plausible bug in the
  change (an off-by-one, a swapped branch, a wrong field) and make sure a test fails on it.
- When a new test disagrees with existing code, decide which side is wrong before changing
  either: the test may have found a bug.

## Keeping the suite fast

The suite is bound by process creation, not by its own code: a run starts ~16,000 git processes
plus ~700 CLI children and hundreds of npm, `ps` and fake-pi children, and macOS tops out at a
few thousand spawns a second. Roughly, a git spawn costs 8 ms of CPU, a CLI child 90 ms, and an
`npm run` 150 ms. `test/test-runner.ts` sets the environment up for that: it puts the real git binary
ahead of the xcode-select shim on macOS, turns off git's auto-maintenance and init templates,
and starts files longest-first by the durations it records in `.git/tumwater-test-durations.json`
(beside the compiled tests in a checkout without a readable git dir).

- Prefer `makeRepo()` to building a repo with git commands: it copies a per-process template
  instead of spawning init, add and commit. Every repo it makes in one process shares a seed
  SHA, so a test must not rely on two fresh repos having different commits.
- Read refs through `src/git/git.ts` (`headOf`, `refSha`, `hasCommits`, `branchExists`,
  `isGitRepo`, `repoToplevel`). They answer from the repository's files when the files settle
  it and only spawn git otherwise. A new read-only probe should do the same.
- Keep `src/cli.ts`'s command modules behind `await import()` inside their case. Every CLI child
  a test starts loads only the dispatcher's shared core plus its own command.
- Install a fake command with `writeScript` (test/fakes/fake-commands.ts), never by writing and
  `chmod`ing a new executable. macOS scans every newly created executable on its first exec
  (~150 ms, much more under load). `writeScript` symlinks the one committed
  `test/fixtures/script-shim` instead.
- Declare a manifest through `projManifest` (`./fakes/fake-commands.js`), never by writing
  `package.json` by hand: the same manifest is registered in the per-process fake-npm
  registry (`registerTestNpmManifest`, cksum-keyed), so a test that runs `npm run <script>`
  through a manifest projManifest made reaches a fake npm (`test/fixtures/fake-npm.sh`, prepended
  to PATH by `suiteEnv`), not the real one. The fake prints the same npm-11 banner and
  `--silent` suppression, adds ancestor `node_modules/.bin` dirs to PATH and exports
  `npm_lifecycle_event`; a script killed with `kill -9` exits 137, exit 3 exits 3. A manifest
  a test writes by hand, or one changed after `projManifest` returned, falls through to the real
  npm (`suiteEnv` records it as `TUMWATER_TEST_REAL_NPM`). `projManifest` never runs npm;
  `npm run <name>` is what spawns it.
- Put timing on logical time rather than real sleeps. `watchdogClock` drives runPi's stall
  watchdog, stall warning and (with `timeouts`) run timeout; `waitForLogLines` waits until the
  run's raw log shows the output the test is about to act on.
- The CLI harness runs in two modes (Test CPU part 2/4). An eligible call — empty env override,
  the PATH this worker started with, an allowlisted command, no `--edit` or follow form — runs
  in-process through `src/cli.ts`'s `runCli`; everything else spawns `dist/src/cli.js` exactly
  as before. The allowlist in `test/helpers/cli-harness.ts` is explicit: add a command to it
  only with a parity case in `test/cli-harness-parity.test.ts` (which runs every allowlisted
  form both ways and compares code, stdout and stderr byte for byte, and checks the in-process
  calls leak no live handles). `TUMWATER_TEST_CLI=child` sends every call to a spawn, whatever
  the allowlist says — set it to bisect a failure that might come from in-process mode.
- Synchronize on events or files, never on a sleep. Don't assume that two concurrent runs overlap:
  make one wait for the other (bounded), because a fast fake can finish before its sibling starts.
- Split a test file that grows past ~10 s run alone (`npm test <name>`); files run in parallel,
  tests inside a file do not.

## Keeping Node children out of LaunchServices (macOS)

On macOS, a Node process that sets `process.title` registers with LaunchServices, and
launchservicesd keeps a Mach port for it after it exits. npm sets a title on every run and pi at
startup. The kernel kills launchservicesd near 268K ports, and the GUI session wedges until a
forced power-off (BUGS.md 2026-09-28). tumwater starts pi and every build check with
`withoutLaunchServicesCheckIn` (src/process/process.ts), which covers every process below them.
Give any new spawn site that starts npm, pi or other title-setting Node programs in bulk the same
`env: withoutLaunchServicesCheckIn(process.env)`. `tumwater doctor` reports the count on its
`macOS port leak` line, and a running team warns from 100K.

## Layout

- `src/runner/runner.ts`: the runner class and its lifecycle/public surface. The persisted state
  file's published shape is its own contract file (`runner-state-types.ts`, the same
  `status-types.ts` pattern above, so the observers that only read a role's schedule never import
  the writer), `src/runner/runner-pi.ts`
  holds its pi-run plumbing, `runner-run.ts` the run pipeline phases (it calls the leftover-recovery
  and change-apply halves — `runner-leftover-recovery.ts` and `runner-apply.ts` — before the author
  run), `runner-recovery.ts` the phases that settle a run killed mid-flight (distinct from the leftover
  recovery above), and `runner-request-timeouts.ts` the capped-config idiom the two
  `--continue` follow-up turns share.
- `src/orchestrator/orchestrator.ts`: the scheduler; `src/orchestrator/orchestrator-launch.ts`
  holds its launch pass (admitting due roles to their runs), and `config-live.ts` the live
  reload of tumwater.json (it starts runners for newly enabled roles, so it lives here, not in
  the config layer that the runner depends on).
- `src/acp/`: the `tumwater acp` command — an Agent Client Protocol endpoint that Paseo spawns;
  it steers the team through the same files the dashboard uses (`acp-rpc.ts` the newline-delimited
  JSON-RPC transport, `acp-server.ts` the method table, `acp-command.ts` the stdout guard and the
  stdio wiring).
- `src/agent/`: the backend-neutral agent runner (`agent-run.ts` — the spawn, the
  `tumwater_run` marker, watchdogs, abort, stderr capture, and the live feed), its post-run
  settlement (`agent-settle.ts` — spawn-error result, exit orphan sweep, and close-time
  reconcile/classify that assembles the `PiRunResult`), the `AgentBackend` interface with its
  id-keyed registry (`agent-backend.ts`),
  and the per-run session ledger the resume paths query (`session-ledger.ts`).
- `src/pi/pi.ts`: the pi facade (`runPi` alias, `hasResumableSession`, the stderr-match
  constants) over the backend-neutral runner, beside its adapter (`pi-backend.ts`) and plumbing
  (`pi-args.ts`, `pi-stream.ts`, `pi-event-line.ts`, `pi-run-result.ts`, `pi-models.ts`,
  `pi-watchdogs.ts`).
- `src/config/config.ts`: the config core (load, defaults, per-role views) beside its
  plumbing (`config-schema.ts`, `config-validation.ts`, `config-write.ts`,
  `config-views.ts`, `config-example.ts`, `config-editable-keys.ts`, `config-field-checks.ts`),
  with the `config` CLI command body beside it in `src/cli/cli-config-commands.ts`.
- `src/git/git-run.ts`: the git execution layer (spawn, GitError, commit identity).
- `src/git/git.ts`, `src/git/git-diff.ts`: git queries over that layer and git-output parsing.
- `src/build/build-info.ts`: the build stamp (dist/build-info.json), beside the staged compile
  (`build-stage.ts`) and the deterministic pre-check (`build-check.ts` and its plumbing,
  `build-check-*.ts`).
- `src/git/worktree.ts`: the persistent worktree lifecycle.
- `src/text/`: the shared human-facing text-shaping family — `text.ts` (whitespace,
  truncation, integer parsing) beside the single-format homes split from it: `format.ts`
  (number, money, and hash formats), `datetime.ts` (local date/time and day math),
  `duration.ts` (the `<n><unit>` duration grammar, its echo `durationLabel`, and the
  two-ended `betweenWindow` window phrase), and `text-width.ts` (terminal-column geometry).
  Presentation only; imported by every layer.
- `src/merge/merge-to-main.ts`: the rebase, fast-forward, and conflict-resolution merge flow,
  on top of the git plumbing in `src/merge/merge-git.ts` (rebase, conflict inspection,
  fast-forward).
- `src/run/`: the per-run pipeline (`run-stage.ts` — the stage/commit phase, `run-summary-recovery.ts`
  — the SUMMARY-recovery layer `run-stage.ts` feeds, `commit-message.ts` — assembling each run's
  commit message from pi's reply and parsing it back — `run-prompt.ts`, `run-timing.ts`,
  `run-usage.ts`, `run-verdict.ts`, `run-finalize.ts`, `run-apply.ts`, `run-resume.ts`,
  `run-outcome.ts`).
- `src/stage/`: the run's pre-queue self-check family — the merge-gate and staging-only checks a
  changed run performs before it commits (`stage-check.ts` composes them; `stage-backlog-checks.ts`,
  `stage-name-checks.ts`, `stage-path-checks.ts`, `stage-prose-checks.ts`,
  `stage-declared-red.ts` and `stage-checks-shared.ts` hold the individual findings,
  `acceptance-greps.ts` the acceptance-grep runner). `run-stage.ts` (the pipeline's staging phase,
  `src/run/`) drives them via `stageCheck`, and `stage-declared-red.ts` directly, over the
  author's own RISK/VERIFIED lines rather than the tree.
- `src/pi-extension/`: the bundled pi extensions, loaded on every pi run in this order:
  bounded-output (head+tail cap on oversized tool results), context-shake (reclaims old bulky
  results at 70% of the window), context-budget (context-usage notes at 50/70/85%),
  strip-thinking (drops replayed thinking on a chat-completions model with a window of at most
  256k), trim-system-prompt (drops pi's docs section from the system prompt at a window of at
  most 128k), write-guard (refuses an edit or write outside the run's worktree; the rule is
  `src/agent/write-guard.ts`, which claude's PreToolUse hook and OpenCode's plugin share). bounded-output's caps and
  context-shake's thresholds were tuned on a 128k window and scale down on a smaller declared
  window, through the shared arithmetic in `context-window.ts`.
- `src/gui/`: the `tumwater gui` command and the dashboard's HTTP transport — the CLI entry
  (`gui-command.ts`), the server (`gui-server.ts`), its /api GET and POST handlers
  (`gui-endpoints.ts`, `gui-endpoint-commands.ts`), the shared request/response plumbing
  (`gui-http-body.ts`), and the endpoint argument checks (`gui-args.ts`). The browser view it
  serves lives in `src/ui/gui/`; this directory owns the socket and the control endpoints,
  not the page.
- `src/ui/`: the shared status table, backlog report, and transcript rendering; `src/ui/gui/`
  holds the browser dashboard's page and client assets. Imported only by each other and the command layer that drives it — the `cli.ts`
  dispatcher, the read-only command bodies in `src/cli/`, `src/history/run-detail.ts` (the `tick`/`history`
  command body, whose transcript it renders via `src/history/run-detail-render.ts`), the `tumwater-team`
  command body (`src/team-cli.ts`), and the dashboard transport in `src/gui/`; `test/layering.test.ts` pins that importer set.
- `src/history/history.ts`, `src/history/run-detail.ts`, `src/report/report.ts`: the `history`,
  `tick`, and `report` CLI command bodies, beside the collector modules (`history-data.ts`,
  `src/history/run-detail-data.ts`, `src/report/report-data.ts`, `src/report/report-since-data.ts`)
  whose payloads they print,
  `src/cli/cli-log-commands.ts` (the `logs` command body), and `src/cli/cli-query-commands.ts` (the
  other read-only command bodies; `src/follow.ts` holds the two `-f/--follow` halves those
  views share — `followView` repaints, `followUntilParentGone` streams an append-only log). The `bug` and `plan` command shells sit beside the other command
  bodies in `src/cli/cli-backlog.ts` (the writing shells: file, cancel, release, top, edit) and
  `src/cli/cli-backlog-view.ts` (the read-only `--list`/`--show` shells), over their domain core
  in `src/backlog/`.
- `src/status/`: the `status` collector behind the status table and dashboard
  (`status-data.ts` — a thin composer over the per-domain collectors `status-roles.ts`,
  `status-inbox.ts` and `status-budget.ts`), the snapshot's shape as its own contract file
  (`status-types.ts`, the way `src/report/report-types.ts` sits beside `report-data.ts`, so
  `src/ui/` and the CLI read the shapes without importing the collection code), and its
  per-poll cached readers; rendering lives in `src/ui/status-render.ts`.
- `src/github/`: the GitHub-issues mirror — `gh.ts` (the operator's `gh` CLI as tumwater's one
  GitHub probe; tumwater holds no token), `issue-scan.ts` (the hourly read of the project's open
  issues), `github-issues-state.ts` (the ledger file the scan writes and `tumwater status`, the
  dashboard and `tumwater issues` read), `issue-queue.ts` (picking the next issue for the
  director), `issue-outcome.ts` (recording a director's `ISSUE:` verdict), `issue-close.ts`
  (closing an issue once its fix is on GitHub), `issue-mirrors.ts` (which backlog entries mirror
  which issues) and `github-issues-render.ts` (the `tumwater issues` terminal read).
- `src/gates/`: the scheduler's admission gates — daily budget, disk floor, quiet hours,
  pause, startup/readiness, per-role caps, the maintenance quota, error streaks, and the team
  failure hold (`gate-polls.ts` polls them).
- `src/model-check/`: the per-provider/model-pair liveness check — `model-check.ts` (the
  per-pair state: checked, failing, and the doubling back-off that re-checks a failed pair until
  it answers), `model-check-probe.ts` (the probe — one short prompt with a known one-word answer,
  sent through the same backend path its runs take), and `model-check-gate.ts` (the per-poll wiring
  held beside the gate family: which pairs the team can run on, the probes it launches, the roles
  held while a pair is unchecked or failed, and the `modelChecks` block observers read).
- `src/team/`: team-wide state (`team-state.ts` — the pause markers and their writers), the
  provider/kind hold, the team polls, the failure spread and error-storm alarms, the orchestrator
  info file's published shape as its own contract file (`team-orchestrator-info-types.ts`, the
  same `status-types.ts` pattern above, so the separate-process observers read the shapes without
  importing the reader/writer), and the worktree reclaim pass (`team-reclaim.ts`).
- `src/scheduling/`: scheduling policy — per-role waits between runs (backoff), the quiet-hours
  parser, multi-instance claims, the `--once` round, and the poll's per-runner pass: the shared
  scope precompute (`scope.ts`), the skip decision (`skip.ts`), and the post-gate admission
  tail (`admit.ts`).
- `src/verdict/`: the agent reply contract — the NOTHING_TO_DO and REFUSED sentinels, the
  SUMMARY/WHY/RISK/VERIFIED block, the review VERDICT line, and the refusal and fix-claim
  readers.
- `src/review/`: the adversarial review gate (`review.ts`) and its helpers — pre-review
  verification, verdict parsing, the missing-verdict follow-up, suite reruns, doc-only
  exemptions, and known flakes.
- `src/baseline/`: the pristine-main baseline check and the red-main detection that verifies
  main itself and feeds the merge-side `main_red` pin and the `ci` healer hand-off, with no
  authoring block; it also holds `watchVerifiesMain`, the main-watch mode predicate the review
  pre-check and the redeploy target share.
- `src/redeploy/`: the update path — the staleness policy, the probes that decide a
  safe restart, the commit the redeployer runs (`redeploy-target.ts`, the target selection over
  the baseline's verdict cache), and the production redeployer.
- `src/doctor/`: the `tumwater doctor` pre-flight checks and their shared report contract.
- `src/inbox/`: the inbox — the director's and per-role inboxes, image attachments,
  submit/edit/cancel, and the inbox-backed `prompt` command body.
- `src/operator/`: the layer for your commands, shared by the
  `pause`/`resume`/`wake`/`abort`/`stop`/`retire` CLI commands and the dashboard's POST routes.
- `src/backlog/`: the BUGS/PLANS/QUESTIONS markdown — the stat-cached readers, the text
  reader/writer, its structure, its renderer, and its eligibility marks; the heading stamp-suffix
  rule (`ENTRY_STAMP_META_SOURCE`, `stripEntryStamp`, `finishedTitle`) sits in the pure markdown
  layer (`backlog-md.ts`) with the fence tracker, so the identity keys, writers, alerts and
  dashboards take it without reaching the structure gate; the QUESTIONS.md
  reader/writer core (`backlog-question-answer.ts`) sits here, shared by the CLI's `questions` command
  body and the dashboard's POST route.
- `src/brief/`: the project brief — the managed prompt/status sections, reading the
  brief back out (`brief.ts`), and the shared writer that replaces it under the primary lock
  (`brief-edit.ts`).
- `src/budget/`: the daily cost budget's accounting and the fallback circuit breaker.
- `src/change/`: the `tumwater diff` collector and renderer.
- `src/concurrency/`: the merge lock, the semaphores, and the check-permit gate.
- `src/events/`: the append-only event log — its writers, the tail and windowed readers,
  event formatting, and the day-window derivation.
- `src/failure/`: the failure digest — collection, clustering, time-and-spend, and rendering.
- `src/files/`: filesystem helpers — tolerant JSON reads, the JSON-vs-JSONC syntax scan a
  refused config file is reported from, stat caching, size-based tailing,
  and the serialized file queue.
- `src/init/`: `tumwater init` and its bundled template catalog.
- `src/process/`: process spawning and supervision — the supervisor, process groups, the
  process table, the bounded one-shot binary probe any surface uses to ask whether an installed
  binary can answer (`bounded-probe.ts`), and the macOS LaunchServices guard.
- `src/prompt/`: the prompt dialect, principles, and the merge's pi-run prompt text
  (`prompt.ts`, `prompt-followup.ts`, `gate-prompts.ts`, `gate-notes.ts`) a run's prefill is assembled from.
- `src/roles/`: the role catalog, its role ids, per-role guidance, the per-role views the
  CLI and dashboards read (the role view's payload shape as its own contract file,
  `role-view-types.ts`, the same `status-types.ts` pattern above), and the shared
  role-notes write path (`role-notes-write.ts` —
  the 4 KB cap, validation, and atomic write every operator surface shares; the run
  prompt reads the same cap).
- `src/observer/`: the per-observer-role runtime ledgers — the gitignored state each
  fresh-session observer keeps in `.tumwater/state/` so it is not re-derived every run —
  `ci-parity.ts` (which main tip and lock hash `ci` last verified), `qa-coverage.ts` (which
  flow `qa` last exercised), `feedback-filings.ts` (which issues `feedback` already filed),
  and `selfcheck-digest.ts` (the 24 h failure digest `selfcheck`/`feedback` read as evidence).
  The run pipeline records them at a run's dismissal (run-stage.ts, run-verdict.ts) and the
  operator surfaces read them (doctor, status, the role view and prompt).
- Top-level modules: `src/cli.ts` (the dispatcher), `src/paths.ts` (repo layout constants),
  `src/version.ts`, `src/project-name.ts`, `src/collections.ts`, `src/errno.ts`,
  and `src/notes-cli.ts` (the second `bin` entry, `tumwater-notes` —
  the command carrier for writing a role's note).
- `test/`: unit tests.
