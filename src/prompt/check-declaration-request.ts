import type { TumwaterConfig } from "../config/config-schema.js";
import { readJsonFile, writeJsonAtomic } from "../files/json-files.js";
import { checkDeclarationStatePath } from "../paths.js";
import { isDateInstant } from "../text/datetime.js";
import { errorMessage } from "../text/text.js";
import { buildCheckForPoll } from "../build/build-check-poll.js";
import { directorIdleSlot, submitDirectorPrompt, type DirectorRequestSeams } from "./director-slot.js";

/** The first line of every automatic check-declaration prompt the orchestrator queues the
 * director. `requestCheckDeclaration` matches a queued prompt against this prefix to keep one
 * declaration request at a time, so a test can seed a queued request by this marker alone. */
export const CHECK_DECLARATION_LEAD = "[automatic] This project declares no deterministic check; declare one:";

/** How long a declaration attempt waits before it is retried on an unchanged main. One fixed
 * default, not a config knob: a project with nothing to verify yet gets one director run a day
 * at most, and only once main has moved since the last attempt. */
export const CHECK_DECLARATION_RETRY_MS = 24 * 60 * 60 * 1000;

/** The prompt the orchestrator hands the director when the project declares no check. The
 * director is a model reading the repo, so it finds the verifying command itself (any language
 * or build tool), then declares it by one of two routes: a `test`/`typecheck`/`build` script on
 * the install root's package.json, or a `check.command` request file tumwater applies after
 * running it green. The rules say to stay out of the project's config file directly and to file
 * no backlog entry. */
export function checkDeclarationPrompt(): string {
  return (
    `${CHECK_DECLARATION_LEAD}\n` +
    `\n` +
    `tumwater runs a deterministic check after each change, and this project has none, so every ` +
    `gate is blind. Find the command that verifies this repo — its test suite, typecheck or build ` +
    `(for example \`cargo test\`, \`go test ./...\`, \`pytest\`, \`make test\`, \`npm test\`). Read its ` +
    `manifests, CI workflows and README to find it. Do not guess from the language alone.\n` +
    `\n` +
    `Declare it by one route:\n` +
    `- (1) When the install root's package.json (the nearest directory holding both a package.json ` +
    `and a node_modules directory) lacks a \`test\`, \`typecheck\` or \`build\` script, add one there. ` +
    `That is a tracked diff the review sees.\n` +
    `- (2) Otherwise write \`{ "check": { "command": "…" } }\` to \`.tumwater-config-request.json\` at ` +
    `the worktree root. Never write the project's config file directly. tumwater runs the request ` +
    `green before it applies it.\n` +
    `\n` +
    `Pick a command that passes on the tree as it is. A check that is red on main is worse than none.\n` +
    `If there is nothing to verify yet (no source, no runnable tests), change nothing and end with ` +
    `TUMWATER_NOTHING_TO_DO.\n` +
    `\n` +
    `Add no PLANS.md or BUGS.md entry for this work. In your summary, say which route you took and ` +
    `the command you declared.`
  );
}

/** The retry-gate seams on the shared director-slot seams (director-slot.ts
 * `DirectorRequestSeams`), so a test pins the retry refusal with a real clock. The no-check
 * verdict itself is the production `buildCheckForPoll`. */
interface RequestCheckDeclarationOptions extends DirectorRequestSeams {
  /** main's head sha right now; the retry gate re-requests only when it moved. */
  mainHead?: string;
  /** The clock in epoch milliseconds (default `Date.now()`). */
  now?: number;
}

/** The one verdict the orchestrator's poll turns into a request: the declaration was enqueued
 * (`requested`), or the reason it was not. A thrown enqueue is caught into `error` rather than
 * propagated, so a broken inbox can never end the poll loop — and so is a thrown attempt-record
 * write: the prompt is already queued at that point, and `requested: true` with an `error` reports
 * the record write's failure (the attempt is remembered in-process, so the retry gate stays shut
 * and the queued-prompt guard holds the episode to one assignment). */
interface CheckDeclarationRequestResult {
  requested: boolean;
  error?: string;
}

/** The attempt record `.tumwater/check-declaration.json` holds: when a declaration prompt was
 * last submitted and main's head at that moment. */
interface CheckDeclarationAttempt {
  at: number;
  head: string;
}

/** The last declaration attempt this process made per project root, held in memory beside the
 * on-disk records. A record is the durable memory; this is the process-lifetime memory for the
 * window in which its write keeps failing — without it, a missing record reopens the retry gate
 * every poll and the once-a-day-per-head promise is lost. Keyed by root: another project's
 * attempt never gates this one. */
const attemptsByRoot = new Map<string, CheckDeclarationAttempt>();

/** The retry gate: a missing or unreadable record means request now; otherwise request again only
 * when main's head differs from the recorded one and the recorded attempt is at least a day old.
 * A stamp no clock can reach reads as a missing record, not as a wait: the file is hand-editable,
 * and a hand editor's `1e400` parses to Infinity, which would make `now - at` negative forever —
 * the one day-gate would never open and the declaration prompt would be silently suppressed for
 * good. `isDateInstant` is the one home of that range test, the same guard the observer ledgers'
 * stamps read through. The newer of the record and this process's own remembered attempt wins:
 * the remembered attempt is set before every record write is tried, so a stale record left behind
 * by a write that keeps failing cannot reopen the gate every poll — and a record another process
 * wrote more recently still governs. */
function retryDue(root: string, head: string, now: number): boolean {
  const record = readJsonFile<Partial<CheckDeclarationAttempt>>(checkDeclarationStatePath(root));
  const fromRecord =
    record && typeof record.at === "number" && isDateInstant(record.at) && typeof record.head === "string"
      ? { at: record.at, head: record.head }
      : null;
  const remembered = attemptsByRoot.get(root) ?? null;
  const usable = fromRecord && (!remembered || fromRecord.at >= remembered.at) ? fromRecord : remembered;
  if (!usable) return true;
  return head !== usable.head && now - usable.at >= CHECK_DECLARATION_RETRY_MS;
}

/** Queue the director a declaration prompt when the project declares no check, at most one at
 * a time and at most once per day per main head: `false` when a check is declared (the
 * `buildCheckForPoll` verdict is non-null), when a declaration prompt is already queued, when
 * `opts.directorBusy` is true, when the director holds an unmerged pin, or when the retry gate
 * says the last attempt is too recent. Otherwise it enqueues through the production
 * `submitPrompt`, writes the attempt record, and returns `{ requested: true }`; an enqueue that
 * throws returns `{ requested: false, error }` and writes no record. An attempt-record write that
 * throws (an unwritable `.tumwater`, a full disk) returns `{ requested: true, error }` — the
 * prompt is queued, the failure is reported, and the attempt is remembered in-process so the
 * retry gate stays shut while the write keeps failing. */
export async function requestCheckDeclaration(
  root: string,
  config: TumwaterConfig,
  opts: RequestCheckDeclarationOptions = {},
): Promise<CheckDeclarationRequestResult> {
  if (buildCheckForPoll(root, config) !== null) return { requested: false };
  if (!(await directorIdleSlot(root, CHECK_DECLARATION_LEAD, opts))) {
    return { requested: false };
  }
  const head = opts.mainHead ?? "";
  const now = opts.now ?? Date.now();
  if (!retryDue(root, head, now)) return { requested: false };
  const submitted = submitDirectorPrompt(root, checkDeclarationPrompt(), opts);
  if (!submitted.ok) return { requested: false, error: submitted.error };
  attemptsByRoot.set(root, { at: now, head });
  try {
    writeJsonAtomic(checkDeclarationStatePath(root), { at: now, head } satisfies CheckDeclarationAttempt);
  } catch (err) {
    // The prompt is queued; only the retry gate's record is missing. The poll loop has no
    // catch around this step, so a throw here would end the team over bookkeeping — report
    // it instead. The in-process attempt above keeps the gate shut until the write works
    // again or the process restarts; the queued-prompt guard holds the episode meanwhile.
    return { requested: true, error: errorMessage(err) };
  }
  return { requested: true };
}
