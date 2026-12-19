import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  dequeueRolePromptEntry,
  migrateRootInboxPrompts,
  queuedRolePrompts,
} from "../src/inbox/inbox.js";
import { submitPrompt } from "../src/inbox/inbox-submit.js";
import { inboxDir, roleInboxDir, heartbeatPath } from "../src/paths.js";
import { queueFileName } from "../src/files/file-queue.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { readEvents } from "../src/events/event-read.js";
import { runStartupMigrations } from "../src/orchestrator/startup-migration-steps.js";
import { makeRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { makeFastRepo, startIdleOrchestrator, stopOrchestrator } from "./fixtures/orchestrator-fixtures.js";
import { waitFor } from "./helpers/wait.js";

/** One queued prompt file at the inbox root, with the writer's shape: an id marker line
 * above the text, so the dequeue path's marker strip is exercised too. */
function writeRootPrompt(root: string, stamp: number, seq: number, text: string): string {
  const dir = inboxDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const name = queueFileName(stamp, seq, ".md");
  fs.writeFileSync(path.join(dir, name), `tumwater:prompt-id ${path.basename(name, ".md")}\n${text}`);
  return path.join(dir, name);
}

test("the migration moves root-level prompts and their attachment into inbox/director/, keeping names and order", () => {
  const root = tmpdir();
  const older = writeRootPrompt(root, Date.now() - 2000, 0, "older request");
  const newer = writeRootPrompt(root, Date.now() - 1000, 1, "newer request");
  const olderStem = path.basename(older, ".md");
  const image = path.join(inboxDir(root), `${olderStem}.png`);
  fs.writeFileSync(image, "not really a png");
  // The prompt's reference line names the attachment at the root, the writer's exact shape.
  fs.writeFileSync(older, `tumwater:prompt-id ${olderStem}\nolder request\n\n[image attached: ${image}]`);
  // A role's own queue at a sibling subdirectory must not be touched.
  const featureFile = path.join(roleInboxDir(root, "feature"), "1000-000000-1.md");
  fs.mkdirSync(path.dirname(featureFile), { recursive: true });
  fs.writeFileSync(featureFile, "feature work");

  const notes = migrateRootInboxPrompts(root);
  assert.deepEqual(notes.failed, []);
  assert.deepEqual(notes.kept, []);
  assert.equal(notes.moved.length, 2, "both root prompts moved");

  const target = roleInboxDir(root, DIRECTOR_ROLE);
  assert.deepEqual(fs.readdirSync(target).sort(), [`${olderStem}.png`, path.basename(older), path.basename(newer)].sort());
  assert.deepEqual(
    fs.readdirSync(inboxDir(root)).filter((e) => e.endsWith(".md") || e.endsWith(".png")),
    [],
    "the root holds no prompt files left",
  );
  assert.equal(fs.readFileSync(featureFile, "utf8"), "feature work", "the role's queue is untouched");

  // Same names keep the filename order: the older prompt is first, and the next director run
  // takes it first — its image reference rebased onto the attachment's new path.
  assert.deepEqual(queuedRolePrompts(root, DIRECTOR_ROLE), [
    `older request\n\n[image attached: ${path.join(target, `${olderStem}.png`)}]`,
    "newer request",
  ]);
  const taken = dequeueRolePromptEntry(root, DIRECTOR_ROLE);
  assert.ok(taken);
  assert.equal(taken.text.startsWith("older request"), true);
  assert.equal(taken.promptId, olderStem);
});

test("the migration rebases only the writer's reference lines: a body mention of the image path stays content", () => {
  const root = tmpdir();
  const file = writeRootPrompt(root, Date.now(), 0, "placeholder");
  const stem = path.basename(file, ".md");
  const image = path.join(inboxDir(root), `${stem}.png`);
  fs.writeFileSync(image, "not really a png");
  // The body names the attachment's path as plain text (content); the writer's reference
  // line sits below it, the shape imageReferenceLines appends at the end.
  fs.writeFileSync(file, `tumwater:prompt-id ${stem}\nthe screenshot at ${image} shows it\n\n[image attached: ${image}]`);

  const notes = migrateRootInboxPrompts(root);
  assert.deepEqual(notes.failed, []);

  const target = roleInboxDir(root, DIRECTOR_ROLE);
  const moved = path.join(target, path.basename(file));
  assert.ok(fs.existsSync(moved) && !fs.existsSync(image), "the prompt and its image moved");
  // The whole file: the body mention stays content, the reference line names the new home.
  assert.equal(
    fs.readFileSync(moved, "utf8"),
    `tumwater:prompt-id ${stem}\nthe screenshot at ${image} shows it\n\n[image attached: ${path.join(target, `${stem}.png`)}]`,
  );
});

test("the migration rebases only a prompt's own siblings that reached the target: a foreign name and a missing sibling stay content", () => {
  const root = tmpdir();
  const elsewhere = tmpdir();
  // Prompt A (the older name) travels with its own image. Prompt B carries four reference
  // lines: its own sibling — the one rebase rewrites — a same-stem name in another
  // directory, prompt A's image (now at the target, but not B's sibling), and a sibling
  // B never had at the root.
  const fileA = writeRootPrompt(root, 1000, 0, "prompt a");
  const stemA = path.basename(fileA, ".md");
  const imageA = path.join(inboxDir(root), `${stemA}.png`);
  fs.writeFileSync(imageA, "not really a png");
  const fileB = writeRootPrompt(root, 2000, 1, "placeholder");
  const stemB = path.basename(fileB, ".md");
  const imageB = path.join(inboxDir(root), `${stemB}.png`);
  fs.writeFileSync(imageB, "not really a png");
  const foreign = path.join(elsewhere, `${stemB}.png`);
  const missing = path.join(inboxDir(root), `${stemB}-2.png`);
  fs.writeFileSync(
    fileB,
    `tumwater:prompt-id ${stemB}\nprompt b\n\n` +
      `[image attached: ${imageB}]\n` +
      `[image attached: ${foreign}]\n` +
      `[image attached: ${imageA}]\n` +
      `[image attached: ${missing}]`,
  );

  const notes = migrateRootInboxPrompts(root);
  assert.deepEqual(notes.failed, []);
  assert.equal(notes.moved.length, 2, "both prompts moved");
  assert.deepEqual(notes.kept, []);

  const target = roleInboxDir(root, DIRECTOR_ROLE);
  // Only the reference to B's own sibling — the file that actually reached the target —
  // is rebased. The other three are content: a name outside the inbox root, a name that
  // is not B's sibling even though the target holds it, and a sibling that never existed.
  assert.equal(
    fs.readFileSync(path.join(target, path.basename(fileB)), "utf8"),
    `tumwater:prompt-id ${stemB}\nprompt b\n\n` +
      `[image attached: ${path.join(target, `${stemB}.png`)}]\n` +
      `[image attached: ${foreign}]\n` +
      `[image attached: ${imageA}]\n` +
      `[image attached: ${missing}]`,
  );
  assert.ok(fs.existsSync(path.join(target, `${stemA}.png`)), "prompt A's image traveled with it");
  assert.ok(!fs.existsSync(imageA) && !fs.existsSync(imageB), "the root images moved");
});

test("the migration is idempotent, leaves non-prompt root entries alone, and keeps a held name", () => {
  const root = tmpdir();
  const file = writeRootPrompt(root, 1000, 0, "a prompt");
  const name = path.basename(file);
  fs.writeFileSync(path.join(inboxDir(root), "notes.txt"), "not a prompt");
  fs.mkdirSync(path.join(inboxDir(root), "nested.md"), { recursive: true }); // a directory, not a prompt
  const target = roleInboxDir(root, DIRECTOR_ROLE);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, name), "already migrated by a crashed earlier pass");

  const notes = migrateRootInboxPrompts(root);
  assert.deepEqual(notes.moved, [], "the held name stays at the root");
  assert.equal(notes.kept.length, 1);
  assert.deepEqual(notes.failed, []);
  assert.ok(fs.existsSync(file), "the root copy survives the collision");
  assert.ok(fs.statSync(path.join(inboxDir(root), "nested.md")).isDirectory(), "the directory is untouched");

  const second = migrateRootInboxPrompts(root);
  assert.deepEqual(second.moved, [], "the held name is never moved");
  assert.deepEqual(second.failed, []);
  assert.equal(second.kept.length, 1, "the collision is reported on every pass");
});

test("a prompt written to the inbox root after startup joins inbox/director/ on the next pass", () => {
  const root = tmpdir();
  const first = migrateRootInboxPrompts(root);
  assert.deepEqual(first, { moved: [], kept: [], failed: [] }, "an empty root reads as nothing to do");
  const file = writeRootPrompt(root, Date.now(), 0, "dropped by an older CLI after startup");
  const second = migrateRootInboxPrompts(root);
  assert.equal(second.moved.length, 1);
  assert.ok(fs.existsSync(path.join(roleInboxDir(root, DIRECTOR_ROLE), path.basename(file))));
  assert.ok(!fs.existsSync(file), "the root copy is gone");
});

test("a default-role submission queues into inbox/director/, not the inbox root", () => {
  const root = tmpdir();
  submitPrompt(root, "the default queue");
  const files = fs.readdirSync(roleInboxDir(root, DIRECTOR_ROLE)).filter((f) => f.endsWith(".md"));
  assert.equal(files.length, 1, "the prompt landed in the director's subdirectory");
  assert.deepEqual(
    fs.readdirSync(inboxDir(root)).filter((f) => f.endsWith(".md")),
    [],
    "the inbox root holds no prompt files",
  );
});

test("runStartupMigrations moves root-level director prompts into inbox/director/ once", async () => {
  const root = makeRepo();
  const file = writeRootPrompt(root, 1000, 0, "queued by the old layout");
  await runStartupMigrations(root);
  assert.ok(
    fs.existsSync(path.join(roleInboxDir(root, DIRECTOR_ROLE), path.basename(file))),
    "the startup pass moved the prompt",
  );
  const events = readEvents(root).filter((e) => e.type === "state_migrated" && e.step === "directorInbox");
  assert.equal(events.length, 1, "one state_migrated event names the step");
  await runStartupMigrations(root);
  assert.equal(
    readEvents(root).filter((e) => e.type === "state_migrated" && e.step === "directorInbox").length,
    1,
    "a second pass logs nothing",
  );
});

test("a live orchestrator's next poll moves a prompt an older CLI dropped at the inbox root", async () => {
  const repo = await makeFastRepo("director inbox migration poll", ["clean"]);
  const { restore, orch } = startIdleOrchestrator(repo);
  try {
    // The heartbeat is stamped by the first poll's first statement — after the startup passes
    // (info file included) have run — so a root prompt written once it exists can only be
    // moved by a poll's migration, never by the startup step.
    await waitFor(() => fs.existsSync(heartbeatPath(repo)), "the first poll's heartbeat");
    const file = writeRootPrompt(repo, Date.now(), 0, "dropped at the root after startup");
    const name = path.basename(file);
    // The next poll's migration moves it into the director's queue directory.
    await waitFor(
      () => fs.existsSync(path.join(roleInboxDir(repo, DIRECTOR_ROLE), name)),
      "the poll to move the root prompt into inbox/director/",
      30_000,
    );
    assert.ok(!fs.existsSync(file), "the root copy is gone after the poll");
  } finally {
    await stopOrchestrator(orch, restore);
  }
});
