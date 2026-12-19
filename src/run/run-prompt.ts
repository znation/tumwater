import type { TumwaterConfig } from "../config/config-schema.js";
import type { RunnerState } from "../runner/runner-state-types.js";
import { allRoleIds, customRole, DIRECTOR_ROLE, roleById, unknownRoleMessage, type Role } from "../roles/roles.js";
import { INSTANCE_ROLES, baseRoleOf, configuredInstances } from "../roles/runner-ids.js";
import { planBacklogTarget, projectedPlanEligibleCount } from "../scheduling/claims.js";
import { projectedPlannedEntries, renderPendingPlansBlock } from "../backlog/backlog-pending.js";
import { configForRole } from "../config/config-views.js";
import { enabledRoleIds } from "../config/config.js";
import { NOTHING_TO_DO } from "../verdict/reply-contract.js";
import { dequeueRolePromptEntry, peekRolePrompt } from "../inbox/inbox.js";
import { stripNotBeforeMarker } from "../inbox/prompt-not-before.js";
import { briefFile } from "../brief/brief.js";
import { buildDirectorPrompt, buildRunPrompt } from "../prompt/prompt.js";
import { teamMapBlock, type TeamMember } from "../prompt/team-map.js";
import { readPrinciples } from "../prompt/principles.js";
import { buildCutOffNote } from "../prompt/prompt-followup.js";
import { buildAssignmentNote, buildConflictDiscardNote, buildHeldEntriesNote, buildMergedPrerequisitesNote, buildRejectedReviewNote, buildWaitingPartsNote } from "../prompt/gate-notes.js";
import { eligibleEntries, mergedPrerequisiteRanges, waitingPartRanges } from "../backlog/backlog-eligibility.js";
import { notesBacklogBlock } from "../prompt/notes-backlog.js";
import { collectSinceLastRun } from "../prompt/since-last-run.js";
import { donePlans, openBugEntries, plannedPlanEntries } from "../backlog/backlog.js";
import { detectBuildCheck, gateCommandOf, type BuildCheck } from "../build/build-check-detect.js";
import { flakeCounts, KNOWN_FLAKE_WINDOW_MS } from "../review/known-flakes.js";
import { readEventsSince } from "../events/event-window.js";
import { selfcheckDigest } from "../observer/selfcheck-digest.js";
import { readQaCoverage, renderCoverageBlock } from "../observer/qa-coverage.js";
import { parityBlockFor } from "../observer/ci-parity.js";
import { readFeedbackFilings, renderFilingsBlock } from "../observer/feedback-filings.js";
import { roleNotesPath, roleLessonsPath, teamLessonsPath } from "../paths.js";
import * as path from "node:path";
import { pathTokens } from "../text/text.js";
import { isDirectory, readRegularTextOrNull, statOrNull } from "../files/files.js";
import { dayKey, daysBetween } from "../text/datetime.js";
import { appendPromptNote, prependPromptNote } from "../text/format.js";
import {
  ROLE_LESSONS_MAX_BYTES,
  ROLE_LESSONS_MAX_COUNT,
  ROLE_NOTES_MAX_BYTES,
  lessonStores,
  readRoleLessons,
  roleLessonUsage,
  roleLessonsText,
  type LessonStore,
  type RoleLessonUsage,
} from "../roles/role-notes-write.js";
import { parseTeamLessonsFile } from "../roles/team-lessons.js";
import { truncateWithNote, errorMessage } from "../text/text.js";
import { warnEventBestEffort } from "../events/events.js";
import { renderBacklogStructureBlock, renderDuplicatePlansBlock } from "../backlog/backlog-structure.js";
import { renderBacklogIndexBlock } from "../backlog/backlog-index.js";

/** One role's inputs for assembling its run prompt: read-only views of what RoleRunner
 * holds, so the assembly stays a pure function of (root, config, role, state). */
interface RunPromptInput {
  root: string;
  config: TumwaterConfig;
  role: string;
  state: RunnerState;
  /** Preview mode (`tumwater role <id>`'s next-prompt view): the queued prompt is peeked at,
   * not dequeued, so assembling a preview can never consume a queued request. Everything
   * else — brief, principles, check, the state-derived notes — is assembled identically. */
  preview?: boolean;
  /** The effective backend a run uses — the budget cap's fallback pair while a cap
   * episode is active — selecting the prompt dialect. planRunStart passes the same `cfg.agent`
   * the authoring run gets, so a fallback seam's prompt cannot speak the primary's dialect.
   * Omitted: the role's primary `configForRole(config, role).agent`. */
  backend?: string;
}

/** The repo paths the entry at `file` lines `range` names that are absent from the checkout at
 * `root`: tokens whose first segment is a directory there but which do not exist themselves —
 * the self-check's top-level-directory rule, read from the working tree. The read is lstat-
 * guarded (INV-G3): `file` comes from the persisted claim, and a symlink at either backlog name
 * reads as absent rather than following out of the checkout with the tokens it would render. */
function missingEntryPaths(root: string, file: string, range: { start: number; end: number }): string[] {
  const text = readRegularTextOrNull(path.join(root, file));
  if (text === null) return [];
  const entry = text.split("\n").slice(range.start - 1, range.end).join("\n");
  return pathTokens(entry).filter((p) => {
    const top = p.slice(0, p.indexOf("/"));
    return isDirectory(path.join(root, top)) && statOrNull(path.join(root, p)) === null;
  });
}

/** Read a role's notes through files.ts's readRegularTextOrNull — the lstat-guarded read-and-
 * swallow step — or undefined when it is missing or unreadable (an empty or whitespace-only note is
 * left for buildRunPrompt to omit). The degradation is deliberate: a torn or absent
 * runtime-state file must never fail a run.
 *
 * The note is bounded on read as well as on write: the write path rejects text over
 * ROLE_NOTES_MAX_BYTES, but the file lives in hand-editable runtime state, so an oversized
 * note (an old build, a manual edit) would otherwise ride into every one of this role's
 * prefill-heavy run prompts uncapped. The same defensive backstop readPrinciples and the
 * brief text reader apply to their hand-editable files. A UTF-8 character is never
 * fewer than one byte, so a note the tool accepted (≤ 4096 bytes) is always ≤ 4096 chars
 * and never trips this bound; only an over-cap file is cut, with truncateWithNote's visible
 * marker naming the loss. A symlinked note file reads as absent (readRegularTextOrNull never
 * follows a symlink out of the worktree, INV-G3/G4's lstat policy): a hostile note that is a
 * symlink cannot pull an arbitrary host file's text into this role's prompt. */
function readRoleNote(root: string, role: string): { text: string; bytes: number } | undefined {
  const text = readRegularTextOrNull(roleNotesPath(root, role));
  if (text === null) return undefined;
  return { text: truncateWithNote(text, ROLE_NOTES_MAX_BYTES, "role notes"), bytes: Buffer.byteLength(text, "utf8") };
}

/** The bugfix run's tally of checks the merge gate excused as flaky in the last day, or
 * undefined when none (or the log is unreadable — a missing tally never fails a run). */
function flakyChecksNote(root: string): string | undefined {
  let counts: [string, number][];
  try {
    counts = flakeCounts(readEventsSince(root, KNOWN_FLAKE_WINDOW_MS).events);
  } catch {
    return undefined;
  }
  if (counts.length === 0) return undefined;
  const shown = counts
    .slice(0, 5)
    .map(([key, n]) => `"${key}" ×${n}`)
    .join("; ");
  const more = counts.length > 5 ? ` (and ${counts.length - 5} more)` : "";
  return (
    `Flaky checks: in the last 24h the merge gate excused these check failures as flaky (each ` +
    `failed, then passed on its one re-run), most frequent first: ${shown}${more}. An excused ` +
    `flake blocks no merge, so it stays unfixed until it has a BUGS.md entry. When an open bug ` +
    `names one of these, that bug is still firing. When \`## Open\` holds no entries, a check ` +
    `excused 2 or more times is a confirmed latent bug: take it as this run's latent-bug candidate.`
  );
}

/** Build the director's prompt from its deferred request: the queue peek/dequeue, the
 * empty-inbox null return, the not-before marker strip, and the buildDirectorPrompt call.
 * Returns null when the director has nothing to run (an empty inbox). */
function buildDirectorRunPrompt(
  root: string,
  config: TumwaterConfig,
  preview: boolean,
  backend: string | undefined,
  brief: string,
  principles: string,
  check: BuildCheck | undefined,
  backlogIndex: string | undefined,
  teamLessons: string | undefined,
): { prompt: string; userPrompt: string; userPromptFile: string | null; promptId: string | null } | null {
  // A deferred director prompt's `tumwater:not-before` marker line is plumbing
  // (src/inbox/prompt-not-before.ts),
  // not content — stripped here exactly like the per-role path below, so the director's run
  // prompt and the runner's re-queue both see the operator's text alone. The prompt's stable
  // id (its marker line, or the queue file's stem) rides back for the prompt_taken event and
  // the runner's re-queue.
  const entry = preview ? null : dequeueRolePromptEntry(root, DIRECTOR_ROLE);
  const dequeued = preview ? peekRolePrompt(root, DIRECTOR_ROLE) : entry?.text ?? null;
  if (!dequeued) return null;
  // The director's id, already parsed from the raw queue file by the dequeue — the delivered
  // text carries no marker line (a peek records no file, so it carries no id).
  const promptId = entry?.promptId ?? null;
  const userPrompt = stripNotBeforeMarker(dequeued);
  const userPromptFile = entry?.file ?? null;
  const prompt = buildDirectorPrompt(userPrompt, principles, check, brief, undefined, backlogIndex, backend ?? configForRole(config, DIRECTOR_ROLE).agent, config.roles[DIRECTOR_ROLE]?.instructions,
    teamMapBlock(teamRoster(config), DIRECTOR_ROLE), teamLessons, config.autoDecide);
  return { prompt, userPrompt, userPromptFile, promptId };
}

/** Build a non-director role's prompt from its queued request and state: the catalog/custom
 * resolution and unknown-role throw, the role-prompt dequeue and marker strip, the
 * observer evidence blocks, the notes and their backlog state, the plan target, and the
 * flaky note, feeding the single buildRunPrompt call. Never null — a role always
 * has a prompt to run on. Each stage is read by one named helper below, so the body is the
 * ordered calls and the single buildRunPrompt call. */
function buildRoleRunPrompt(
  root: string,
  config: TumwaterConfig,
  role: string,
  state: RunnerState,
  preview: boolean,
  backend: string | undefined,
  brief: string,
  principles: string,
  check: BuildCheck | undefined,
  backlogIndex: string | undefined,
  rejectedReview: string | undefined,
  teamLessons: string | undefined,
): { prompt: string; userPrompt: string | null; userPromptFile: string | null; promptId: string | null } {
  const { base, resolved } = resolveRoleForPrompt(config, role);
  const { request, promptFile, promptId } = collectRoleRequest(root, role, preview);
  const digest = collectSelfcheckDigest(root, base);
  const coverage = collectQaCoverageBlock(root, base);
  const ciParity = collectCiParityBlock(root, config, base);
  const filings = collectFeedbackFilingsBlock(root, base);
  const backlogStructure = collectBacklogStructureBlock(root, base);
  const duplicatePlans = collectDuplicatePlansBlock(root, base);
  const { notes, notesBytes, lessons, lessonsUsage, notesSavedDay, notesBacklog, lessonsSeeding } =
    readPromptNotes(root, role);
  // What landed on main since this role's last run, from git (since-last-run.ts): one bounded
  // spawn, omitted for a first run or a git failure. Every run gets the
  // block; only the file ordering depends on the claim — a run holding one leads the file list
  // with its entry's own touched files, the most likely to have moved under the merge.
  const sinceLastRun = collectSinceLastRun(root, role, config, state);
  const { planTargetNote, flakyChecks, lessonsDigest } = collectRoleDirectives(root, config, base);
  const pendingPlans = collectPendingPlansBlock(root, base);
  // A run holding a claim with no queued request is assigned its one entry (the assignment
  // note below). Such a run reads that entry first, so the backlog index — what an unassigned
  // run chooses its task from — stays out.
  const assigned = state.claim !== undefined && request === null;
  let userPrompt: string | null = null;
  let userPromptFile: string | null = null;
  let userPromptId: string | null = null;
  const prompt = buildRunPrompt({
    role: resolved,
    principles,
    digest,
    coverage,
    ciParity,
    filings,
    backlogStructure,
    duplicatePlans,
    backlogIndex: assigned ? undefined : backlogIndex,
    notes,
    notesBytes,
    teamLessons,
    lessons,
    lessonsUsage,
    notesSavedDay,
    notesBacklog,
    lessonsSeeding,
    sinceLastRun,
    planTargetNote,
    flakyChecks,
    lessonsDigest,
    pendingPlans,
    extraInstructions: config.roles[base]?.instructions,
    maintenanceMode: config.maintenanceMode,
    check,
    gateCommand: gateCommandOf(config),
    briefFile: brief,
    agent: backend ?? configForRole(config, role).agent,
    assigned,
    rejectedReview,
    teamMap: teamMapBlock(teamRoster(config), base),
    // A per-role prompt queued by `tumwater prompt --role <id>` rides as an explicit user
    // request block; its text is also the run's userPrompt,
    // so the runner's pending-prompt machinery (re-queue on unfulfilled, clear on merge)
    // treats it exactly like the director's dequeued request.
    userRequest: request ?? undefined,
  });
  if (request) {
    userPrompt = request;
    userPromptFile = promptFile;
    userPromptId = promptId;
  }
  return { prompt, userPrompt, userPromptFile, promptId: userPromptId };
}

/** The roster the `<team>` block lists: every enabled role but the director, resolved the way
 * resolveRoleForPrompt resolves a run's role (catalog first, then customRoles). An id that
 * resolves to nothing is skipped rather than thrown on — the map is context, not a gate — and
 * the instance count resolves through configuredInstances (the one home for its default) for
 * the roles that may split; every other role runs one. */
function teamRoster(config: TumwaterConfig): TeamMember[] {
  const roster: TeamMember[] = [];
  for (const id of enabledRoleIds(config)) {
    if (id === DIRECTOR_ROLE) continue;
    const custom = config.customRoles.find((c) => c.name === id);
    const role = roleById(id) ?? (custom ? customRole(custom.name, custom.task) : undefined);
    if (!role) continue;
    roster.push({ role, instances: INSTANCE_ROLES.has(id) ? configuredInstances(config, id) : 1 });
  }
  return roster;
}

/** Resolve the run's role: the base role that keys the observer evidence, and the catalog or
 * user-defined charter. Throws the shared unknown-role message when neither answers. */
function resolveRoleForPrompt(config: TumwaterConfig, role: string): { base: string; resolved: Role } {
  // The role id keys its inbox and notes; every lookup ABOUT the role — catalog charter,
  // instructions, the qa/selfcheck/clean blocks — resolves through the base role, so
  // `feature-2` runs the feature charter and `roles.feature.instructions` while keeping its
  // own queue and notes (plans/parallel-work-instances.md).
  const base = baseRoleOf(role);
  // Catalog first, then user-defined roles (plans/user-defined-loops.md): a custom's task
  // is its entire find-something-to-do text and the title identifies it in the prompt.
  const custom = config.customRoles.find((c) => c.name === role);
  const resolved = roleById(role) ?? (custom ? customRole(custom.name, custom.task) : undefined);
  if (!resolved) {
    // The shared unknownRoleMessage (parseRoleFlag, the operator commands) names the valid
    // ids; this defensive path — a runner asked to run a role no catalog entry or
    // customRoles task can answer — says the same, so if it ever fires it reads as the
    // harness bug it is instead of a bare dead end.
    const validIds = [...allRoleIds(), ...config.customRoles.map((c) => c.name)];
    throw new Error(unknownRoleMessage(role, validIds));
  }
  return { base, resolved };
}

/** Dequeue (or, in preview, peek) the role's queued request and strip its not-before marker,
 * returning the delivered text and the queue file it came from. */
function collectRoleRequest(root: string, role: string, preview: boolean): { request: string | null; promptFile: string | null; promptId: string | null } {
  // A queued per-role prompt is dequeued here, before the prompt is built, so its text rides
  // in the run's prompt; PendingPrompt records it as pending and re-queues it on every
  // unfulfilled outcome.
  // A deferred prompt's `tumwater:not-before` marker line is plumbing
  // (src/inbox/prompt-not-before.ts), not
  // content: it is stripped at delivery, so the role sees the operator's text alone and the
  // runner's re-queue writes clean text. The prompt's stable id (its marker line, or the
  // queue file's stem) is read before the strip, for the prompt_taken event and the re-queue.
  const entry = preview ? null : dequeueRolePromptEntry(root, role);
  const dequeued = preview ? peekRolePrompt(root, role) : entry?.text ?? null;
  const request = dequeued === null ? null : stripNotBeforeMarker(dequeued);
  // The dequeue path parses the prompt's stable id from the raw queue file and strips its
  // marker line from the delivered text; the id rides back for the prompt_taken event and the
  // runner's re-queue (a peek records no file, so it carries no id).
  const promptId = entry?.promptId ?? null;
  return { request, promptFile: entry?.file ?? null, promptId };
}

/** The selfcheck and feedback observers' evidence is the harness's own event log, one level
 * outside this worktree, so its evidence module renders it (selfcheckDigest) and the run
 * injects it. */
function collectSelfcheckDigest(root: string, base: string): string | undefined {
  return base === "selfcheck" || base === "feedback" ? selfcheckDigest(root) : undefined;
}

/** One observer-ledger block: rendered from disk only for its owning role, degrading to no
 * block on a missing or unreadable ledger (a throw) so the run prompt stays byte-unchanged in
 * the common first-run case. The `qa` (flow coverage), `ci` (parity) and `feedback` (filings)
 * ledgers are runtime state a fresh session must not depend on, and the three collect*Block
 * functions each rendered their ledger through this same try/catch guard before the helper. */
function runtimeLedgerBlock(base: string, role: string, render: () => string | undefined): string | undefined {
  if (base !== role) return undefined;
  try {
    return render();
  } catch {
    return undefined;
  }
}

/** The `qa` observer's flow-coverage ledger, rerendered from disk each run (the flow rotation
 * needs a memory of what it last exercised — every run is a fresh session, and a passing cheap
 * check leaves nothing in the repo), degrading to no block (plans/observer-roles.md 2/2). */
function collectQaCoverageBlock(root: string, base: string): string | undefined {
  return runtimeLedgerBlock(base, "qa", () => renderCoverageBlock(readQaCoverage(root)));
}

/** The `ci` observer's parity block: what the last run covered (tip and lock hash) so a fresh
 * session can decide nothing-to-do without re-running the whole suite (part 3/3). Degrades to
 * no block exactly like qa's. */
function collectCiParityBlock(root: string, config: TumwaterConfig, base: string): string | undefined {
  return runtimeLedgerBlock(base, "ci", () => parityBlockFor(root, config));
}

/** The `feedback` observer's per-install filing ledger: what this install already filed as
 * GitHub issues on znation/tumwater, so the fresh session's charter dedupes against a
 * "previously filed" block instead of the network alone. Degrades to no block
 * (plans/feedback-role.md 2/2); the render returns undefined for an empty ledger, so the
 * prompt is unchanged in the common first-run case. */
function collectFeedbackFilingsBlock(root: string, base: string): string | undefined {
  return runtimeLedgerBlock(base, "feedback", () => renderFilingsBlock(readFeedbackFilings(root)));
}

/** The clean role's deterministic backlog repair: stranded plan headings in the primary
 * checkout's PLANS.md (plans, part 3/4), rendered like the digest and coverage blocks. */
function collectBacklogStructureBlock(root: string, base: string): string | undefined {
  // An unreadable or clean file gives no block, so the prompt is unchanged in the common case.
  return base === "clean" ? renderBacklogStructureBlock(root) : undefined;
}

/** The plan role's duplicate-plans block (plans, "No duplicate plans" part 4/6): the
 * `## Planned` groups that share an entry key or series part label, with each copy's claim
 * marked. The plan role alone acts on it (its charter names the retire rule); every other
 * role — feature included — gets no block, so their prompts stay byte-identical. An
 * unchanged or clean PLANS.md gives no block either. */
function collectDuplicatePlansBlock(root: string, base: string): string | undefined {
  return base === "plan" ? renderDuplicatePlansBlock(root) : undefined;
}

/** The plan role's `<pending-plans>` block (plans/duplicate-plans.md "Decision" 1, part 3/6):
 * what the unmerged changes do to `## Planned`, so the plan role's dedupe step also checks the
 * entries a pin or a held branch already carries. Plan base only — the `<backlog-index>` block
 * is rendered from main and shared by every role, so this is a separate block, not an index
 * change. The snapshot is refreshed before every admitted run (runner-run.ts) and per poll
 * (orchestrator-poll.ts); a role that starts before any refresh holds the snapshot of its last
 * poll, and an empty one gives no block — the prompt is then byte-identical to the pre-block
 * prompt. The render cannot throw (it reads only the in-memory snapshot), so no guard is
 * needed, and every other role is untouched. */
function collectPendingPlansBlock(root: string, base: string): string | undefined {
  return base === "plan" ? renderPendingPlansBlock(root) : undefined;
}
/** Files already warned about this process: a malformed LESSONS.md warns once per process,
 * not once per prompt assembly, so every later run of the process does not re-log the same
 * broken file. Keyed by file path, so two roots in one process (the tests) do not silence
 * each other. */
const teamLessonsWarned = new Set<string>();

/** The team's lessons (LESSONS.md at the repo root, paths.ts's teamLessonsPath) as lesson lines
 * for the <team-lessons> block, or undefined when the file is missing, holds no lesson this run
 * reads, or does not parse. The block carries the all-roles lessons, then the run's base-role
 * section under a `For the <base> role:` line (plans/tracked-lessons.md "Shared design"):
 * `feature-2` reads `## feature`, the director reads `## director`, and a section for a role the
 * team does not run never rides into a prompt. Provenance tags are dropped — the parser splits
 * them out of the lesson text, so the lines carry only the lesson. A parse failure warns once
 * per process and renders no block, so a malformed shared store never fails a run and never
 * rides into a prompt; the merge gate refuses the malformed file before it reaches main (INV-G7),
 * so this degradation only meets a hand-edited worktree. A hand-edited over-cap file is cut per
 * half with the visible truncation marker — each half at the store's 2 KB bound — so one over-cap
 * half cannot starve the other — exactly as the role's own lessons are (readPromptNotes). A
 * symlink reads as absent (readRegularTextOrNull never follows a symlink out of the worktree,
 * INV-G3's lstat policy): an untracked link cannot pull an outside file into every run's prompt. */
function readTeamLessons(root: string, role: string): string | undefined {
  const file = teamLessonsPath(root);
  const text = readRegularTextOrNull(file);
  if (text === null) return undefined;
  let store;
  try {
    store = parseTeamLessonsFile(text);
  } catch (err) {
    if (!teamLessonsWarned.has(file)) {
      teamLessonsWarned.add(file);
      warnEventBestEffort(root, role, `LESSONS.md does not parse — no <team-lessons> block this run (${errorMessage(err)})`);
    }
    return undefined;
  }
  const base = baseRoleOf(role);
  const own = store.sections.find((s) => s.role === base)?.lessons ?? [];
  if (store.allRoles.length === 0 && own.length === 0) return undefined;
  // Each half is bounded on its own: the two halves render as one block, so a hand-edited
  // over-cap file is cut per section with the visible marker rather than losing the run's own
  // section to the cut.
  const halves: string[] = [];
  if (store.allRoles.length > 0) {
    halves.push(truncateWithNote(roleLessonsText(store.allRoles), ROLE_LESSONS_MAX_BYTES, "LESSONS.md"));
  }
  if (own.length > 0) {
    halves.push(`For the ${base} role:\n${truncateWithNote(roleLessonsText(own), ROLE_LESSONS_MAX_BYTES, `LESSONS.md's ${base} section`)}`);
  }
  return halves.join("\n\n");
}
/** Read the role's own notes, its lessons, their saved day, and the live backlog state of
 * whatever the notes or lessons name (notes-backlog.ts), returning all in one place. The
 * lessons ride into the prompt verbatim (a missing or unreadable file yields no lessons — a
 * torn runtime-state file must never fail a run); the live-state block is checked over the
 * lessons as well as the note, so a stale lesson cannot keep a hold the backlog has lifted.
 * Seeding (`lessonsSeeding`) is on while the role has a non-empty note but no lessons file yet. */
function readPromptNotes(
  root: string,
  role: string,
): { notes: string | undefined; notesBytes: number | undefined; lessons: string | undefined; lessonsUsage: RoleLessonUsage; notesSavedDay: string | undefined; notesBacklog: string | undefined; lessonsSeeding: boolean } {
  // The role's own notes (readRoleNote): its earlier runs' note. A missing,
  // empty, or unreadable file yields undefined, so the block is omitted; the write
  // instruction in buildRunPrompt is present either way. The director branch above never
  // reads this path, so it carries no notes.
  const note = readRoleNote(root, role);
  const notes = note?.text;
  const notesBytes = note?.bytes;
  // The role's lessons (readRoleLessons): its own earlier runs' conclusions, kept verbatim.
  // A missing file yields the empty store, so no lessons block; an unreadable file swallows
  // to the empty store like the note, so a torn runtime-state file never fails a run. The
  // lesson lines are what the run is asked to check before acting on it — the next-id marker
  // is internal and is dropped, so it never rides into the prompt. The lessons text is
  // bounded on read too (readRoleNote does the same for the note): truncateWithNote at
  // ROLE_LESSONS_MAX_BYTES, the whole-file store cap — the file is hand-editable runtime
  // state, so an over-cap file (a hand edit, an old build) would otherwise ride into every
  // run's prompt uncapped. A store the write path accepted (at most the cap) never trips
  // the bound; only an over-cap file is cut, with the visible marker naming the loss.
  let lessons: string | undefined;
  let hasLessons = false;
  // How full the store stands, measured from the parsed store (not from the rendered text the
  // prompt carries) so an over-cap file cut by truncateWithNote below still reports its real
  // size. A store holding no lesson leaves the count at 0, and the prompt then says nothing
  // about usage — the run's first `lesson add` creates it.
  let lessonsUsage: RoleLessonUsage = { lessons: 0, bytes: 0 };
  try {
    const store = readRoleLessons(roleLessonsPath(root, role));
    hasLessons = store.lessons.length > 0;
    lessonsUsage = roleLessonUsage(store.lessons, store.nextId);
    if (hasLessons) {
      lessons = truncateWithNote(roleLessonsText(store.lessons), ROLE_LESSONS_MAX_BYTES, "role lessons");
    }
  } catch {
    lessons = undefined;
    hasLessons = false;
  }
  // The note file's mtime is when the notes were last saved (writes replace the file), so the
  // run can weigh how stale they are.
  const savedStat = notes === undefined ? null : statOrNull(roleNotesPath(root, role));
  const notesSavedDay = savedStat ? dayKey(savedStat.mtimeMs) : undefined;
  // The one-time seeding sentence: while the role has a non-empty note but no lessons file
  // yet, the run is asked to move its durable lessons out of the note with `lesson add` and
  // drop them from the note it next writes (plans/typed-role-notes.md "Prompt").
  const lessonsSeeding = notes !== undefined && notes.trim() !== "" && !hasLessons;
  // The live state of each entry and series the notes OR lessons name, so a stale note or
  // lesson cannot keep a hold the backlog has lifted (notes-backlog.ts). The three readers
  // are already stat-cached. Naming nothing live yields undefined and no block — the common
  // case, since most notes and lessons are about the code, not the backlog.
  const sourceText = [notes ?? "", lessons ?? ""].filter((t) => t.trim() !== "").join("\n");
  const notesBacklog =
    sourceText === ""
      ? undefined
      : notesBacklogBlock(sourceText, {
          planned: plannedPlanEntries(root),
          openBugs: openBugEntries(root),
          donePlanTitles: donePlans(root),
        });
  return { notes, notesBytes, lessons, lessonsUsage, notesSavedDay, notesBacklog, lessonsSeeding };
}

/** The directive notes a run may carry: the plan charter's stop target, the bugfix flake
 * tally, and the steward's lessons digest — each exactly as it stood inline. */
function collectRoleDirectives(root: string, config: TumwaterConfig, base: string): { planTargetNote: string | undefined; flakyChecks: string | undefined; lessonsDigest: string | undefined } {
  // The plan charter's stop threshold is derived from config (plans/parallel-work-
  // instances.md "Spawning instances and keeping the plan loop ahead", part 5c/7). The
  // catalog text stays a config-free description of the rule; this note supplies the
  // concrete eligible-plan count so the plan role stops only once every configured feature
  // instance has a plan waiting.
  // The count is the projection's — projectedPlanEligibleCount over main's `## Planned` with
  // every unmerged change applied — the same figure planBacklogFull defers on, so the note a
  // run reads is the count that decides its deferral, not main's alone.
  const projectedEligible = projectedPlanEligibleCount(root);
  const pendingAdds = projectedPlannedEntries(root).length - plannedPlanEntries(root).length;
  const planTargetNote =
    base === "plan"
      ? `This run's stop target: when PLANS.md \`## Planned\` already holds ` +
        `${planBacklogTarget(config)} or more eligible plans, end with ${NOTHING_TO_DO}. ` +
        `It holds ${projectedEligible} now (tumwater's count of entries feature could take, ` +
        `the same count that decides whether a plan run is deferred)${
          pendingAdds > 0
            ? `, counting ${pendingAdds} planned ${pendingAdds === 1 ? "entry" : "entries"} still unmerged`
            : ""}.`
      : undefined;
  const flakyChecks = base === "bugfix" ? flakyChecksNote(root) : undefined;
  // The steward's one-line lessons digest (plans/shared-lessons.md "Shared design"): how the
  // team's stores stand and when they were last groomed. No other role carries it.
  const lessonsDigest = base === "steward" ? lessonsDigestLine(root) : undefined;
  return { planTargetNote, flakyChecks, lessonsDigest };
}

/** The last-groomed scan's window: longer than any event log's retained lifetime (rotation
 * bounds it at EVENTS_MAX_BYTES × (1 + EVENTS_KEEP) bytes), so "last groomed" never misses a
 * grooming the retained log still holds — the default tail read (readEvents' 200-event scan)
 * would report "never" or a stale date once a busy team's newer events crowd the last one out
 * of the tail. */
const LESSONS_GROOM_SCAN_MS = 100 * 365 * 24 * 60 * 60 * 1000; // 100 years: far past any log's life.

/** The one-line lessons digest the steward's prompt carries (plans/shared-lessons.md "Shared
 * design"): stores at their cap out of all stores, the lessons they hold between them, the
 * date of the last `lesson_groomed` event, or "never", and the two promotion counts part 2 of
 * plans/tracked-lessons.md added — waiting (store lessons past the 3-day guard that no LESSONS.md
 * provenance tag names) and promoted (store lessons a tag on main names, whose store copies the
 * steward retires now). The stores themselves (tens of KB across
 * the team) never ride into the prompt; the steward reads them with `tumwater-notes lessons
 * --all` when it picks the grooming move. A store stands at its cap when it holds the 12-lesson
 * or 2 KB maximum, measured the way the write path enforces it (roleLessonUsage over the parsed
 * store). A malformed or unreadable file is skipped rather than counted, and a missing lessons
 * dir reads zero stores, so the digest never fails a run — a broken store is the steward's move
 * to fix, not the digest's to crash on. The last-groomed scan reads through the windowed
 * reader (readEventsSince over LESSONS_GROOM_SCAN_MS, above), whose scan drops stamps with no
 * usable instant — eventTs, the one home of that rule — so a corrupt stamp reads as no data
 * here too. */
function lessonsDigestLine(root: string): string {
  const dir = path.dirname(roleLessonsPath(root, "steward"));
  let storeFiles: LessonStore[] = [];
  try {
    storeFiles = lessonStores(dir);
  } catch {
    // A missing or unreadable lessons dir: no stores recorded yet.
  }
  // The provenance keys LESSONS.md tags name ("<store> L<n>", the store file's basename and the
  // lesson id in it): a store lesson one names is promoted and its copy retirable, one it does not
  // is waiting once past the guard. A missing or malformed LESSONS.md reads zero tags — the digest
  // never fails a run on the shared file, exactly as readTeamLessons degrades.
  const tagged = teamLessonProvenanceKeys(root);
  const today = dayKey(Date.now());
  let stores = 0;
  let atCap = 0;
  let lessons = 0;
  let waiting = 0;
  let promoted = 0;
  for (const { file, store: lessonStoreName } of storeFiles) {
    let store;
    try {
      store = readRoleLessons(file);
    } catch {
      continue; // A malformed store is the steward's to fix, not the digest's to fail on.
    }
    const usage = roleLessonUsage(store.lessons, store.nextId);
    stores += 1;
    lessons += usage.lessons;
    if (usage.lessons >= ROLE_LESSONS_MAX_COUNT || usage.bytes >= ROLE_LESSONS_MAX_BYTES) atCap += 1;
    for (const lesson of store.lessons) {
      if (tagged.has(`${lessonStoreName} ${lesson.id}`)) promoted += 1;
      else if (daysBetween(lesson.date, today) >= LESSONS_GUARD_DAYS) waiting += 1;
    }
  }
  const lastGroomed = readEventsSince(root, LESSONS_GROOM_SCAN_MS)
    .events.filter((e) => e.type === "lesson_groomed")
    .reduce<number | undefined>((latest, e) => (latest === undefined || e.ts > latest ? e.ts : latest), undefined);
  return (
    `Lessons digest: ${atCap} of ${stores} ${stores === 1 ? "store" : "stores"} at cap, `
    + `${lessons} ${lessons === 1 ? "lesson" : "lessons"} held, ${waiting} waiting, ${promoted} promoted, `
    + `last groomed ${lastGroomed === undefined ? "never" : dayKey(lastGroomed)}. The stores never ride `
    + `into the prompt — read them with \`tumwater-notes lessons --all\` when you pick the grooming `
    + `move. Waiting means past the ${LESSONS_GUARD_DAYS}-day guard with no LESSONS.md tag naming the `
    + `lesson; promoted means a LESSONS.md tag on main names it — retire its store copy now, never in `
    + `the run that promoted it.`
  );
}

/** The guard span of a store lesson's waiting count, in days — the same span notes-cli's groom
 * guard holds, so the digest's "waiting" and the retire path's guard cannot disagree. Local to
 * this module: the digest only counts, the CLI only enforces. */
const LESSONS_GUARD_DAYS = 3;

/** Every provenance key LESSONS.md tags name — `"<store> L<n>"` per tag entry, across the
 * all-roles lessons and every role section — as a set the digest looks store lessons up in. The
 * file is read through the same path readTeamLessons reads (teamLessonsPath) and the same parser;
 * a missing, unreadable, or malformed file yields the empty set, so a broken shared file makes
 * every store lesson waiting rather than failing the steward's digest. */
function teamLessonProvenanceKeys(root: string): Set<string> {
  const keys = new Set<string>();
  const text = readRegularTextOrNull(teamLessonsPath(root));
  if (text === null) return keys;
  let store;
  try {
    store = parseTeamLessonsFile(text);
  } catch {
    return keys; // A malformed LESSONS.md reads zero tags; the gate refuses it before main anyway.
  }
  const all = [...store.allRoles, ...store.sections.flatMap((s) => s.lessons)];
  for (const lesson of all) {
    for (const p of lesson.provenance) keys.add(`${p.store} ${p.id}`);
  }
  return keys;
}

function appendAssignmentNotes(
  prompt: string,
  root: string,
  role: string,
  claim: RunnerState["claim"],
  userPrompt: string | null,
): string {
  // A work instance holding a claim is told which entry is its one task (plans/parallel-work-
  // instances.md "Claims", part 4/7) — the harness picked it, so the charter's choosing step
  // is replaced. A run that dequeued a user request runs that request instead and keeps the
  // claim for the next non-request run. The range is looked up by key in the current checkout,
  // so it survives a moved section boundary.
  if (claim && userPrompt === null) {
    const range = eligibleEntries(root, role).find((e) => e.key === claim.key);
    prompt = appendPromptNote(prompt, buildAssignmentNote(claim, range, range ? missingEntryPaths(root, claim.file, range) : []));
    const merged = claim.file === "PLANS.md" ? mergedPrerequisiteRanges(root, claim.title) : [];
    if (merged.length > 0) prompt = appendPromptNote(prompt, buildMergedPrerequisitesNote(merged));
  }
  return prompt;
}

function appendWaitingPartsNote(
  prompt: string,
  root: string,
  claim: RunnerState["claim"],
  userPrompt: string | null,
): string {
  if (claim && userPrompt === null && claim.file === "PLANS.md") {
    const waiting = waitingPartRanges(root, claim.title);
    if (waiting.length > 0) prompt = appendPromptNote(prompt, buildWaitingPartsNote(waiting));
  }
  return prompt;
}

function appendHeldElsewhereNote(
  prompt: string,
  role: string,
  claim: RunnerState["claim"],
  userPrompt: string | null,
  state: RunnerState,
): string {
  if (!claim && userPrompt === null && role !== DIRECTOR_ROLE && state.heldElsewhere?.length) {
    prompt = appendPromptNote(prompt, buildHeldEntriesNote(state.heldElsewhere));
  }
  return prompt;
}

function prependRejectedReviewNote(prompt: string, role: string, rejectedReview: string | undefined): string {
  // The director builds its prompt through buildDirectorPrompt, which does not take the rejected
  // note, so the standing rejection leads its prompt here instead (a director-authored change can
  // be rejected too). Kept uniform with the authoring roles: the reasons open the run.
  if (rejectedReview !== undefined && role === DIRECTOR_ROLE) {
    prompt = prependPromptNote(prompt, rejectedReview);
  }
  return prompt;
}

function appendRunMemoryNotes(prompt: string, state: RunnerState): string {
  // Likewise a change leftover recovery discarded as unmergeable: named until the role queues
  // its next change (the discarding run itself appends it after recovery — see runOnce).
  const discard = state.conflictDiscard;
  if (discard) prompt = appendPromptNote(prompt, buildConflictDiscardNote(discard.summary, discard.attempts));
  // A fresh run after the previous run(s) were cut off at the context ceiling (the role
  // stopped resuming, or never resumed — the director re-runs its prompt fresh): the only
  // memory that the last attempt was too big for the window is this note.
  if ((state.cutOffStreak ?? 0) > 0) {
    prompt = appendPromptNote(prompt, buildCutOffNote(state.cutOffStreak ?? 0));
  }
  return prompt;
}

/** Append the shared claim/held/discard/cut-off tail — identical for a director and a role —
 * in its current order, and return the finished prompt. It delegates each note group to a
 * named module-private helper: appendAssignmentNotes (which folds in the merged-prerequisite
 * follow-up), appendWaitingPartsNote, appendHeldElsewhereNote, prependRejectedReviewNote and
 * appendRunMemoryNotes. */
function appendRunEpilogue(
  root: string,
  role: string,
  state: RunnerState,
  prompt: string,
  userPrompt: string | null,
  rejectedReview: string | undefined,
): string {
  // The shared cross-run tail every role prompt carries, ordinally: the claim assignment (with
  // its merged-prerequisite and waiting-part follow-ups), the held-elsewhere note, the
  // director's leading rejection, and the discard and cut-off run memory.
  const claim = role === DIRECTOR_ROLE ? undefined : state.claim;
  prompt = appendAssignmentNotes(prompt, root, role, claim, userPrompt);
  prompt = appendWaitingPartsNote(prompt, root, claim, userPrompt);
  prompt = appendHeldElsewhereNote(prompt, role, claim, userPrompt, state);
  prompt = prependRejectedReviewNote(prompt, role, rejectedReview);
  prompt = appendRunMemoryNotes(prompt, state);
  return prompt;
}

/** Assemble the prompt a role's next run operates on — the whole "what should this run see"
 * concern, split out of runner.ts so the runner owns only lifecycle and the prompt owns only
 * content. Returns null when the role has nothing to run this run (a director with an empty
 * inbox); `userPrompt` carries the dequeued user request — the director's, or a per-role one
 * queued by `tumwater prompt --role <id>` — back so the runner can record it as pending and
 * re-queue it if the run leaves it unfulfilled; `userPromptFile` is the queue file it came
 * from, so that bookkeeping can clean the prompt's attachments by that file's stem. */
export function assembleRunPrompt(
  { root, config, role, state, preview = false, backend }: RunPromptInput,
): { prompt: string; userPrompt: string | null; userPromptFile: string | null; promptId: string | null } | null {
  // The brief's owning file (TUMWATER.md first, README.md as the compatibility path —
  // plans/portability.md §7a/7), named in both prompt builders' rules instead of a hardcoded
  // README.md. "README.md" is the fallback for a repo with no marked file yet — the team
  // runs blind on prompts either way, so the name in the rules should still point somewhere.
  const brief = briefFile(root) ?? "README.md";
  // The project's design principles ride along in every prompt — run and director alike — so
  // all roles share one standard of taste. Empty when the repo has no PRINCIPLES.md.
  const principles = readPrinciples(root);
  // The team's shared lessons ride into every prompt the way the principles do (plans/shared-
  // lessons.md "Shared design"): the tracked LESSONS.md at the repo root, rendered as the
  // <team-lessons> block. Missing, empty, or unparseable: no block (readTeamLessons warns once).
  const teamLessons = readTeamLessons(root, role);
  // The project's resolved check (plans/portability.md §6/7): the prompt names the actual
  // verify command instead of asserting npm. Detection is a handful of stat calls — a
  // per-run recompute keeps a config edit live on the next run.
  const check = detectBuildCheck(root, config) ?? undefined;
  // The bounded actionable index every run and director prompt carries, replacing the model's
  // per-run `grep -n '^##'` map of the backlog files (BUGS.md 2026-10-06). One render serves
  // both branches; the worktree starts at main at run start, so the ranges hold then.
  const backlogIndex = renderBacklogIndexBlock(root);
  // A change rejected in review is the only cross-run memory of what was built and why it
  // failed — every run starts a fresh session, so the full reasons (with the reviewed head and
  // timestamp) ride along on the next prompt until the role's next reviewed change replaces
  // them. buildRunPrompt renders it at the very top, before the role charter, so the author
  // cannot miss it (plans/reviewer-as-role.md part 4/4). A revision run carries the reasons in
  // buildRevisionNote instead (the rejected diff is already in the worktree), so the note is
  // suppressed here exactly as it was before this part.
  const rejectedReview =
    (state.lastReview?.verdict === "reject" || state.lastReview?.verdict === "reverted") && !state.revision
      ? buildRejectedReviewNote(state.lastReview, role)
      : undefined;
  const built =
    role === DIRECTOR_ROLE
      ? buildDirectorRunPrompt(root, config, preview, backend, brief, principles, check, backlogIndex, teamLessons)
      : buildRoleRunPrompt(root, config, role, state, preview, backend, brief, principles, check, backlogIndex, rejectedReview, teamLessons);
  if (built === null) return null;
  return {
    prompt: appendRunEpilogue(root, role, state, built.prompt, built.userPrompt, rejectedReview),
    userPrompt: built.userPrompt,
    userPromptFile: built.userPromptFile,
    promptId: built.promptId,
  };
}
