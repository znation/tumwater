import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";import {
  dequeueRolePrompt,
  enqueueRolePrompt,
  inboxSize,
  peekRolePrompt,
  queuedRolePrompts,
  queuedRowsMatching,
  queuedRolePromptEntries,
  deferredRolePrompts,
  queuedListRows,
  renderQueuedList,
  takeQueuedFile
} from "../src/inbox/inbox.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import {
  cancelPrompt,
  cancelQueuedFile,
  cancelRolePrompt,
  queueFileNameProblem,
} from "../src/inbox/inbox-cancel.js";
import { editQueuedFile, readQueuedPromptBody } from "../src/inbox/inbox-edit.js";
import { bottomQueuedFile, topQueuedFile } from "../src/inbox/inbox-top.js";
import { roleInboxDir } from "../src/paths.js";
import { notBeforeMs } from "../src/inbox/prompt-not-before.js";
import { queueFileStamp } from "../src/files/file-queue.js";
import { submitPrompt, submitRolePrompt } from "../src/inbox/inbox-submit.js";
import { eventsOfType, warningMessages } from "./fixtures/log-fixtures.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { errCode } from "../src/errno.js";
import { errnoError, withThrowingFs } from "./helpers/fs-faults.js";

/** Freeze the wall clock for the not-before tests and hand back the ticking handle: the
 * deliverability filters read Date.now(), so node:test's mock Date both pins the stamp math
 * and advances past a marker with one tick. The test context's own mock auto-restores after
 * the test, so one test's clock never leaks into its siblings. */
function mockTimersForInbox(t: TestContext): { tick: (ms: number) => void } { // retired-name-ok: node:test mock clock
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  return { tick: (ms: number) => t.mock.timers.tick(ms) }; // retired-name-ok: node:test mock clock
}

test("inbox is FIFO and dequeues to empty", () => {
  const dir = tmpdir();
  assert.equal(inboxSize(dir, DIRECTOR_ROLE), 0);
  assert.equal(dequeueRolePrompt(dir, DIRECTOR_ROLE), null);
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "first");
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "second");
  assert.equal(inboxSize(dir, DIRECTOR_ROLE), 2);
  assert.equal(dequeueRolePrompt(dir, DIRECTOR_ROLE), "first");
  assert.equal(dequeueRolePrompt(dir, DIRECTOR_ROLE), "second");
  assert.equal(dequeueRolePrompt(dir, DIRECTOR_ROLE), null);
});

test("a symlinked queued prompt never injects the outside file's text into the run prompt", () => {
  const dir = tmpdir();
  const inbox = roleInboxDir(dir, DIRECTOR_ROLE);
  fs.mkdirSync(inbox, { recursive: true });
  // A stamp-shaped name sorts before any enqueue's name, so the symlink would be dequeued
  // first if a queue reader followed it; its target lives outside the inbox tree, the way a
  // hostile entry planted by another process could point at a host secret (INV-G3's lstat
  // policy: a symlink holds no text of its own, and its target is not what the queue put there).
  const outside = path.join(dir, "..", "host-secret.txt");
  fs.writeFileSync(outside, "PRIVATE HOST CONTENTS\n");
  const raced = path.join(inbox, "0000000000001-000000-1.md");
  fs.symlinkSync(outside, raced);
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "real prompt");

  // Every listing and delivery reader skips the symlink: it is not a queue entry, and its
  // target's text rides into no listing, count, or preview.
  assert.deepEqual(queuedRolePrompts(dir, DIRECTOR_ROLE), ["real prompt"]);
  assert.equal(peekRolePrompt(dir, DIRECTOR_ROLE), "real prompt");
  assert.equal(inboxSize(dir, DIRECTOR_ROLE), 1);
  const entries = queuedRolePromptEntries(dir, DIRECTOR_ROLE);
  assert.equal(entries.length, 1, "the symlinked file is not a listable entry");
  assert.equal(entries[0]!.preview, "real prompt");
  // The dequeue — the run prompt's source — pops the real prompt, never the symlink's target.
  assert.equal(dequeueRolePrompt(dir, DIRECTOR_ROLE), "real prompt");
  // The exact-path seam (the resume reclaim) refuses the symlink too, and leaves it and its
  // target untouched: a hostile entry is skipped, never consumed or followed.
  assert.equal(takeQueuedFile(raced), null);
  assert.ok(fs.lstatSync(raced).isSymbolicLink(), "the symlink was left untouched");
  assert.equal(fs.readFileSync(outside, "utf8"), "PRIVATE HOST CONTENTS\n", "the target was never read away");
});

test("enqueueRolePrompt writes the queue file atomically — exact content, no tmp remnant", () => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, "feature", "hello");
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "second");
  assert.deepEqual(queuedRolePrompts(dir, "feature"), ["hello"]);
  assert.deepEqual(queuedRolePrompts(dir, DIRECTOR_ROLE), ["second"]);
  // The tmp+rename write must never leave a *.tmp-* stray behind: a dashboard polling the
  // queue would otherwise list or read one (queuedRolePrompts reads every .md file in the dir).
  const strays: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = fs.realpathSync(path.join(d, e.name));
      if (e.isDirectory()) walk(p);
      else if (e.name.includes(".tmp-")) strays.push(p);
    }
  };
  walk(dir);
  assert.deepEqual(strays, []);
});

// --- queuedRolePrompts / cancelPrompt (director inbox management) ---

test("queuedRolePrompts returns full text in execution order; empty or missing inbox reads []", () => {
  const dir = tmpdir();
  assert.deepEqual(queuedRolePrompts(dir, DIRECTOR_ROLE), []); // no inbox directory at all
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "first");
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "second\nwith a newline");
  // Full text (not previews), oldest first — the same order dequeueRolePrompt pops by.
  assert.deepEqual(queuedRolePrompts(dir, DIRECTOR_ROLE), ["first", "second\nwith a newline"]);
});

test("cancelPrompt removes by 1-based position and reports the cancelled text", () => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "alpha");
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "beta");
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "gamma");

  assert.deepEqual(cancelPrompt(dir, 2), { status: "cancelled", text: "beta" });
  // Siblings keep their relative positions.
  assert.deepEqual(queuedRolePrompts(dir, DIRECTOR_ROLE), ["alpha", "gamma"]);

  // Exactly one prompt_cancelled event under the director role, like its enqueued sibling.
  const events = eventsOfType(dir, "prompt_cancelled");
  assert.equal(events.length, 1);
  assert.equal(events[0]?.source, "director");
  assert.equal(String(events[0]?.preview), "beta");
});

test("cancelPrompt's event preview is truncated to 80 chars and surrogate-safe", () => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, `${"x".repeat(78)}🎉y`); // the emoji straddles code unit 79
  cancelPrompt(dir, 1);
  const events = eventsOfType(dir, "prompt_cancelled");
  assert.equal(events.length, 1);
  // The pair is dropped whole rather than split: no lone high surrogate at the cut.
  assert.equal(String(events[0]?.preview), `${"x".repeat(78)}…`);
});

test("cancelPrompt errors on out-of-range positions without touching any file", () => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "alpha");
  for (const pos of [0, -1, 2, 99]) {
    assert.throws(() => cancelPrompt(dir, pos), /no prompt at position/);
  }
  assert.deepEqual(queuedRolePrompts(dir, DIRECTOR_ROLE), ["alpha"], "nothing touched on failure");
});

test("queueFileNameProblem echoes the rejected name and names the accepted shape", () => {
  // Nothing sent: there is no value to echo, so the shared required-field wording alone.
  assert.equal(queueFileNameProblem(undefined), "file required");
  assert.equal(queueFileNameProblem(""), "file required");
  // A path or a name that is not a inbox message's .md file echoes what arrived, through the
  // same got-value suffix every sibling validator uses, so an HTTP caller can see the input
  // the endpoint rejected rather than a bare rule.
  const pathProblem = queueFileNameProblem("../escape.md");
  assert.match(pathProblem!, /plain queue-file basename/);
  assert.ok(pathProblem!.includes('(got "../escape.md")'), pathProblem!);
  const extProblem = queueFileNameProblem("not-a-prompt.txt");
  assert.match(extProblem!, /inbox message's .md file/);
  assert.ok(extProblem!.includes('(got "not-a-prompt.txt")'), extProblem!);
  // A plain .md basename passes.
  assert.equal(queueFileNameProblem("1234567890123-0-1.md"), null);
});

test("cancelPrompt returns gone when the file disappears between listing and removal", () => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "raced");

  // The director dequeued it concurrently: rmSync hits ENOENT after our read succeeded.
  withThrowingFs("rmSync", errnoError("ENOENT"), () => {
    assert.deepEqual(cancelPrompt(dir, 1), { status: "gone" }); // no throw
  });
  // A prompt the director just dequeued ran — it was not cancelled, so no event is logged.
  assert.equal(eventsOfType(dir, "prompt_cancelled").length, 0);
});

test("cancelPrompt returns gone when the file disappears between listing and reading", () => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "raced");

  // The director dequeued it concurrently: readFileSync hits ENOENT before any removal is
  // even attempted — the earlier half of the same race the rmSync test above covers.
  withThrowingFs("readFileSync", errnoError("ENOENT"), () => {
    assert.deepEqual(cancelPrompt(dir, 1), { status: "gone" }); // no throw
  });
  // A prompt the director just dequeued ran — it was not cancelled, so no event is logged.
  assert.equal(eventsOfType(dir, "prompt_cancelled").length, 0);
});

test("cancelPrompt rethrows non-ENOENT errors instead of reporting them as gone", () => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "locked");
  const eacces = errnoError("EACCES");

  // A permission failure is not a race with the director. Reporting it as "gone" would exit
  // clean and tell the user their prompt was taken when nothing happened — both catch blocks
  // must discriminate on ENOENT specifically.
  withThrowingFs("readFileSync", eacces, () => {
    assert.throws(
      () => cancelPrompt(dir, 1),
      (err: unknown) => errCode(err) === "EACCES",
    );
  });
  withThrowingFs("rmSync", eacces, () => {
    assert.throws(
      () => cancelPrompt(dir, 1),
      (err: unknown) => errCode(err) === "EACCES",
    );
  });

  // The prompt is still queued and nothing was logged.
  assert.deepEqual(queuedRolePrompts(dir, DIRECTOR_ROLE), ["locked"]);
  assert.equal(eventsOfType(dir, "prompt_cancelled").length, 0);
});

test("dequeueRolePrompt returns null when the file disappears between listing and reading", () => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "raced");

  // A concurrent `tumwater prompt --cancel` removed it after the directory was listed:
  // readFileSync hits ENOENT before any removal is even attempted. The director must see an
  // empty inbox (skip its run) instead of failing with a raw ENOENT.
  withThrowingFs("readFileSync", errnoError("ENOENT"), () => {
    assert.equal(dequeueRolePrompt(dir, DIRECTOR_ROLE), null); // no throw
  });
});

test("dequeueRolePrompt returns null when the file disappears between reading and removal", () => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "raced");

  // The cancel won after our read: rmSync hits ENOENT. The prompt was cancelled, so it must
  // not be executed — null (skip), never the text we already read.
  withThrowingFs("rmSync", errnoError("ENOENT"), () => {
    assert.equal(dequeueRolePrompt(dir, DIRECTOR_ROLE), null); // no throw, and the read text is not returned
  });
});

test("dequeueRolePrompt rethrows non-ENOENT errors instead of reporting them as an empty queue", () => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "locked");
  const eacces = errnoError("EACCES");

  // A permission failure is not a race with a cancel. Returning null would make the director
  // skip its run while the prompt stays queued — both catch blocks must discriminate on
  // ENOENT specifically, like cancelPrompt's.
  withThrowingFs("readFileSync", eacces, () => {
    assert.throws(
      () => dequeueRolePrompt(dir, DIRECTOR_ROLE),
      (err: unknown) => errCode(err) === "EACCES",
    );
  });
  withThrowingFs("rmSync", eacces, () => {
    assert.throws(
      () => dequeueRolePrompt(dir, DIRECTOR_ROLE),
      (err: unknown) => errCode(err) === "EACCES",
    );
  });

  // The prompt is still queued.
  assert.deepEqual(queuedRolePrompts(dir, DIRECTOR_ROLE), ["locked"]);
});

test("queuedRolePrompts skips a file that vanishes between listing and reading", (t) => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "first");
  const second = enqueueRolePrompt(dir, DIRECTOR_ROLE, "second"); // returns the queued file's path

  // A concurrent dequeue removes one file after the directory was listed: a polled snapshot
  // must skip it instead of crashing on the ENOENT.
  const original = fs.readFileSync;
  t.mock.method(fs, "readFileSync", ((...args: unknown[]) => {
    if (args[0] === second) throw errnoError("ENOENT");
    return original(...(args as [string | URL, "utf8"]));
  }) as typeof fs.readFileSync);
  try {
    assert.deepEqual(queuedRolePrompts(dir, DIRECTOR_ROLE), ["first"]);
  } finally {
    t.mock.restoreAll();
  }
});

test("cancel survives the queue directory vanishing before the attachment cleanup", (t) => {
  const dir = tmpdir();
  enqueueRolePrompt(dir, DIRECTOR_ROLE, "raced cleanup");

  // Same race on the cancel path: takeCancelledPrompt rides takeQueuedFile, so the same
  // vanished-directory tolerance applies — the operator sees a clean cancellation, and the
  // prompt_cancelled event is still logged.
  const original = fs.readdirSync.bind(fs);
  let calls = 0;
  t.mock.method(fs, "readdirSync", ((...args: unknown[]) => {
    if (++calls > 1) throw errnoError("ENOENT");
    return original(...(args as [string, never]));
  }) as typeof fs.readdirSync);
  try {
    assert.deepEqual(cancelPrompt(dir, 1), { status: "cancelled", text: "raced cleanup" });
  } finally {
    t.mock.restoreAll();
  }
  assert.equal(eventsOfType(dir, "prompt_cancelled").length, 1, "the event still logged");
});

test("cancel keeps the prompt when an attachment sibling cannot be removed", (t) => {
  const dir = tmpdir();
  const queueFile = enqueueRolePrompt(dir, DIRECTOR_ROLE, "with an unremovable attachment");
  const image = queueFile.replace(/\.md$/, ".png");
  fs.writeFileSync(image, "not really an image");

  // The cancel-side sweep is best-effort: a sibling the process cannot unlink (EACCES, EBUSY,
  // a directory in its place) must not throw out of the cancel after the queue file is already
  // gone — that would fail the cancellation with no queue entry left to retry it. The failure
  // is warned instead, so the orphaned image stays visible.
  const original = fs.rmSync.bind(fs);
  t.mock.method(fs, "rmSync", ((...args: unknown[]) => {
    if (args[0] === image) throw errnoError("EACCES");
    return (original as (...a: unknown[]) => unknown)(...args);
  }) as typeof fs.rmSync);
  try {
    assert.deepEqual(cancelPrompt(dir, 1), { status: "cancelled", text: "with an unremovable attachment" });
  } finally {
    t.mock.restoreAll();
  }
  assert.deepEqual(queuedRolePrompts(dir, DIRECTOR_ROLE), [], "the prompt was still taken off the queue");
  assert.ok(fs.existsSync(image), "the unremovable sibling is left in place");
  assert.deepEqual(warningMessages(dir), [
    `could not remove a queued prompt's attachment ${path.basename(image)}: EACCES`,
  ]);
});

// --- Per-role queues ---

test("per-role queues are separate from the director's queue and from each other", () => {
  const dir = tmpdir();
  // Every role — the director included — waits in its own subdirectory (inbox/<role>/).
  submitPrompt(dir, "for the director");
  submitRolePrompt(dir, "qa", "for qa");
  submitRolePrompt(dir, "qa", "second for qa");
  submitRolePrompt(dir, "docs", "for docs");
  assert.equal(inboxSize(dir, DIRECTOR_ROLE), 1, "the director's queue is untouched by role submissions");
  assert.deepEqual(queuedRolePrompts(dir, "qa"), ["for qa", "second for qa"]);
  assert.deepEqual(queuedRolePrompts(dir, "docs"), ["for docs"]);
  assert.deepEqual(queuedRolePrompts(dir, "director"), ["for the director"]);

  // Dequeue is FIFO per queue, and one role's queue never serves another.
  assert.equal(dequeueRolePrompt(dir, "qa"), "for qa");
  assert.equal(dequeueRolePrompt(dir, "qa"), "second for qa");
  assert.equal(dequeueRolePrompt(dir, "qa"), null);
  assert.deepEqual(queuedRolePrompts(dir, "docs"), ["for docs"]);
  assert.equal(dequeueRolePrompt(dir, "docs"), "for docs");
  assert.equal(dequeueRolePrompt(dir, DIRECTOR_ROLE), "for the director");
  assert.equal(dequeueRolePrompt(dir, DIRECTOR_ROLE), null);
  // An empty (or never-created) queue reads as empty, like the director's.
  assert.deepEqual(queuedRolePrompts(dir, "selfcheck"), []);
  assert.equal(dequeueRolePrompt(dir, "selfcheck"), null);
});

test("submitRolePrompt and cancelRolePrompt log their events under the named role", () => {
  const dir = tmpdir();
  submitRolePrompt(dir, "qa", "check the flow");
  submitRolePrompt(dir, "qa", "another");
  let events = eventsOfType(dir, "prompt_enqueued");
  assert.equal(events.length, 2);
  assert.ok(events.every((e) => e.source === "qa"));
  assert.equal(String(events[0]?.preview), "check the flow");

  // Cancel is per-queue: position 1 in qa's queue is qa's first prompt.
  const outcome = cancelRolePrompt(dir, "qa", 1);
  assert.deepEqual(outcome, { status: "cancelled", text: "check the flow" });
  events = eventsOfType(dir, "prompt_cancelled");
  assert.equal(events.length, 1);
  assert.equal(events[0]?.source, "qa");

  // Out-of-range positions throw with no side effects, exactly like the director's cancel.
  assert.throws(() => cancelRolePrompt(dir, "qa", 5), /no prompt at position 5/);
  assert.throws(() => cancelRolePrompt(dir, "docs", 1), /no prompt at position 1/);
});

test("a deferred prompt is not dequeued before its time and is the first popped after it", (t) => {
  const dir = tmpdir();
  const clock = mockTimersForInbox(t);
  const due = Date.now() + 90 * 60_000;
  enqueueRolePrompt(dir, "feature", "later", due);
  enqueueRolePrompt(dir, "feature", "earlier");
  // The deferred file rides in its enqueue: marker line, blank line, then the prompt — and
  // the marker keeps it out of the execution order until its time arrives.
  assert.deepEqual(queuedRolePrompts(dir, "feature"), ["earlier"]);
  assert.equal(dequeueRolePrompt(dir, "feature"), "earlier");
  assert.equal(dequeueRolePrompt(dir, "feature"), null);
  // Advance past the marker: the prompt becomes deliverable and pops first (only) — the
  // marker text rides along, as the plan leaves it for the opaquely-consuming run.
  clock.tick(91 * 60_000); // retired-name-ok: node:test mock clock
  assert.deepEqual(queuedRolePrompts(dir, "feature"), ["tumwater:not-before " + new Date(due).toISOString() + "\n\nlater"]);
  assert.equal(dequeueRolePrompt(dir, "feature"), "tumwater:not-before " + new Date(due).toISOString() + "\n\nlater");
  assert.equal(dequeueRolePrompt(dir, "feature"), null);
});

test("a queue holding only deferred prompts dequeues null and reads as empty", (t) => {
  const dir = tmpdir();
  mockTimersForInbox(t);
  enqueueRolePrompt(dir, "feature", "later", Date.now() + 60_000);
  assert.equal(inboxSize(dir, "feature"), 0);
  assert.equal(dequeueRolePrompt(dir, "feature"), null);
  assert.equal(peekRolePrompt(dir, "feature"), null);
});

test("counts exclude deferred prompts and include them once due", (t) => {
  const dir = tmpdir();
  const clock = mockTimersForInbox(t);
  enqueueRolePrompt(dir, "feature", "later", Date.now() + 60_000);
  enqueueRolePrompt(dir, "feature", "now");
  assert.equal(inboxSize(dir, "feature"), 1);
  clock.tick(61_000); // retired-name-ok: node:test mock clock
  assert.equal(inboxSize(dir, "feature"), 2);
});

test("cancel by position still reaches a deferred entry", (t) => {
  const dir = tmpdir();
  mockTimersForInbox(t);
  enqueueRolePrompt(dir, "feature", "later", Date.now() + 60_000);
  const outcome = cancelRolePrompt(dir, "feature", 1);
  assert.deepEqual(outcome, { status: "cancelled", text: "tumwater:not-before " + new Date(Date.now() + 60_000).toISOString() + "\n\nlater" });
  assert.equal(inboxSize(dir, "feature"), 0);
});

test("operator content that merely starts with a marker-shaped line is never treated as plumbing", () => {
  const dir = tmpdir();
  // Only the writer's exact `tumwater:not-before <iso-utc>` shape is plumbing. A queued
  // prompt whose own first line starts with the prefix — e.g. one asking a role to fix the
  // marker feature itself — must deliver verbatim, not be silently deferred or stripped.
  const spoof = "tumwater:not-before 2030-01-01\n\nfix the not-before marker feature";
  const f = enqueueRolePrompt(dir, "feature", spoof);
  assert.equal(notBeforeMs(fs.readFileSync(f, "utf8")), null);
  assert.deepEqual(queuedRolePrompts(dir, "feature"), [spoof]);
  assert.equal(dequeueRolePrompt(dir, "feature"), spoof);
  // Loose date spellings a hand-edited file might carry are malformed too: deliver now.
  for (const stamp of ["tomorrow", "Dec 25 2030", "2030-01-01T00:00:00Z"]) {
    const text = `tumwater:not-before ${stamp}\n\ncontent`;
    const g = enqueueRolePrompt(dir, "feature", "x");
    fs.writeFileSync(g, text);
    assert.equal(notBeforeMs(text), null, stamp);
    assert.deepEqual(queuedRolePrompts(dir, "feature"), [text], stamp);
    assert.equal(dequeueRolePrompt(dir, "feature"), text, stamp);
  }
});

test("a marker line without the writer's blank separator is content, not a deferral", () => {
  const dir = tmpdir();
  // The writer's marker shape is `<iso-utc>\n\n` — notBeforeMarker always writes the blank
  // separator, and stripNotBeforeMarker only strips that full shape. A hand-edited file that
  // lost the blank line must therefore read as the prompt's own content on every surface:
  // deliverable now (notBeforeMs null, like the malformed-stamp policy) and never shown
  // stripped on one surface while deferred on another.
  const text = `tumwater:not-before ${new Date(Date.now() + 60_000).toISOString()}\nno blank separator line`;
  const f = enqueueRolePrompt(dir, "feature", "placeholder");
  fs.writeFileSync(f, text);
  assert.equal(notBeforeMs(text), null);
  assert.deepEqual(queuedRolePrompts(dir, "feature"), [text]);
  assert.equal(dequeueRolePrompt(dir, "feature"), text);
});

test("a malformed or missing not-before marker reads as deliverable", () => {
  const dir = tmpdir();
  const f1 = enqueueRolePrompt(dir, "feature", "no marker");
  // Every queue file is born with its prompt-id marker line ("Paseo ACP, part 3/10"); the
  // no-not-before-marker file is that one line above the content.
  assert.match(fs.readFileSync(f1, "utf8"), /^tumwater:prompt-id \d{13}-\d{6}-\d+\nno marker$/);
  assert.equal(dequeueRolePrompt(dir, "feature"), "no marker");
  // Hand-edited malformed markers never strand a prompt: unparseable stamps deliver.
  const f2 = enqueueRolePrompt(dir, "feature", "broken marker");
  fs.writeFileSync(f2, "tumwater:not-before not-a-timestamp\n\nbroken marker");
  assert.deepEqual(queuedRolePrompts(dir, "feature"), ["tumwater:not-before not-a-timestamp\n\nbroken marker"]);
  assert.equal(dequeueRolePrompt(dir, "feature"), "tumwater:not-before not-a-timestamp\n\nbroken marker");
  // A parseable stamp parses through notBeforeMs; entries carry it for the countdowns.
  const f3 = enqueueRolePrompt(dir, "feature", "stamped", 1_000_000_000);
  const text = fs.readFileSync(f3, "utf8");
  assert.match(text, /^tumwater:prompt-id \S+\ntumwater:not-before \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z\n\nstamped$/);
  assert.equal(notBeforeMs(text), 1_000_000_000);
  assert.deepEqual(queuedRolePromptEntries(dir, "feature"), [
    {
      file: path.basename(f3),
      preview: "stamped",
      queuedAtMs: queueFileStamp(path.basename(f3)),
      notBeforeMs: 1_000_000_000,
      // The marker is plumbing, not prompt text: 7, like `prompt --list` and the length cap.
      chars: "stamped".length,
    },
  ]);
});

test("every file-addressed queue function refuses a name failing queueFileNameProblem, touching nothing", () => {
  const root = tmpdir();
  enqueueRolePrompt(root, "qa", "first");
  enqueueRolePrompt(root, "qa", "second");
  const before = fs.readdirSync(roleInboxDir(root, "qa"));

  for (const name of ["../x.md", "a/b.md", "a\\b.md", "a\u0000.md", "..", "q.txt", ""]) {
    const reason = queueFileNameProblem(name);
    assert.notEqual(reason, null, JSON.stringify(name));
    const calls: Record<string, () => unknown> = {
      cancelQueuedFile: () => cancelQueuedFile(root, "qa", name),
      editQueuedFile: () => editQueuedFile(root, "qa", name, "new"),
      readQueuedPromptBody: () => readQueuedPromptBody(root, "qa", name),
      topQueuedFile: () => topQueuedFile(root, "qa", name),
      bottomQueuedFile: () => bottomQueuedFile(root, "qa", name),
    };
    for (const [fn, call] of Object.entries(calls)) {
      assert.throws(call, { message: reason! }, `${fn} ${JSON.stringify(name)}`);
    }
  }
  // A non-string value is the required-field refusal.
  assert.equal(queueFileNameProblem(42), "file required");
  assert.equal(queueFileNameProblem(null), "file required");

  assert.deepEqual(fs.readdirSync(roleInboxDir(root, "qa")), before);
  assert.deepEqual(queuedRolePrompts(root, "qa"), ["first", "second"]);
  for (const type of ["prompt_cancelled", "prompt_edited", "prompt_topped"] as const) {
    assert.deepEqual(eventsOfType(root, type), [], type);
  }
});

test("queuedRowsMatching keeps case-insensitive matches under their unfiltered positions", () => {
  const row = (role: string, position: number, text: string) => ({ role, position, text } as Parameters<typeof queuedRowsMatching>[0][number]);
  const rows = [row("director", 1, "Fix Widget"), row("director", 2, "other"), row("clean", 1, "widget two")];
  assert.deepEqual(queuedRowsMatching(rows, "WIDGET").map((r) => `${r.role}#${r.position}`), ["director#1", "clean#1"]);
  assert.deepEqual(queuedRowsMatching(rows, null), rows);
});

test("deferredRolePrompts names the count and earliest delivery time, null when none deferred", (t) => {
  const dir = tmpdir();
  const clock = mockTimersForInbox(t);
  const now = Date.now();
  enqueueRolePrompt(dir, "feature", "later-2", now + 2 * 3600_000);
  enqueueRolePrompt(dir, "feature", "later-1", now + 1 * 3600_000);
  enqueueRolePrompt(dir, "feature", "now");
  assert.deepEqual(deferredRolePrompts(dir, "feature", now), { count: 2, nextAt: now + 3600_000 });
  // Past the deferral: nothing is deferred, reads as null.
  clock.tick(2 * 3600_000); // retired-name-ok: node:test mock clock
  assert.equal(deferredRolePrompts(dir, "feature", Date.now()), null);
});

test("a deferred prompt's chars excludes the not-before marker plumbing", () => {
  const dir = tmpdir();
  const f = enqueueRolePrompt(dir, "qa", "deferred body", Date.now() + 60_000);
  const raw = fs.readFileSync(f, "utf8");
  assert.ok(raw.startsWith("tumwater:prompt-id "), "sanity: the file carries the id marker");
  assert.ok(raw.includes("tumwater:not-before "), "sanity: the file carries the deferral marker");
  const entries = queuedRolePromptEntries(dir, "qa");
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.chars, "deferred body".length, "marker plumbing is not content");
});

test("queuedListRows carries each row's promptId — the marker's id for a re-queued prompt, the stem for an older build's file", () => {
  const dir = tmpdir();
  // A re-queue carries the id its first file gave it: the marker's id, not the new stem.
  const requeued = enqueueRolePrompt(dir, "qa", "requeued body", undefined, undefined, "carried-id");
  // An older build's file carries no marker: its id is its own stem (promptIdFor's fallback).
  fs.writeFileSync(path.join(roleInboxDir(dir, "qa"), "hand-placed.md"), "by hand");

  const rows = queuedListRows(dir, "qa", ["qa"]);
  const requeuedRow = rows.find((r) => r.file === path.basename(requeued));
  const handRow = rows.find((r) => r.file === "hand-placed.md");
  assert.equal(requeuedRow?.promptId, "carried-id", "the marker's id rides the row");
  assert.equal(handRow?.promptId, "hand-placed", "an unmarked file falls back to its stem");
  // The id is plumbing: the row's text stays the marker-free content shape…
  assert.equal(requeuedRow?.text, "requeued body");
  assert.equal(handRow?.text, "by hand");
  // …and the prose row never shows it — the plumbing stays stripped.
  const prose = renderQueuedList(rows, Date.now(), 4096);
  assert.ok(!prose.includes("carried-id"), "the prose row carries no id");
});
