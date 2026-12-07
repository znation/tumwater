/** The stable prompt id ("Paseo ACP, part 3/10", PLANS.md): every queued prompt keeps one id
 * from enqueue through take, re-queue, top/bottom and cancel, and every prompt event carries
 * it, so an observer can follow "my prompt" to the run that read it. The id is the first queue
 * file's stem, written into the file as its `tumwater:prompt-id` marker line and copied onto
 * every re-queued copy; a file an older build queued (no marker) is taken with its own stem.
 * The marker is plumbing: it never rides in the text a run receives, a preview, `prompt --list`
 * or the dashboards' inbox prompts. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { submitRolePrompt } from "../src/inbox/inbox-submit.js";
import { dequeueRolePromptEntry, promptPreview, queuedRolePromptEntries } from "../src/inbox/inbox.js";
import { cancelQueuedPrompt } from "../src/inbox/inbox-cancel.js";
import { movePromptToTop } from "../src/inbox/inbox-top.js";
import { readQueuedPromptBody } from "../src/inbox/inbox-edit.js";
import { stripNotBeforeMarker } from "../src/inbox/prompt-not-before.js";
import { PendingPrompt } from "../src/inbox/pending-prompt.js";
import { roleInboxDir } from "../src/paths.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";
import { initializedRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { makeRoleRunner } from "./fixtures/runner-fixtures.js";
import { logPromptsTo, withPi } from "./fakes/fake-pi.js";
import { errorLine } from "./fixtures/pi-events.js";

/** The writer-shaped id marker line, as a parse regex over a queue file's raw text. */
const ID_MARKER_RE = /^tumwater:prompt-id (\S+)\n/;

test("submitRolePrompt reports the id and logs it on prompt_enqueued; the marker never shows", () => {
  const dir = tmpdir();
  const idOut: { promptId?: string } = {};
  const prompt = submitRolePrompt(dir, "feature", "hello world", undefined, undefined, idOut);
  assert.equal(prompt, "hello world");
  const id = idOut.promptId;
  assert.match(id ?? "", /^\d{13}-\d{6}-\d+$/, "the id is the queue file's stem shape");
  const enqueued = eventsOfType(dir, "prompt_enqueued");
  assert.equal(enqueued.length, 1);
  assert.equal(enqueued[0]?.promptId, id, "prompt_enqueued carries the id");

  // The marker is plumbing everywhere an observer reads: the raw file carries it exactly once,
  // the dequeue hands the content and the id, and no display surface shows the line.
  const rawFiles = fs.readdirSync(roleInboxDir(dir, "feature"));
  assert.equal(rawFiles.length, 1);
  const raw = fs.readFileSync(path.join(roleInboxDir(dir, "feature"), rawFiles[0]!), "utf8");
  assert.equal((raw.match(/tumwater:prompt-id/g) ?? []).length, 1, "the raw file carries the marker once");
  assert.equal(ID_MARKER_RE.exec(raw)?.[1], id, "the marker line carries the id");
  assert.ok(promptPreview(raw).startsWith("hello world"), "the preview shows content only");
  assert.ok(!stripNotBeforeMarker(raw).includes("tumwater:prompt-id"), "the display strip removes it");
  const entry = dequeueRolePromptEntry(dir, "feature");
  assert.ok(entry !== null);
  assert.equal(entry.promptId, id);
  assert.equal(entry.text, "hello world");
  assert.ok(!entry.text.includes("tumwater:prompt-id"));
  // The dashboard/listing payload and the edit body likewise show content alone.
  submitRolePrompt(dir, "feature", "second");
  const rows = queuedRolePromptEntries(dir, "feature");
  assert.deepEqual(rows.map((r) => r.preview), ["second"], "the listing preview is content only");
  assert.equal(rows[0]?.chars, "second".length, "chars measures the content, marker excluded");
  assert.equal(readQueuedPromptBody(dir, "feature", rows[0]!.file), "second", "the edit body is content only");
});

test("top keeps the id marker through the rename and the event carries it", () => {
  const dir = tmpdir();
  const b = { promptId: "" };
  submitRolePrompt(dir, "feature", "alpha");
  submitRolePrompt(dir, "feature", "beta", undefined, undefined, b);
  const outcome = movePromptToTop(dir, "feature", 2);
  assert.equal(outcome.status, "topped");
  const topped = eventsOfType(dir, "prompt_topped");
  assert.equal(topped.length, 1);
  assert.equal(topped[0]?.promptId, b.promptId, "prompt_topped carries the moved prompt's id");
  // The marker rode byte-for-byte to the new stem: the queue head is beta under b's id.
  const head = dequeueRolePromptEntry(dir, "feature");
  assert.equal(head?.text, "beta");
  assert.equal(head?.promptId, b.promptId, "the renamed file keeps the id, not its new stem");
});

test("a cancel by id cancels that prompt and logs prompt_cancelled with the id", () => {
  const dir = tmpdir();
  const a = { promptId: "" };
  const b = { promptId: "" };
  submitRolePrompt(dir, "feature", "alpha", undefined, undefined, a);
  submitRolePrompt(dir, "feature", "beta", undefined, undefined, b);
  const outcome = cancelQueuedPrompt(dir, "feature", b.promptId);
  assert.deepEqual(outcome, { status: "cancelled", text: "beta" }, "the outcome reports the content shape");
  const cancelled = eventsOfType(dir, "prompt_cancelled");
  assert.equal(cancelled.length, 1);
  assert.equal(cancelled[0]?.promptId, b.promptId);
  // The other prompt is untouched, and an unknown id addresses nothing.
  assert.deepEqual(dequeueRolePromptEntry(dir, "feature")?.text, "alpha");
  assert.deepEqual(cancelQueuedPrompt(dir, "feature", "no-such-id"), { status: "not_found" });
  assert.equal(eventsOfType(dir, "prompt_cancelled").length, 1, "not_found logs no event");
});

test("an unfulfilled run re-queues under the same id; the next take carries it; the run text is clean", async () => {
  const repo = await initializedRepo();
  const promptsFile = path.join(tmpdir(), "prompt-id-prompts.log");
  const idOut: { promptId?: string } = {};
  await withPi(
    [
      logPromptsTo(promptsFile),
      `printf '%s\\n' '${errorLine("backend exploded")}'`,
    ].join("\n"),
    async () => {
      submitRolePrompt(repo, "perf", "fix the flubbernator", undefined, undefined, idOut);
      const id = idOut.promptId!;
      const runner = makeRoleRunner(repo, "perf");
      const first = await runner.run();
      assert.equal(first.result, "error", "the run failed unfulfilled");

      // The failed run handed the prompt back under the same id, on the record.
      const requeued = eventsOfType(repo, "prompt_requeued");
      assert.equal(requeued.length, 1);
      assert.equal(requeued[0]?.promptId, id, "prompt_requeued carries the id");
      assert.equal(requeued[0]?.reason, "unfulfilled");
      const taken1 = eventsOfType(repo, "prompt_taken");
      assert.equal(taken1.length, 1);
      assert.equal(taken1[0]?.promptId, id, "prompt_taken carries the id");

      // The re-queued copy keeps the id under its new stem, and a fresh run's take carries it.
      const copy = dequeueRolePromptEntry(repo, "perf");
      assert.notEqual(path.basename(copy!.file, ".md"), id, "the re-queued file has a new stem");
      assert.equal(copy?.promptId, id, "the marker carries the old id across the rename");
      assert.equal(copy?.text, "fix the flubbernator", "the delivered text is the content alone");

      // The text a run receives never carries the marker line.
      assert.ok(!fs.readFileSync(promptsFile, "utf8").includes("tumwater:prompt-id"), "the run prompt is marker-free");
    },
  );
});

test("a user abort's discard logs prompt_discarded with the id and empties the request", () => {
  const dir = tmpdir();
  const idOut: { promptId?: string } = {};
  submitRolePrompt(dir, "director", "do the thing", undefined, undefined, idOut);
  const entry = dequeueRolePromptEntry(dir, "director");
  const pending = new PendingPrompt(dir, "director");
  pending.record(entry!.text, entry!.file, entry!.promptId, 7);
  pending.discardRequest("user abort");
  assert.equal(pending.get(), null, "the request is dropped");
  const discarded = eventsOfType(dir, "prompt_discarded");
  assert.equal(discarded.length, 1);
  assert.equal(discarded[0]?.promptId, idOut.promptId);
  assert.equal(discarded[0]?.run, 7);
  assert.equal(discarded[0]?.reason, "user abort");
  // A discard with nothing recorded logs nothing (the review-gate abort's no-op arm).
  pending.discardRequest("user abort");
  assert.equal(eventsOfType(dir, "prompt_discarded").length, 1);
});

test("a queue file without the marker is taken with its stem as the id", () => {
  const dir = tmpdir();
  const file = path.join(roleInboxDir(dir, "feature"), "1700000000000-000001-42.md");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "queued by an older build");
  const entry = dequeueRolePromptEntry(dir, "feature");
  assert.equal(entry?.text, "queued by an older build");
  assert.equal(entry?.promptId, "1700000000000-000001-42", "the stem is the id");
  // And that stem addresses a cancel by id like any marked prompt.
  const again = path.join(roleInboxDir(dir, "feature"), "1700000000000-000002-42.md");
  fs.writeFileSync(again, "another legacy file");
  assert.deepEqual(cancelQueuedPrompt(dir, "feature", "1700000000000-000002-42"), { status: "cancelled", text: "another legacy file" });
});

test("a top/bottom rename and an edit keep the marker, and the marker never reaches a listing", () => {
  const dir = tmpdir();
  const out = { promptId: "" };
  submitRolePrompt(dir, "feature", "move me", undefined, undefined, out);
  const file = path.join(roleInboxDir(dir, "feature"), path.basename(dequeueRolePromptEntry(dir, "feature")!.file));
  // Re-queue it so the id differs from any stem, then move it to the top of an empty queue.
  const pending = new PendingPrompt(dir, "feature");
  pending.record("move me", file, out.promptId, 1);
  pending.requeueUnfulfilled("move me");
  const requeued = fs.readdirSync(roleInboxDir(dir, "feature")).map((f) => fs.readFileSync(path.join(roleInboxDir(dir, "feature"), f), "utf8"));
  assert.ok(requeued[0]!.startsWith(`tumwater:prompt-id ${out.promptId}\n`), "the re-queued file carries the old id");
  // The listing and the dashboard payload never show the marker: preview and chars are content.
  const rows = queuedRolePromptEntries(dir, "feature");
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.preview, "move me");
  assert.equal(rows[0]!.chars, "move me".length);
  assert.ok(!rows[0]!.preview.includes("tumwater:"));
});
