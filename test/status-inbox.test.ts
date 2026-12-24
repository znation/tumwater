import test from "node:test";
import assert from "node:assert/strict";
import { collectInboxes } from "../src/status/status-inbox.js";
import { runnerIds } from "../src/roles/runner-ids.js";
import { enqueueRolePrompt } from "../src/inbox/inbox.js";
import { submitPrompt } from "../src/inbox/inbox-submit.js";
import { initProject } from "../src/init/init.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { loadConfig } from "../src/config/config.js";

// The inbox collector builds the director queue previews and the per-role counts/entries from
// one listing pass per role; this is the small per-domain test for status-inbox.ts (the bulk
// is covered through snapshot() in status-data-inbox.test.ts).
test("collectInboxes counts the director queue and the per-role queues", async () => {
  const repo = makeRepo();
  await initProject(repo, "inbox collector");
  const roles = runnerIds(loadConfig(repo));
  submitPrompt(repo, "director prompt");
  enqueueRolePrompt(repo, "clean", "one");
  enqueueRolePrompt(repo, "clean", "two");
  const got = collectInboxes(repo, roles, Date.now());
  assert.equal(got.inbox, 1, "the director prompt rides the inbox field");
  assert.equal(got.inboxPrompts.length, 1);
  assert.equal(got.roleInbox.clean, 2);
  assert.ok(!("director" in got.roleInbox), "the director's queue is not in roleInbox");
  assert.equal(got.roleInboxPrompts.clean?.length, 2);
});

test("collectInboxes carries each prompt's length in UTF-16 code units, parallel to the previews", async () => {
  const repo = makeRepo();
  await initProject(repo, "inbox chars test");
  const roles = runnerIds(loadConfig(repo));
  submitPrompt(repo, "hello");
  enqueueRolePrompt(repo, "clean", "café");
  const got = collectInboxes(repo, roles, Date.now());
  assert.deepEqual(got.inboxChars, [5], "director row carries text.length");
  assert.deepEqual(got.roleInboxPrompts.clean?.[0], {
    file: got.roleInboxPrompts.clean![0]!.file, preview: "café",
    queuedAtMs: got.roleInboxPrompts.clean![0]!.queuedAtMs, notBeforeMs: null, chars: 4,
  }, "café is 4 UTF-16 units, not 5 bytes");
});

test("collectInboxes carries each deferred prompt's not-before stamp, parallel to the previews", async () => {
  const repo = makeRepo();
  await initProject(repo, "inbox not-before test");
  const roles = runnerIds(loadConfig(repo));
  const now = Date.now();
  // The deferral `tumwater prompt --at` writes: the marker's whole epoch ms — the writer
  // stamps it and the parser reads it back unchanged.
  const until = now + 30 * 60_000;
  submitPrompt(repo, "now");
  submitPrompt(repo, "deferred", undefined, until);
  enqueueRolePrompt(repo, "clean", "later", until);
  const got = collectInboxes(repo, roles, now);
  // The director stamps ride the full list in execution order (oldest first — the filename
  // sort the previews share): the deferred prompt's marker ms, the undated prompt's null.
  assert.deepEqual(got.inboxNotBefore, [null, until]);
  // The deferred role entry carries its own marker ms; its preview and chars are the
  // content with both marker lines stripped, like every queued prompt's.
  const role = got.roleInboxPrompts.clean![0]!;
  assert.equal(role.notBeforeMs, until, "the deferred role entry carries its marker ms");
  assert.equal(role.preview, "later", "the preview is the content, the markers stripped");
  assert.equal(role.chars, 5, "chars measures the content, the marker lines excluded");
});
