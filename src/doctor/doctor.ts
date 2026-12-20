import { loadConfigSafe, defaultConfig } from "../config/config.js";
import { envPath } from "../files/files.js";
import { orchestratorAlive, readOrchestratorInfo } from "../team/team-orchestrator-info.js";
import { type ProcessProbe, systemProcessProbe } from "../process/process-table.js";
import { checkOrphans } from "./doctor-orphans.js";
import { checkBudget, checkCutOffStreaks, checkErrorStreaks, checkMainRed, checkMaintenanceQuota, checkPause, checkProviderHolds, checkQuietHours, checkSelfCheckRevertStreaks } from "./doctor-holds.js";
import { checkRootInstall } from "./doctor-install.js";
import { checkNotify } from "./doctor-notify.js";
import { checkRoleNotes } from "./doctor-role-notes.js";
import { checkSalvagePatches } from "./doctor-salvage.js";
import { checkLaunchServicesPorts } from "./doctor-launch-services.js";
import { plural } from "../text/phrases.js";
import { buildLabel } from "../build/build-info.js";
import { failOutcome, type CheckOutcome } from "./doctor-outcome.js";
import { ghRunner } from "../github/gh.js";
import { errorMessage } from "../text/text.js";
import type { DoctorCheckName } from "./doctor-check-names.js";
import {
  checkBackendBinary,
  checkBrief,
  checkBootstrap,
  checkClaudeTranscripts,
  checkExecPath,
  checkFunes,
  checkGitBinary,
  checkConfigKeyNames,
  checkInit,
  checkOpencodeVersion,
  checkNodeVersion,
  checkPiExtensions,
  checkRepo,
  type DoctorReport,
} from "./doctor-checks.js";
import { checkPrinciples } from "./doctor-principles.js";
import {
  checkBuild,
  checkBuildCheck,
  checkCleanBlockers,
  checkDiskSpace,
  checkEmptyRootFiles,
  checkEventLog,
  checkFlakyChecks,
  checkPostMergeChurn,
  checkStateDir,
  checkTrackedAndIgnored,
} from "./doctor-project-checks.js";
import {
  checkCiParity,
  checkDroppedPostMergeReviews,
  checkGithubIssues,
  checkMainDiffRules,
  checkQaCoverage,
  checkRemoteCi,
} from "./doctor-activity-checks.js";
import { sampleFreeBytes } from "../gates/disk-gates.js";
import {
  checkCheckContention,
  checkLeftoverRoleBranches,
  checkMergeLock,
  checkProviderContention,
  checkTumwaterPins,
  checkWorkInstances,
  checkWorktreePool,
} from "./doctor-contention-checks.js";
import { checkFeedbackFiling, checkImageInput, checkTierModels } from "./doctor-model-checks.js";
import { checkThinkingBudget } from "./doctor-thinking-budget.js";
import { checkFallbackChain, checkFallbackModel, checkModelChecks } from "./doctor-fallback-checks.js";
import { checkAnthroApiKey, checkClaudeAuth, checkClaudeVersion } from "./doctor-claude-checks.js";
import { checkOpencode } from "./doctor-opencode-checks.js";
import {
  checkCodexAccount,
  checkCodexAuth,
  checkCodexHome,
  checkCodexLeaks,
  checkCodexModels,
  checkCodexSessions,
  checkCodexWriteGuard,
  checkCodexVersion,
} from "./doctor-codex-checks.js";
import { backendQualifiedSelector } from "../config/config-views.js";
import { seamsInUse } from "../config/config-fallbacks.js";
import { checkBacklogHeadings, checkDuplicateOpenBugs, checkFixClaims, checkLiveFinished, checkPlanDependencies, checkStalePlans, checkStalledEntries, checkStrandedPlans, checkStrayPlaceholders, checkValidationGaps } from "./doctor-backlog-plans.js";
import { checkDuplicateOpenQuestions, checkHeldBugs, checkRefusedEntries, checkRegressedFixes, checkStaleBugs, checkStaleQuestions } from "./doctor-backlog-bugs.js";
import { checkPostReviews, checkStaleQueuedMerges, checkStalePrompts, checkUncommittedBacklog } from "./doctor-backlog.js";

/** Pre-flight environment check (`tumwater doctor`). The harness's preconditions are
 * scattered across fail-fast checks that each command re-runs on its own (requireReadyRepo in
 * cli.ts walks git-binary → repo → tumwater.json → commits and stops at the first failure;
 * cmdStart adds pi-on-PATH and orchestrator-alive), so a user facing a partially initialized or
 * drifted environment gets one error at a time. doctor runs every check, reports each result
 * individually instead of stopping at the first failure, and exits 0/1 so it can be scripted —
 * the pre-flight sibling of `status --json`, which queries live team state while doctor
 * verdicts on the environment. Every check is read-only against .tumwater/ (works with or
 * without a running harness) and none runs the project's build/test: that can take minutes and
 * belongs in the review gate / red-main check, not a pre-flight. The individual checks live in
 * doctor-checks.ts, doctor-project-checks.ts, doctor-activity-checks.ts,
 * doctor-contention-checks.ts, doctor-model-checks.ts,
 * doctor-claude-checks.ts, doctor-opencode-checks.ts, doctor-backlog.ts,
 * doctor-backlog-plans.ts and doctor-backlog-bugs.ts;
 * this module composes them into the report. */

/** Run one doctor check, turning a throw or rejection into a fail row: a check that crashed
 * verified nothing, so it must not read as a pass or abort the report. */
export async function runDoctorCheck(run: () => CheckOutcome | null | Promise<CheckOutcome | null>): Promise<CheckOutcome | null> {
  try {
    return await run();
  } catch (err) {
    return failOutcome(`the check threw: ${errorMessage(err)}`);
  }
}

/** Run every check in order and compose the report. Read-only against .tumwater/ by
 * construction — no check removes or repairs anything (the state-dir probe writes a temp file
 * and deletes it again; the orphan check reports processes, never signals them) — so doctor
 * works identically with or without a running harness. `probe` feeds the orphan and port
 * checks, so tests can pin the report without reading the host's process table. `diskSample`
 * feeds the disk check the same way, so tests can pin the report without reading the host's
 * real free space (a hosted runner under the 10 GB floor would fail its row). `only` runs
 * just the named checks, in report order; a skipped check is never evaluated, and a named
 * conditional check that returns null leaves no row. A check that throws becomes its own fail
 * row, and every other check still runs. */
export async function runDoctor(
  root: string,
  pathEnv: string = envPath(),
  probe: ProcessProbe = systemProcessProbe,
  only?: readonly DoctorCheckName[],
  diskSample: (root: string) => number | null = sampleFreeBytes,
): Promise<DoctorReport> {
  // Loaded once for the checks that read config (repo's baseBranch); a broken file stays
  // undefined — checkInit reports it verbatim — so doctor still runs every other check.
  const { config } = loadConfigSafe(root);
  const info = readOrchestratorInfo(root);
  const header = doctorHeader(root, info);
  const routing = doctorRouting(config);
  const steps = doctorSteps(root, pathEnv, config, info, probe, diskSample);
  const checks = await doctorChecks(steps, only);
  return { header, checks, routing, verdict: doctorVerdict(checks) };
}

/** The doctor header line: a running orchestrator names its pid and version (flagging an
 * available update or a blocked restart); with none it reads "not running". */
function doctorHeader(root: string, info: ReturnType<typeof readOrchestratorInfo>): string {
  return (
    orchestratorAlive(root, info) && info
      ? `tumwater doctor — running (pid ${info.pid}${info.build ? `, version ${buildLabel(info.build)}${info.build.stale ? " — update available" : ""}${info.build.restartBlocked ? " (restart blocked)" : ""}` : ""})`
      : "tumwater doctor — not running"
  );
}

/** The routing table: every seam the config can spawn, with the selector each one runs on and
 * the backend it routes to — read from the same one list the checks sweep, so an operator
 * sees (and the checks cover) a claude fallback exactly like a primary seam. A broken config
 * keeps it empty (the init check reports that separately). */
function doctorRouting(config: ReturnType<typeof loadConfigSafe>["config"]): DoctorReport["routing"] {
  return config
    ? seamsInUse(config).map((s) => ({
        label: s.label,
        selector: s.model !== undefined ? backendQualifiedSelector({ ...s, model: s.model }) : "no model declared",
        backend: s.agent ?? "pi",
      }))
    : [];
}

/** The ordered check table, in report order: each row names a check and runs it with the
 * arguments that row needs. The positional check-name filter and the throwing-check handling
 * live in doctorChecks, not here, so the table reads as the order alone. */
function doctorSteps(
  root: string,
  pathEnv: string,
  config: ReturnType<typeof loadConfigSafe>["config"],
  info: ReturnType<typeof readOrchestratorInfo>,
  probe: ProcessProbe,
  diskSample: (root: string) => number | null,
): Array<{ name: DoctorCheckName; run: () => CheckOutcome | null | Promise<CheckOutcome | null> }> {
  return [
    { name: "node", run: () => checkNodeVersion() },
    { name: "node binary", run: () => checkExecPath() },
    { name: "git binary", run: () => checkGitBinary(pathEnv) },
    { name: "repo", run: () => checkRepo(root, config) },
    { name: "init", run: () => checkInit(root) },
    { name: "config key names", run: () => checkConfigKeyNames(root) },
    { name: "brief", run: () => checkBrief(root) },
    { name: "principles", run: () => checkPrinciples(root) },
    // New-project bootstrap (plans/work-ratio.md, part 2/2): an active hold reports as ok
    // information, never a warning — a young project is not misconfigured.
    { name: "bootstrap", run: () => checkBootstrap(root, config) },
    { name: "pause", run: () => checkPause(root) },
    { name: "quiet hours", run: () => checkQuietHours(config) },
    { name: "budget", run: () => checkBudget(root, config, (orchestratorAlive(root, info) && info?.budget) || null) },
    { name: "provider waits", run: () => checkProviderHolds(root) },
    { name: "maintenance allowance", run: () => checkMaintenanceQuota(root, config, orchestratorAlive(root, info)) },
    { name: "provider contention", run: () => checkProviderContention(root, config) },
    { name: "check contention", run: () => checkCheckContention(root, config) },
    { name: "repeated failures", run: () => checkErrorStreaks(root, config) },
    { name: "cut-off streaks", run: () => checkCutOffStreaks(root, config) },
    { name: "self-check reverts", run: () => checkSelfCheckRevertStreaks(root, config) },
    { name: "main's check", run: () => checkMainRed(root, config) },
    { name: "model check", run: () => checkModelChecks(orchestratorAlive(root, info), (orchestratorAlive(root, info) && info?.modelChecks) || null) },
    { name: "over-cap model", run: () => checkFallbackModel(root, undefined, (orchestratorAlive(root, info) && info?.fallbackDemoted) || null, (orchestratorAlive(root, info) && info?.modelChecks) || null) },
    { name: "fallback chain", run: () => checkFallbackChain(root) },
    { name: "models for each tier", run: () => checkTierModels(root) },
    { name: "image input", run: () => checkImageInput(root) },
    { name: "thinking budget", run: () => checkThinkingBudget(root) },
    { name: "claude auth", run: () => checkClaudeAuth(root, pathEnv) },
    { name: "claude api key", run: () => checkAnthroApiKey(root, undefined, pathEnv) },
    { name: "claude version", run: () => checkClaudeVersion(root, pathEnv) },
    { name: "opencode version", run: () => checkOpencodeVersion(root, pathEnv) },
    { name: "opencode", run: () => checkOpencode(root, pathEnv) },
    { name: "codex version", run: () => checkCodexVersion(root, pathEnv) },
    { name: "codex login", run: () => checkCodexAuth(root, pathEnv) },
    { name: "codex home", run: () => checkCodexHome(root) },
    { name: "codex models", run: () => checkCodexModels(root) },
    { name: "codex account", run: () => checkCodexAccount(root) },
    { name: "codex leaks", run: () => checkCodexLeaks(root) },
    { name: "codex sessions", run: () => checkCodexSessions(root) },
    { name: "codex write guard", run: () => checkCodexWriteGuard(root, pathEnv) },
    { name: "backend binary", run: () => checkBackendBinary(root, pathEnv) },
    { name: "feedback filing", run: () => checkFeedbackFiling(root, pathEnv) },
    // The transcript total is informational and only read when a seam routes to claude.
    { name: "claude transcripts", run: () => checkClaudeTranscripts(config) },
    // The receive-side guards name what a running team skips, so an operator tool meant for the
    // team (a pi package, an extension file, an mcp.json server, or funes) does not vanish
    // silently. Each check returns null to omit its row: the pi row for a team with no pi seam,
    // the funes row when funes is not on PATH.
    { name: "pi extensions", run: () => checkPiExtensions(config, undefined, pathEnv) },
    { name: "funes", run: () => checkFunes(config, pathEnv) },
    { name: "state dir", run: () => checkStateDir(root) },
    { name: "event log", run: () => checkEventLog(root) },
    { name: "empty files", run: () => checkEmptyRootFiles(root) },
    { name: "tracked-and-ignored", run: () => checkTrackedAndIgnored(root) },
    { name: "notify", run: () => checkNotify(root, config) },
    { name: "merge lock", run: () => checkMergeLock(root) },
    { name: "workspaces", run: () => checkWorktreePool(root) },
    // The clean-blockers probe (BUGS.md 2026-12-08): a dry-run `git clean -nd` per slot
    // worktree, ahead of the run-start clean's own self-heal, naming the untracked paths the
    // current user cannot delete and the ownership remedy.
    { name: "clean blockers", run: () => checkCleanBlockers(root) },
    { name: "parallel instances", run: () => checkWorkInstances(root, config) },
    // The row names the retention window the team runs, so it reads the loaded config the way
    // the contention rows read maxConcurrentChecks: a config that will not load stays undefined
    // and the row falls back to the default window — the `init` row and the standing
    // config-problem alert are the surfaces that name a config gone bad.
    {
      name: "salvage patches",
      run: () =>
        checkSalvagePatches(root, config?.sessionRetentionDays ?? defaultConfig().sessionRetentionDays),
    },
    { name: "leftover role branches", run: () => checkLeftoverRoleBranches(root, config) },
    { name: "tumwater pins", run: () => checkTumwaterPins(root) },
    // The disk floor (plans/disk-floor.md, part 1/4): a broken config stays undefined (checkInit
    // reports it), so the check falls back to the 10 GB default rather than skipping itself.
    { name: "disk space", run: () => checkDiskSpace(root, config?.diskHoldGB ?? 10, config?.diskReclaimGB ?? 40, diskSample) },
    { name: "check", run: () => checkBuildCheck(root, config) },
    { name: "ci parity", run: () => checkCiParity(root, config, Date.now()) },
    // The hosted-CI row beside ci parity: null omits the row when the ci role is disabled,
    // with no GitHub remote or workflow file, or with roles.ci.remote false — the way
    // checkFeedbackFiling omits its row.
    { name: "remote CI", run: () => checkRemoteCi(root, config) },
    // The GitHub issues mirror's read check (plans/github-issues.md, part 1/5): null omits the
    // row when the project has no GitHub remote or githubIssues is disabled, and no gh runs then.
    // The row also reads the mirror's ledger for its upstream-close clause, so the runner is
    // explicit like every other ledger-backed row's.
    { name: "github issues", run: () => checkGithubIssues(root, config, pathEnv, ghRunner(pathEnv)) },
    { name: "qa coverage", run: () => checkQaCoverage(root, Date.now()) },
    // The role-notes read gap (plans/role-notes): every operator surface reads a role's notes
    // file whole while the run prompt truncates it at ROLE_NOTES_MAX_BYTES; this row surfaces the
    // gap read-only, beside the other per-role observer rows (feedback filing, workspaces).
    { name: "role notes", run: () => checkRoleNotes(root) },
    { name: "root install", run: () => checkRootInstall(root) },
    // The review gate's flake memory, surfaced read-only: naming which checks the gate kept
    // excusing as flakes (ok/warn only, so a flaky suite never fails a scripted pre-flight).
    { name: "flaky checks", run: () => checkFlakyChecks(root) },
    { name: "post-merge churn", run: () => checkPostMergeChurn(root) },
    { name: "claimed bugs", run: () => checkFixClaims(root) },
    { name: "validation gaps", run: () => checkValidationGaps(root) },
    { name: "plans stuck in Planned", run: () => checkStrandedPlans(root) },
    { name: "backlog headings", run: () => checkBacklogHeadings(root) },
    { name: "duplicate open bugs", run: () => checkDuplicateOpenBugs(root) },
    { name: "stray placeholders", run: () => checkStrayPlaceholders(root) },
    { name: "backlog archive", run: () => checkLiveFinished(root) },
    { name: "refusals", run: () => checkRefusedEntries(root) },
    { name: "stalled entries", run: () => checkStalledEntries(root) },
    { name: "plan dependencies", run: () => checkPlanDependencies(root) },
    { name: "stale questions", run: () => checkStaleQuestions(root) },
    { name: "duplicate open questions", run: () => checkDuplicateOpenQuestions(root) },
    { name: "stale bugs", run: () => checkStaleBugs(root) },
    { name: "stale plans", run: () => checkStalePlans(root) },
    { name: "held bugs", run: () => checkHeldBugs(root) },
    { name: "regressed fixes", run: () => checkRegressedFixes(root) },
    { name: "stale merge-queue entries", run: () => checkStaleQueuedMerges(root, Date.now()) },
    { name: "post-merge reviews", run: () => checkPostReviews(root) },
    { name: "main diff rules", run: () => checkMainDiffRules(root) },
    { name: "dropped post-merge reviews", run: () => checkDroppedPostMergeReviews(root) },
    { name: "stale prompts", run: () => checkStalePrompts(root, Date.now()) },
    { name: "uncommitted backlog", run: () => checkUncommittedBacklog(root, config) },
    // The running team's own view of its build (staleness and what auto-restart made of it)
    // when there is one; without it the check still stands on its own git comparison.
    { name: "update", run: () => checkBuild(root, undefined, undefined, (orchestratorAlive(root, info) && info?.build) || null) },
    { name: "orphans", run: () => checkOrphans(root, probe) },
    { name: "macOS port leak", run: () => checkLaunchServicesPorts(probe) },
  ];
}

/** Runs each step in report order, skipping any the positional check-name filter drops (a
 * skipped check is
 * never evaluated); a throwing or rejecting check becomes its own fail row via runDoctorCheck
 * while every other check still runs (INV-CE1). A row the check omits (returns null) leaves
 * no row of its own. */
async function doctorChecks(
  steps: Array<{ name: DoctorCheckName; run: () => CheckOutcome | null | Promise<CheckOutcome | null> }>,
  only?: readonly DoctorCheckName[],
): Promise<DoctorReport["checks"]> {
  const checks: DoctorReport["checks"] = [];
  for (const step of steps) {
    if (only && !only.includes(step.name)) continue;
    const outcome = await runDoctorCheck(step.run);
    if (outcome !== null) checks.push({ name: step.name, ...outcome });
  }
  return checks;
}

/** The verdict the report carries: "ready to run" when no check failed, otherwise the failing
 * count. */
function doctorVerdict(checks: DoctorReport["checks"]): string {
  const problems = checks.filter((c) => c.level === "fail").length;
  return problems === 0 ? "ready to run" : plural(problems, "problem");
}
