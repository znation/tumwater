/** The renderer behind `tumwater reviews` — the operator-facing text for the post-merge review
 * queue (.tumwater/state/post-review.json): one line per well-formed entry in the given order,
 * plus a `post-merge review queue (N):` header. Pure function of the entry list — the optional
 * `now` is the only clock input, and when it is a number and an entry carries `enqueuedAt` the
 * line names the wait since the entry was first queued, exactly as the (departed) merge queue
 * named its age — so a test can pin its output exactly. The `post-merge review queue empty`
 * convention is reused for the empty case. */

import { roleLabel } from "../roles/role-labels.js";
import { shortSha } from "../text/format.js";
import { squash } from "../text/text.js";
import { filterKeepPositions } from "../collections.js";
import { moreSuffix, plural } from "../text/phrases.js";
import { humanAgo, humanUntil } from "../text/datetime.js";
import type { PostReview } from "./post-merge-review.js";

/** The one state every observer surface narrows on: `fixed` when the repair already merged
 * (the terminal Forward-never-back 1a/6 record — naming both shas, it is not pending anything),
 * `rejected` when the reviewer turned the commit back (empty `rejected` array still counts),
 * `reviewing` when a review run is reviewing the entry right now (the observer readers annotate
 * the entry with `reviewingBy` from the runners' state — the queue file never holds it),
 * `failing` when the review runs keep ending without a verdict (`failures` positive), else
 * `waiting`. The precedence matches what postReviewStatusLabel already printed — an entry can
 * never be two states at once — so the status label and `tumwater reviews --status` share this
 * one definition and cannot drift. */
export function postReviewState(entry: PostReview): PostReviewState {
  if (entry.fixed !== undefined) return "fixed";
  if (entry.rejected !== undefined) return "rejected";
  if (entry.reviewingBy !== undefined) return "reviewing";
  if (typeof entry.failures === "number" && entry.failures > 0) return "failing";
  return "waiting";
}

/** The states `tumwater reviews --status` accepts, in the order the filter's error message
 * lists them (the terminal `fixed` last, `reviewing` between the two running-order states it
 * outranks and the two settled ones below it — the reverse of postReviewState's precedence).
 * `postReviewState` is the definition; this only names the vocabulary. */
export const POST_REVIEW_STATES = ["waiting", "failing", "reviewing", "rejected", "fixed"] as const;

/** One of the states in `POST_REVIEW_STATES`. */
export type PostReviewState = (typeof POST_REVIEW_STATES)[number];

/** The one matching rule behind `tumwater reviews --grep <text>`: true when the text appears,
 * case-insensitively, in any searched field — the role id or its label, the commit sha, the
 * summary, the body, a rejection reason, a kept finding or the last failure. The
 * one-line list never
 * prints the body and squashes the summary to 80 and each reason to 60, so a match in those
 * fields is
 * invisible to a reader of the list; this reads every field whole, before any squash. An empty
 * text never reaches it: the flag parser refuses an empty value. */
export function postReviewMatchesGrep(entry: PostReview, text: string): boolean {
  const needle = text.toLowerCase();
  const fields = [
    entry.role,
    roleLabel(entry.role),
    entry.commit,
    entry.summary,
    entry.body ?? "",
    ...(entry.rejected ?? []),
    ...(entry.finding ?? []),
    entry.lastFailure ?? "",
  ];
  return fields.some((field) => field.toLowerCase().includes(needle));
}

/** The bracketed status suffix one post-merge review entry carries on every observer surface
 * (`tumwater reviews`, the dashboard's Post-merge reviews card, and the Pending pane's
 * review block): the reviewer's recorded rejected reasons when `rejected` is set — or just
 * `[rejected]` when the recorded list is empty, so a rejection with no reasons never renders
 * a dangling `rejected — `; else `[reviewing — <runner> <elapsed>]` when a review run is
 * reviewing the entry now (`reviewingBy` the observers annotate from the runners' state — the
 * elapsed is `humanAgo` over the run's start stamp when the caller passes `now`, the bracket
 * naming just the runner without it); else the
 * number of verdict-less review runs when `failures` is positive, naming the
 * last failure's reason beside the count when `lastFailure` is a non-empty string; else `""`.
 * Reasons are squashed to 60 as `tumwater reviews` has always printed them, and the failure
 * detail to 80. Branches on `postReviewState` so the label and the `--status` filter share one
 * state definition; extracted so the
 * CLI and the dashboard share one status wording and cannot drift. The optional `now` is the
 * reviewing label's clock: the elapsed since the run began (`humanAgo` over the annotation's
 * start stamp), so a list called without it renders the bracket without the elapsed. */
export function postReviewStatusLabel(entry: PostReview, now?: number): string {
  switch (postReviewState(entry)) {
    case "fixed":
      return `[fixed — the repair ${shortSha(entry.fixed!)} already merged on main]`;
    case "rejected": {
      const reasons = entry.rejected!; // postReviewState only says "rejected" when rejected is an array
      return reasons.length === 0
        ? "[rejected]"
        : `[rejected — ${reasons.map((r) => squash(r, 60)).join("; ")}]`;
    }
    case "reviewing": {
      const run = entry.reviewingBy!; // postReviewState only says "reviewing" when reviewingBy is set
      return typeof now === "number" && typeof run.startedAt === "number"
        ? `[reviewing — ${run.runner} ${humanAgo(run.startedAt, now)}]`
        : `[reviewing — ${run.runner}]`;
    }
    case "failing": {
      const failures = entry.failures as number; // postReviewState only says "failing" when failures > 0
      if (typeof entry.lastFailure === "string" && entry.lastFailure.length > 0) {
        return `[${plural(failures, "failed review run")} — last: ${squash(entry.lastFailure, 80)}]`;
      }
      return `[${plural(failures, "failed review run")}]`;
    }
    default:
      return "";
  }
}

/** True only for an entry inside a *live* transient-provider-failure backoff: `notBeforeMs` a
 * number in the future. A deadline already passed admits the entry on the next poll (INV-BT6's
 * `unreviewed`), so there is no wait left to name. The one condition the CLI list, the `--show`
 * detail and the dashboard card share, so none of them can call a finished wait live. */
function postReviewBackoffLive(entry: PostReview, now: number): boolean {
  return typeof entry.notBeforeMs === "number" && entry.notBeforeMs > now;
}

/** The bracketed backoff suffix one post-merge review entry carries while a transient provider
 * failure is holding it: `provider failure — retrying in <duration>` (plain terms: the code word
 * `backoff` is retired in user text), the countdown from
 * `humanUntil` (the same `humanSeconds`/`secondsUntil` bucketing every other countdown in the
 * harness uses), else `""` for an entry with no live wait. A post-merge review that ended on a
 * transient provider failure is deliberately left *uncounted* (INV-BT5), so `postReviewStatusLabel`
 * renders it as a plain waiting row; this is the half that says why it is not moving. Kept out of
 * `postReviewStatusLabel` on purpose — that switch picks ONE label by precedence, and an entry can
 * hold a content-failure `failures` count *and* a transient-failure deadline at once (the
 * infrastructure settle spreads `...entry`, keeping `failures`), so the two brackets must be able
 * to print together. The CLI list, the `--show` detail and the dashboard card read `notBeforeMs`
 * through this one home. */
export function postReviewBackoffNote(entry: PostReview, now: number): string {
  if (!postReviewBackoffLive(entry, now)) return "";
  return `provider failure — retrying in ${humanUntil(entry.notBeforeMs!, now)}`;
}

/** The kept-finding bracket one post-merge review entry carries on the queue's scannable
 * surfaces (`tumwater reviews`, the dashboard's Post-merge reviews card): a reviewer's fix that
 * its own pre-check withheld records one failed review run and keeps the reviewer's objection in
 * `finding` (INV-BT8), so the failed-run count alone hides what the reviewer objected to. The
 * first finding squashed to 60 plus a `(+N more)` tail for the rest — the same shape
 * `postReviewStatusLabel`'s rejected bracket uses — or `""` when there is nothing to name.
 * The `"failing"` guard is the whole rule and it is load-bearing: a settled `rejected` row
 * already prints those reasons in its own bracket, and the drain's merged settle
 * (`settleReviewFixOutcome`) spreads `...current`, so a `fixed` row can carry a stale `finding`
 * from an earlier withheld run —
 * neither may gain a second, duplicating bracket. Kept out of `postReviewStatusLabel` for the
 * same reason `postReviewBackoffNote` is: that switch picks ONE label by precedence, and one
 * entry can hold a finding and a live provider-failure deadline at once. */
export function postReviewFindingNote(entry: PostReview): string {
  if (postReviewState(entry) !== "failing") return "";
  const findings = entry.finding;
  if (!Array.isArray(findings) || findings.length === 0) return "";
  const first = squash(findings[0] ?? "", 60);
  if (first === "") return ""; // A blank first finding names nothing.
  return `reviewer's finding — ${first}${moreSuffix(findings.length - 1)}`;
}

/** Narrows a whole post-merge review list to the entries `keep` accepts, and returns
 * the `scope` renderPostReviews takes: the kept roles, each kept entry's 1-based place in the
 * whole list, and the whole list's entry count — plus, when a status filter is active, the
 * `filter` text the header and no-match line print. The filtering-and-positioning step is the
 * shared `filterKeepPositions` (src/collections.ts), so `tumwater reviews --role` keeps the
 * same whole-queue positions `--accept <n>` still addresses. */
export function scopePostReviews(
  entries: readonly PostReview[],
  roles: readonly string[],
  keep: (entry: PostReview) => boolean,
  filter?: string,
): { entries: PostReview[]; scope: { roles: readonly string[]; positions: number[]; total: number; filter?: string } } {
  const { kept, positions } = filterKeepPositions(entries, keep);
  return {
    entries: kept,
    scope: { roles, positions, total: entries.length, ...(filter !== undefined ? { filter } : {}) },
  };
}

/** The text `tumwater reviews` prints. A totally empty queue renders `post-merge review queue
 * empty`; otherwise a header and one line per entry — position, role, short commit, and, when
 * `now` and the entry's `enqueuedAt` are both numbers, the wait since the commit was queued
 * (`<age> ago`, between the short commit and the summary) — then the squashed summary and the
 * status suffix from `postReviewStatusLabel`, appended as `" · " + label` only when it is
 * non-empty, and finally — under the same `now` guard as the age clause — the live provider-
 * failure backoff bracket from `postReviewBackoffNote` as `" · [<note>]"`, so an entry the
 * transient-failure backoff is holding says why it is not moving, and — between those two
 * brackets, under no clock guard — the kept-finding bracket from `postReviewFindingNote` as
 * `" · [<note>]"`, so a review its reviewer's withheld fix left failing names the objection the
 * withheld repair was meant to answer. Without a `now`, or for an
 * entry with no `enqueuedAt`, the line is byte-identical
 * to before, so an older `post-review.json` and every existing renderer test read unchanged.
 * With the optional `scope` (`reviews --role`/`--status`: `entries` already holds only the kept
 * entries', `positions` their 1-based places in the whole queue, `total` the whole queue's
 * entry count, and `filter` the `--role`/`--status` filter text when one is active) each line
 * keeps its whole-queue number and the header reads
 * `post-merge review queue (<kept> of <total>, <filter>):`, where `<filter>` is `scope.filter`
 * when set else `--role <ids>`. A scope that keeps nothing of a non-empty queue prints
 * `no post-merge reviews matching <filter> (post-merge review queue holds <total>)` when a
 * filter is set, else `no post-merge reviews for <ids> (…)`. Without `scope` and `now` the
 * output is byte-identical to before. */
export function renderPostReviews(
  entries: readonly PostReview[],
  scope?: { roles: readonly string[]; positions: readonly number[]; total: number; filter?: string },
  now?: number,
): string {
  const total = scope ? scope.total : entries.length;
  if (total === 0) return "post-merge review queue empty";
  if (scope && entries.length === 0) {
    const reason = scope.filter !== undefined ? `matching ${scope.filter}` : `for ${scope.roles.join(",")}`;
    return `no post-merge reviews ${reason} (post-merge review queue holds ${total})`;
  }
  const lines: string[] = [
    scope
      ? `post-merge review queue (${entries.length} of ${total}, ${scope.filter ?? `--role ${scope.roles.join(",")}`}):`
      : `post-merge review queue (${plural(total, "entry", "entries")}):`,
  ];
  entries.forEach((entry, i) => {
    // The label's reviewing bracket carries the elapsed under the same clock the age clause
    // reads; without `now` it names just the runner (postReviewStatusLabel's own guard).
    const label = postReviewStatusLabel(entry, now);
    const suffix = label === "" ? "" : ` · ${label}`;
    // The backoff bracket rides beside the status label, under the same clock guard the age
    // clause uses, so a list called without `now` renders byte-identically to before.
    const finding = postReviewFindingNote(entry);
    const findingBracket = finding === "" ? "" : ` · [${finding}]`;
    const backoff =
      typeof now === "number" && postReviewBackoffLive(entry, now)
        ? ` · [${postReviewBackoffNote(entry, now)}]`
        : "";
    const age =
      typeof now === "number" && typeof entry.enqueuedAt === "number"
        ? ` · ${humanAgo(entry.enqueuedAt, now)}`
        : "";
    lines.push(`  ${scope ? scope.positions[i] : i + 1}. ${roleLabel(entry.role)} ${shortSha(entry.commit)}${age} · ${squash(entry.summary, 80)}${suffix}${findingBracket}${backoff}`);
  });
  return lines.join("\n");
}

/** The one-entry detail twin of the list, behind `tumwater reviews --show <n>`: the Nth
 * post-merge review as `tumwater reviews` numbers it, printed in full — the summary the list
 * squashes to 80 and the rejection reasons it squashes to 60, the commit body the list never
 * prints, and the failed-run count with the last failure's whole text — so an operator can
 * read why a landed commit was turned back without opening post-review.json. Pure function of
 * the entry (the optional `now` the only clock input): the header names the position, the
 * role, the short commit and the summary whole, prefixed ` · queued <age>` on its own line
 * when the entry carries `enqueuedAt` (the list's age wording, `humanAgo`'s `<n> ago`);
 * then, in a fixed order
 * and only when the field is present, a `Body:` block with the body verbatim, a
 * `Reviewer's finding:` block with one `- <reason>` line per kept finding (each whole — the
 * finding a
 * withheld fix left behind is the part a reader acts on), a
 * `Rejection reasons:` block with one `- <reason>` line per recorded reason (each whole), a
 * `Failed review runs: <n>` line whose `Last failure:` follow-up carries the full text when
 * it is a non-empty string, `Provider failure: retrying in <duration>` plus a separate
 * `Transient provider failures in a row: <n>` line while the entry sits inside a live
 * transient-provider-failure backoff (the streak line printed whenever the counter is positive),
 * and `Fixed in: <short sha>` when the repair merged. It never
 * calls `postReviewStatusLabel`, whose 60/80 truncation is the reason this view exists. */
export function renderPostReviewDetail(entry: PostReview, position: number, now: number): string {
  const lines: string[] = [`post-merge review ${position}: ${roleLabel(entry.role)} ${shortSha(entry.commit)} — ${entry.summary}`];
  if (typeof entry.enqueuedAt === "number") lines.push(` · queued ${humanAgo(entry.enqueuedAt, now)}`);
  if (entry.body !== undefined) lines.push("Body:", entry.body);
  if (entry.finding !== undefined && entry.finding.length > 0) {
    lines.push("Reviewer's finding:", ...entry.finding.map((reason) => `- ${reason}`));
  }
  if (entry.rejected !== undefined && entry.rejected.length > 0) {
    lines.push("Rejection reasons:", ...entry.rejected.map((reason) => `- ${reason}`));
  }
  if (typeof entry.failures === "number" && entry.failures > 0) {
    lines.push(`Failed review runs: ${entry.failures}`);
    if (typeof entry.lastFailure === "string" && entry.lastFailure.length > 0) lines.push(`Last failure: ${entry.lastFailure}`);
  }
  // The whole (untruncated) backoff, and the streak that says the pause has already doubled
  // toward its cap — the detail view's version of the list's single bracket.
  if (postReviewBackoffLive(entry, now)) {
    lines.push(`Provider failure: retrying in ${humanUntil(entry.notBeforeMs!, now)}`);
  }
  if (typeof entry.consecutiveTransientFailures === "number" && entry.consecutiveTransientFailures > 0) {
    lines.push(`Transient provider failures in a row: ${entry.consecutiveTransientFailures}`);
  }
  if (entry.fixed !== undefined) lines.push(`Fixed in: ${shortSha(entry.fixed)}`);
  return lines.join("\n");
}
