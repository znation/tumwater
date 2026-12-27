/** The CLI layer of `tumwater prompt` — the steering-prompt command: submit a prompt to the
 * director (default) or one role's queue, `--list` what is queued with per-role position
 * numbering, or `--cancel <n>` a queued prompt by position. Split out of
 * cli-operator-commands.ts because this command is not a team-control marker: its
 * sibling commands there ride the operator-intent marker protocol, while this command drives
 * the durable per-role queues (src/inbox/inbox.ts) through the inbox-cancel, inbox-edit, and
 * operator-intent helpers, each with its own broken-config policy — so the command lives
 * beside the queue module it drives. The team-side half — the dequeue and requeue a role
 * performs — is inbox.ts and pending-prompt.ts. */
import { fail, say, sayJson, stderrLine } from "../terminal.js";
import path from "node:path";
import { parsePromptArgs } from "../cli/cli-command-args.js";
import {
  type CancelOutcome,
  type ListedCancelOutcome,
  type ListedQueueMiss,
  cancelListedPrompt,
  cancelRolePrompt,
  resolveListedQueue,
} from "./inbox-cancel.js";
import {
  type EditOutcome,
  type ListedEditOutcome,
  type PromptDeferralEdit,
  editListedPrompt,
  editQueuedFile,
  editRolePrompt,
  readQueuedPromptBody,
} from "./inbox-edit.js";
import { movePromptToBottom, movePromptToTop } from "./inbox-top.js";
import { editInEditor } from "../editor.js";
import { listWideScope, queuedAgeSuffix, queuedFileAtPosition, promptPreview, queuedListRows, queuedRowsMatching, renderQueuedList, type QueuedListRow } from "./inbox.js";
import { durationLabel } from "../text/duration.js";
import { failFollowJsonRival, parseRoleListFlag } from "../cli/cli-args.js";
import { followView, type FollowViewSeams } from "../follow.js";
import { knownRoleIds, knownRoleIdsCached, loadConfig } from "../config/config.js";
import { errorMessage } from "../text/text.js";
import { listChangedSentence, plural, validPositionRange } from "../text/phrases.js";
import { readPromptImageFiles, type PromptImageInput } from "./inbox-attachments.js";
import { DIRECTOR_ROLE, unknownRoleMessage } from "../roles/roles.js";
import { submitRolePromptAndWake } from "../operator/operator-intent.js";
import { DIRECTOR_PROMPT_MAX_CHARS, imagePromptGuidance } from "./inbox-submit.js";
import { roleLabel } from "../roles/role-labels.js";
import { canonicalRoleId } from "../roles/legacy-role-ids.js";
import { roleInScope } from "../roles/runner-ids.js";

/** Fail with the ambiguity or miss message of a list-wide position resolution, else return
 * the resolved value narrowed. Shared by sayListedOutcome and the editor form so the wordings
 * cannot drift. */
function failQueueMiss<T extends { status: string }>(listed: T | ListedQueueMiss, position: number): T {
  if (isQueueMiss(listed)) {
    if (listed.status === "ambiguous") {
      fail(`position ${position} is in more than one role's inbox (${listed.roles.join(", ")}) — name one with --role <id>`);
    }
    // `queued` is the longest queue's length — the highest position any role's numbering can
    // reach — so a miss names it as the valid range (the shared tail; empty: no range).
    const range = validPositionRange(listed.queued);
    fail(`no prompt at position ${position} (longest inbox holds ${listed.queued})${range}`);
  }
  return listed;
}

/** Resolve a list-wide position to the single role holding it, failing on ambiguity or miss.
 * The no-`--role` resolution the cancel/edit/top branches each make, shared so the three
 * verbs cannot drift from one another or from sayListedOutcome's wordings. */
function resolveListedRole(root: string, position: number): string {
  return failQueueMiss(resolveListedQueue(root, listWideScope(root), position), position).role;
}

/** Whether a list-wide outcome is one of the two miss shapes — the guard that narrows the
 * miss fields (`roles`, `queued`) without a cast. */
function isQueueMiss(listed: { status: string }): listed is ListedQueueMiss {
  return listed.status === "ambiguous" || listed.status === "missing";
}

/** The shared tail of the list-wide cancel/edit branches: report an ambiguity (naming the
 * rival roles, with the `--role` escape hatch) or a miss (carrying the length of the longest
 * queue, the highest position numbering any role can hold), else render the resolved outcome
 * through sayPromptOutcome. One helper so the
 * two verbs' handling of the miss shapes cannot drift. */
function sayListedOutcome(listed: ListedCancelOutcome | ListedEditOutcome, position: number, json: boolean, reply?: DeferralReply): void {
  const found = failQueueMiss(listed, position);
  sayPromptOutcome(position, found.role, found.outcome, true, json, reply);
}

/** Run one role-targeted queue verb (cancelRolePrompt/editRolePrompt) for a `--role`-scoped
 * command: a thrown failure (a broken config, an unwritable queue) exits through fail with
 * its message, a success returns the verb's outcome for the caller to render. One helper so
 * the cancel and edit branches' broken-config policy cannot drift. */
function runRolePromptCommand<O extends CancelOutcome | EditOutcome>(
  root: string,
  role: string,
  position: number,
  verb: (root: string, role: string, position: number) => O,
): O {
  try {
    return verb(root, role, position);
  } catch (err) {
    return fail(errorMessage(err));
  }
}

/** The two guard outcomes every position-keyed queue verb's writer answers before any resolved
 * reply: "gone" — the role dequeued between listing and the write, a normal race — and
 * "moved" — the `--expect-id` seen-identity guard found a different prompt's id at the
 * position, the guard's refusal. CancelOutcome, EditOutcome and ReorderOutcome each carry
 * both, so one shape names them for all four verbs (cancel, edit, top, bottom). */
type QueueGuardOutcome = { status: "gone" } | { status: "moved"; promptId: string };

/** Render one outcome's two guard outcomes and report whether it was one: gone prints the
 * shared gone line — or its `--json` acknowledgement — and exited clean; moved fails with the
 * shared moved sentence, exit 1, in prose and `--json` alike (a refusal is a refusal), the
 * writer having left the queue untouched. The predicate narrows the caller's outcome past both
 * guard shapes, so the resolved reply renders only a resolved outcome. One home so the four
 * verbs' replies cannot drift on the gone wording, its acknowledgement, or the moved refusal. */
function sayQueueGuardOutcome<O extends CancelOutcome | EditOutcome | ReorderOutcome>(
  position: number,
  role: string,
  outcome: O,
  json: boolean,
): outcome is QueueGuardOutcome & O {
  if (outcome.status === "gone") {
    if (json) sayJson({ position, role, status: "gone" });
    else sayPromptGone(position, role);
    return true;
  }
  if (outcome.status === "moved") {
    fail(listChangedSentence("prompt", position, outcome.promptId));
  }
  return false;
}

/** The user-facing reply for one resolved cancel or edit — the four branches of cmdPrompt's
 * cancel and edit modes (list-wide and `--role`-scoped each): a concurrent dequeue is a normal
 * race, not an error, so it is reported and exited clean; a resolved one previews the text it
 * removed (a cancel's `text`) or wrote (an edit's `newText`). When `labelRole` the line names
 * the role — the no-`--role` command resolves across every role, so its output must say where
 * the prompt went — while a `--role`-scoped command already names it in the user's own
 * command. `json` prints one acknowledgement object in place of the prose line instead: the
 * resolved role, the addressed position, the status (`cancelled`/`edited`/`topped`,
 * `noChange` for a bare edit whose buffer was unchanged, `gone` for a concurrent dequeue) and
 * the same preview the prose line shows (absent for `gone`/`noChange`), so a script can steer
 * a list-wide position without parsing prose. `reply` (an edit given `--at`) adds the delivery
 * time: the prose line ends ` — delivers in <delay>` or ` — delivers now`, and `--json` adds
 * `notBefore`. The two guard outcomes — the dequeue's gone and the seen-identity guard's
 * moved — are rendered by sayQueueGuardOutcome, which also narrows this outcome past them.
 * One helper so the cancel and edit wordings cannot drift. */
function sayPromptOutcome(position: number, role: string, outcome: CancelOutcome | EditOutcome, labelRole: boolean, json: boolean, reply?: DeferralReply): void {
  if (sayQueueGuardOutcome(position, role, outcome, json)) return;
  // A resolved cancel carries the removed text; a resolved edit carries what it wrote.
  const text = outcome.status === "cancelled" ? outcome.text : outcome.newText;
  if (json) {
    // The acknowledgement object: the resolved role, the addressed position, the outcome's
    // status and exactly the preview the prose line prints, plus the delivery time when given.
    const payload: Record<string, unknown> = { position, role, status: outcome.status, preview: promptPreview(text) };
    if (reply !== undefined) payload.notBefore = reply.notBefore;
    sayJson(payload);
    return;
  }
  const label = labelRole ? `${outcome.status} (${role})` : outcome.status;
  say(`${label}: ${promptPreview(text)}${deferralReplySuffix(reply)}`);
}

/** The delivery time an edit reports when its `--at` was given: `notBefore` is the epoch ms the
 * prompt now delivers at (null once cleared), and `delayMs` is the typed delay the prose names —
 * durationLabel of the remaining time on a later clock would read `1h59m59s`, not `2h`. */
interface DeferralReply {
  notBefore: number | null;
  delayMs: number;
}

/** The deferral an `--edit` writes for its parsed `--at`: absent keeps the entry's own marker,
 * `now` (zero) clears it, and a delay sets the same `Date.now() + atDelayMs` submit computes.
 * The reply is present only when `--at` was given, so a deferral-less edit's reply is unchanged. */
function editDeferralFor(atDelayMs: number | null): { deferral: PromptDeferralEdit; reply?: DeferralReply } {
  if (atDelayMs === null) return { deferral: { mode: "keep" } };
  if (atDelayMs === 0) return { deferral: { mode: "deliver" }, reply: { notBefore: null, delayMs: 0 } };
  const atMs = Date.now() + atDelayMs;
  return { deferral: { mode: "defer", atMs }, reply: { notBefore: atMs, delayMs: atDelayMs } };
}

/** The prose tail a reply adds to the edited line: nothing without `--at`, ` — delivers now` for
 * a cleared deferral, ` — delivers in <duration>` for a set one. */
function deferralReplySuffix(reply: DeferralReply | undefined): string {
  if (reply === undefined) return "";
  return reply.delayMs === 0 ? " — delivers now" : ` — delivers in ${durationLabel(reply.delayMs)}`;
}

/** The gone-case tail shared by every resolved queue-verb reply: a concurrent dequeue is a
 * normal race, not an error, so report it and exit clean, naming the role that took the
 * prompt. One helper so the cancel, edit and top verbs' gone wording cannot drift. */
function sayPromptGone(position: number, role: string): void {
  say(`prompt ${position} is no longer in the inbox — ${roleLabel(role)} already took it`);
}

/** The resolved result of a reorder: the one shape TopOutcome and BottomOutcome share — a
 * `status` naming the done action, with the moved prompt's one-line preview, `gone` when the
 * role dequeued it between listing and move, or `moved` when the seen-identity guard found a
 * different prompt's id at the position. */
type ReorderOutcome = { status: "topped" | "bottomed"; preview: string } | { status: "gone" } | { status: "moved"; promptId: string };

/** The user-facing reply for one resolved top or bottom: a concurrent dequeue is a normal race,
 * not an error, so it is reported and exited clean; a resolved one previews the moved prompt.
 * When `labelRole` the line names the role — the no-`--role` command resolves across every role,
 * so its output must say where the prompt moved — while a `--role`-scoped command already names
 * it in the user's own command. `verb` is the prose past tense ("topped" or "moved to the back")
 * and is also the --json acknowledgement's `status`; `json` prints the same acknowledgement
 * object sayPromptOutcome prints (the outcome's own preview, which is exactly what the prose
 * line shows). The two guard outcomes are rendered by sayQueueGuardOutcome, which also
 * narrows this outcome past them. One helper so the two reorder verbs' contract cannot
 * drift. */
function sayReorderOutcome(position: number, role: string, outcome: ReorderOutcome, verb: string, labelRole: boolean, json: boolean): void {
  if (sayQueueGuardOutcome(position, role, outcome, json)) return;
  if (json) {
    sayJson({ position, role, status: outcome.status, preview: outcome.preview });
    return;
  }
  say(labelRole ? `${verb} (${role}): ${outcome.preview}` : `${verb}: ${outcome.preview}`);
}

/** Read and validate an `--attach <path>` list into the GUI's image input shape, through the
 * shared throwing core both surfaces use (readPromptImageFiles in inbox-attachments.ts), with
 * each failure exiting through `fail` with the same messages the enqueue branch always
 * raised — so the enqueue and `--edit` forms share one definition and cannot drift. */
function readPromptImages(paths: readonly string[]): PromptImageInput[] {
  try {
    return readPromptImageFiles(paths);
  } catch (err) {
    return fail(errorMessage(err));
  }
}

/** The list-wide rows a `--role` scope keeps: a base role id takes its instances too, so
 * `--role feature` keeps `feature-2`'s rows. Sections keep their own runner ids and numbering. */
function scopedListRows(rows: QueuedListRow[], listRoles: string[] | null): QueuedListRow[] {
  return listRoles === null ? rows : rows.filter((row) => roleInScope(row.role, listRoles));
}

/** `--list`'s one frame: filter the list-wide rows by the already-parsed `--role a,b` scope
 * and `--grep`, then render the prose list or one of the empty/no-match lines, reading the
 * clock per frame so positions and ages match what a fresh `prompt --list` would print.
 * `--role a,b` filters the list-wide rows, so section order and each section's own numbering
 * stay what `--cancel <n> --role <id>` takes. One payload, two shapes: the prose render and
 * the --json output both come from the same array, so the per-role positions --cancel
 * consumes can never disagree with the data a script reads. */
function promptListFrame(root: string, listRoles: string[] | null, grep: string | null, validIds: string[]): string {
  const scoped = scopedListRows(queuedListRows(root, null, validIds), listRoles);
  const prompts = queuedRowsMatching(scoped, grep ?? null);
  if (prompts.length === 0 && scoped.length > 0) {
    return `no queued prompt matches "${grep}"`;
  }
  if (prompts.length === 0) {
    return listRoles === null
      ? "every inbox is empty"
      : listRoles.length === 1
        ? `${roleLabel(listRoles[0]!)}'s inbox is empty`
        : `every listed inbox is empty (${listRoles.join(", ")})`;
  }
  return renderQueuedList(prompts, Date.now(), DIRECTOR_PROMPT_MAX_CHARS);
}

/** The whole-inbox view: the CLI's `prompt --list` path over the cached, never-throwing id
 * set, so a transiently broken tumwater.json cannot take it down — an optional `--role` scope
 * (a base id includes its instances), and an optional `--grep` pattern, both narrowing the
 * list-wide rows while keeping their unfiltered positions and sections (the same no-match and
 * empty-scope lines the CLI prints, including `qa's inbox is empty` and `every listed inbox is
 * empty (feature, qa)`). One renderer and one empty string, so a surface answering this (the
 * ACP session's `/inbox`) cannot drift from the CLI's on order, numbering, the age/countdown
 * wording or the size bracket. */
export function renderWholeInbox(root: string, pattern: string | null = null, roles: readonly string[] | null = null): string {
  return promptListFrame(root, roles === null ? null : [...roles], pattern, knownRoleIdsCached(root));
}

/** `--list` mode — the list-mode dispatcher: `-f/--follow` repaints the same view every
 * couple of seconds until Ctrl+C or the parent process exits (the followView family),
 * composing with `--role` and `--grep` and refusing `--json` (a live view is one repainted
 * document, not one snapshot); without it the one-shot prose or --json print, unchanged. One
 * helper so `--list`'s rules are found by name. */
function runPromptList(root: string, args: string[], json: boolean, grep: string | null, validIds: string[], follow: boolean, seams: FollowViewSeams): Promise<void> | void {
  if (follow && json) {
    failFollowJsonRival("prompt --json");
  }
  const listRoles = parseRoleListFlag(args, validIds);
  if (follow) {
    return followView(() => promptListFrame(root, listRoles, grep, validIds), seams);
  }
  if (json) {
    // An empty queue still prints the document, the history --json empty-rows precedent.
    const scoped = scopedListRows(queuedListRows(root, null, validIds), listRoles);
    sayJson({ prompts: queuedRowsMatching(scoped, grep ?? null) });
    return;
  }
  say(promptListFrame(root, listRoles, grep, validIds));
}

/** `--cancel <n>` mode — remove a queued prompt by position, list-wide or `--role`-scoped. One
 * helper so `--cancel`'s rules are found by name. An optional `expectId` is the
 * seen-identity guard's flag: a position now holding a different prompt refuses with the
 * shared moved sentence and retracts nothing. */
function runPromptCancel(root: string, position: number, role: string | null, json: boolean, expectId: string | null): void {
  if (role === null) {
    // No --role: the position addresses what --list shows — its per-role sections, each
    // numbered from 1 (the director first, then the roles in catalog order). Resolve across
    // that scope: one role holding the position cancels there, several are ambiguous (the
    // list itself shows two "N." lines), none is a miss. The output names the role, since
    // the caller scoped nothing.
    sayListedOutcome(cancelListedPrompt(root, listWideScope(root), position, expectId ?? undefined), position, json);
    return;
  }
  const target = role ?? DIRECTOR_ROLE;
  sayPromptOutcome(
    position,
    target,
    runRolePromptCommand(root, target, position, (r, scopedRole, p) => cancelRolePrompt(r, scopedRole, p, expectId ?? undefined)),
    false,
    json,
  );
}

/** Run the CLI's image-input gate for one `prompt` surface. Shared by the submit and
 * --edit forms so the refusal promise holds across every CLI attach surface: an image no
 * configured model can read is refused (fail) before a byte is written, and a role that
 * reroutes a blind read is told where the prompt will run. With `json` the advisory rides
 * stderr, so stdout stays the one acknowledgement object the caller parses. */
function runPromptImageGate(root: string, target: string, json = false): void {
  const guidance = imagePromptGuidance(root, target);
  if (guidance.refusal) fail(guidance.refusal);
  if (guidance.notice === undefined) return;
  // say() sanitizes terminal controls; the notice carries config-written role/model ids, so
  // the stderr twin keeps the same boundary rather than writing them raw.
  if (json) stderrLine(guidance.notice);
  else say(guidance.notice);
}

/** The `--edit` attachment phase: read the `--attach` image list (undefined when there is
 * none) and run the image-input gate under the role the edit targets — the position's
 * resolved role when no `--role` narrows it. */
function readEditAttachments(root: string, position: number, attachPaths: string[], role: string | null, json: boolean): PromptImageInput[] | undefined {
  // The same broken-config policy and list-wide resolution as cancel, one verb over: the
  // file's new content rides the same queue file (position, enqueue stamp, and — without
  // --at — the pending deferral kept), and a concurrent dequeue reports gone and exits clean. An
  // `--attach` list is read through the same helper the enqueue form uses and appended to
  // the prompt's images in place.
  const images = attachPaths.length > 0 ? readPromptImages(attachPaths) : undefined;
  // Image-input gate, `--edit`'s twin of the submit branch below (plans/image-input.md
  // "Attachments", part 5/5): editing an attachment into a queued prompt is the same
  // run-time discovery the submit gate prevents, so the refusal promise holds across every
  // CLI attach surface — an image no configured model can read is refused before a byte is
  // written, and a role that reroutes a blind read is told where the prompt will run. The
  // target role is resolved first (the same resolution the verb below makes) so the gate can
  // name it.
  if (images !== undefined && images.length > 0) {
    const targetRole = role ?? resolveListedRole(root, position);
    runPromptImageGate(root, targetRole, json);
  }
  return images;
}

/** The bare `--edit <n>` arm: resolve the role, read the queued body by file name (so a
 * concurrent dequeue reports gone), open it in the editor and write the result back —
 * unchanged, emptied or edited — with the carried `images` and the parsed `--at` deferral. An
 * untouched buffer is a no-op only when `--at` is absent too: `--at` alone still writes. An
 * optional `expectId` is the seen-identity guard's flag: the editor opens first and the write
 * refuses at the guard when the queue moved during the session — the buffer discarded, the
 * shared moved sentence naming the prompt now at the position, nothing written. */
function editBareQueuedPrompt(root: string, position: number, role: string | null, images: PromptImageInput[] | undefined, atDelayMs: number | null, json: boolean, expectId: string | null): void {
  // Bare `--edit <n>`: open the prompt's body in the editor. The role is resolved first
  // and the write goes by file name, so a dequeue while the editor is open reports gone
  // instead of editing the neighbour that shifted into the position.
  const targetRole = role ?? resolveListedRole(root, position);
  let name: string;
  let body: string | null;
  try {
    name = path.basename(queuedFileAtPosition(root, targetRole, position));
    body = readQueuedPromptBody(root, targetRole, name);
  } catch (err) {
    return fail(errorMessage(err));
  }
  if (body === null) {
    sayPromptOutcome(position, targetRole, { status: "gone" }, role === null, json);
    return;
  }
  const after = editInEditor(body, "prompt.md");
  // An emptied buffer is an abort, not a blank prompt: the queue would otherwise hold a
  // prompt with no text, which the enqueue forms refuse.
  if (after.trim() === "" && body.trim() !== "") fail("the edited prompt is empty; nothing changed (use --cancel <n> to drop it)");
  if (after.trim() === body.trim() && images === undefined && atDelayMs === null) {
    if (json) sayJson({ position, role: targetRole, status: "noChange" });
    else say(`prompt ${position} unchanged`);
    return;
  }
  const { deferral, reply } = editDeferralFor(atDelayMs);
  try {
    sayPromptOutcome(position, targetRole, editQueuedFile(root, targetRole, name, after, images, deferral, expectId ?? undefined), role === null, json, reply);
  } catch (err) {
    fail(errorMessage(err));
  }
}

/** The typed `--edit <n> <text>` / `--file` arm: the list-wide `editListedPrompt` path when
 * no `--role`, else the role-scoped `editRolePrompt` command, with the carried `images` and the
 * parsed `--at` deferral. An optional `expectId` is the seen-identity guard's flag, riding
 * through to the writer's compare. */
function editTypedQueuedPrompt(root: string, position: number, text: string, role: string | null, images: PromptImageInput[] | undefined, atDelayMs: number | null, json: boolean, expectId: string | null): void {
  const { deferral, reply } = editDeferralFor(atDelayMs);
  if (role === null) {
    sayListedOutcome(editListedPrompt(root, listWideScope(root), position, text, images, deferral, expectId ?? undefined), position, json, reply);
    return;
  }
  const target = role ?? DIRECTOR_ROLE;
  sayPromptOutcome(
    position,
    target,
    runRolePromptCommand(root, target, position, (r, scopedRole, p) => editRolePrompt(r, scopedRole, p, text, images, deferral, expectId ?? undefined)),
    false,
    json,
    reply,
  );
}

/** `--edit <n>` mode — replace a queued prompt's body by position: read the `--attach` image
 * list through the gate, then the editor for a bare position or the typed/`--file` text,
 * list-wide or `--role`-scoped. The three phases live in `readEditAttachments`,
 * `editBareQueuedPrompt` and `editTypedQueuedPrompt`, so each `--edit` job is found by name.
 * `atDelayMs` is the parsed `--at`: a delay re-defers the prompt, `0` (`now`) delivers it at
 * once. An optional `expectId` is the seen-identity guard's flag, riding through to all three
 * forms' write. */
function runPromptEdit(root: string, position: number, text: string | null, attachPaths: string[], role: string | null, atDelayMs: number | null, json: boolean, expectId: string | null): void {
  const images = readEditAttachments(root, position, attachPaths, role, json);
  if (text === null) {
    editBareQueuedPrompt(root, position, role, images, atDelayMs, json, expectId);
    return;
  }
  editTypedQueuedPrompt(root, position, text, role, images, atDelayMs, json, expectId);
}

/** `--show <n>` mode — print the Nth queued prompt in full, read-only, list-wide or
 * `--role`-scoped. One helper so `--show`'s rules are found by name. */
function runPromptShow(root: string, position: number, role: string | null, json: boolean): void {
  // The same list-wide position resolution --cancel makes (ambiguity/miss wordings included),
  // then one pass of the same queuedListRows --list renders, so --show can never disagree
  // with the list's numbering, the role a position addresses, or the age/countdown wording.
  // The position is addressed by queue-file name, like --cancel: a row that vanishes between
  // the listing and the read reports gone instead of showing whichever prompt shifted into
  // its place. A --role-scoped show reads that role's queue directly, so an out-of-range
  // position there is a miss (the shared --cancel wording, via queuedFileAtPosition), not a
  // concurrent dequeue.
  const targetRole = role ?? resolveListedRole(root, position);
  let file: string;
  try {
    file = path.basename(queuedFileAtPosition(root, targetRole, position));
  } catch (err) {
    if (role === null) {
      sayPromptGone(position, targetRole);
      return;
    }
    return fail(errorMessage(err));
  }
  const row = queuedListRows(root, targetRole, listWideScope(root)).find((r) => r.file === file);
  if (row === undefined) {
    sayPromptGone(position, targetRole);
    return;
  }
  if (json) {
    // The QueuedListRow itself — the same shape --list --json's {prompts} array carries.
    sayJson(row);
    return;
  }
  say(`${row.role} #${row.position}${queuedAgeSuffix(row.queuedAtMs, row.notBeforeMs, Date.now())}`);
  say(row.text);
}

/** The body of the `--top` and `--bottom` modes: the same list-wide resolution the cancel branch
 * uses — no `--role` resolves the position across `--list`'s per-role sections and moves it in
 * the resolved role's queue; with `--role` it is the role-scoped call. A concurrent dequeue
 * reports gone and exits clean. `move` is movePromptToTop or movePromptToBottom and `verb` the
 * prose (and json `status`) the resolved move answers with; a throw (out-of-range position, or
 * "already first"/"already last") exits through fail. An optional `expectId` is the
 * seen-identity guard's flag, riding through to the move. One helper so the two reorder verbs
 * share one resolution, race policy and wording shape. */
function runPromptReorder(
  root: string,
  position: number,
  role: string | null,
  json: boolean,
  move: (root: string, targetRole: string, position: number, expectId?: string) => ReorderOutcome,
  verb: string,
  expectId: string | null,
): void {
  const labelRole = role === null;
  const target = labelRole ? resolveListedRole(root, position) : role;
  let outcome: ReorderOutcome;
  try {
    outcome = move(root, target, position, expectId ?? undefined);
  } catch (err) {
    return fail(errorMessage(err));
  }
  sayReorderOutcome(position, target, outcome, verb, labelRole, json);
}

/** `--top <n>` mode — move a queued prompt to the head of its queue by position, list-wide or
 * `--role`-scoped. One helper so `--top`'s rules are found by name; position 1 of the resolved
 * role is "already first". An optional `expectId` is the seen-identity guard's flag. */
function runPromptTop(root: string, position: number, role: string | null, json: boolean, expectId: string | null): void {
  runPromptReorder(root, position, role, json, movePromptToTop, "topped", expectId);
}

/** `--bottom <n>` mode — move a queued prompt to the back of its queue by position, list-wide or
 * `--role`-scoped: the mirror of runPromptTop, with the same resolution and gone policy. An
 * optional `expectId` is the seen-identity guard's flag. */
function runPromptBottom(root: string, position: number, role: string | null, json: boolean, expectId: string | null): void {
  runPromptReorder(root, position, role, json, movePromptToBottom, "moved to the back", expectId);
}

/** The default (enqueue) mode — the steering-prompt submit form: the `--at` due time, the
 * `--attach` read and image-input gate, then submitRolePromptAndWake and the confirmation.
 * One helper so the submit form's rules are found by name. With `json` the confirmation is
 * one acknowledgement object in place of the two prose lines, and any image advisory rides
 * stderr so stdout stays parseable. */
function runPromptSubmit(root: string, text: string, parsedDelayMs: number | null, attachPaths: string[], role: string | null, json: boolean): void {
  const target = role ?? DIRECTOR_ROLE;
  // `--at now` parses to zero: a prompt delivering at once carries no deferral and no countdown.
  const atDelayMs = parsedDelayMs === 0 ? null : parsedDelayMs;
  // `--at <duration>` is a delay, not an epoch: the marker's not-before time is now + the
  // parsed duration, computed at submit so the deferral starts when the operator queued it.
  const dueMs = atDelayMs !== null ? Date.now() + atDelayMs : undefined;
  // `--attach <path>`: read and validate through the shared helper (a bad path fails by name
  // before anything is queued). An attachment the target role cannot read is refused here by
  // name — the same gate submitRolePrompt enforces, surfaced early so the CLI exits non-zero
  // with the fix before anything is written or queued.
  const images = attachPaths.length > 0 ? readPromptImages(attachPaths) : undefined;
  if (images && images.length > 0) {
    runPromptImageGate(root, target, json);
  }
  const wake = submitRolePromptAndWake(root, target, text, images, dueMs);
  if (json) {
    const payload: Record<string, unknown> = { command: "prompt", role: target, status: "queued" };
    if (dueMs !== undefined) payload.notBefore = dueMs;
    sayJson(payload);
    return;
  }
  const attached = images !== undefined ? ` with ${plural(images.length, "image")}` : "";
  const owner = target === DIRECTOR_ROLE ? "the director's" : `${roleLabel(target)}'s`;
  if (atDelayMs !== null) {
    // A deferred prompt's confirmation names the delivery delay, in the same duration
    // vocabulary --at parsed (durationLabel), so the user can re-type it.
    say(`added to ${owner} inbox — delivers in ${durationLabel(atDelayMs)}${attached}`);
  } else {
    say(`added to ${owner} inbox${attached}`);
  }
  say(wake);
}

/** `tumwater prompt [--role <id>] <text|list|cancel <n>|top <n>|show <n>>`: submit a steering
 * prompt to the director (default) or one role's queue (`--list` takes `--role <id>[,<id>...]`),
 * list what is queued with per-role position numbering, cancel a queued prompt by position,
 * move one to the head of its queue, or show one in full read-only. The dispatcher in cli.ts
 * gates on a ready repo and delegates here; list output is grouped by role — the director
 * first (its queue is inbox/director/, the migrated home of the shared pre-1/2 root), then
 * each role with queued prompts — so a per-role queue's position numbering stays unambiguous. */
/** Optional follow-view test seams (the `cmdBacklog`/`cmdStatus` shape): the repaint
 * interval and parent-death watch a test drives without real seconds or a real TTY. The
 * two-argument call in cli.ts is unchanged. */
export async function cmdPrompt(root: string, args: string[], seams: FollowViewSeams = {}): Promise<void> {
  const parsed = parsePromptArgs(args);
  // --list takes a comma list (parseRoleListFlag below); every other mode keeps one id.
  if (parsed.role !== null && parsed.mode !== "list") parsed.role = canonicalRoleId(parsed.role);
  // `--role <id>` scopes every mode to one role's queue; the value is validated here, with
  // the same message every other --role consumer uses. The director is always valid: its queue
  // is the built-in inbox/director/ directory, which needs no config entry to exist (inbox.ts).
  //
  // Where the id set comes from differs by mode, following parseRoleScope's split: --list and
  // --show are read-only views, so a transiently broken tumwater.json must not take them down —
  // they fall back to the built-in catalog (knownRoleIdsCached), exactly like
  // cmdLogs/cmdHistory's --role scope, at the cost of a broken config hiding a custom role's
  // queued section. The state-changing modes (enqueue, cancel) instead read through loadConfig
  // and fail loudly when an id was given: before writing to a named role's queue the operator is
  // owed the config error, not a built-ins-only guess about whether the role exists. With no
  // --role, enqueue touches only the director queue (inbox.ts) and never reads the config — a
  // broken tumwater.json must not block steering the director — while cancel resolves its
  // position across the per-role sections --list prints, through the same cached, never-throwing
  // id set --list uses, so it cancels exactly what the list showed even under a broken config.
  // List mode reads through the cached, never-throwing id set — a broken tumwater.json must
  // not take --list down (the cancel branch below resolves the same way) — so it is handled
  // before any config gate. Every other mode that resolves ids uses the cached set for show
  // and the loud load for a named role; the director-only enqueue passes null.
  const role = parsed.role;
  if (parsed.mode === "list") {
    await runPromptList(root, args, parsed.json, parsed.grep, knownRoleIdsCached(root), parsed.follow, seams);
    return;
  }
  const validIds = parsed.mode === "show"
    ? knownRoleIdsCached(root)
    : role !== null
      ? knownRoleIds(loadConfig(root))
      : null;
  if (validIds !== null && role !== null && !validIds.includes(role)) {
    fail(unknownRoleMessage(role, validIds));
  }
  if (parsed.mode === "cancel") {
    runPromptCancel(root, parsed.position, role, parsed.json, parsed.expectId);
    return;
  }
  if (parsed.mode === "edit") {
    runPromptEdit(root, parsed.position, parsed.text, parsed.attachPaths, role, parsed.atDelayMs, parsed.json, parsed.expectId);
    return;
  }
  if (parsed.mode === "top") {
    runPromptTop(root, parsed.position, role, parsed.json, parsed.expectId);
    return;
  }
  if (parsed.mode === "bottom") {
    runPromptBottom(root, parsed.position, role, parsed.json, parsed.expectId);
    return;
  }
  if (parsed.mode === "show") {
    runPromptShow(root, parsed.position, role, parsed.json);
    return;
  }
  runPromptSubmit(root, parsed.text, parsed.atDelayMs, parsed.attachPaths, role, parsed.json);
}
