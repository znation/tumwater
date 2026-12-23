import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { bottomQueuedFile, movePromptToBottom, movePromptToTop, topQueuedFile } from "../src/inbox/inbox-top.js";
import {
  dequeueRolePrompt,
  enqueueRolePrompt,
  inboxSize,
  queuedFiles,
  queuedRolePromptRecords,
  queuedRolePrompts,
  removeSameStemSiblings,
} from "../src/inbox/inbox.js";
import { imageReferencePaths } from "../src/inbox/inbox-attachments.js";
import { notBeforeMs } from "../src/inbox/prompt-not-before.js";
import { queueFileStamp } from "../src/files/file-queue.js";
import { roleInboxDir } from "../src/paths.js";
import { eventsOfType, warningMessages } from "./fixtures/log-fixtures.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { errnoError, patchFsMethod, withThrowingFs } from "./helpers/fs-faults.js";

/** src/inbox/inbox-top.ts's own tests: moving one queued prompt to the head of its role's
 * queue (`tumwater prompt --top <n>`) or to its back (`tumwater prompt --bottom <n>`) — position
 * addressing, the race policy, the deferral carry-over, the attachment carry-over, and the
 * prompt_topped / prompt_bottomed events. Mirrors the cancel and edit coverage, since top and
 * bottom share their position resolution and race policy. */

test("movePromptToTop moves the Nth queued prompt to the head, text byte-identical, and logs prompt_topped", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  const third = enqueueRolePrompt(root, "feature", "third");
  const thirdText = fs.readFileSync(third, "utf8");
  // The queue's smallest stamp is the first enqueued prompt's; the moved file takes one below.
  const minStamp = Math.min(
    ...queuedFiles(root, "feature").map((f) => queueFileStamp(path.basename(f)) as number),
  );

  const outcome = movePromptToTop(root, "feature", 3);
  assert.deepEqual(outcome, { status: "topped", preview: "third" });

  // The moved prompt now leads the queue: its file was renamed to a stamp below the old
  // minimum, so it is the oldest (first) entry; the text is byte-identical.
  const after = queuedFiles(root, "feature");
  assert.equal(after.length, 3);
  const movedFile = after[0] as string;
  assert.notEqual(movedFile, third, "the moved prompt has a new (smaller-stamp) file name");
  assert.equal(fs.readFileSync(movedFile, "utf8"), thirdText, "the moved text is byte-identical");
  assert.equal(queueFileStamp(path.basename(movedFile)), minStamp - 1);
  assert.equal(fs.existsSync(third), false, "the old queue file was removed");
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["third", "first", "second"]);
  // The role dequeues the moved prompt first.
  assert.equal(dequeueRolePrompt(root, "feature"), "third");

  // One prompt_topped event under the target role, previewing the moved prompt.
  const events = eventsOfType(root, "prompt_topped");
  assert.equal(events.length, 1);
  assert.equal(events[0]?.source, "feature");
  assert.equal(String(events[0]?.preview), "third");
});

test("movePromptToTop refuses position 1 (already first) and errors out of range with no side effects", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "only");

  assert.throws(() => movePromptToTop(root, "feature", 1), /already first/);
  for (const bad of [0, 2, 99]) {
    assert.throws(() => movePromptToTop(root, "feature", bad), /no prompt at position/);
  }
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["only"], "nothing touched on failure");
  assert.equal(eventsOfType(root, "prompt_topped").length, 0, "no event on a failed move");
});

test("movePromptToTop returns gone when the file disappears between listing and reading", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "a");
  enqueueRolePrompt(root, "feature", "b");

  // The role dequeued the target concurrently: the read hits ENOENT before any rename — the
  // same race the cancel/edit paths share — reported as gone, never a throw.
  withThrowingFs("readFileSync", errnoError("ENOENT"), () => {
    assert.deepEqual(movePromptToTop(root, "feature", 2), { status: "gone" });
  });
  assert.equal(eventsOfType(root, "prompt_topped").length, 0, "no event on a raced-out move");
});

/** A reorder must carry an attached prompt's image to the new queue file's stem, or the
 * fulfill/cancel sweep (removeSameStemSiblings, keyed on that stem) would never find it. */
test("movePromptToTop carries an attached image to the new stem and leaves no old-stem leak", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  const third = enqueueRolePrompt(root, "feature", "third");
  const oldStem = path.basename(third, ".md");
  const oldImage = path.join(roleInboxDir(root, "feature"), `${oldStem}.png`);
  fs.writeFileSync(oldImage, "png-bytes");
  fs.writeFileSync(third, `third\n\n[image attached: ${oldImage}]`);

  const outcome = movePromptToTop(root, "feature", 3);
  assert.equal(outcome.status, "topped");
  const newFile = queuedFiles(root, "feature")[0] as string;
  const newStem = path.basename(newFile, ".md");
  assert.notEqual(newStem, oldStem);

  // The reference line now names a path under the new stem, and that file exists.
  const ref = imageReferencePaths(fs.readFileSync(newFile, "utf8"))[0] as string;
  assert.ok(ref, "the reference line survived the move");
  assert.equal(fs.existsSync(ref), true, "the image file moved with the prompt");
  assert.ok(path.basename(ref).startsWith(newStem), "the referenced basename matches the new stem");
  assert.equal(fs.existsSync(oldImage), false, "no same-stem sibling is left under the old stem");

  // The fulfilling sweep under the new file finds and removes the moved image.
  removeSameStemSiblings(root, "feature", newFile);
  assert.equal(fs.existsSync(ref), false, "the new-stem image is swept with its prompt");
});

/** The reorder's attachment half is best effort per image: one that cannot be renamed stays
 * under the old stem, named in a warning, while the attachments around it still move — so a
 * single unmovable file never fails the reorder or strands the rest under a dead stem. */
test("movePromptToTop warns and still completes the reorder when one attachment cannot be renamed", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "first");
  const second = enqueueRolePrompt(root, "feature", "second");
  const oldStem = path.basename(second, ".md");
  const stuck = path.join(roleInboxDir(root, "feature"), `${oldStem}.png`);
  const free = path.join(roleInboxDir(root, "feature"), `${oldStem}-2.png`);
  fs.writeFileSync(stuck, "png-bytes");
  fs.writeFileSync(free, "png-bytes");
  fs.writeFileSync(second, `second\n\n[image attached: ${stuck}]\n[image attached: ${free}]`);

  // Only the stuck image's rename fails; the queue file's own tmp+rename falls through.
  const undo = patchFsMethod("renameSync", (orig) => (...args: unknown[]) => {
    if (args[0] === stuck) throw errnoError("EBUSY");
    return (orig as (...a: unknown[]) => unknown)(...args);
  });
  try {
    const outcome = movePromptToTop(root, "feature", 2);
    assert.equal(outcome.status, "topped", "the reorder completes despite the unmovable attachment");
    // The preview still leads with the moved prompt's body (its truncation to 80 chars is
    // inbox.ts's own contract, pinned in the preview's tests, not re-derived here).
    assert.ok(outcome.status === "topped" && outcome.preview.startsWith("second"), "the preview leads with the body");
  } finally {
    undo();
  }

  // The reorder completed: the prompt leads the queue and the old queue file is gone.
  const after = queuedFiles(root, "feature");
  assert.equal(after.length, 2);
  const newFile = after[0] as string;
  assert.notEqual(newFile, second, "the prompt moved to a new stem");
  assert.equal(fs.existsSync(second), false);
  const records = queuedRolePrompts(root, "feature");
  assert.equal(records.length, 2);
  assert.ok(records[0]?.startsWith("second"), "the moved prompt leads the queue");
  assert.ok(records[1]?.startsWith("first"), "the other prompt keeps its place behind it");

  // The stuck image stays under the old stem and its reference passes through unchanged;
  // the movable one took the new stem, and the moved text names its new path.
  assert.ok(fs.existsSync(stuck), "the unmovable attachment stayed where it is");
  const newText = fs.readFileSync(newFile, "utf8");
  assert.ok(newText.includes(`[image attached: ${stuck}]`), "the stuck reference passes through unchanged");
  const movedRef = imageReferencePaths(newText).find((p) => p !== stuck) as string;
  assert.ok(movedRef, "the movable attachment's reference names a new path");
  assert.ok(path.basename(movedRef).startsWith(path.basename(newFile, ".md")), "it moved under the new stem");
  assert.ok(fs.existsSync(movedRef), "the moved image exists at its new path");
  assert.equal(fs.existsSync(free), false, "the old-stem name is gone");

  // One warning names the stuck attachment in full, and the move still logged its event.
  assert.deepEqual(warningMessages(root), [`${path.basename(stuck)}: EBUSY`]);
  const events = eventsOfType(root, "prompt_topped");
  assert.equal(events.length, 1);
  assert.equal(events[0]?.source, "feature");
});

test("movePromptToTop whose queue-file write fails moves the image back and leaves the queue as it was", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "first");
  const second = enqueueRolePrompt(root, "feature", "second");
  const oldStem = path.basename(second, ".md");
  const oldImage = path.join(roleInboxDir(root, "feature"), `${oldStem}.png`);
  fs.writeFileSync(oldImage, "png-bytes");
  fs.writeFileSync(second, `second\n\n[image attached: ${oldImage}]`);
  const before = fs.readdirSync(roleInboxDir(root, "feature")).sort();
  const textBefore = fs.readFileSync(second, "utf8");

  const undo = patchFsMethod("writeFileSync", (orig) => (...args) => {
    if (typeof args[0] === "string" && args[0].includes(".md.tmp-")) throw new Error("disk full");
    return orig(...args);
  });
  try {
    assert.throws(() => movePromptToTop(root, "feature", 2), /disk full/);
  } finally {
    undo();
  }

  assert.deepEqual(fs.readdirSync(roleInboxDir(root, "feature")).sort(), before);
  assert.equal(fs.readFileSync(second, "utf8"), textBefore);
  assert.equal(eventsOfType(root, "prompt_topped").length, 0);
});

test("movePromptToTop whose old queue file cannot be removed takes the new copy back out, so the prompt is not queued twice", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "first");
  const second = enqueueRolePrompt(root, "feature", "second");
  const oldStem = path.basename(second, ".md");
  const oldImage = path.join(roleInboxDir(root, "feature"), `${oldStem}.png`);
  fs.writeFileSync(oldImage, "png-bytes");
  fs.writeFileSync(second, `second\n\n[image attached: ${oldImage}]`);
  const before = fs.readdirSync(roleInboxDir(root, "feature")).sort();
  const textBefore = fs.readFileSync(second, "utf8");

  // Only the old file's removal fails; the new copy's write succeeds before it.
  const undo = patchFsMethod("rmSync", (orig) => (target, ...rest) => {
    if (path.basename(String(target)) === path.basename(second)) throw errnoError("EBUSY");
    return orig(target, ...rest);
  });
  try {
    assert.throws(() => movePromptToTop(root, "feature", 2), /EBUSY/);
  } finally {
    undo();
  }

  assert.deepEqual(fs.readdirSync(roleInboxDir(root, "feature")).sort(), before, "no second copy and the image is back under the old stem");
  assert.equal(fs.readFileSync(second, "utf8"), textBefore);
  assert.equal(queuedFiles(root, "feature").length, 2);
  assert.equal(eventsOfType(root, "prompt_topped").length, 0);
});

/** A prompt's --at deferral rides in its text; the rename must keep it, or a deferred prompt
 * moved to the front would be delivered early. */
test("movePromptToTop preserves a --at deferral: a future prompt is still not deliverable early", () => {
  const root = tmpdir();
  const dueMs = Date.now() + 60 * 60_000;
  enqueueRolePrompt(root, "feature", "deferred-one", dueMs);
  enqueueRolePrompt(root, "feature", "deferred-two", dueMs);

  // Move position 2 to the head: both are still deferred, so neither becomes deliverable.
  const outcome = movePromptToTop(root, "feature", 2);
  assert.equal(outcome.status, "topped");
  assert.equal(inboxSize(root, "feature"), 0, "a deferred prompt is not counted as deliverable");
  assert.equal(dequeueRolePrompt(root, "feature"), null, "a deferred prompt is not delivered early");

  // The moved prompt sits at the head of the queue and still carries its marker.
  const records = queuedRolePromptRecords(root, "feature");
  assert.equal(records.length, 2);
  assert.ok(String(records[0]?.text).includes("deferred-two"), "the moved (deferred) prompt is first");
  assert.equal(notBeforeMs(records[0]?.text as string), dueMs, "the deferral survives the move");
  assert.equal(records[0]?.notBeforeMs, dueMs);
});

/** Among the deliverable prompts, the moved one is the next delivered — the reorder is a real
 * order change, not just a rename with no delivery consequence. */
test("movePromptToTop makes the moved prompt the next delivered", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  enqueueRolePrompt(root, "feature", "third");

  const move = movePromptToTop(root, "feature", 2);
  assert.equal(move.status, "topped");
  // "second" was position 2; after the move it leads the queue and is the first delivered.
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["second", "first", "third"]);
  assert.equal(dequeueRolePrompt(root, "feature"), "second");
});

/** The file-addressed twin (the dashboard's per-row Move to top): topQueuedFile names one
 * queue file by basename, reorders it to the head via the same rename-and-event pairing, and
 * answers already_first/gone instead of throwing for the head and the vanished file. */
test("topQueuedFile moves a named queue file to the head, and answers already_first and gone", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  const third = enqueueRolePrompt(root, "feature", "third");
  const thirdText = fs.readFileSync(third, "utf8");

  const outcome = topQueuedFile(root, "feature", path.basename(third));
  assert.deepEqual(outcome, { status: "topped", preview: "third" });
  const after = queuedFiles(root, "feature");
  assert.equal(after.length, 3);
  assert.equal(fs.readFileSync(after[0] as string, "utf8"), thirdText, "the moved text is byte-identical");
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["third", "first", "second"]);

  // One prompt_topped event under the target role, like the position-addressed move.
  const events = eventsOfType(root, "prompt_topped");
  assert.equal(events.length, 1);
  assert.equal(events[0]?.source, "feature");

  // The queue head answers already_first with no write and no event; the order stays.
  const movedName = path.basename(queuedFiles(root, "feature")[0] as string);
  const head = topQueuedFile(root, "feature", movedName);
  assert.deepEqual(head, { status: "already_first" });
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["third", "first", "second"], "the head is unchanged");
  assert.equal(eventsOfType(root, "prompt_topped").length, 1, "no event on an already-first move");

  // A name the role already dequeued answers gone.
  assert.deepEqual(topQueuedFile(root, "feature", "missing.md"), { status: "gone" });

  // A name failing the shared guard throws, like cancelQueuedFile/editQueuedFile.
  assert.throws(() => topQueuedFile(root, "feature", "../escape.md"), /plain queue-file basename/);
  assert.throws(() => topQueuedFile(root, "feature", "not-a-prompt.txt"), /\.md/);

  // The moved prompt is the next delivered.
  assert.equal(dequeueRolePrompt(root, "feature"), "third");
});

/** Sleep until the wall clock is past `stampMs`, so an enqueue after it takes a strictly later
 * stamp: the --bottom ordering tests then never depend on how a same-millisecond tie sorts. */
function waitPastStamp(stampMs: number): void {
  while (Date.now() <= stampMs) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
  }
}

test("movePromptToBottom moves the Nth queued prompt to the back, text byte-identical, and logs prompt_bottomed", () => {
  const root = tmpdir();
  const dueMs = Date.now() + 60 * 60_000;
  const first = enqueueRolePrompt(root, "feature", "a", dueMs);
  enqueueRolePrompt(root, "feature", "b");
  enqueueRolePrompt(root, "feature", "c");
  const firstText = fs.readFileSync(first, "utf8");

  const outcome = movePromptToBottom(root, "feature", 1);
  assert.deepEqual(outcome, { status: "bottomed", preview: "a" });

  // a leaves the head and takes the last place: the queue reads b, c, a.
  const after = queuedFiles(root, "feature");
  assert.equal(after.length, 3);
  assert.equal(fs.existsSync(first), false, "the old queue file was removed");
  const movedFile = after[2] as string;
  assert.equal(fs.readFileSync(movedFile, "utf8"), firstText, "the moved text is byte-identical");

  // The deferral marker rides in the text, so it survives the move. The deferred prompt is not
  // deliverable yet, so it is absent from queuedRolePrompts' deliverable list; the records keep it.
  const records = queuedRolePromptRecords(root, "feature");
  assert.deepEqual(records.map((r) => String(r.text).trim().split("\n").at(-1)), ["b", "c", "a"]);
  assert.equal(notBeforeMs(records[2]?.text as string), dueMs, "the deferral survives the move");

  // One prompt_bottomed event under the role, previewing the moved prompt; no prompt_topped.
  const events = eventsOfType(root, "prompt_bottomed");
  assert.equal(events.length, 1);
  assert.equal(events[0]?.source, "feature");
  assert.equal(String(events[0]?.preview), "a");
  assert.equal(eventsOfType(root, "prompt_topped").length, 0);
});

test("movePromptToBottom refuses the last position and errors out of range with no side effects", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "x");
  enqueueRolePrompt(root, "feature", "y");
  enqueueRolePrompt(root, "feature", "z");

  assert.throws(() => movePromptToBottom(root, "feature", 3), /already last/);
  for (const bad of [0, 4, 99]) {
    assert.throws(() => movePromptToBottom(root, "feature", bad), /no prompt at position/);
  }
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["x", "y", "z"], "nothing touched on failure");
  assert.equal(eventsOfType(root, "prompt_bottomed").length, 0, "no event on a failed move");
});

test("movePromptToBottom returns gone when the file disappears between listing and reading", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "a");
  enqueueRolePrompt(root, "feature", "b");

  withThrowingFs("readFileSync", errnoError("ENOENT"), () => {
    assert.deepEqual(movePromptToBottom(root, "feature", 1), { status: "gone" });
  });
  assert.equal(eventsOfType(root, "prompt_bottomed").length, 0, "no event on a raced-out move");
});

test("movePromptToBottom carries an attached image to the new stem", () => {
  const root = tmpdir();
  const first = enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  const oldStem = path.basename(first, ".md");
  const oldImage = path.join(roleInboxDir(root, "feature"), `${oldStem}.png`);
  fs.writeFileSync(oldImage, "png-bytes");
  fs.writeFileSync(first, `first\n\n[image attached: ${oldImage}]`);

  assert.equal(movePromptToBottom(root, "feature", 1).status, "bottomed");
  const newFile = queuedFiles(root, "feature")[1] as string;
  const newStem = path.basename(newFile, ".md");
  assert.notEqual(newStem, oldStem);

  const ref = imageReferencePaths(fs.readFileSync(newFile, "utf8"))[0] as string;
  assert.ok(ref, "the reference line survived the move");
  assert.equal(fs.existsSync(ref), true, "the image file moved with the prompt");
  assert.ok(path.basename(ref).startsWith(newStem), "the referenced basename matches the new stem");
  assert.equal(fs.existsSync(oldImage), false, "no same-stem sibling is left under the old stem");
});

test("movePromptToBottom leaves a prompt enqueued after the move behind it", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "a");
  enqueueRolePrompt(root, "feature", "b");
  enqueueRolePrompt(root, "feature", "c");

  assert.equal(movePromptToBottom(root, "feature", 1).status, "bottomed");
  const movedStamp = queueFileStamp(path.basename(queuedFiles(root, "feature")[2] as string)) as number;
  waitPastStamp(movedStamp);
  enqueueRolePrompt(root, "feature", "d");

  assert.deepEqual(queuedRolePrompts(root, "feature"), ["b", "c", "a", "d"]);
  assert.equal(dequeueRolePrompt(root, "feature"), "b");
});

/** The file-addressed twin of movePromptToBottom (the dashboard's per-row Move to back):
 * bottomQueuedFile names one queue file by basename, moves it to the back via the same
 * rename-and-event pairing, and answers already_last/gone instead of throwing for the last
 * file and the vanished one. */
test("bottomQueuedFile moves a named queue file to the back, and answers already_last and gone", () => {
  const root = tmpdir();
  const first = enqueueRolePrompt(root, "feature", "first");
  enqueueRolePrompt(root, "feature", "second");
  enqueueRolePrompt(root, "feature", "third");
  const firstText = fs.readFileSync(first, "utf8");

  const outcome = bottomQueuedFile(root, "feature", path.basename(first));
  assert.deepEqual(outcome, { status: "bottomed", preview: "first" });
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["second", "third", "first"]);
  const after = queuedFiles(root, "feature");
  assert.equal(fs.readFileSync(after[2] as string, "utf8"), firstText, "the moved text is byte-identical");

  // One prompt_bottomed event under the target role, like the position-addressed move.
  const events = eventsOfType(root, "prompt_bottomed");
  assert.equal(events.length, 1);
  assert.equal(events[0]?.source, "feature");

  // The queue's last file answers already_last with no write and no event; the order stays.
  const lastName = path.basename(queuedFiles(root, "feature")[2] as string);
  assert.deepEqual(bottomQueuedFile(root, "feature", lastName), { status: "already_last" });
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["second", "third", "first"], "the last is unchanged");
  assert.equal(eventsOfType(root, "prompt_bottomed").length, 1, "no event on an already-last move");

  // A name the role already dequeued answers gone.
  assert.deepEqual(bottomQueuedFile(root, "feature", "missing.md"), { status: "gone" });

  // A name failing the shared guard throws, like topQueuedFile.
  assert.throws(() => bottomQueuedFile(root, "feature", "../escape.md"), /plain queue-file basename/);
  assert.throws(() => bottomQueuedFile(root, "feature", "not-a-prompt.txt"), /\.md/);
});

test("movePromptToTop's expectId guard refuses a moved position, renaming nothing", () => {
  const root = tmpdir();
  const first = enqueueRolePrompt(root, "feature", "first");
  const second = enqueueRolePrompt(root, "feature", "second");
  enqueueRolePrompt(root, "feature", "third");
  const firstId = path.basename(first, ".md");
  const secondId = path.basename(second, ".md");

  // Position 2 holds second, but the caller expected first's id: moved, carrying the id now
  // at the position — no rename, no reorder, no event.
  assert.deepEqual(movePromptToTop(root, "feature", 2, firstId), { status: "moved", promptId: secondId });
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["first", "second", "third"]);
  assert.deepEqual(eventsOfType(root, "prompt_topped"), [], "no event for a refused move");

  // The position's own id tops exactly as the flagless call does.
  assert.deepEqual(movePromptToTop(root, "feature", 2, secondId), { status: "topped", preview: "second" });
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["second", "first", "third"]);

  // Absent: byte-as-today.
  assert.deepEqual(movePromptToTop(root, "feature", 3), { status: "topped", preview: "third" });
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["third", "second", "first"]);
});

test("movePromptToBottom's expectId guard refuses a moved position, renaming nothing", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "feature", "first");
  const second = enqueueRolePrompt(root, "feature", "second");
  const third = enqueueRolePrompt(root, "feature", "third");
  const secondId = path.basename(second, ".md");
  const thirdId = path.basename(third, ".md");

  // Position 2 holds second, but the caller expected third's id: moved — nothing renamed.
  assert.deepEqual(movePromptToBottom(root, "feature", 2, thirdId), { status: "moved", promptId: secondId });
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["first", "second", "third"]);
  assert.deepEqual(eventsOfType(root, "prompt_bottomed"), [], "no event for a refused move");

  // The position's own id bottoms exactly as the flagless call does.
  assert.deepEqual(movePromptToBottom(root, "feature", 2, secondId), { status: "bottomed", preview: "second" });
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["first", "third", "second"]);

  // Absent: byte-as-today.
  assert.deepEqual(movePromptToBottom(root, "feature", 1), { status: "bottomed", preview: "first" });
  assert.deepEqual(queuedRolePrompts(root, "feature"), ["third", "second", "first"]);
});
