/** The team-control ACP commands: `/status`, `/init`, `/start`, `/stop`, `/pause`, `/resume`,
 * `/wake` and `/abort`, with their reply renderers and argument parsers. */

import { readEvents } from "../events/event-read.js";
import {
  failOverDurationCap,
  parseDurationFlag,
  parseRoleListValue,
  rejectFlagLookingValue,
  rejectRepeatFlag,
  rejectRepeatWord,
} from "../cli/cli-args.js";
import { scopeSnapshotToRoles } from "../status/status-data.js";
import { REASON_VALUE_ERROR } from "../cli/cli-flag-specs.js";
import { PAUSE_FOR_MAX_MS } from "../operator/operator-intent.js";
import { normalizePauseReason } from "../team/team-state.js";
import { fail } from "../terminal.js";
import { formatClock, humanUntil } from "../text/datetime.js";
import { durationLabel } from "../text/duration.js";
import { shortSha } from "../text/format.js";
import { pauseReasonSuffix } from "../text/phrases.js";
import { textOr } from "../text/text.js";
import type { StatusSnapshot } from "../status/status-types.js";
import { elsewhereError, todaySpendLine } from "./acp-session-open.js";
import type { CommandContext, TeamControlDeps } from "./acp-commands.js";
import type { CommandHandler } from "./acp-command-shared.js";
import {
  positionFromWord,
  resolvePauseRoleWord,
  resolveRoleWord,
  startReply,
  stopReply,
  withCliWording,
} from "./acp-command-shared.js";

/** `/status`'s rendering of a snapshot: the liveness line (the elsewhere and restarting
 * sentences the header uses), the running-role count, the `roleStates` lines a role-scoped
 * `/status --role` appends under that count (one `<role>: <state>` line per shown row), spend
 * against the cap, the inbox, the open questions, the merge queue's depth, the pending
 * scheduled wakes — the earliest wake's roles and clock, or the none-pending sentence — and the
 * run-stop deadline (ahead or passed). */
export function statusText(s: StatusSnapshot, roleStates: readonly string[] = []): string {
  const lines: string[] = [];
  if (s.running) lines.push(`Tumwater team: running${s.pid === undefined ? "" : ` (pid ${s.pid})`}.`);
  else if (s.teamLiveness?.state === "elsewhere")
    lines.push(`Tumwater team: running in ${s.teamLiveness.root ?? "another checkout"} on ` +
      `${s.teamLiveness.branch ?? "another branch"}.`);
  else if (s.teamLiveness?.state === "restarting") lines.push("Tumwater team: restarting onto a new build.");
  else lines.push("Tumwater team: not running.");
  const running = s.roles.filter((r) => r.running === true).length;
  lines.push(`Roles: ${running} of ${s.roles.length} running.`);
  lines.push(...roleStates);
  lines.push(todaySpendLine(s.budget));
  lines.push(`Inbox: ${s.inbox} ${s.inbox === 1 ? "prompt" : "prompts"} queued.`);
  lines.push(`Open questions: ${s.questions}.`);
  lines.push(`Merge queue: ${s.mergeQueue.depth} ${s.mergeQueue.depth === 1 ? "change" : "changes"} waiting.`);
  // The wakes line reads the snapshot's own `scheduledWakes` — earliest-first per
  // status-types.ts's field doc, so the head is the earliest wake and the line needs no
  // second field read. A non-instant stamp reads as the em dash per formatClock's contract.
  const wakes = s.scheduledWakes ?? [];
  const head = wakes[0];
  if (head === undefined) lines.push("Scheduled wakes: none pending.");
  else lines.push(`Scheduled wakes: ${wakes.length} pending — earliest ${head.roles.join(", ")} at ${formatClock(head.atMs)}.`);
  if (s.runStopsAt !== undefined) {
    const now = Date.now();
    lines.push(s.runStopsAt > now ? `Stops in ${humanUntil(s.runStopsAt, now)}.` : "Stopping.");
  }
  return lines.join("\n");
}

/** The `Last merges:` section `/status` appends after the snapshot lines: the newest three
 * `merged` events newest-first as `<shortSha> — <summary>` lines, or the one line that says
 * none are logged. A pure read over the event log — a missing or unreadable log reads as
 * none, and the handler calls it directly: the read rides no deps seam. */
function lastMergesSection(root: string): string {
  // The merged-owner lookup's 2000-event tail (event-read.ts's mergingRoleOf; its
  // MERGED_EVENT_TAIL is module-private) — the family's precedent for finding recent merged
  // events, and the same read the tumwater_status tool's status text applies. The reverse
  // makes the list newest-first; for equal stamps the later-appended leads (the log's
  // order reversed), as the lookup's and the tool's do.
  const merges = readEvents(root, 2000)
    .reverse()
    .filter((ev) => ev.type === "merged" && typeof ev.commit === "string")
    .slice(0, 3);
  if (merges.length === 0) return "Last merges: none yet.";
  const lines = ["Last merges:"];
  // The Failures view's merged-row shape: the 8-character abbreviation, then the summary —
  // textOr, the event feed's one home for a torn or hand-edited field: a missing summary is read
  // as "?", never String(undefined), on this operator-facing line, as the tool's merged rows do.
  for (const ev of merges) lines.push(`${shortSha(ev.commit)} — ${textOr(ev.summary)}`);
  return lines.join("\n");
}

/** A duration word parsed and capped exactly as the CLI's own windowed flags parse it —
 * parseDurationFlag's wording, then the shared PAUSE_FOR_MAX_MS ceiling — under the CLI
 * wording seam the handlers ride. Used by /pause's for, /start's for, /stop's in and /wake's in. */
async function parseCappedDurationMs(
  root: string,
  label: string,
  raw: string | undefined,
): Promise<number> {
  return withCliWording(root, () => {
    const parsed = parseDurationFlag(label, raw);
    failOverDurationCap(label, parsed, PAUSE_FOR_MAX_MS);
    return parsed;
  });
}

/** The timed-pause pair `/pause … for <duration>` parses to: the ms as typed (for the reply's
 * phrase) and the marker deadline (ms epoch, for the core). Capped at the CLI's own ceiling. */
function parseForDuration(root: string, raw: string | undefined): Promise<{ ms: number; untilMs: number }> {
  return parseCappedDurationMs(root, "pause --for", raw).then((ms) => ({ ms, untilMs: Date.now() + ms }));
}

/** `/init`'s argument split: exactly one of a brief, `--adopt` or `--copy`, nothing else. */
function parseInitWords(root: string, rest: string[]): Promise<{ brief: string | null; adopt: boolean; copy: boolean }> {
  return withCliWording(root, () => {
    rejectRepeatWord(rest, "--adopt");
    rejectRepeatWord(rest, "--copy");
    const adopt = rest.includes("--adopt");
    const copy = rest.includes("--copy");
    const briefWords = rest.filter((w) => w !== "--adopt" && w !== "--copy");
    if ((adopt && copy) || ((adopt || copy) && briefWords.length > 0))
      fail("init takes one of a brief, `--adopt` or `--copy`");
    if (!adopt && !copy && briefWords.length === 0)
      fail("init needs a brief, `--adopt` or `--copy`");
    return { brief: briefWords.length > 0 ? briefWords.join(" ") : null, adopt, copy };
  });
}

/** The trailing sentences a successful `/init` adds: the team start (or the elsewhere
 * refusal, which becomes the reply) after the checkout flips to initialized. */
async function initTail(ctx: CommandContext, deps: TeamControlDeps): Promise<string> {
  const l = deps.readLiveness(ctx.root);
  if (l.state === "elsewhere") throw elsewhereError(l);
  if (l.state === "running" || l.state === "restarting")
    return "Initialized the checkout — the team is already running here.";
  const outcome = await deps.startTeam(ctx.root);
  return `Initialized the checkout. ${startReply(outcome)}`;
}

/** `/status`'s role list: null for an empty rest, else the one `--role <id>[,<id>...]` pair
 * parsed as the CLI's `status --role` does (parseRoleListValue). A bare `--role` answers
 * ROLE_VALUE_SENTENCE; a repeated flag or any other word refuses with the usage sentence. No
 * status read happens before a refusal. */
async function statusRoleScope(rest: readonly string[], ctx: CommandContext, deps: TeamControlDeps): Promise<string[] | null> {
  if (rest.length === 0) return null;
  if (rest[0] !== "--role" || rest.length > 2) throw new Error("/status takes nothing, or `--role <id>[,<id>...]`");
  const value = rest[1];
  if (value === undefined || value === "") throw new Error(ROLE_VALUE_SENTENCE);
  // Inside the CLI-wording scope, so an unknown role answers the CLI's own sentence.
  return withCliWording(ctx.root, () => parseRoleListValue(value, deps.knownRoleIds(ctx.root)) ?? null);
}

/** `/status`: one snapshot rendered, with the Last merges section appended after it. With
 * `--role <id>[,<id>...]` the snapshot narrows to the listed roles (scopeSnapshotToRoles, the
 * CLI's scoped status). The Roles count and one `  <role>: <state>` line per shown row take the
 * scope; a listed id with no row gets one `none of the listed roles is enabled` line instead.
 * The header, spend, inbox, questions, merge queue, wakes, stop and Last merges lines stay
 * team-wide. A row's state is the core label roleStateLabel derives from the snapshot: the
 * ui-resident phase ladder (rolePhase) stays out of core, since core may not import src/ui/. */
export const statusHandler: CommandHandler = async (rest, ctx, deps) => {
  const roles = await statusRoleScope(rest, ctx, deps);
  const full = await deps.readStatus(ctx.root);
  if (roles === null) return statusText(full) + "\n" + lastMergesSection(ctx.root);
  const shown = scopeSnapshotToRoles(full, roles);
  const states = shown.roles.length === 0
    ? [`  none of the listed roles is enabled (${roles.join(", ")}).`]
    : shown.roles.map((row) => `  ${row.role}: ${roleStateLabel(full, row)}`);
  return statusText(shown, states) + "\n" + lastMergesSection(ctx.root);
};

/** A role row's state word from fields the snapshot already carries: `running` while the
 * runner is in flight and not parked, `parked` once parked, `paused` under the team pause or the
 * role's own pause, else `idle`. */
function roleStateLabel(snap: StatusSnapshot, row: StatusSnapshot["roles"][number]): string {
  if (row.running && !row.parkedSince) return "running";
  if (row.parkedSince) return "parked";
  if (snap.paused || snap.pausedRunners.includes(row.role)) return "paused";
  return "idle";
}

/** `/start [for <duration>]`: the words parse first, capped as the CLI's `start --for` caps them,
 * so a refused window launches nothing. Only nothing, or `for <duration>`, is accepted. */
async function parseStartWindow(root: string, rest: string[]): Promise<{ word: string; ms: number } | null> {
  if (rest.length === 0) return null;
  const word = rest[1];
  if (rest.length !== 2 || rest[0] !== "for" || word === undefined)
    throw new Error("start takes nothing, or `for <duration>`");
  return { word, ms: await parseCappedDurationMs(root, "start --for", word) };
}

/** `/start`: the detached launch when the team is down, for the window when one is given; the
 * picker's `running` is the same core, and an elsewhere lease refuses before any write. */
export const startHandler: CommandHandler = async (rest, ctx, deps) => {
  const window = await parseStartWindow(ctx.root, rest);
  const l = deps.readLiveness(ctx.root);
  if (l.state === "elsewhere") throw elsewhereError(l);
  if (l.state === "running" || l.state === "restarting") return "The team is already running.";
  if (window === null) return startReply(await deps.startTeam(ctx.root));
  const outcome = await deps.startTeam(ctx.root, window.word);
  if (outcome.status === "failed") return startReply(outcome);
  return `${startReply(outcome)} It runs for ${durationLabel(window.ms)}, then finishes current work and stops.`;
};

/** `/stop [in <duration> | --cancel]`: the scheduled stop when timed (the CLI's duration
 * wording and cap carry over), the immediate SIGTERM for the bare form, or the scheduled stop
 * dropped when `--cancel` stands alone. */
export const stopHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.length === 0) return stopReply(await withCliWording(ctx.root, () => deps.stopNow(ctx.root)));
  if (rest.length === 1 && rest[0] === "--cancel") return deps.cancelScheduledStop(ctx.root);
  if (rest.length === 2 && rest[0] === "in") {
    const ms = await parseCappedDurationMs(ctx.root, "stop --in", rest[1]);
    const result = deps.scheduleStop(ctx.root, ms);
    return result.ok ? result.message : result.error;
  }
  throw new Error("stop takes `in <duration>` or `--cancel` on its own");
};

/** The `--reason <text>` pair stripped from `/pause`'s words: a quoted value joins the words
 * inside its quotes (a line continuation from bodyLines closes an open quote), an unquoted
 * value is the one word after the flag. Repeat, missing/empty and flag-looking values refuse
 * through the CLI's own wording before any marker write. */
function scanPauseReason(rest: string[], bodyLines: string[]): { words: string[]; reason: string | undefined } {
  const words: string[] = [];
  let seen = false;
  let reason: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    if (word !== "--reason") {
      words.push(word);
      continue;
    }
    rejectRepeatFlag(seen, "--reason");
    seen = true;
    const value = rest[i + 1];
    if (value === undefined) fail(REASON_VALUE_ERROR);
    const { raw, consumed } = pauseReasonValue(rest, i + 1, bodyLines);
    rejectFlagLookingValue("pause --reason", raw);
    if (raw.trim() === "") fail(REASON_VALUE_ERROR);
    reason = normalizePauseReason(raw);
    i += consumed;
  }
  return { words, reason };
}

/** The value a `--reason` at `start` claims: a quoted token continues across words until its
 * closing quote (and into bodyLines when the quote stays open on the first line), while an
 * unquoted value is the single following word. */
function pauseReasonValue(
  rest: string[],
  start: number,
  bodyLines: string[],
): { raw: string; consumed: number } {
  const first = rest[start] as string;
  const quote = first[0];
  if (quote !== '"' && quote !== "'") return { raw: first, consumed: 1 };
  if (first.length >= 2 && first.endsWith(quote)) return { raw: first.slice(1, -1), consumed: 1 };
  let consumed = 1;
  const parts = [first.slice(1)];
  let closed = false;
  for (let j = start + 1; j < rest.length; j++) {
    const token = rest[j] as string;
    consumed++;
    if (token.endsWith(quote)) {
      parts.push(token.slice(0, -1));
      closed = true;
      break;
    }
    parts.push(token);
  }
  let raw = parts.join(" ");
  if (!closed && bodyLines.length > 0) {
    const body = bodyLines.join("\n");
    const closeAt = body.indexOf(quote);
    raw += closeAt < 0 ? ` ${body}` : ` ${body.slice(0, closeAt)}`;
  }
  return { raw, consumed };
}

/** `/pause [<role…>] [for <duration>] [--reason <text>]` and `/resume [<role…>]`: the team or
 * the named roles, over the same marker cores the CLI writes. `--reason` is the operator's why
 * for a whole-team pause only (a role word beside it refuses with the CLI's sentence before
 * any role resolution), normalized to one capped line before the marker write and reply. Every
 * role word resolves before any marker write (the wakeHandler Promise.all shape), so an unknown
 * id writes nothing. Role words take the CLI's pause reach — the instance-1 pause key
 * included, resolvePauseRoleWord. */
export const pauseHandler: CommandHandler = async (rest, ctx, deps, bodyLines) => {
  const { words, reason } = await withCliWording(ctx.root, () => scanPauseReason(rest, bodyLines));
  const forIdx = words.indexOf("for");
  const roleWords = forIdx === -1 ? words : words.slice(0, forIdx);
  if (forIdx !== -1 && (forIdx === words.length - 1 || words.length > forIdx + 2))
    throw new Error("pause takes at most `for <duration>` after the role");
  if (reason !== undefined && roleWords.length > 0)
    throw new Error(
      "pause --reason states why the whole team is paused — a per-role pause carries no reason (drop --role, or run bare `tumwater pause --reason <text>`)",
    );
  const timed = forIdx !== -1 ? await parseForDuration(ctx.root, words[forIdx + 1]) : null;
  const forClause = timed === null ? "" : ` for ${durationLabel(timed.ms)} — it resumes automatically.`;
  if (roleWords.length === 0) {
    const changed = deps.pauseEveryone(ctx.root, timed?.untilMs, reason);
    const why = pauseReasonSuffix(reason);
    const timedPhrase = timed === null ? "" : ` for ${durationLabel(timed.ms)}`;
    const tail = timed === null ? "." : " — it resumes automatically.";
    return changed ? `Paused the team${timedPhrase}${why}${tail}` : "The team is already paused.";
  }
  const roles = await Promise.all(roleWords.map((w) => resolvePauseRoleWord(ctx.root, w, deps)));
  return roles
    .map((role) => {
      const changed = deps.pauseOneRole(ctx.root, role, timed?.untilMs);
      return changed
        ? `Paused ${role} — it starts no new runs.${forClause}`
        : `${role} is already paused.`;
    })
    .join("\n");
};

/** `/resume [<role…>]`: lift the named roles' pauses or the team marker; idempotent. Role words
 * take the CLI's pause reach, the instance-1 pause key included (resolvePauseRoleWord). */
export const resumeHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.length === 0)
    return deps.resumeEveryone(ctx.root) ? "The team runs again." : "The team was not paused.";
  const roles = await Promise.all(rest.map((w) => resolvePauseRoleWord(ctx.root, w, deps)));
  return roles
    .map((role) => (deps.resumeOneRole(ctx.root, role) ? `Resumed ${role}.` : `${role} was not paused.`))
    .join("\n");
};

/** The one usage sentence a `/wake` rest carrying `--list` or `--cancel` that is not a valid
 * `--list` or `--cancel [<n>]` (optionally with one `--role <id>[,<id>...]`) answers with:
 * names the forms and the role/`all`/`in <duration>` forms they sit beside. */
const WAKE_FORMS_SENTENCE =
  "wake takes `--list` or `--cancel [<n>]` on its own, optionally narrowed by `--role <id>[,<id>...]` — the pending scheduled wakes — or role ids or `all`, with an optional `in <duration>`";

/** The sentence a `--role` with no value in a `/wake` `--list`/`--cancel` rest, or a `/status`
 * `--role`, answers with. */
const ROLE_VALUE_SENTENCE = "--role needs role ids: `--role <id>[,<id>...]`";

/** The `/wake --list` / `--cancel` rest read into its form: which verb it names (`list` or
 * `cancel`), the `--cancel` position (null when none was named), the `--role` scope, and
 * `leftover` for any token outside those forms. */
interface WakeListRest {
  list: boolean;
  cancel: boolean;
  position: number | null;
  roles: string[] | undefined;
  leftover: boolean;
}

/** The `<n>` a `/wake --cancel <n>` names: a positive integer, else the usage sentence. */
function wakeCancelPosition(word: string): number {
  const number = positionFromWord(word);
  if (number === null) throw new Error(WAKE_FORMS_SENTENCE);
  return number;
}

/** Reads the `--list`, `--cancel [<n>]` and `--role` tokens of a `/wake` rest. A repeated verb or
 * `--role`, or a `--role` with no usable value, throws the usage sentence; any other token sets
 * `leftover`. The known role ids are read only when a `--role` value needs them. */
function parseWakeListRest(rest: string[], knownRoleIds: () => string[]): WakeListRest {
  const form: WakeListRest = { list: false, cancel: false, position: null, roles: undefined, leftover: false };
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    if (word === "--list") {
      if (form.list || form.cancel) throw new Error(WAKE_FORMS_SENTENCE);
      form.list = true;
    } else if (word === "--cancel") {
      if (form.list || form.cancel) throw new Error(WAKE_FORMS_SENTENCE);
      form.cancel = true;
      const next = rest[i + 1];
      if (next === undefined || next.startsWith("-")) continue;
      form.position = wakeCancelPosition(next);
      i++;
    } else if (word === "--role") {
      if (form.roles !== undefined) throw new Error(WAKE_FORMS_SENTENCE);
      const value = rest[i + 1];
      if (value === undefined || value === "") throw new Error(ROLE_VALUE_SENTENCE);
      form.roles = parseRoleListValue(value, knownRoleIds());
      i++;
    } else {
      form.leftover = true;
    }
  }
  return form;
}

/** `/wake [--list | --cancel [<n>]] [--role <id>[,<id>...]] | <role…>|all [in <duration>]`: the
 * resolved roles now, or scheduled when the argument list ends in `in <duration>` — a trailing
 * `in` token plus one duration token; a role id is never `in` and `all` is the whole-team
 * keyword, so the suffix is unambiguous. `all` stands alone and a trailing `in` always carries
 * its duration: a bare trailing `in` or role words beside `all` refuse with a usage sentence
 * and wake nothing. The duration parses and caps through the CLI's wording exactly as `/stop`'s
 * arm does; the scheduled answer is requestWakeOutcome's scheduled confirmation, verbatim.
 * `--list` and `--cancel [<n>]` optionally take one `--role <id>[,<id>...]` in either order —
 * the CLI's own scoped prose through the deps. `--cancel`'s position token is claimed only
 * when the next token exists and does not start with `-` (the CLI's optional-value rule): a
 * claimed token that is not a positive integer refuses, while a bare `--cancel` or one followed
 * by a flag drops all pending wakes (or the named roles' share). Any other rest carrying
 * `--list` or `--cancel` refuses with the usage sentence, reading and recording nothing. */
export const wakeHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.includes("--list") || rest.includes("--cancel")) {
    return withCliWording(ctx.root, () => {
      const form = parseWakeListRest(rest, () => deps.knownRoleIds(ctx.root));
      if (form.leftover || (!form.list && !form.cancel)) throw new Error(WAKE_FORMS_SENTENCE);
      if (form.list) return deps.listScheduledWakes(ctx.root, form.roles);
      if (form.position !== null) return deps.cancelScheduledWake(ctx.root, form.position, form.roles);
      return deps.cancelAllScheduledWakes(ctx.root, form.roles);
    });
  }
  const timed = rest.length >= 2 && rest[rest.length - 2] === "in";
  if (!timed && rest[rest.length - 1] === "in")
    throw new Error("wake in <duration> needs a duration after `in` — `/wake feature in 45m`");
  const words = timed ? rest.slice(0, -2) : rest;
  if (words.length === 0) throw new Error("wake needs role ids or `all`");
  const inMs = timed
    ? await parseCappedDurationMs(ctx.root, "wake in", rest[rest.length - 1])
    : undefined;
  const ids = deps.knownRoleIds(ctx.root);
  if (words.includes("all")) {
    if (words.length > 1)
      throw new Error("wake takes `all` on its own — the role ids or `all`, not both");
    return deps.wakeRoles(ctx.root, ids, inMs);
  }
  const roles = await Promise.all(words.map((w) => resolveRoleWord(ctx.root, w, deps)));
  return deps.wakeRoles(ctx.root, roles, inMs);
};

/** `/abort <role…>|all`: one marker per named role in order — a refused result's error is the
 * reply, the CLI's fail-fast order — or the whole-team abortAllRoles for `all`, which stands
 * alone: role words beside it refuse with a usage sentence and abort nothing. */
export const abortHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.length === 0) throw new Error("abort needs role ids or `all`");
  if (rest.includes("all")) {
    if (rest.length > 1)
      throw new Error("abort takes `all` on its own — the role ids or `all`, not both");
    const result = deps.abortAllRoles(ctx.root);
    return result.ok ? result.message : result.error;
  }
  const roles = await Promise.all(rest.map((w) => resolveRoleWord(ctx.root, w, deps)));
  const messages: string[] = [];
  for (const role of roles) {
    const result = deps.abortRole(ctx.root, role);
    if (!result.ok) return result.error;
    messages.push(result.message);
  }
  return roles.length === 1
    ? messages[0]!
    : `abort requested for ${roles.join(", ")} — the running team applies each within ~2s`;
};

/** `/init <brief>` / `--adopt` / `--copy` (D10): initializes the checkout — the new brief,
 * the adoption of an existing codebase, or the main checkout's tumwater.json copied in —
 * flips the session to initialized, then starts the team the way session/open does. An
 * `initProject` throw is the reply; so is an elsewhere lease after a copy. */
export const initHandler: CommandHandler = async (rest, ctx, deps) => {
  const words = await parseInitWords(ctx.root, rest);
  if (words.copy) {
    if (await deps.mainConfigPath(ctx.root) === null)
      throw new Error("this repository's main checkout has no tumwater.json to copy");
    await deps.copyMainConfig(ctx.root);
  } else {
    await withCliWording(ctx.root, () => deps.initialize(ctx.root, words.brief ?? "", { adopt: words.adopt }));
  }
  ctx.initialized = true;
  return initTail(ctx, deps);
};
