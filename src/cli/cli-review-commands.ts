/** `tumwater reviews` — the operator-facing post-merge review
 * queue (.tumwater/state/post-review.json): list every well-formed entry in FIFO order, or the
 * same list as JSON (`--json`). It does not require a ready repo (the `cmdBacklog` rationale):
 * `readPostReviews` reads a missing, torn or hand-edited file as the well-formed subset (or `[]`),
 * so the command prints the empty line in any directory. Read-only except the one destructive
 * `--accept <n>` mode, which removes the Nth entry the operator deliberately accepts unreviewed
 * (the action the doctor's at-risk post-review row's advice names), and the `--requeue-dropped
 * --since <day>` mode, which queues again the dropped reviews the event log names. Those two
 * write paths gate with `requireReadyRepo`, so the read path adds no ready-repo requirement;
 * the read case still writes no file. */

import { FOLLOW_FLAG, JSON_FLAG, parseFollowFlag, ROLE_FLAG, modeNamed, rejectUnknownArgs, grepFlagSpec, grepValueError, statusFlagSpec } from "./cli-flag-specs.js";
import { followView, type FollowViewSeams } from "../follow.js";
import { sayJsonOrRender, say, sayJson, fail } from "../terminal.js";
import { refuseTeamWorkspace, requireReadyRepo } from "./cli-repo-gate.js";
import { parseGrepFlag, parseRoleListScope, parseStatusFlag, rejectFlagLookingValue, rejectRepeatFlag, requirePositionFlag, scanPositionArgs } from "./cli-args.js";
import { readPostReviews, type PostReview } from "../review/post-merge-review.js";
import { acceptPostReview, type AcceptPostReviewOutcome } from "../review/post-merge-review-accept.js";
import { isCalendarDay, requeueDroppedReviews } from "../review/post-merge-review-requeue.js";
import { loadConfigSafe } from "../config/config.js";
import { reviewingRuns } from "../runner/runner-state-load.js";
import { currentBranch, targetBranch } from "../git/git.js";
import {
  POST_REVIEW_STATES,
  postReviewMatchesGrep,
  postReviewState,
  renderPostReviewDetail,
  renderPostReviews,
  scopePostReviews,
  type PostReviewState,
} from "../review/post-merge-review-render.js";
import { roleInScope } from "../roles/runner-ids.js";
import { roleLabel } from "../roles/role-labels.js";
import { shortSha } from "../text/format.js";
import { validPositionRange } from "../text/phrases.js";
import { parseOneOfList } from "../text/suggest.js";

/** The missing-value wording of `reviews --status` (shared by the gate's statusFlagSpec and
 * parseStatusFlag's own fail, so the two cannot drift). */
const REVIEWS_STATUS_VALUE_ERROR = "reviews --status needs a value";

/** The missing-value wording of `reviews --grep` (shared by the gate's grepFlagSpec and
 * parseGrepFlag's own fail, so the two cannot drift). */
const REVIEWS_GREP_VALUE_ERROR = grepValueError("reviews");

/** Parse a `--status` value: a comma list of post-merge review states, deduplicated in
 * first-seen order, accepting only `POST_REVIEW_STATES` members. The first unknown piece fails
 * naming the accepted states, mirroring parseHistoryResultList's gotSuffix/typoSuffix shape. */
function parseReviewStatusList(raw: string): PostReviewState[] {
  if (raw === "") fail(REVIEWS_STATUS_VALUE_ERROR);
  const parsed = parseOneOfList(
    raw,
    [...POST_REVIEW_STATES],
    "reviews --status",
    (piece) =>
      (POST_REVIEW_STATES as readonly string[]).includes(piece) ? (piece as PostReviewState) : null,
  );
  if (!parsed.ok) fail(parsed.reason);
  if (parsed.values.length === 0) fail(REVIEWS_STATUS_VALUE_ERROR);
  return parsed.values;
}

/** `tumwater reviews [-f/--follow] [--json]`: the post-merge review queue, oldest first.
 * `-f/--follow` repaints the queue every couple of seconds until Ctrl+C or the process that
 * started it exits, so a backgrounded follow does not outlive its parent (the same rule
 * `queue -f` uses). */
export async function cmdReviews(root: string, args: string[], seams: FollowViewSeams = {}): Promise<void> {
  // `--requeue-dropped` is checked first, so an invocation that names it alongside --show or
  // --accept is refused by the requeue branch's own wording.
  if (modeNamed(args, "--requeue-dropped")) {
    await cmdReviewsRequeueDropped(root, args);
    return;
  }
  // `tumwater reviews --show <n>` and `--accept <n>` are the read-only command's edge modes:
  // route them to their own branches before the read gate, so neither leaks into the view
  // parsing. --show is checked first so an invocation that names both refuses --accept by
  // name (its unconsumed token) rather than letting the destructive branch run. A
  // `--show`/`--accept` token in --grep's value slot is the pattern, not the mode: routing
  // on it would make `reviews --grep --show` or `reviews --grep --accept` fail with that
  // mode's missing-position error instead of filtering (the same guard cmdQuarantine uses).
  if (modeNamed(args, "--show")) {
    await cmdReviewsShow(root, args);
    return;
  }
  if (modeNamed(args, "--accept")) {
    await cmdReviewsAccept(root, args);
    return;
  }
  rejectUnknownArgs("reviews", args, [ROLE_FLAG, statusFlagSpec(REVIEWS_STATUS_VALUE_ERROR), grepFlagSpec(REVIEWS_GREP_VALUE_ERROR), JSON_FLAG, FOLLOW_FLAG]);
  refuseTeamWorkspace(root);
  // --grep keeps only the entries whose role, role label, commit, summary, body, a rejection
  // reason or the last failure contains the text, case-insensitively. Every later scan goes
  // over `rest` — the args with the --grep value token removed — so a pattern spelled like a
  // flag (`--grep --status`) is searched as text and never read as a flag.
  const { rest, pattern } = parseGrepFlag(args, REVIEWS_GREP_VALUE_ERROR);
  const follow = parseFollowFlag(rest, "reviews --json");
  // `--role` keeps only the listed roles' entries (a base id taking its instances too) under
  // their whole-queue positions, so `--accept <n>` still addresses the position the unscoped
  // read prints. Absent a ready config `parseRoleListScope` falls back to the built-in catalog.
  const roles = parseRoleListScope(root, rest);
  const { raw: statusRaw } = parseStatusFlag(rest, REVIEWS_STATUS_VALUE_ERROR);
  // Validate the state list once, before the follow branch: a bad `--status` value must fail
  // like the one-shot read, not become a follow whose every frame throws and is skipped.
  const states = statusRaw === null ? null : parseReviewStatusList(statusRaw);
  // The scoped read shared by the follow and the one-shot branches, so the render's age and
  // the scope text share one clock read and each follow frame re-reads the queue file.
  const readScoped = (): { entries: PostReview[]; scope: { roles: readonly string[]; positions: readonly number[]; total: number; filter?: string } | undefined } => {
    // The `reviewing` state rides the runners' state, not the queue file (plans/review-as-run.md
    // part 4/5): each entry a runner is reviewing right now carries `reviewingBy` — the runner's
    // id and the run's start stamp — from the same whole-team scan the status payload reads,
    // so `--status reviewing` filters to it, the list's label names the runner and the elapsed,
    // and the JSON rows carry the annotation — under every read, scoped or not.
    const reviewing = reviewingRuns(root);
    const whole = readPostReviews(root).map((e) => {
      const run = reviewing.get(e.commit);
      return run === undefined ? e : { ...e, reviewingBy: run };
    });
    // The active clauses in the fixed order the header prints: --role, --status, --grep.
    const filterText = [
      roles ? `--role ${roles.join(",")}` : "",
      states === null ? "" : `--status ${states.join(",")}`,
      pattern === null ? "" : `--grep ${pattern}`,
    ]
      .filter(Boolean)
      .join(" ");
    const keep = (e: PostReview) =>
      (!roles || roleInScope(e.role, roles)) &&
      (states === null || states.includes(postReviewState(e))) &&
      (pattern === null || postReviewMatchesGrep(e, pattern));
    if (states === null && pattern === null) {
      // No status or grep clause: the pre-grep shape stays byte-identical — --role alone passes
      // no filter text (the renderer synthesizes `--role <ids>` itself), and an unscoped read
      // renders whole.
      if (!roles) return { entries: whole, scope: undefined };
      const scoped = scopePostReviews(whole, roles, keep);
      return { entries: scoped.entries, scope: scoped.scope };
    }
    // A status or grep clause is active: scope even a grep-only read (roles=[]) so the kept
    // entries keep their whole-queue numbers and the renderer's filtered header and no-match
    // line work unchanged, naming every active clause in the filter text.
    const scoped = scopePostReviews(whole, roles ?? [], keep, filterText);
    return { entries: scoped.entries, scope: scoped.scope };
  };
  if (follow) {
    // Each frame re-reads the queue file and reads the clock once, so an entry that appears,
    // ages toward the failure limit, or leaves when its repair merges shows in the next
    // repaint — the same per-frame read `queue -f` uses.
    await followView(() => {
      const { entries, scope } = readScoped();
      return renderPostReviews(entries, scope, Date.now());
    }, seams);
    return;
  }
  const { entries, scope } = readScoped();
  // The JSON rows are the list's rows: each kept entry carries its 1-based whole-queue number
  // (scope.positions when a filter is active, else its FIFO index) — the number the list
  // prints and `--show <n>`/`--accept <n>` address, kept even when --role/--status/--grep
  // narrow the list, so a script can read a row and act on its number. The text render keeps
  // the raw entries and scope, so the list output is unchanged.
  const positioned = entries.map((entry, i) => ({
    position: scope ? (scope.positions[i] ?? i + 1) : i + 1,
    ...entry,
  }));
  sayJsonOrRender(rest, { pending: positioned }, () => renderPostReviews(entries, scope, Date.now()));
}

/** The `tumwater reviews --requeue-dropped --since <YYYY-MM-DD>` branch (BUGS.md): queue again the
 * post-merge reviews the event log records as dropped from `since` (a local calendar day) on, for
 * commits on main that the queue does not hold. `--since` is required and validated before any
 * write; `--json` prints the result object. The modes that scope or address a read or another
 * mode are refused by name, so a mixed invocation changes nothing. */
async function cmdReviewsRequeueDropped(root: string, args: string[]): Promise<void> {
  const json = args.includes("--json");
  const sinceAt = args.indexOf("--since");
  const since = sinceAt >= 0 ? args[sinceAt + 1] : undefined;
  const usage = "usage: tumwater reviews --requeue-dropped --since <YYYY-MM-DD>";
  if (since === undefined) fail(`--requeue-dropped needs --since <YYYY-MM-DD> (${usage})`);
  if (!isCalendarDay(since)) fail(`--since needs a YYYY-MM-DD day, got "${since}" (${usage})`);
  const rest = args.filter((arg, i) => arg !== "--requeue-dropped" && arg !== "--json" && i !== sinceAt && i !== sinceAt + 1);
  if (["--role", "--status", "--grep", "--show", "--accept"].some((flag) => rest.includes(flag)))
    fail("reviews --requeue-dropped does not combine with --role, --status, --grep, --show or --accept");
  rejectUnknownArgs("reviews", rest, []);
  await requireReadyRepo(root);
  const loaded = loadConfigSafe(root);
  const mainBranch = targetBranch(loaded.config?.baseBranch, await currentBranch(root));
  const result = await requeueDroppedReviews(root, since, mainBranch);
  if (json) {
    sayJson(result);
    return;
  }
  say(`queued ${result.queued} dropped post-merge reviews from ${since}`);
  say(`skipped ${result.skipped.alreadyQueued} already in the queue`);
  say(`skipped ${result.skipped.notOnMain} not on main`);
  say(`skipped ${result.skipped.unresolved} with an unresolved short sha`);
}

/** Peel the optional `--expect-commit <sha>` guard from an accept invocation, leaving the args
 * for scanPositionArgs. At most once; a missing or empty value names the fix, and a flag-shaped
 * value names the slipped flag. */
function scanExpectCommit(args: string[]): { expectCommit: string | null; rest: string[] } {
  let expectCommit: string | null = null;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--expect-commit") {
      rejectRepeatFlag(expectCommit !== null, "--expect-commit");
      const raw = args[++i];
      if (raw === undefined || raw === "")
        fail("--expect-commit needs a commit (usage: tumwater reviews --accept 1 --expect-commit <sha>)");
      rejectFlagLookingValue("--expect-commit", raw);
      expectCommit = raw;
      continue;
    }
    if (arg.startsWith("--expect-commit="))
      fail(`${arg} is not accepted — give the value as a separate token: \`--expect-commit <sha>\``);
    rest.push(arg);
  }
  return { expectCommit, rest };
}

/** The `tumwater reviews --accept <n>` branch (PLANS.md): remove the Nth pending post-merge
 * review `tumwater reviews` lists, accepting the commit unreviewed at the operator's request.
 * Parsed the way the departed `queue --cancel` was: `--accept <n>` the one valued flag,
 * `--json` the one boolean (at most once), `--help`/`-h` tolerated, anything else refused. An
 * optional `--expect-commit <sha>` pins the position to the commit the list printed. An
 * out-of-range position fails naming the current depth; an entry whose repair already merged
 * (`fixed`) is refused. A rejected entry waits on nothing and is accepted like any pending one. */
async function cmdReviewsAccept(root: string, args: string[]): Promise<void> {
  const { expectCommit, rest: withoutExpect } = scanExpectCommit(args);
  const { json, position: scanned, rest } = scanPositionArgs(withoutExpect, "--accept", "--accept 2");
  // The vocabulary an accept invocation accepts is exactly --accept and --json, both consumed
  // above; --role is refused by name: accept addresses a
  // whole-queue position `tumwater reviews` printed, and a scoped read must never renumber it.
  if (rest.includes("--role") || rest.includes("--status") || rest.includes("--grep")) fail("reviews --accept accepts by whole-queue position from `tumwater reviews`; --role, --status and --grep scope a read only — drop them");
  // Everything else is refused with the generic wording, so `--bogus` is named.
  rejectUnknownArgs("reviews", rest, []);
  const position = requirePositionFlag("reviews", "--accept", scanned);
  await requireReadyRepo(root);
  const outcome: AcceptPostReviewOutcome = acceptPostReview(root, position, expectCommit ?? undefined);
  if (outcome.status === "out-of-range") {
    const range = validPositionRange(outcome.depth);
    fail(`no post-merge review at position ${position} (post-merge review queue holds ${outcome.depth})${range}`);
  }

  if (outcome.status === "identity-mismatch") {
    fail(`post-merge review ${position} is now ${roleLabel(outcome.role)} ${shortSha(outcome.commit)} — the list changed since you read it; nothing changed`);
  }
  if (outcome.status === "settled") {
    fail(`post-merge review ${position} already merged its fix on main — nothing to accept`);
  }
  if (json) {
    sayJson({ accepted: { role: outcome.role, commit: outcome.commit, summary: outcome.summary } });
  } else {
    say(`accepted post-merge review entry ${position} unreviewed: ${roleLabel(outcome.role)} ${shortSha(outcome.commit)} — ${outcome.summary}`);
  }
}

/** The `tumwater reviews --show <n>` branch (PLANS.md): print the Nth pending post-merge
 * review `tumwater reviews` lists, in full — the summary the list squashes to 80 characters
 * and the rejection reasons it squashes to 60, the commit body the list never prints, and the
 * failed-run count with the last failure's whole text — so an operator can read why a landed
 * commit was turned back without opening `post-review.json`. Read-only and needing no ready
 * repo (the list's rationale): `readPostReviews` reads a missing, torn or hand-edited file as
 * the well-formed subset. Parsed the way `cmdReviewsAccept` parses `--accept`: `--show <n>`
 * the one valued flag, `--json` the one boolean (at most once), `--help`/`-h` tolerated,
 * anything else refused through `rejectUnknownArgs` so `--accept`, `-f/--follow`, `--role`
 * and `--status` are named by the refusal. An out-of-range position fails naming the current
 * depth; the entry object `--json` prints is the same normalized shape `reviews --json`
 * carries, so no field is squashed. */
async function cmdReviewsShow(root: string, args: string[]): Promise<void> {
  const { json, position: scanned, rest } = scanPositionArgs(args, "--show", "--show 2");
  const position = requirePositionFlag("reviews", "--show", scanned);
  // The vocabulary a show invocation accepts is exactly --show and --json, both consumed
  // above; every other token (--accept, -f/--follow, --role, --status, an unknown flag) is
  // refused by name, the same way cmdReviewsAccept's rejectUnknownArgs refuses its rest.
  rejectUnknownArgs("reviews", rest, []);
  refuseTeamWorkspace(root);
  const entries = readPostReviews(root);
  if (position > entries.length) {
    const range = validPositionRange(entries.length);
    fail(`no post-merge review at position ${position} (post-merge review queue holds ${entries.length})${range}`);
  }
  const entry = entries[position - 1]!;
  if (json) {
    // The same `position` the list's pending rows carry, so `--show <n> --json` prints an
    // object of the list's row shape — a script can read it and address it by that number.
    sayJson({ position, ...entry });
  } else {
    say(renderPostReviewDetail(entry, position, Date.now()));
  }
}
