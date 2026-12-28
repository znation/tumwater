import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isDirectory, walkUp } from "./files/files.js";
import { shortSha } from "./text/format.js";
import { commonGitDir } from "./git/git.js";

/** All harness runtime state lives under <repo>/.tumwater (gitignored). */
export const STATE_DIR = ".tumwater";

/** The config file's basename — the name .gitignore's entry and the init output share. */
export const CONFIG_BASENAME = "tumwater.json";

/** The tracked settings template's basename: the shareable baseline an untracked
 * tumwater.json is seeded from (plans/portability.md §4a/7). */
export const EXAMPLE_CONFIG_BASENAME = "tumwater.example.json";

/** The files the project brief (the managed brief text + status sections) may live in,
 * candidates in resolution order: TUMWATER.md first, so an adopted repo's own README.md stays
 * untouched (plans/portability.md §7a/7); README.md is the compatibility path every repo
 * tumwater has created so far. */
export function briefCandidates(root: string): string[] {
  return [path.join(root, "TUMWATER.md"), path.join(root, "README.md")];
}

function tumwaterDir(root: string): string {
  return path.join(root, STATE_DIR);
}

/** The directory holding every runtime state file (.tumwater/state). The single home of
 * that layout segment: every state path helper below joins its leaf through this, and
 * runner-state-load.ts's stat-cached directory reads share it, so the layout moves in one
 * place. */
export function stateDir(root: string): string {
  return path.join(tumwaterDir(root), "state");
}

/** The repo's tumwater.json — the team config (config.ts). */
export function configPath(root: string): string {
  return path.join(root, CONFIG_BASENAME);
}

/** The cross-process lock serializing read-modify-write updates of tumwater.json
 * (writeConfigMutation in config/config-write-core.ts and applyConfigRequest in
 * config/config-request.ts): the CLI's
 * `tumwater config set`, a standalone `tumwater gui` server, and the running team are separate
 * processes that can rewrite one config in the same instant, and without serialization each
 * one's whole-file write silently drops the others' change. A lock directory owned by the
 * shared mkdir-and-pid mutex (withSyncLock, src/concurrency/lock.ts), which creates and removes
 * it; lives under .tumwater/state so it never enters the tracked tree. */
export function configLockPath(root: string): string {
  return path.join(stateDir(root), "config.lock");
}

/** The cross-process lock serializing writes to the primary checkout's tracked backlog files:
 * `tumwater bug`/`plan` (backlog-write.ts's appendEntry) and `tumwater questions answer`
 * (src/backlog/backlog-question-answer.ts's tryAnswerQuestion) each read a whole backlog file and
 * rewrite
 * it, while a merge's working-tree fast-forward (merge-git.ts's ffMainTo) updates those
 * same files in
 * the same checkout by `git merge --ff-only`. Without a shared lock the CLI's stale read can
 * overwrite the merged change, and vice versa. Same mkdir-and-pid mutex as configLockPath, under
 * .tumwater/state so it never enters the tracked tree; its critical sections are one file read
 * plus one atomic rename, short enough to exclude a merge without stalling the build re-check. */
export function primaryWorktreeLockPath(root: string): string {
  return path.join(stateDir(root), "primary-worktree.lock");
}

/** The repo's tracked settings template, beside the config it seeds (plans/portability.md
 * §4a/7): shipped by the project, read by init's seeding and doctor's drift check. */
export function exampleConfigPath(root: string): string {
  return path.join(root, EXAMPLE_CONFIG_BASENAME);
}

/** The director's config-write request file, at its worktree root (plans/portability.md §3/7):
 * the director writes it, the harness consumes and deletes it before any commit path — so it
 * never enters a diff, a review prompt, or the project's history, and custom-role management
 * works whether or not tumwater.json is tracked. */
export function configRequestPath(wt: string): string {
  return path.join(wt, ".tumwater-config-request.json");
}

/** The bugfix role's director-review request file, at its worktree root: the bugfix role
 * writes it when it cannot reproduce an open bug, and the harness (run-verdict.ts) consumes
 * and deletes it before any staging path — queuing one director prompt — so it never enters
 * a diff or the project's history, the same staged-file pattern as the director's config
 * request. */
export function directorRequestPath(wt: string): string {
  return path.join(wt, ".tumwater-director-request.md");
}

/** The directory every harness worktree lives under — role, merger and mirror alike. The
 * single home of the tumwaterDir + worktrees pair: every worktree path helper below joins
 * its leaf through this, so the layout moves in one place. */
export function worktreesDir(root: string): string {
  return path.join(tumwaterDir(root), "worktrees");
}

/** Where a pooled slot's uncommitted leftovers are saved as patches before the slot is reset for
 * another lease (slot-salvage.ts). A patch directly here is kept for the operator until session
 * retention prunes it; one waiting for its role's next run lives under salvagePendingDir. */
export function salvageDir(root: string): string {
  return path.join(tumwaterDir(root), "salvage");
}

/** The patches of `role`'s unfinished work waiting for its next run to restore them
 * (slot-salvage.ts, restoreSalvagedWork). */
export function salvagePendingDir(root: string, role: string): string {
  return path.join(salvageDir(root), "pending", role);
}

/** Where untracked paths `git clean -fd` could not delete are renamed aside instead of ending the
 * run (worktree-clean.ts, GitHub issue #8). The harness never removes them itself — the same
 * permission wall that stopped git clean stops it — so they wait for the operator, named by the
 * warning event the quarantine logs. */
export function quarantineDir(root: string): string {
  return path.join(tumwaterDir(root), "quarantine");
}

/** A role's persistent git worktree under .tumwater/worktrees/. */
export function worktreePath(root: string, role: string): string {
  return path.join(worktreesDir(root), role);
}

/** A role's persistent branch name. */
export function branchName(role: string): string {
  return `tumwater/${role}`;
}

/** A role's state file (.tumwater/state/<role>.json; runner-state.ts, shape in
 * runner-state-types.ts). */
export function statePath(root: string, role: string): string {
  return path.join(stateDir(root), `${role}.json`);
}

/** The dashboard's bind record (.tumwater/state/gui.json; gui-server.ts): the bound host,
 * port, token gate and pid a running `tumwater gui` publishes while it listens, removed on
 * the server's close — the record `tumwater paseo status` turns into a dashboardUrl. */
export function guiAddressPath(root: string): string {
  return path.join(stateDir(root), "gui.json");
}

/** A backend's subscription account state (.tumwater/state/<backend>-account.json;
 * subscription-account.ts): the billing answer and newest subscription window readings,
 * written by the orchestrator only. */
export function accountPath(root: string, backend: string): string {
  return path.join(stateDir(root), `${backend}-account.json`);
}

/** The claude account state (.tumwater/state/claude-account.json; claude-account.ts): the
 * claude backend's subscription account — accountPath for the "claude" backend. */
export function claudeAccountPath(root: string): string {
  return accountPath(root, "claude");
}

/** The codex write guard's trust cache (.tumwater/state/codex-hook-trust.json;
 * codex-hook-trust.ts): the `{key, hash}` codex itself reports through `hooks/list`, keyed by
 * codex version and hook definition so the lookup runs once per build and Codex version, not
 * once per run. Runtime state under .tumwater/state/, never committed. */
export function codexHookTrustPath(root: string): string {
  return path.join(stateDir(root), "codex-hook-trust.json");
}

/** The worktree-use registry (plans/disk-floor.md, part 2/4; git/worktree-use.ts): which
 * worktrees are in use and when each was last used, so pressure reclaim can order candidates
 * least-recently-used first across restarts. Runtime state under .tumwater/state/. */
export function worktreeUsePath(root: string): string {
  return path.join(stateDir(root), "worktree-use.json");
}

/** The cross-process lock serializing read-modify-write updates of worktree-use.json: the
 * orchestrator records a use release while a separate `tumwater reclaim` CLI process seeds or
 * stamps the same registry, and an unguarded whole-file write would drop one side's change.
 * Same mkdir-and-pid mutex as configLockPath. */
export function worktreeUseLockPath(root: string): string {
  return path.join(stateDir(root), "worktree-use.lock");
}

/** The orchestrator's own info file (its pid, for liveness checks —
 * team/team-orchestrator-info.ts). */
export function orchestratorStatePath(root: string): string {
  return path.join(stateDir(root), "orchestrator.json");
}

/** The cap-1 maintenance share state kept across an orchestrator restart
 * (concurrency/semaphore-state.ts): the work-run count and a parked maintenance wait's stamp. */
export function semaphoreSharePath(root: string): string {
  return path.join(stateDir(root), "semaphore-share.json");
}

/** The repository-wide team lease (`tumwater-team.json`), in the repository's SHARED git dir so
 * every checkout of it reads the same one (team/team-liveness.ts; plans/paseo-acp.md D9 — any
 * checkout may run the team, one team per repository). Undefined when the git dir cannot be
 * read from files, which degrades the lease to "none" (no team, no lease to hold). */
export function teamLeasePath(root: string): string | undefined {
  const dir = commonGitDir(root);
  return dir === undefined ? undefined : path.join(dir, "tumwater-team.json");
}

/** The orchestrator's self-declared-check attempt record (src/prompt/check-declaration-request.ts):
 * `{ at, head }`, written when a declaration prompt is queued the director, so the retry gate can
 * tell a fresh attempt from a stale one. Runtime state under .tumwater/, never committed. */
export function checkDeclarationStatePath(root: string): string {
  return path.join(tumwaterDir(root), "check-declaration.json");
}

/** One backend's session-prune resume record (src/agent/session-ledger.ts): the ids an
 * interrupted prune pass already handled, one per line, so the next pass skips them. Cleared by
 * the retention pass once its ledger-line trim has run. Runtime state under .tumwater/state/. */
export function sessionPruneResumePath(root: string, backend: "codex" | "opencode"): string {
  return path.join(stateDir(root), `session-prune-${backend}.txt`);
}

/** The blocking-housekeeping progress marker (src/orchestrator/retention.ts, the session
 * retention prune): one orchestrator's long synchronous pass, written while it runs and removed
 * when it ends, so the separate (responsive) GUI process can say what the blocked poll
 * loop is doing (PLANS.md "Visible session cleanup, part 1/3"). Runtime state under
 * .tumwater/state/, never committed; absent whenever no such pass is running. */
export function maintenancePath(root: string): string {
  return path.join(stateDir(root), "maintenance.json");
}

/** The orchestrator's poll heartbeat (src/orchestrator/orchestrator-poll.ts stamps it at the top
 * of every poll: `{ pid, lastPollAt }`). A small file of its own, rewritten every poll, so the
 * observers can tell a poll loop that has stalled without a marker (status-data.ts
 * pollStallForPoll). Runtime state under .tumwater/state/, never committed; absent until a
 * build that writes it has polled. */
export function heartbeatPath(root: string): string {
  return path.join(stateDir(root), "heartbeat.json");
}

/** The GitHub issues ledger (src/github/github-issues-state.ts): what the hourly scan last read
 * from the project's open issues — whether `gh` worked, which issues are open and trusted, and
 * which of them no backlog entry mirrors (plans/github-issues.md). Runtime state under
 * .tumwater/state/, never committed; absent until the first scan has run. */
export function githubIssuesPath(root: string): string {
  return path.join(stateDir(root), "github-issues.json");
}

/** The lock around every read-modify-write of the issues ledger. The ledger has five writers on
 * three different tasks — the hourly scan, the close pass and the queue (the orchestrator's poll),
 * and a director's verdict plus the retry-hold release (the runner's task) — and each writes only
 * some of its fields, so the lock is what keeps one writer's stale snapshot from overwriting
 * another's record. */
export function githubIssuesLockPath(root: string): string {
  return path.join(stateDir(root), "github-issues.lock");
}

/** The model check's persisted verdicts (src/model-check/model-check.ts): one entry per
 * provider/model pair the team has checked, plus the time the file was written, so an
 * orchestrator restart — including a self-redeploy — keeps each pair's verdict and its earned
 * back-off instead of holding every role for a fresh probe (plans/model-check.md).
 * Runtime state under .tumwater/state/, never committed; absent until a build that persists
 * verdicts has polled. */
export function modelChecksPath(root: string): string {
  return path.join(stateDir(root), "model-checks.json");
}

/** The images column `tumwater doctor` last read from `pi --list-models`, keyed provider/model.
 * Runtime state under .tumwater/state/, never committed. */
export function piListedModelsPath(root: string): string {
  return path.join(stateDir(root), "pi-listed-models.json");
}

/** The `qa` flow-coverage ledger (observer/qa-coverage.ts): which flow each observer run exercised
 * and how it went. Runtime state under .tumwater/state/, never committed — a passing check
 * must leave the repo untouched, or every cheap pass would move main and wake the team. */
export function qaCoveragePath(root: string): string {
  return path.join(stateDir(root), "qa-coverage.json");
}

/** The `ci` observer's CI-parity ledger (observer/ci-parity.ts): which main tip and lock hash each
 * run covered and how it went. Runtime state under .tumwater/state/, never committed — a
 * passing check must leave the repo untouched, or every cheap pass would move main and wake
 * the team.*/
export function ciParityPath(root: string): string {
  return path.join(stateDir(root), "ci-parity.json");
}

/** The `ci` observer's remote-CI ledger (observer/remote-ci.ts): the verdict the role last
 * read from GitHub Actions on the newest pushed commit of the base branch. Runtime state under
 * .tumwater/state/, never committed — the role's own `gh` run is its only write, and a record
 * must leave the repo untouched (the same policy as the ci-parity ledger above). */
export function remoteCiPath(root: string): string {
  return path.join(stateDir(root), "remote-ci.json");
}

/** The `feedback` observer's per-install filing ledger (observer/feedback-filings.ts): which GitHub
 * issues this install already filed on znation/tumwater, so the next fresh session's prompt can
 * render a "previously filed" block without re-deriving its dedupe from the network alone.
 * Runtime state under .tumwater/state/, never committed — a filing must leave the repo untouched
 * (the role's only write is `gh`), and the worktree resets to main each run. */
export function feedbackFilingsPath(root: string): string {
  return path.join(stateDir(root), "feedback-filings.json");
}

/** The ledger of stage self-check findings that reverted a run's whole change
 * (run/self-check-reverts.ts): one record per finding, so a later revert on the same finding is
 * recognized as a recurrence and filed to BUGS.md, while a one-off revert files nothing. Runtime
 * state under .tumwater/state/, never committed. */
export function selfCheckRevertsPath(root: string): string {
  return path.join(stateDir(root), "self-check-reverts.json");
}

/** A role's notes (.tumwater/state/notes/<role>.md): the bounded note the role's own earlier
 * runs wrote, carried into the next fresh session. Runtime state under .tumwater/state/, never
 * committed — the worktree resets to main each run, so a committed note would move main. The
 * director has none: its work is the operator's prompt, not a recurring search. */
export function roleNotesPath(root: string, role: string): string {
  return path.join(stateDir(root), "notes", `${role}.md`);
}

/** A role's lessons (.tumwater/state/notes/lessons/<role>.md): the durable lessons the role's
 * runs keep verbatim, the typed twin of the note (plans/typed-role-notes.md). It sits in the
 * `lessons/` subdirectory of the notes dir, so the notes-dir listing (status-role-notes.ts) never
 * mistakes it for a role file, and it sits under the notes directory the write guard already
 * protects (src/agent/write-guard.ts). Runtime state, never committed, like the note. */
export function roleLessonsPath(root: string, role: string): string {
  return path.join(stateDir(root), "notes", "lessons", `${role}.md`);
}

/** The tracked shared-lessons store (LESSONS.md at the repo root, beside PRINCIPLES.md):
 * the team-wide twin of a role's lessons store — same format and caps — that rides into
 * every run and director prompt as the <team-lessons> block (plans/shared-lessons.md "Shared
 * design"). Tracked, so the shared lessons have history, review, and a revert path; only
 * the steward and director roles may edit it (src/review/protected-edits.ts). `tumwater
 * init` does not create it: a missing file renders no block. */
export function teamLessonsPath(root: string): string {
  return path.join(root, "LESSONS.md");
}

/** The in-flight merge marker (merge queue 4/5): the orchestrator's drain task
 * writes it (merge-slot.ts, merge queue 4/5) and removes it after every outcome — the observers
 * (`status`, GUI) are separate processes that cannot see the drain's in-memory promise,
 * but they can read this file (plans/merge-queue.md). */
export function mergeStatePath(root: string): string {
  return path.join(stateDir(root), "merging.json");
}

/** Merged commits awaiting their review after merging (src/review/post-merge-review.ts):
 * `{ pending: PostReview[] }`. Runtime state, never committed. */
export function postReviewPath(root: string): string {
  return path.join(stateDir(root), "post-review.json");
}

/** The cross-process lock serializing read-modify-write updates of post-review.json: the
 * orchestrator's merge drain (add and settle) and the separate `tumwater reviews --accept`
 * process (CLI, GUI) each read the queue then rewrite it, and an unguarded last-writer
 * overwrite drops one side's update — an accepted or settled entry re-enters the queue for a
 * second review, or a just-merged commit's review is lost. Same mkdir-and-pid mutex as
 * quarantineLockPath. */
export function postReviewLockPath(root: string): string {
  return path.join(stateDir(root), "post-review.lock");
}

/** The merge marker's old file, deleted by the startup migration (the marker is display-only,
 * so a previous generation's is stale and is not read). */
export function legacyLandingStatePath(root: string): string {
  return path.join(stateDir(root), "landing.json"); // vocabulary-ok: legacy path read from old layouts
}

/** The last completed auto-restart's timestamp (epoch ms) — unlike orchestrator.json it must
 * survive the process exit that IS the restart, so it lives in its own file and is never removed
 * on exit (redeploy.ts; BUGS.md 2026-09-11). */
export function autoRestartStampPath(root: string): string {
  return path.join(stateDir(root), "auto-restart.json");
}

/** The green main-baseline verdicts the team keeps across restarts (baseline/main-baseline.ts's
 * persistBaselineVerdicts): SHAs whose suite passed, so a new generation does not re-verify
 * them. */
export function baselineVerdictsPath(root: string): string {
  return path.join(stateDir(root), "baseline-verdicts.json");
}

/** The quarantined flaky tests (review/known-flakes.ts): tests that failed and then passed on the
 * same tree, newest 100, each with the BUGS.md entry filed for it. */
export function quarantinePath(root: string): string {
  return path.join(stateDir(root), "quarantine.json");
}

/** The cross-process lock serializing read-modify-write updates of quarantine.json (INV-BI6):
 * the orchestrator's main-watch settlement and review-gate flake recording and the separate
 * `tumwater quarantine --release` process (CLI, GUI) each read the list then rewrite it,
 * and an unguarded last-writer overwrite drops one side's update — a released test re-enters
 * the list, or a newly quarantined flake is lost and its later failures are no longer
 * excused. Same mkdir-and-pid mutex as slotsLockPath. */
export function quarantineLockPath(root: string): string {
  return path.join(stateDir(root), "quarantine.lock");
}

/** Marker file `tumwater reset-counters` drops for a running team to consume (it must also
 * zero the runners' in-memory counters, or their next save resurrects the old values). */
export function resetRequestPath(root: string): string {
  return path.join(tumwaterDir(root), "reset-counters.json");
}

/** Marker file `tumwater wake [--role <id>]` drops for a running team to consume: like the
 * reset-counters marker it must name its targets because it can affect many roles, and like it
 * it must reach the runners' IN-MEMORY schedule — the poll loop reads eligibility from the
 * in-memory state, so clearing only the on-disk file would not wake anything. */
export function wakeRequestPath(root: string): string {
  return path.join(tumwaterDir(root), "wake.json");
}

/** Directory of scheduled wakes (`tumwater wake --in`): each file in it is one wake
 * (`{ at, roles, notBeforeMs }`). A file per request is what keeps a later wake request from
 * overwriting a pending one, as the single `wake.json` marker did. */
export function scheduledWakeDir(root: string): string {
  return path.join(tumwaterDir(root), "wakes");
}

/** Marker file the dashboard's restart button (the build-stale alert's refresh icon) drops for
 * a running team to consume: force the pending self-redeploy past its cooldown now. Presence
 * is the request; the content is just `{ at }` — like the abort markers, one untyped flag. */
export function restartRequestPath(root: string): string {
  return path.join(tumwaterDir(root), "restart.json");
}

/** Marker file `tumwater reclaim` drops for a running team to consume: presence means "run
 * one manual reclaim pass over every candidate." Like the restart marker, presence is the
 * request and the content is just `{ at }` — one untyped flag. A team that is not running
 * cannot consume it, so `cmdReclaim` runs the pass in-process instead. */
export function reclaimRequestPath(root: string): string {
  return path.join(tumwaterDir(root), "reclaim.json");
}

/** One-shot marker for a model-check re-check request (part 1/2 of the re-check plan): the
 * dashboard's `Re-check now` button drops it, and the running team's orchestrator consumes it
 * within one poll — a consumed marker clears every failed pair's back-off so the next poll
 * probes it now. Presence is the request; the body is just `{ at }`, like the restart marker.
 * It lives beside the `.tumwater/model-check/` probe work directory (modelCheckWorkDir), not
 * inside it — the work dir is a scratch dir the probe prunes, the marker is operator intent. */
export function modelCheckRequestPath(root: string): string {
  return path.join(tumwaterDir(root), "model-check-request.json");
}

/** Per-role marker file `tumwater abort --role <id>` drops for a running team to consume:
 * kill that role's in-flight run. One file per role (presence = pending request; content is
 * just `{ at }`) keeps consumption race-free and needs no parsing — unlike the single shared
 * reset-counters marker, which must name its targets because it affects many roles. */
export function abortRequestPath(root: string, role: string): string {
  return path.join(tumwaterDir(root), `abort-${role}.json`);
}

/** Persistent operator-intent marker for `tumwater pause`: its presence means "the team is
 * paused" until `resume` removes it — unlike the abort/reset markers above, which are one-shot
 * requests consumed on pickup. Content is `{ at }` (the pause timestamp), read for display
 * only, never required. */
export function pausedPath(root: string): string {
  return path.join(tumwaterDir(root), "paused.json");
}

/** Operator-intent marker for `tumwater stop --in <duration>`: `{ at, until }` in epoch ms. The
 * running team's watch consumes it when `until` passes; a fresh `tumwater start` clears a
 * stale one. */
export function scheduledStopPath(root: string): string {
  return path.join(tumwaterDir(root), "stop-at.json");
}

/** Persistent operator-intent marker for `tumwater pause --role <id>` / `resume --role <id>`:
 * the set of individually paused roles, `{ roles: string[], at: number }` — the same
 * presence-means-paused persistence as the team marker above, so pausing a role before
 * startup starts it paused. Under state/ beside the orchestrator info file: unlike the
 * team marker it is structured state several writers rewrite (the orchestrator never does,
 * but the shape is atomic-json state, not a presence flag). */
export function pausedRolesPath(root: string): string {
  return path.join(stateDir(root), "paused-roles.json");
}

/** The cross-process lock serializing read-modify-write updates of the paused-roles marker
 * (pauseRole/resumeRole in team/team-state.ts): the CLI and the GUI server are separate processes
 * that can toggle different roles in the same instant, and without serialization the last
 * writer's whole-set overwrite silently drops the other's pause. A lock directory owned by the
 * shared mkdir-and-pid mutex (withSyncLock, src/concurrency/lock.ts), which creates and removes it;
 * lives beside the marker path it guards, same single-definition rule. */
export function pausedRolesLockPath(root: string): string {
  return path.join(stateDir(root), "paused-roles.lock");
}

/** A session's reattach state (plans/paseo-acp.md part 9): one JSON file per ACP session under
 * .tumwater/state/acp, so a process Paseo recycles after idle cleanup finds its event cursor,
 * feed level and pending prompts again. `sessionId` is the agent's own generated id
 * (`tw-` + hex); the caller validates it before building the path — it comes from the wire on
 * `session/resume`, and a traversal in it must never escape this directory. */
export function acpSessionStatePath(root: string, sessionId: string): string {
  return path.join(stateDir(root), "acp", `${sessionId}.json`);
}

/** The event log's basename — the filename paths.ts builds the log's path from and the
 * report headers name as their source, so a renamed log cannot leave either half behind. */
export const EVENTS_LOG_BASENAME = "events.jsonl";

/** The append-only harness event log (events.ts); the CLI, GUI, and status payload read it. */
export function eventsLogPath(root: string): string {
  return path.join(tumwaterDir(root), "log", EVENTS_LOG_BASENAME);
}

/** An archived generation of the event log (src/files/files.ts rotateIfLarge renames the grown
 * log to events.jsonl.1 and shifts older generations down, up to EVENTS_KEEP of them); the
 * windowed readers continue into them when the live log ends inside the window (event-window.ts).
 * `generation` defaults to 1, the newest archive. The path lives beside eventsLogPath so the
 * pair cannot drift apart. */
export function eventsArchivePath(root: string, generation = 1): string {
  return eventsLogPath(root) + "." + generation;
}

/** The detached start's output log (`tumwater start --detach` appends the background team's
 * stdout+stderr here, a dated header line per launch; src/cli/cli-start-detach.ts's
 * startTeamDetached).
 * Lives beside eventsLogPath so the two log readers share one directory. */
export function startLogPath(root: string): string {
  return path.join(tumwaterDir(root), "log", "start.log");
}

/** A role's raw pi transcript log (.tumwater/log/<role>.pi.jsonl); tailed by the GUI. */
export function piLogPath(root: string, role: string): string {
  return path.join(tumwaterDir(root), "log", `${role}.pi.jsonl`);
}

/** A role's backend-native stdout log (.tumwater/log/<role>.<backend>.native.jsonl), written
 * beside the canonical raw log and kept for debugging only: no reader folds it, and the backend
 * is in the name because one role's runs may switch backends and the two dialects must not
 * mix. Written and rotated like the raw log (src/agent/agent-run.ts). */
export function nativeLogPath(root: string, role: string, backend: string): string {
  return path.join(tumwaterDir(root), "log", `${role}.${backend}.native.jsonl`);
}

/** Root of the full-output files the bundled pi extension writes for oversized tool
 * results (.tumwater/log/tool-output/<toolCallId>.log). Pruned by the same sessionRetentionDays
 * window as sessions (orchestrator/retention.ts's startup and in-poll passes): a pointer to a
 * tool result is only useful while its run is recent, and the files otherwise accumulate
 * without bound. */
export function toolOutputDir(root: string): string {
  return path.join(tumwaterDir(root), "log", "tool-output");
}

/** Root of all pi session dirs under .tumwater/sessions/. */
export function sessionsRootDir(root: string): string {
  return path.join(tumwaterDir(root), "sessions");
}

/** A role's own pi session dir; hasResumableSession looks here for an interrupted run to
 * resume. */
export function sessionDir(root: string, role: string): string {
  return path.join(sessionsRootDir(root), role);
}

/** Whether `dir` is the resolved OS temp root (`os.tmpdir()`, symlink resolved). A real team
 * root is a git checkout; the temp root never is, yet every parent walk for a `.tumwater`
 * directory climbs through it. On a shared host where the temp root itself holds a stale
 * `.tumwater` (leaked by an earlier run), such a walk otherwise claims the temp root as a team
 * root and the code then recreates `.tumwater/{state,bin,log}` there — the self-renewing poison
 * that reds the root-walk tests (BUGS.md 2026-11-16). The walk's guard: the temp root is never
 * a team root. `os.tmpdir()` re-reads `TMPDIR` on each call, so a suite that redirects the
 * temp root is guarded against that redirect too. */
export function isOsTempRoot(dir: string): boolean {
  let tempRoot: string;
  try {
    tempRoot = fs.realpathSync(os.tmpdir());
  } catch {
    return false; // no resolvable temp root: nothing to guard against.
  }
  let resolved: string;
  try {
    resolved = fs.realpathSync(dir); // resolve both sides: macOS /var -> /private/var otherwise differ
  } catch {
    return false; // dir missing: not a root, nothing to guard against.
  }
  return resolved === tempRoot;
}

/** `sessionDir`'s real team root — the nearest ancestor holding a `.tumwater` directory — or
 * undefined when none does. agent-spawn installs the notes shim from THIS (never from teamRootOf,
 * whose no-ancestor fallback can be a shared directory): writing `.tumwater` at the fallback
 * would mint a phantom harness root every other suite on the host then found — BUGS.md
 * 2026-10-18's `$TMPDIR/.tumwater/bin/tumwater-notes`. */
export function nearestTumwaterRoot(sessionDir: string): string | undefined {
  // files.ts's walkUp, bounded to 64 directories including sessionDir — the same climb the
  // extension-side harness-root walk (pi-extension/full-output.ts's findTumwaterRoot) shares.
  // The OS temp root is never a team root (isOsTempRoot): a stale `.tumwater` at the shared
  // temp root is poison, not a root — the notes shim must not install it either.
  return walkUp(sessionDir, 63, (dir) =>
    (isDirectory(path.join(dir, STATE_DIR)) && !isOsTempRoot(dir) ? dir : null)) ?? undefined;
}

/** The team root of the workspace `dir` sits in — `dir` lies under `worktreesDir(root)` for the
 * nearest `.tumwater` root — or undefined for a team root itself, a directory elsewhere under
 * it, or a directory with no root above. A read-only lookup for messages — and, where the answer
 * is already guaranteed to name a real root, for placement decisions (worktree-clean.ts puts a
 * worktree's quarantine under the root it answers): it never mints one, returning a root only
 * when `dir` already sits under an existing root's worktreesDir (same caution as teamRootOf).
 * A role worktree's harness `.tumwater` does not shadow the root: the slot shape
 * `<X>/.tumwater/worktrees/<slot>` answers X even when the slot holds a `.tumwater` of its own
 * (BUGS.md 2026-12-17 — run activity leaves one behind in real worktrees). */
export function owningTeamRoot(dir: string): string | undefined {
  const root = nearestTumwaterRoot(dir);
  if (root === undefined) return undefined;
  const rel = path.relative(worktreesDir(root), dir);
  if (rel !== "" && !path.isAbsolute(rel) && !rel.startsWith("..")) return root;
  // The walk stopped at `dir` itself — `dir` holds a `.tumwater` directory. When `dir` is a
  // worktree slot, `<X>/.tumwater/worktrees/<slot>`, that directory is the harness's own (pi's
  // truncated tool output, check-permit state), not a team root: X's worktreesDir holds `dir`,
  // so X owns it — the answer the walk gives a slot without one of its own. The OS temp root
  // stays poison here as everywhere else (isOsTempRoot).
  if (root === dir && path.basename(path.dirname(dir)) === "worktrees"
    && path.basename(path.dirname(path.dirname(dir))) === STATE_DIR) {
    const owner = path.dirname(path.dirname(path.dirname(dir)));
    return isOsTempRoot(owner) ? undefined : owner;
  }
  return undefined;
}

/** The team root that owns `sessionDir`: the `.tumwater` directory that contains it. A run's
 * session dir is always `<root>/.tumwater/sessions/…`, so the first ancestor holding a
 * `.tumwater` directory is the root; opencodeDbPath reads back to that same `.tumwater` for
 * the run's shared database. The no-ancestor fallback — a directory two levels up — is
 * unreachable in a harness run and used only by OpenCode's harness-only read-back lookups
 * (opencodeDbPath, loadConfigSafe), which always see a real root. Never use this to decide
 * where to WRITE a `.tumwater`: the fallback can be a shared directory, and creating `.tumwater`
 * there mints a phantom root (BUGS.md 2026-10-18); agent-spawn's shim install uses
 * nearestTumwaterRoot instead. Moved here from the opencode adapter (plans/notes-command.md) so
 * agent-spawn's shim install — which every backend's run needs — shares the one lookup instead of
 * the opencode adapter keeping it private. */
export function teamRootOf(sessionDir: string): string {
  return nearestTumwaterRoot(sessionDir) ?? path.dirname(path.dirname(sessionDir));
}

/** The directory the notes shim lands in, under a team root: `<root>/.tumwater/bin`.
 * agent-spawn installs the `tumwater-notes` command there (src/agent/notes-shim.ts) and
 * run-marker's backendBaseEnv prepends it to every run's PATH, so a run on any backend finds
 * the command (plans/notes-command.md "Reaching it from a run"). */
export function notesShimDir(root: string): string {
  return path.join(tumwaterDir(root), "bin");
}

/** The shared OpenCode session database for a team root (plans/opencode-backend.md §4): one
 * file per root, under the same `.tumwater` the run's session dir lives in, so the 6.5 MB
 * models catalog is downloaded once and six concurrent runs on one file work. The opencode
 * adapter derives `root` from a run's session dir (the `.tumwater` that contains it) and
 * points `OPENCODE_DB` here. */
export function opencodeDbPath(root: string): string {
  return path.join(tumwaterDir(root), "opencode", "opencode.db");
}

/** tumwater's cached models.dev catalog for OpenCode (plans/opencode-backend.md §7; part
 * 6a/7 opencode-catalog.ts): the providers the config routes through OpenCode, priced from
 * models.dev's `api.json` at most once a day. Runtime state under .tumwater/state/, never
 * committed. */
export function opencodeModelsPath(root: string): string {
  return path.join(stateDir(root), "opencode-models.json");
}

/** Session dir for a role's review-gate runs. Kept OUTSIDE the role's own session dir on
 * purpose: hasResumableSession (the resume-after-shutdown guard) must only ever see the
 * AUTHOR's sessions — a leftover reviewer session would make an interrupted run "resume"
 * into a review context it never had. Old files are cleaned by the same age-based prune.
 */
export function reviewSessionDir(root: string, role: string): string {
  return path.join(sessionsRootDir(root), "_review", role);
}

/** The per-run child of a role's review session dir: one directory per review of one change,
 * keyed by the review run's number and pinned sha, so a follow-up turn — or a later attempt that
 * resumes this review — continues exactly that run's session rather than whichever review
 * wrote last into the shared parent. */
export function reviewRunSessionDir(root: string, role: string, runKey: string): string {
  return path.join(reviewSessionDir(root, role), runKey);
}

/** The model check's own run name (src/model-check/model-check-probe.ts): the stem of its raw
 * and native logs (`.tumwater/log/_model-check.pi.jsonl`) and of its session dirs. A leading
 * underscore, like the review sessions' `_review`, so it can never be a role id. */
export const MODEL_CHECK_RUN_NAME = "_model-check";

/** The working directory a model-check probe runs in: an empty scratch dir under the team's
 * `.tumwater`, so a probe never runs in the primary checkout or a role's slot. */
export function modelCheckWorkDir(root: string): string {
  return path.join(tumwaterDir(root), "model-check");
}

/** A fresh session dir for one model-check probe, under the sessions root so the session
 * retention prunes whatever a probe leaves behind. */
export function modelCheckSessionDir(root: string, key: string): string {
  return path.join(sessionsRootDir(root), MODEL_CHECK_RUN_NAME, key);
}

/** Queued human prompts awaiting pickup by a role (inbox.ts). */
export function inboxDir(root: string): string {
  return path.join(tumwaterDir(root), "inbox");
}

/** The queue directory one role's prompts wait in (inbox.ts): every role — the director
 * included — gets a per-role subdirectory, so `tumwater prompt --role <id>` writes where only
 * that role reads. The director's historical root-level queue is migrated into
 * `inbox/director/` at startup and every poll (src/inbox/inbox.ts's migrateRootInboxPrompts). */
export function roleInboxDir(root: string, role: string): string {
  return path.join(inboxDir(root), role);
}

/** The durable merge queue (src/merge/merge-queue.ts): a changed run's pinned commit waits here
 * as one JSON file for the orchestrator's merge pipeline (plans/merge-queue.md 3/5, land-queue
 * speed 2c). Like the inbox it is a directory of timestamped files —
 * a crash between enqueue and drop loses nothing, and `tumwater status` can read it without the
 * scheduler. */
export function mergeQueueDir(root: string): string {
  return path.join(tumwaterDir(root), "merge-queue");
}

/** The merge queue's old directory, still read by observers until the startup migration
 * (src/orchestrator/startup-migration-steps.ts) moves its files into `mergeQueueDir`. */
export function legacyLandQueueDir(root: string): string {
  return path.join(tumwaterDir(root), "land-queue"); // vocabulary-ok: legacy path read from old layouts
}

/** How long a merge-lock taker outside the merge queue waits for the lock: a merge holds it for
 * its in-lock rebase and fast-forward, which can run long on a large rebase. A dead holder is still
 * broken early by `tryBreakStale`. */
export const MERGE_LOCK_WAIT_MS = 15 * 60_000;

/** The lock dir serializing merges to main (merge-to-main.ts; doctor checks it). */
export function mergeLockDir(root: string): string {
  return path.join(tumwaterDir(root), "merge.lock");
}

/** Detached worktree pinned at main's head for the self-redeploy path (redeploy.ts): the green
 * check and the compile both read exactly the tree main names, never the primary checkout. Named
 * with a leading underscore like the reviewer session dir so it can never collide with a role. */
export function mirrorWorktreePath(root: string): string {
  return path.join(worktreesDir(root), "_main");
}

/** Detached worktree pinned at main's head for the review gate's attribution check
 * (main-red.ts's mainTipVerdict): asked whether main itself is green when a change's check
 * failed twice. Its own checkout, not the redeploy mirror above: the redeployer compiles in
 * the mirror at the head it verified, and a gate re-pointing that checkout at a newer main
 * mid-compile would stamp the wrong tree. */
export function gateMainWorktreePath(root: string): string {
  return path.join(worktreesDir(root), "_gate-main");
}

/** Detached worktree pinned at main's head for the main watch's FULL check (main-watch-full.ts):
 * the full suite run, which can take minutes, gets its own mirror instead of the gate's
 * `_gate-main` above, so a per-head diff-rules pass or a gate's main-tip verdict never waits
 * behind it in that mirror (Hourly full check, part 2c/4). Named with a leading underscore
 * like the mirrors above, so it can never collide with a role. */
export function fullMainWorktreePath(root: string): string {
  return path.join(worktreesDir(root), "_main-full");
}

/** Detached worktree pinned at the RUNNING build's own SHA for the redeployer's urgency
 * carve-out (redeploy.ts's buildRed): the baseline check that decides whether the build the
 * team is executing is red runs here — its own checkout, not the redeploy mirror above, so a
 * witness check at an old SHA can never repoint the mirror a green check or compile is using.
 * The leading underscore follows the _main convention, so it can never collide with a role. */
export function witnessWorktreePath(root: string): string {
  return path.join(worktreesDir(root), "_build");
}

/** One slot of the worktree pool (plans/worktree-pool.md): a fixed `.tumwater/worktrees/_slot-<n>`
 * checkout that runs and verifies lease and switch commits in place, instead of one `_land-<role>`
 * per role. The leading underscore keeps it from colliding with a role worktree. */
export function slotWorktreePath(root: string, n: number): string {
  return path.join(worktreesDir(root), `_slot-${n}`);
}

/** A slot dir is canonical when it is exactly a `_slot-<n>` checkout under the worktrees dir.
 * A migrated legacy `<role>` dir is not, which marks it for retirement once its resume finishes
 * (retireLegacyRoleWorktrees in worktree-pool-startup.ts and releaseSlot in worktree-pool.ts). */
export function isCanonicalSlotDir(dir: string): boolean {
  return /^_slot-\d+$/.test(path.basename(dir));
}

/** The worktree pool's dedicated checkout for the merge drain's merge-side work
 * (plans/worktree-pool.md, "Layout"): a single change, a stack and its bisect, the conflict
 * resolver and the post-resolve re-review. Kept out of the pool so a permit-waiting lease can
 * never deadlock behind the merge lock, and the leading underscore keeps it from colliding with
 * a role worktree. */
export function mergeWorktreePath(root: string): string {
  return path.join(worktreesDir(root), "_merge");
}

/** The worktree pool's persisted layout (git/slots-state.ts): which slots exist, who leases each
 * one, and which role each is pinned for. Runtime state under .tumwater/state/, never committed —
 * the orchestrator, `tumwater diff`, `retire` and the dashboards all read it. */
export function slotsStatePath(root: string): string {
  return path.join(stateDir(root), "slots.json");
}

/** The cross-process lock serializing read-modify-write updates of slots.json: the orchestrator
 * leases slots while `retire` (a separate CLI process) clears a pin, and an unguarded last-writer
 * overwrite would drop one side's change. Same mkdir-and-pid mutex as pausedRolesLockPath. */
export function slotsLockPath(root: string): string {
  return path.join(stateDir(root), "slots.lock");
}

/** The ref pinning a role's committed-but-not yet merged sha (plans/merge-queue.md invariant 4):
 * written right after the run's commit, before its branch resets to main, so the reset cannot
 * orphan the work. Deleted on every terminal merge outcome; kept until re-merged otherwise. */
export function mergeRefName(role: string): string {
  return `refs/tumwater/merge/${role}`;
}

/** The pre-rename pin name (`refs/tumwater/landing/<role>`): the startup step moves these to
 * mergeRefName, and retire still reads and deletes it for a team stopped before its first
 * start on this build. */
export function legacyLandingRefName(role: string): string {
  return `refs/tumwater/landing/${role}`; // vocabulary-ok: legacy name read from old refs or commits
}

/** The ref naming a role's rejected change while a revision is due (plans/revise-rejected.md):
 * written at the gate's rejection, read by the author's next run to re-apply the rejected diff,
 * and deleted once the revision merges, is dropped, conflicts, or exhausts its rounds. Keeping
 * the head reachable here stops git gc from collecting the one commit the revision re-applies. */
export function rejectedRefName(role: string): string {
  return `refs/tumwater/rejected/${role}`;
}

/** A backup ref for unmerged work set aside because its backlog entry was withdrawn
 * (runner-leftover.ts setAsideWithdrawnWork): one per set-aside commit, so the work stays
 * reachable for the operator, who deletes the ref once it is not needed, and no role queues
 * it again. */
export function withdrawnRefName(role: string, sha: string): string {
  return `refs/tumwater/withdrawn/${role}/${shortSha(sha)}`;
}

/** The ref prefix every reviewer-fix pin lives under: the review run commits the repair in its
 * slot and leaves it here (reviewFixRef names one), and the merge drain lists the prefix as pins
 * beside the merge refs (plans/review-as-run.md part 3). */
export const REVIEW_FIX_REF_PREFIX = "refs/tumwater/review-fix/";

/** The ref holding a post-merge reviewer's repair while it lands (Forward never back 1a/6):
 * set to the reviewed commit C at review start, advanced to the ONE `tumwater(reviewer): Fix …`
 * commit the reviewer's worktree edit makes, and merged through the ordinary merge drain's pin
 * path before the entry settles `fixed`. Living under refs/tumwater/ means the startup pin
 * housekeeping (dropDanglingTumwaterPins) sees it; it is deleted once the merge settles. */
export function reviewFixRef(sha: string): string {
  return `${REVIEW_FIX_REF_PREFIX}${shortSha(sha)}`;
}

/** Where redeploy stages compiled builds before swapping one into dist/ — under .tumwater/ so a
 * build in progress never dirties the primary checkout (dist/ is gitignored, a sibling would
 * not be). */
export function stagingRootDir(root: string): string {
  return path.join(tumwaterDir(root), "build");
}

/** One head's staged build (see stagingRootDir). */
export function stagingDir(root: string, sha: string): string {
  return path.join(stagingRootDir(root), sha);
}

/** The bootstrap gate's completion latch (plans/work-ratio.md, part 2/2): once
 * `bootstrap.untilPlansDone` plans have reached PLANS.md's `## Done`, the gate writes this
 * file so a later steward compression of that section cannot re-enter bootstrap. Its presence
 * ends bootstrap for good, whatever the Done count becomes. */
export function bootstrapLatchPath(root: string): string {
  return path.join(tumwaterDir(root), "bootstrap-complete.json");
}
