import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { MERGE_CONFLICT_LIMIT, hasUnmergedPin, pinnedMergeEntry, pinnedRetrySha, recoverLeftover, type LeftoverContext } from "../src/runner/runner-leftover.js";
import { commitTrailer } from "../src/run/commit-message.js";
import { readEvents } from "../src/events/event-read.js";
import { deleteRef, isMergedInto, refSha, setRef } from "../src/git/git.js";
import { enqueueMerge, queuedMerges } from "../src/merge/merge-queue.js";
import { mergeRefName, mergeStatePath } from "../src/paths.js";
import { writeMergeMarker } from "../src/merge/merge-slot.js";
import { shortSha } from "../src/text/format.js";
import { ensureWorktree } from "../src/git/worktree.js";
import { eventsOfType, unwritableEvents, warningMessages } from "./fixtures/log-fixtures.js";
import { headSha, makeRepo, seedCommit, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";

// Unit coverage for runner-leftover.ts's recoverLeftover — the salvage path that re-pins a
// commit a previous run left unmerged (merge-queue speed 3c: the slot is main's one writer):
// normally pinned by refs/tumwater/landing/<role>, or unpinned on the branch when a crash landed
// in the commit→pin window. The pin and the ref mechanics are real; no merge runs here. The
// runner e2e tests (test/runner-leftover-recovery.test.ts) drive the re-pinned change through the
// merge slot end-to-end.

const ROLE = "improve";

function makeCtx(root: string, wt: string): LeftoverContext {
  return { root, role: ROLE, mainBranch: "main", runNumber: 7, wt };
}

/** A repo with one commit NOT contained in main, pinned by the merge ref — the leftover to
 * salvage. The commit sits on a throwaway branch so it stays reachable after leaving it.
 * `message` is the commit subject/body; `commitArgs` carries extra git-commit flags an
 * unreadable-subject case needs. */
async function pinnedFixture(message = "stranded work", commitArgs: string[] = []): Promise<{ root: string; sha: string }> {
  const root = makeRepo();
  sh(root, "git", "checkout", "-b", "stray");
  fs.appendFileSync(path.join(root, "seed.txt"), "leftover change\n");
  sh(root, "git", "add", "-A");
  sh(root, "git", "commit", ...commitArgs, "-m", message);
  const sha = headSha(root);
  sh(root, "git", "checkout", "main");
  await setRef(root, mergeRefName(ROLE), sha);
  return { root, sha };
}

test("no merge ref and nothing ahead of main: no-op, nothing queued", async () => {
  const root = makeRepo(); // nothing pinned, branch at main
  const wt = await ensureWorktree(root, ROLE, "main");

  assert.equal(await recoverLeftover(makeCtx(root, wt)), null);

  assert.deepEqual(queuedMerges(root), [], "nothing is queued when there is no pin and nothing ahead");
});

test("hasUnmergedPin is false with no merge ref and true with one", async () => {
  const root = makeRepo();
  assert.equal(await hasUnmergedPin(root, ROLE), false);
  const { root: pinned } = await pinnedFixture();
  assert.equal(await hasUnmergedPin(pinned, ROLE), true);
});

test("pinnedMergeEntry labels a current-run pin by its subject and an earlier-run pin as recovered", async () => {
  const subject = "work by improve";
  const { root, sha } = await pinnedFixture(`${subject}\n\n${commitTrailer(ROLE, 7, 1, 1_000)}`);

  const fresh = await pinnedMergeEntry(root, ROLE, sha, { currentRun: 7 });
  assert.equal(fresh.summary, subject, "the drain's current run authored the pin, so it is not a recovery");
  const recovered = await pinnedMergeEntry(root, ROLE, sha, { currentRun: 8 });
  assert.equal(
    recovered.summary,
    `recovered leftover work from ${ROLE}: ${subject}`,
    "a pin the commit's Run trailer attributes to an earlier run is recovered leftover work",
  );
  const noRun = await pinnedMergeEntry(root, ROLE, sha);
  assert.equal(
    noRun.summary,
    `recovered leftover work from ${ROLE}: ${subject}`,
    "a recover-from-nothing re-pin passes no current run and keeps the recovered label",
  );

  const { root: handmadeRoot, sha: handmadeSha } = await pinnedFixture(subject);
  const beforeAnyRun = await pinnedMergeEntry(handmadeRoot, ROLE, handmadeSha, { currentRun: 0 });
  assert.equal(
    beforeAnyRun.summary,
    `recovered leftover work from ${ROLE}: ${subject}`,
    "a hand-made commit with no Run trailer is never a current-run pin, even before the first run",
  );
});

test("a pinned commit not in main is re-pinned for the drain, not merged", async () => {
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main"); // branch at main: only the pin matters

  const recovered = await recoverLeftover(makeCtx(root, wt));

  assert.equal(recovered?.kind, "pinned");
  assert.deepEqual(queuedMerges(root), [], "no queue file is written — the pin is the waiting state");
  const entry = recovered?.kind === "pinned" ? recovered.entry : null;
  // A routine hand-made commit still names what merges — its whole subject, un-stamped — and
  // carries no recovered body or flag.
  assert.deepEqual(
    entry ? { role: entry.role, sha: entry.sha, run: entry.run, summary: entry.summary } : null,
    { role: ROLE, sha, run: 7, summary: "recovered leftover work from improve: stranded work" },
  );
  assert.equal(entry?.body, undefined, "no body without a message");
  assert.equal(entry?.highFriction, undefined, "no friction flag without a trailer");
  assert.ok(!(await isMergedInto(root, sha, "main")), "nothing was written to main");
  assert.equal(await refSha(root, mergeRefName(ROLE)), sha, "the pin stays for the merge slot");
  const events = readEvents(root);
  assert.deepEqual(
    events.filter((e) => e.type === "merge_queued").map((e) => [e.commit, e.summary]),
    [[sha, "recovered leftover work from improve: stranded work"]],
    "the enqueue is logged like a fresh run's",
  );
  assert.equal(events.filter((e) => e.type === "merged").length, 0, "no in-run merge");
});

// The `pinned` arm re-pins the sha the previous cycle already logged (queuedSummary names it):
// the pin's continued existence is the waiting state, so no second `merge_queued` is logged.
// A pin whose sha changed is a fresh enqueue and logs exactly once (BUGS.md duplicate
// merge_queued — a repeating recovery cycle used to log the event every run).
test("a same-sha recovery re-pin logs no second merge_queued", async () => {
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main");
  const summary = "recovered leftover work from improve: stranded work";
  // Cycle 1: the pin is fresh (no queuedSummary) — recovery re-pins it and logs the enqueue.
  await recoverLeftover(makeCtx(root, wt));
  assert.equal(eventsOfType(root, "merge_queued").length, 1, "the fresh pin logs its enqueue");
  // Cycle 2: the pin is UNCHANGED and the previous cycle's queuedSummary names THIS sha —
  // recovery re-pins the same pin it (the previous cycle) already logged, so it logs nothing;
  // the pin's continued existence is the waiting state, not a new enqueue.
  await recoverLeftover({ ...makeCtx(root, wt), queuedSummary: { sha, summary } });
  assert.equal(await refSha(root, mergeRefName(ROLE)), sha, "the pin stays for the merge slot");
  assert.equal(eventsOfType(root, "merge_queued").length, 1, "a same-sha re-pin logs no second merge_queued");
});

// BUGS.md 2026-11-15 recovery-spin: a live pin ahead of main with a SET queuedSummary is the
// role's OWN pending change (a queued run stashes its summary under the committed sha). Recovery
// no-ops instead of re-pinning and ending `queued`, so the role authors on its normal interval
// while the merge takes the pin — instead of spinning a ~0.2 s no-op run every poll.
test("a live pin the role itself queued (a set queuedSummary) is a no-op, not a re-pin", async () => {
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main");
  // A fresh queued run stashes its summary under the sha it pinned — here the same sha.
  const ctx = { ...makeCtx(root, wt), queuedSummary: { sha, summary: "the run's own change" } };

  const recovered = await recoverLeftover(ctx);

  assert.equal(recovered?.kind, "already_queued", "the role's own pin is not leftover work");
  assert.equal(recovered?.kind === "already_queued" ? recovered.entry.sha : null, sha, "the no-op names the pin it is waiting on");
  assert.equal(await refSha(root, mergeRefName(ROLE)), sha, "the pin is left for the merge to take");
  assert.equal(eventsOfType(root, "merge_queued").length, 0, "the no-op re-queues nothing — the drain already owns the pin");
});

test("a commit held on the branch beside the role's own pin waits (relief_wait), never reset away", async () => {
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main");
  // The relief heldOnBranch path: the role authored a NEW commit on the branch while its own
  // change waits. The stash still names the pin (a held run never replaces it, run-apply).
  fs.appendFileSync(path.join(wt, "held.txt"), "held work\n");
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "tumwater(improve): held on the branch");
  const held = headSha(wt);
  const ctx = { ...makeCtx(root, wt), queuedSummary: { sha, summary: "the run's own change" } };

  const recovered = await recoverLeftover(ctx);

  // `already_queued` would fall through to a branch reset before authoring, losing the commit.
  assert.equal(recovered?.kind, "relief_wait", "the held commit waits for the pin to merge");
  assert.equal(headSha(wt), held, "the held commit is still the branch tip");
  assert.equal(await refSha(root, mergeRefName(ROLE)), sha, "the waiting pin is untouched");
  assert.equal(eventsOfType(root, "merge_queued").length, 0, "nothing is re-queued");
});

// BUGS.md 2026-11-23 held relief commit: a held tail that is the pin plus the role's own later
// commit is not a second change to wait out — it CONTAINS the pinned commit, so the pin moves up
// to the tip and the drain gates and merges the joined lineage as one change.
/** A repo where the role's own branch holds the pinned commit AND a later commit on top of it:
 *  the pin is in the branch's history, so its tip contains it. */
async function containedPinFixture(): Promise<{ root: string; wt: string; pin: string; tip: string }> {
  const root = makeRepo();
  const wt = await ensureWorktree(root, ROLE, "main");
  seedCommit(wt, "fix1.txt", "the first fix\n", "tumwater(improve): the healer's first fix");
  const pin = headSha(wt);
  await setRef(root, mergeRefName(ROLE), pin);
  seedCommit(wt, "fix2.txt", "the second fix\n", "tumwater(improve): the healer's second fix");
  return { root, wt, pin, tip: headSha(wt) };
}

test("a held tail that contains the role's own pin joins it instead of waiting beside it", async () => {
  const { root, wt, pin, tip } = await containedPinFixture();
  assert.ok(await isMergedInto(root, pin, tip), "the fixture holds the tip ABOVE the pinned commit");
  const ctx = { ...makeCtx(root, wt), queuedSummary: { sha: pin, summary: "the healer's first fix" } };

  const recovered = await recoverLeftover(ctx);

  assert.equal(recovered?.kind, "pinned", "the joined tip is the waiting pin, not a held tail");
  const entry = recovered?.kind === "pinned" ? recovered.entry : null;
  assert.equal(entry?.sha, tip, "the recovered entry names the joined tip");
  assert.equal(entry?.summary, "recovered leftover work from improve: the healer's second fix");
  assert.equal(await refSha(root, mergeRefName(ROLE)), tip, "the pin is re-pointed to the tip");
  assert.equal(headSha(wt), tip, "recovery never resets the branch or the worktree");
  assert.ok(!(await isMergedInto(root, tip, "main")), "nothing merged in-run — the drain owns the merge");
  assert.deepEqual(queuedMerges(root), [], "the pin is the waiting state — no queue file");
  assert.deepEqual(
    eventsOfType(root, "merge_queued").map((e) => e.commit),
    [tip],
    "a new sha is a fresh enqueue, logged once",
  );
});

test("a held tail is not joined while the role's change is in flight: the wait keeps the old pin", async () => {
  const { root, wt, pin, tip } = await containedPinFixture();
  // The merge slot is working this role's change right now (invariant 3: one in-flight change
  // per role) — its sha must never be re-pointed under the slot.
  writeMergeMarker(root, { role: ROLE, sha: pin, summary: "the healer's first fix", startedAt: Date.now(), stage: "merging" });
  const ctx = { ...makeCtx(root, wt), queuedSummary: { sha: pin, summary: "the healer's first fix" } };

  const recovered = await recoverLeftover(ctx);

  assert.equal(recovered?.kind, "relief_wait", "an in-flight change keeps the held tail held");
  assert.equal(await refSha(root, mergeRefName(ROLE)), pin, "the in-flight pin keeps its sha");
  assert.equal(headSha(wt), tip, "the held commit survives untouched");
  assert.equal(eventsOfType(root, "merge_queued").length, 0, "nothing is re-queued");
});

test("a held tail that does NOT contain the pin still waits beside it: nothing is re-pointed", async () => {
  // The rebase residue the join must never touch: the branch was rewritten onto main, so its
  // tip carries the same work under a different sha and the pinned commit is no longer in its
  // history. Adopting that tip would orphan the pinned commit, so this stays today's relief_wait.
  const root = makeRepo();
  const wt = await ensureWorktree(root, ROLE, "main");
  seedCommit(wt, "fix1.txt", "the first fix\n", "tumwater(improve): the healer's first fix");
  const pin = headSha(wt);
  await setRef(root, mergeRefName(ROLE), pin);
  seedCommit(wt, "fix2.txt", "the second fix\n", "tumwater(improve): the healer's second fix");
  sh(wt, "git", "reset", "--soft", "main");
  sh(wt, "git", "commit", "-m", "tumwater(improve): both fixes, squashed onto main");
  const tip = headSha(wt);
  assert.ok(!(await isMergedInto(root, pin, tip)), "the fixture holds the tip BESIDE the pinned commit");
  const ctx = { ...makeCtx(root, wt), queuedSummary: { sha: pin, summary: "the healer's first fix" } };

  const recovered = await recoverLeftover(ctx);

  assert.equal(recovered?.kind, "relief_wait", "a sibling tail is still held, not joined");
  assert.equal(await refSha(root, mergeRefName(ROLE)), pin, "the waiting pin keeps its sha");
  assert.equal(headSha(wt), tip, "the held commit survives untouched");
  assert.equal(eventsOfType(root, "merge_queued").length, 0, "nothing is re-queued");
});

test("a stash naming another sha does not claim the pin: it is recovered as leftover work", async () => {
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main");
  // A stash left by a change whose pin went away without a merge outcome names some other sha.
  const ctx = { ...makeCtx(root, wt), queuedSummary: { sha: "c".repeat(40), summary: "an older change" } };

  const recovered = await recoverLeftover(ctx);

  assert.equal(recovered?.kind, "pinned", "only the stash's own sha is the role's waiting change");
  assert.equal(recovered?.kind === "pinned" ? recovered.entry.sha : null, sha);
  assert.equal(eventsOfType(root, "merge_queued").length, 1);
});

test("a pin at the conflict cap with a held queuedSummary still hands back, not no-ops", async () => {
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main");
  // A relief run that held a commit on the branch while a pin that reached the conflict cap
  // drains: the queuedSummary is the held commit, the pin is at the cap. The no-op must NOT
  // fire here — the cap conflict must fall through to the `handback` so the role resolves it.
  seedCommit(wt, "held.txt", "held work\n", "tumwater(improve): held on the branch");
  const held = headSha(wt);
  const ctx = {
    ...makeCtx(root, wt),
    queuedSummary: { sha: held, summary: "held on the branch" },
    mergeConflicts: { sha, count: MERGE_CONFLICT_LIMIT },
  };

  const recovered = await recoverLeftover(ctx);

  assert.equal(recovered?.kind, "handback", "the at-cap pin's conflict is handed back, not no-op'd");
  assert.equal(await refSha(root, mergeRefName(ROLE)), sha, "the pin survives for the author to resolve");
});

test("a stale pin is dropped", async () => {
  const { root } = await pinnedFixture();
  sh(root, "git", "merge", "--ff-only", "stray");
  const wt = await ensureWorktree(root, ROLE, "main");
  // The crash residue the drop exists for: a stale in-flight marker beside the stale pin
  // (the drain's own drop clears it; the recovery's drop must too, or the marker leaks a
  // phantom merge the observers see forever — test/orchestrator-3.e2e.test.ts's flake).
  writeMergeMarker(root, { role: ROLE, sha: headSha(root), summary: "stale", startedAt: Date.now(), stage: "merging" });

  assert.equal(await recoverLeftover(makeCtx(root, wt)), null);
  assert.equal(await refSha(root, mergeRefName(ROLE)), null, "the stale pin was deleted");
  assert.equal(fs.existsSync(mergeStatePath(root)), false, "the stale pin's marker record was cleared with the drop");
});

test("a pin whose merges hit the merge-conflict cap is handed back, not re-pinned", async () => {
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main");

  // One short of the cap: still a retry.
  const below = { ...makeCtx(root, wt), mergeConflicts: { sha, count: MERGE_CONFLICT_LIMIT - 1 } };
  assert.equal((await recoverLeftover(below))?.kind, "pinned");
  assert.deepEqual(queuedMerges(root), [], "no queue file is written — the pin is the waiting state");

  // A streak for another sha says nothing about this pin.
  const other = { ...makeCtx(root, wt), mergeConflicts: { sha: "0".repeat(40), count: MERGE_CONFLICT_LIMIT } };
  assert.equal((await recoverLeftover(other))?.kind, "pinned");

  // At the cap with no prior hand-back: the pin stays and the author gets it back to resolve.
  const atCap = { ...makeCtx(root, wt), mergeConflicts: { sha, count: MERGE_CONFLICT_LIMIT } };
  const recovered = await recoverLeftover(atCap);

  assert.deepEqual(recovered, { kind: "handback", sha, summary: "stranded work", attempts: MERGE_CONFLICT_LIMIT });
  assert.equal(await refSha(root, mergeRefName(ROLE)), sha, "the pin stays for the author's re-apply");
  assert.deepEqual(queuedMerges(root), [], "nothing is queued");
});

test("a pin at the cap whose lineage was already handed back is discarded, naming the hand-back", async () => {
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main");

  const atCap = {
    ...makeCtx(root, wt),
    mergeConflicts: { sha, count: MERGE_CONFLICT_LIMIT },
    conflictHandback: { sha, at: Date.now(), reason: "merge" as const, applied: true },
  };
  const recovered = await recoverLeftover(atCap);

  assert.deepEqual(recovered, { kind: "discarded", sha, summary: "stranded work", attempts: MERGE_CONFLICT_LIMIT });
  assert.equal(await refSha(root, mergeRefName(ROLE)), null, "the pin is deleted");
  assert.deepEqual(queuedMerges(root), [], "nothing is queued");
  const warned = warningMessages(root);
  assert.ok(
    warned.some((m) =>
      m.includes(`discarding leftover ${shortSha(sha)} after ${MERGE_CONFLICT_LIMIT} merges`),
    ),
    "the discard is warned, naming the sha",
  );
  assert.ok(warned.some((m) => m.includes("even after sending it back to the role to resolve")), "the warning names the hand-back");
});

test("a role whose merge is already queued is not enqueued twice", async () => {
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main");
  enqueueMerge(root, { role: ROLE, sha, run: 3, summary: "the original entry", enqueuedAt: Date.now() });

  const recovered = await recoverLeftover(makeCtx(root, wt));

  assert.equal(recovered?.kind, "already_queued");
  assert.equal(recovered?.kind === "already_queued" && recovered.entry.summary, "the original entry");
  assert.equal(queuedMerges(root).length, 1, "the queue still holds one entry for the role");
  assert.equal(eventsOfType(root, "merge_queued").length, 0, "no second merge_queued");
  assert.equal(await refSha(root, mergeRefName(ROLE)), sha, "the pin is untouched");
});

test("a queued merge with a relief commit ahead of main recovers relief_wait, not already_queued", async () => {
  const root = makeRepo();
  const wt = await ensureWorktree(root, ROLE, "main");
  enqueueMerge(root, { role: ROLE, sha: "a".repeat(40), run: 3, summary: "queued change", enqueuedAt: Date.now() });
  seedCommit(wt, "relief.txt", "held work\n", "relief run held this commit");
  const tip = headSha(wt);

  const recovered = await recoverLeftover(makeCtx(root, wt));

  assert.equal(recovered?.kind, "relief_wait");
  assert.equal(recovered?.kind === "relief_wait" && recovered.entry.summary, "queued change");
  assert.equal(queuedMerges(root).length, 1, "the queue still holds just the one entry");
  assert.equal(await refSha(root, mergeRefName(ROLE)), null, "no pin is created for the held commit");
  assert.equal(headSha(wt), tip, "the held commit stays on the branch");
  assert.equal(eventsOfType(root, "merge_queued").length, 0, "nothing extra is enqueued");
});

// BUGS.md 2026-09-19: recovery re-merged a high-friction commit without its flag (and its
// body), so the reviewer skipped the extra scrutiny the flag exists to trigger. Both are
// already durable in the commit message the harness stamped; recovery reads them back.
test("recovery reads the pinned commit's body and high-friction flag back out of its message", async () => {
  const { root, sha } = await pinnedFixture(
    [
      "tumwater(improve): slow but worthwhile",
      "",
      "WHY: the fix was fiddly",
      "RISK: touches the merge path",
      "VERIFIED: npm test, all pass",
      "",
      commitTrailer("improve", 5, 44, 20_000, 4.2),
    ].join("\n"),
  );
  const wt = await ensureWorktree(root, ROLE, "main");

  const recovered = await recoverLeftover(makeCtx(root, wt));
  assert.equal(recovered?.kind, "pinned");
  assert.deepEqual(queuedMerges(root), [], "no queue file is written — the pin is the waiting state");
  const entry = recovered?.kind === "pinned" ? recovered.entry : null;
  assert.equal(entry?.sha, sha);
  assert.equal(entry?.highFriction, true, "the Friction trailer sets the review flag");
  assert.equal(
    entry?.body,
    "WHY: the fix was fiddly\nRISK: touches the merge path\nVERIFIED: npm test, all pass",
    "the commit body rides into the review gate",
  );
  assert.equal(
    entry?.summary,
    "recovered leftover work from improve: slow but worthwhile",
    "the subject rides into the merged summary with the harness stamp stripped",
  );
});

test("recovery copies the commit's Claim and Prior-review trailers into the recovered entry", async () => {
  const rejected = "a".repeat(40);
  const claim = { file: "PLANS.md" as const, key: "alpha", title: "Alpha (planned 2026-01-01 by operator)" };
  const priorReview = { sha: rejected, reasons: ["fix the bug", "add a test"], counts: [1, 1] };
  const { root, sha } = await pinnedFixture(
    [
      "tumwater(improve): revise the feature",
      "",
      "WHY: resolving the rejection",
      "",
      commitTrailer("improve", 5, 3, 10_000, undefined, 1, undefined, claim, priorReview),
    ].join("\n"),
  );
  const wt = await ensureWorktree(root, ROLE, "main");

  const recovered = await recoverLeftover(makeCtx(root, wt));
  assert.equal(recovered?.kind, "pinned");
  assert.deepEqual(queuedMerges(root), [], "no queue file is written — the pin is the waiting state");
  const entry = recovered?.kind === "pinned" ? recovered.entry : null;
  assert.equal(entry?.sha, sha);
  assert.equal(entry?.revisionRound, 1, "the Revision trailer still sets the round");
  assert.deepEqual(entry?.claim, claim, "the Claim trailer rides into the recovered entry");
  assert.deepEqual(entry?.priorReview, priorReview, "the Prior-review trailer rides into the recovered entry");
});

test("recovery of a commit that stamps no Claim or Prior-review trailer carries neither field", async () => {
  // A commit predating the trailers (e.g. a routine friction-only commit): the recovered entry
  // is exactly the pre-3j shape — the two fields are absent, not undefined keys.
  const { root, sha } = await pinnedFixture(
    [
      "tumwater(improve): slow but worthwhile",
      "",
      "WHY: the fix was fiddly",
      "",
      commitTrailer("improve", 5, 44, 20_000, 4.2),
    ].join("\n"),
  );
  const wt = await ensureWorktree(root, ROLE, "main");

  const recovered = await recoverLeftover(makeCtx(root, wt));
  assert.equal(recovered?.kind, "pinned");
  assert.deepEqual(queuedMerges(root), [], "no queue file is written — the pin is the waiting state");
  const entry = recovered?.kind === "pinned" ? recovered.entry : null;
  assert.equal(entry?.sha, sha);
  assert.equal(entry?.claim, undefined);
  assert.equal(entry?.priorReview, undefined);
});

test("a stale ref already contained in main is deleted without queuing anything", async () => {
  const { root, sha } = await pinnedFixture();
  // Simulate the crash window: the work merged on main but the ref deletion never ran.
  sh(root, "git", "merge", "--ff-only", "stray");
  assert.ok(await isMergedInto(root, sha, "main"), "fixture sanity: the pin is now contained in main");
  const wt = await ensureWorktree(root, ROLE, "main");

  assert.equal(await hasUnmergedPin(root, ROLE), true, "a stale pin reads as pinned until recovery deletes it");
  assert.equal(await recoverLeftover(makeCtx(root, wt)), null);
  assert.equal(await hasUnmergedPin(root, ROLE), false);

  assert.deepEqual(queuedMerges(root), [], "contained work is never re-queued");
  assert.equal(await refSha(root, mergeRefName(ROLE)), null, "the stale pin was cleaned up");
});

/** A repo whose merge pin is a loose ref file naming a commit that does not exist. */
function danglingPinFixture(): string {
  const root = makeRepo();
  const refFile = path.join(root, ".git", mergeRefName(ROLE));
  writeFileDeep(refFile, `${"1".repeat(40)}\n`);
  return root;
}

test("a pin whose commit is missing is dropped with a warning and nothing is queued", async () => {
  const root = danglingPinFixture();
  const wt = await ensureWorktree(root, ROLE, "main");
  // A dangling pin's sibling marker is crash residue too — the recovery's drop clears it.
  writeMergeMarker(root, { role: ROLE, sha: "1".repeat(40), summary: "dangling", startedAt: Date.now(), stage: "merging" });

  assert.equal(await recoverLeftover(makeCtx(root, wt)), null);

  assert.deepEqual(queuedMerges(root), []);
  assert.equal(await refSha(root, mergeRefName(ROLE)), null);
  assert.equal(fs.existsSync(mergeStatePath(root)), false, "the dangling pin's marker record was cleared with the drop");
  const warnings = warningMessages(root).filter((m) => m.includes("dropped merge pin"));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /dropped merge pin 1111111/);
  assert.match(warnings[0]!, /missing/);
});

test("pinnedRetrySha drops a pin whose commit is missing", async () => {
  const root = danglingPinFixture();

  assert.equal(await pinnedRetrySha(root, ROLE, "main", {}), null);

  assert.equal(await refSha(root, mergeRefName(ROLE)), null);
});

test("an unpinned commit ahead of main (crash in the commit→pin window) is adopted and queued from the branch tip", async () => {
  const root = makeRepo();
  const wt = await ensureWorktree(root, ROLE, "main");
  fs.appendFileSync(path.join(wt, "seed.txt"), "unpinned work\n");
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "committed but the pin write never happened");
  const tip = headSha(wt);
  assert.equal(await refSha(root, mergeRefName(ROLE)), null, "fixture sanity: no pin exists");

  const recovered = await recoverLeftover(makeCtx(root, wt));
  assert.equal(recovered?.kind, "pinned");
  assert.deepEqual(queuedMerges(root), [], "no queue file is written — the pin is the waiting state");
  assert.equal(recovered?.kind === "pinned" ? recovered.entry.sha : null, tip, "the branch tip is the recovered sha when no pin survived");
  // The unpinned commit was adopted into the pin scheme: an under-cap review failure keeps this
  // ref for the strike cap's retry exactly as for a normally pinned one.
  assert.equal(await refSha(root, mergeRefName(ROLE)), tip, "the fallback adopts the pin");
});

test("a no-pin ahead-of-main commit is adopted into the pin scheme and queued", async () => {
  const root = makeRepo();
  const wt = await ensureWorktree(root, ROLE, "main");
  seedCommit(wt, "held.txt", "held work\n", "commit the hold names");
  const tip = headSha(wt);
  assert.equal(await refSha(root, mergeRefName(ROLE)), null, "fixture sanity: no pin");

  const recovered = await recoverLeftover(makeCtx(root, wt));

  assert.equal(recovered?.kind, "pinned");
  assert.equal(recovered?.kind === "pinned" ? recovered.entry.sha : null, tip);
  assert.equal(await refSha(root, mergeRefName(ROLE)), tip, "the tip is adopted into a pin");
});

test("a pin is never held by a reviewer config: a formerly-held leftover re-queues as any other pin", async () => {
  // The permanent reviewer-config hold is gone: with no pre-merge reviewer, no selector can fail.
  // A leftover that the old hold would have parked re-queues through the same path every pin does.
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main");

  const recovered = await recoverLeftover(makeCtx(root, wt));

  assert.equal(recovered?.kind, "pinned");
  assert.equal((recovered as { entry?: { sha: string } })?.entry?.sha, sha, "the formerly-held pin is re-queued");
  assert.equal(await refSha(root, mergeRefName(ROLE)), sha, "the pin stays for the merge slot");
});

test("a failed pin adoption is logged and queues nothing: the commit stays on the branch", async () => {
  const root = makeRepo();
  const wt = await ensureWorktree(root, ROLE, "main");
  fs.appendFileSync(path.join(wt, "seed.txt"), "unpinned work\n");
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "committed but the pin write never happened");
  const tip = headSha(wt);
  // A read-only .git tree makes `git update-ref` fail (cannot create or lock the ref) while
  // every read (rev-parse, rev-list) still succeeds — a standing stand-in for a failed pin
  // write. Recursive: git needs write permission on the specific ref directory it locks.
  sh(root, "chmod", "-R", "a-w", ".git");
  try {
    const recovered = await recoverLeftover(makeCtx(root, wt));

    assert.deepEqual(recovered, { kind: "unpinned", sha: tip }, "the caller learns the commit is still unpinned");
    assert.deepEqual(queuedMerges(root), [], "a merge without its pin is never queued");
    assert.equal(await refSha(root, mergeRefName(ROLE)), null, "no pin was created");
    assert.equal(headSha(wt), tip, "the commit is still on the branch");
    // The failed adoption is recorded for the transcript, not swallowed.
    const warn = readEvents(root).find((e) => e.type === "warning");
    assert.ok(warn, "the adoption failure is logged as a warning event");
    assert.match(String(warn.message), /failed to adopt unpinned leftover/);
    assert.equal(warn.source, ROLE);
  } finally {
    sh(root, "chmod", "-R", "u+w", ".git");
  }
});

test("an unreadable ref read and an unreadable worktree both read as no leftover: nothing queued", async () => {
  const root = tmpdir(); // not a git repo at all — every git command in it fails
  const bogusWt = tmpdir();

  assert.equal(await recoverLeftover(makeCtx(root, bogusWt)), null, "a failed ref read never queues anything");
  assert.deepEqual(queuedMerges(root), []);
});

test("deleteRef is idempotent (terminal-outcome cleanup can run twice)", async () => {
  const root = makeRepo();
  sh(root, "git", "commit", "--allow-empty", "-m", "pin target");
  const sha = headSha(root);
  await setRef(root, mergeRefName(ROLE), sha);

  await deleteRef(root, mergeRefName(ROLE));
  await assert.doesNotReject(() => deleteRef(root, mergeRefName(ROLE)));

  assert.equal(await refSha(root, mergeRefName(ROLE)), null);
});

// The metadata recovery presents to the review gate comes from the pinned commit's own
// message; when that message is unreadable — commitMessage trims %B to "" for an empty-message
// commit, so recoveredMetadata returns {} — recovery must still work and fall back to the bare
// provenance label instead of leaking "undefined" into the queue entry or the failure digest.

test("a pinned commit with no readable subject is queued under the bare provenance label", async () => {
  const { root, sha } = await pinnedFixture("", ["--allow-empty-message"]);
  const wt = await ensureWorktree(root, ROLE, "main");

  const recovered = await recoverLeftover(makeCtx(root, wt));
  assert.equal(recovered?.kind, "pinned");
  assert.deepEqual(queuedMerges(root), [], "no queue file is written — the pin is the waiting state");
  const entry = recovered?.kind === "pinned" ? recovered.entry : null;
  assert.equal(entry?.sha, sha);
  assert.equal(entry?.summary, "recovered leftover work from improve", "no subject: the bare label");
  assert.equal(entry?.body, undefined, "no body without a message");
  assert.equal(entry?.highFriction, undefined, "no flag without a message");
});

test("a handed-back commit with no readable subject falls back to the bare sha label", async () => {
  const { root, sha } = await pinnedFixture("", ["--allow-empty-message"]);
  const wt = await ensureWorktree(root, ROLE, "main");

  const atCap = { ...makeCtx(root, wt), mergeConflicts: { sha, count: MERGE_CONFLICT_LIMIT } };
  assert.deepEqual(await recoverLeftover(atCap), {
    kind: "handback",
    sha,
    summary: `leftover ${shortSha(sha)}`,
    attempts: MERGE_CONFLICT_LIMIT,
  });
  assert.equal(await refSha(root, mergeRefName(ROLE)), sha, "the pin stays for the author's re-apply");
});

// recoverLeftover's event writes are best-effort (src/events/events.ts): the enqueue, the pin
// delete, and the unpinned return are durable before the warning/log runs, so an unwritable
// events feed (ENOSPC, EACCES, the path replaced by a directory) must not throw out of recovery
// and turn a completed salvage into a run error. Fault injected as in
// test/gate-event-best-effort.test.ts — a directory where events.jsonl belongs, so every append
// throws EISDIR while the rest of the root still writes.
test("a pinned leftover is still queued when the events feed is unwritable", async () => {
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main");
  unwritableEvents(root);

  const recovered = await recoverLeftover(makeCtx(root, wt));

  assert.equal(recovered?.kind, "pinned", "the pin result survives the failed log");
  assert.equal(await refSha(root, mergeRefName(ROLE)), sha, "the pin stays even when the log fails");
  assert.deepEqual(queuedMerges(root), [], "no queue file is written — the pin is the waiting state");
});

test("a failed pin adoption still returns unpinned when the events feed is unwritable", async () => {
  const root = makeRepo();
  const wt = await ensureWorktree(root, ROLE, "main");
  fs.appendFileSync(path.join(wt, "seed.txt"), "unpinned work\n");
  sh(wt, "git", "add", "-A");
  sh(wt, "git", "commit", "-m", "committed but the pin write never happened");
  const tip = headSha(wt);
  sh(root, "chmod", "-R", "a-w", ".git");
  try {
    unwritableEvents(root);
    assert.deepEqual(await recoverLeftover(makeCtx(root, wt)), { kind: "unpinned", sha: tip });
  } finally {
    sh(root, "chmod", "-R", "u+w", ".git");
  }
});

test("a discarded leftover is still deleted when the events feed is unwritable", async () => {
  const { root, sha } = await pinnedFixture();
  const wt = await ensureWorktree(root, ROLE, "main");
  const atCap = {
    ...makeCtx(root, wt),
    mergeConflicts: { sha, count: MERGE_CONFLICT_LIMIT },
    conflictHandback: { sha, at: Date.now(), reason: "merge" as const, applied: true },
  };
  unwritableEvents(root);

  const recovered = await recoverLeftover(atCap);

  assert.equal(recovered?.kind, "discarded", "the discard result survives the failed warning");
  assert.equal(await refSha(root, mergeRefName(ROLE)), null, "the pin is deleted");
});
