/** Pins docs/cli.md's "Groom the team's lessons" row's machine-checkable claims to the code
 * that emits them, so a changed guard day count, steward basename, event type or event field,
 * usage-phrase wording, or listing order breaks a test instead of drifting the doc. Measured
 * 2026-12-16 against: cmdLessonsAll/groomTarget/stewardRule/groomGuard/logGroomed/
 * lessonsStorePath/eventsRoot/GROOM_GUARD_DAYS/STEWARD_NOTES_BASENAME (src/notes-cli.ts),
 * lessonsLockPath/readRoleLessons/retireRoleLesson/replaceRoleLesson/addRoleLesson/
 * roleLessonListLine/roleLessonUsage/lessonsUsagePhrase (src/roles/role-notes-write.ts) over
 * withStateLock (src/concurrency/lock.ts), and the lesson_groomed variant of HarnessEvent
 * (src/events/events.ts). test/notes-cli.test.ts and test/events.test.ts pin the CLI behavior
 * and the event classification; this file pins the doc row's side of the same contract, as the
 * other docs-cli pins do. Tests only; no behavior change. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { cliDocRowText } from "./helpers/doc-claims.js";
import { readEvents } from "../src/events/event-read.js";
import { NOTIFY_EVENT_TYPES } from "../src/events/event-notify.js";
import { formatDate } from "../src/text/datetime.js";
import { readLockPid } from "../src/concurrency/lock.js";
import {
  addRoleLesson,
  replaceRoleLesson,
  retireRoleLesson,
  ROLE_LESSONS_MAX_COUNT,
  ROLE_LESSONS_MAX_BYTES,
} from "../src/roles/role-notes-write.js";

// From dist/test/ this is dist/src/notes-cli.js — the compiled file package.json's second bin.
const cli = fileURLToPath(new URL("../src/notes-cli.js", import.meta.url));

/** Run the command with `args` and an env whose TUMWATER_NOTES_PATH is `notesPath`, feeding
 * `input` on stdin. Returns the full spawn result (the run harness notes-cli.test.ts uses). */
function run(
  args: string[],
  notesPath: string,
  input?: string,
): { status: number | null; stdout: string; stderr: string } {
  const res = spawnSync(process.execPath, [cli, ...args], {
    input: input ?? "",
    env: { ...process.env, TUMWATER_NOTES_PATH: notesPath },
    encoding: "utf8",
  });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

/** A fresh root with one role's notes path at the shape roleNotesPath writes — the shape
 * eventsRoot derives the project root from, so a lesson_groomed event lands in the project's
 * event log and readEvents(root) reads it back. */
function shapedNotesPath(role: string): { root: string; notesPath: string } {
  const root = tmpdir();
  const notesPath = path.join(root, ".tumwater", "state", "notes", `${role}.md`);
  return { root, notesPath };
}

/** Plant one lessons store's file, verbatim, creating the lessons directory if needed. */
function plantStore(lessonsPath: string, text: string): void {
  fs.mkdirSync(path.dirname(lessonsPath), { recursive: true });
  fs.writeFileSync(lessonsPath, text);
}

/** Another role's store file under the notes directory the caller's path names — the file a
 * `--role <store>` edit addresses. */
function storeIn(notesPath: string, store: string): string {
  return path.join(path.dirname(notesPath), "lessons", `${store}.md`);
}

/** The per-store lock path the row's "per-store lock" names: beside the store it guards, at
 * `<lessons dir>/<basename>.lock` — lessonsLockPath in src/roles/role-notes-write.ts. */
function lockPathFor(storePath: string): string {
  return path.join(path.dirname(storePath), `${path.basename(storePath)}.lock`);
}

/** The local `YYYY-MM-DD` day key `n` days before today — a seed date for the guard tests. */
function daysAgoKey(n: number): string {
  const d = new Date(Date.now() - n * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The `YYYY-MM-DD` key `days` days after a seeded date, derived from the seed with UTC day
 * arithmetic — the guard's "becomes editable" day, computed from the input, not the code. */
function keyAfter(seed: string, days: number): string {
  return new Date(Date.parse(`${seed}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The row's text, whitespace-collapsed, and the three values the row names that the code also
 * carries — extracted from the row, so a code change that drifts from the row reddens the
 * behavior tests below instead of the doc alone. */
const row = cliDocRowText("Groom the team's lessons");
const guardDays = Number(/within the last (\d+) days/.exec(row)?.[1]);
const stewardBas = /notes file is `([^`]+)`/.exec(row)?.[1];
const eventName = /logs a `([^`]+)` event/.exec(row)?.[1];

/** The `lesson_groomed` events in the project's log, typed loosely so a renamed field reads as
 * undefined (and reddens) rather than failing to compile — the row names the event, the test
 * reads the log by that name. */
function groomedRecords(root: string): Array<Record<string, unknown>> {
  assert.ok(eventName !== undefined, "the row names no event");
  return readEvents(root)
    .filter((e) => e.type === eventName)
    .map((e) => e as unknown as Record<string, unknown>);
}

test("the row promises the team view, the two cross-role forms, the steward rule, the guard, the event, and the lock", () => {
  // The doc side of the contract: every claim the behavior tests below measure, named in the
  // row's own words, plus the three values the drift-sensitive tests extract from it.
  for (const phrase of [
    "lessons --all",
    "grouped by store name",
    "usage line",
    "lesson lines",
    "lesson retire --role <store> <id>",
    "lesson replace --role <store> <id>",
    "edit another role's store",
    "steward's alone",
    "any other caller is refused, naming the rule",
    "within the last",
    "days is never groomed",
    "the refusal names its date and the day it becomes editable",
    "the stores live in untracked state, so the event log is the only record of the edit",
    "every lessons-store write, the role's own included, takes a per-store lock",
  ]) {
    assert.ok(row.includes(phrase), `the row no longer says ${JSON.stringify(phrase)}`);
  }
  assert.ok(Number.isInteger(guardDays) && guardDays > 0, "the row names no guard day count");
  assert.equal(stewardBas, "steward.md", "the row names no steward basename");
  assert.equal(eventName, "lesson_groomed", "the row names no event");
});

test("lessons --all as the steward prints every store in name order, each under its usage line and its lesson lines", () => {
  const { notesPath } = shapedNotesPath("steward");
  const dir = path.dirname(notesPath);
  const cleanText = "<!-- next: L2 -->\n- L1 (2026-12-10): the clean store lesson\n";
  const featureText = "<!-- next: L3 -->\n- L1 (2026-12-09): alpha lesson\n- L2 (2026-12-11): beta lesson\n";
  plantStore(path.join(dir, "lessons", "clean.md"), cleanText);
  plantStore(path.join(dir, "lessons", "feature.md"), featureText);
  const res = run(["lessons", "--all"], notesPath);
  assert.equal(res.status, 0, res.stderr);
  // Name order (clean before feature), the shared usage phrase against the planted file's own
  // bytes, and each lesson's own line with its text's byte count — the figures derive from the
  // planted stores and the cap constants, never from the command's own output.
  const usage = (text: string, lessons: number): string =>
    `lessons store: ${lessons} of ${ROLE_LESSONS_MAX_COUNT} lessons, ` +
    `${Buffer.byteLength(text, "utf8")} of ${ROLE_LESSONS_MAX_BYTES} bytes`;
  assert.equal(
    res.stdout,
    `clean: ${usage(cleanText, 1)}\n` +
      `- L1 (2026-12-10): the clean store lesson (${Buffer.byteLength("the clean store lesson", "utf8")} bytes)\n` +
      `feature: ${usage(featureText, 2)}\n` +
      `- L1 (2026-12-09): alpha lesson (${Buffer.byteLength("alpha lesson", "utf8")} bytes)\n` +
      `- L2 (2026-12-11): beta lesson (${Buffer.byteLength("beta lesson", "utf8")} bytes)\n`,
  );
});

test("lessons --all prints nothing and exits 0 when the lessons directory does not exist", () => {
  const { notesPath } = shapedNotesPath("steward");
  const res = run(["lessons", "--all"], notesPath);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout, "");
});

test("a symlinked .md in the lessons directory is not a store to list", () => {
  const { notesPath } = shapedNotesPath("steward");
  const dir = path.dirname(notesPath);
  const featureText = "<!-- next: L2 -->\n- L1 (2026-12-10): the only real store\n";
  plantStore(path.join(dir, "lessons", "feature.md"), featureText);
  fs.symlinkSync(path.join(dir, "lessons", "feature.md"), path.join(dir, "lessons", "alias.md"));
  const res = run(["lessons", "--all"], notesPath);
  assert.equal(res.status, 0, res.stderr);
  // The real store lists once; the symlink reads as the same store and must not add a second.
  assert.equal(res.stdout.split("feature: lessons store:").length - 1, 1, res.stdout);
  assert.ok(!res.stdout.includes("alias"), res.stdout);
});

test("a malformed store refuses the whole team view", () => {
  const { notesPath } = shapedNotesPath("steward");
  const dir = path.dirname(notesPath);
  plantStore(path.join(dir, "lessons", "clean.md"), "<!-- next: L2 -->\n- L1 (2026-12-10): fine\n");
  plantStore(path.join(dir, "lessons", "feature.md"), "this is not a lessons file\n");
  const res = run(["lessons", "--all"], notesPath);
  // The refusal fails the whole view (exit 1) even though the stores read before the malformed
  // one have already printed.
  assert.equal(res.status, 1);
  assert.match(res.stderr, /could not read the feature lessons:/);
  assert.match(res.stdout, /^clean: lessons store:/);
});

test("the steward retires and replaces in another role's store — the lesson leaves or changes, its id stands", () => {
  const { notesPath } = shapedNotesPath("steward");
  const lessonsPath = storeIn(notesPath, "feature");
  const seed = daysAgoKey(5);
  plantStore(lessonsPath, `<!-- next: L3 -->\n- L1 (${seed}): the old text\n- L2 (${seed}): keep me\n`);

  const retired = run(["lesson", "retire", "--role", "feature", "L1"], notesPath);
  assert.equal(retired.status, 0, retired.stderr);
  assert.equal(retired.stdout, "L1 retired\n");
  let stored = fs.readFileSync(lessonsPath, "utf8");
  assert.ok(!stored.includes("the old text"), stored);
  assert.ok(stored.includes("- L2 ("), stored);
  assert.equal(stored.split("\n")[0], "<!-- next: L3 -->", "retire does not advance the next id");

  const replaced = run(["lesson", "replace", "--role", "feature", "L2"], notesPath, "the groomed text\n");
  assert.equal(replaced.status, 0, replaced.stderr);
  assert.equal(replaced.stdout, "L2 replaced\n");
  stored = fs.readFileSync(lessonsPath, "utf8");
  const today = formatDate(new Date());
  assert.ok(stored.includes(`- L2 (${today}): the groomed text\n`), stored);
  assert.equal(stored.split("\n")[0], "<!-- next: L3 -->", "replace does not advance the next id");
});

test("a caller whose notes basename is not the row's steward file is refused by all three forms", () => {
  const { notesPath } = shapedNotesPath("feature");
  const lessonsPath = storeIn(notesPath, "feature");
  const seed = daysAgoKey(5);
  const text = `<!-- next: L2 -->\n- L1 (${seed}): an old lesson\n`;
  plantStore(lessonsPath, text);
  assert.ok(stewardBas !== undefined);
  // The refusal names the rule and both stores — the row's steward basename among them, so a
  // changed STEWARD_NOTES_BASENAME drifts from the row and reddens here.
  const expected = `feature.md, not ${stewardBas}`;
  for (const args of [
    ["lessons", "--all"],
    ["lesson", "retire", "--role", "feature", "L1"],
    ["lesson", "replace", "--role", "feature", "L1"],
  ]) {
    const res = run(args, notesPath);
    assert.equal(res.status, 1, `${args.join(" ")}: ${res.stderr}`);
    assert.equal(res.stdout, "");
    assert.match(res.stderr, /only the steward reads every lessons store or edits another role's lessons/);
    assert.ok(res.stderr.includes(expected), res.stderr);
  }
  assert.equal(fs.readFileSync(lessonsPath, "utf8"), text, "the store is untouched");
});

test("a lesson dated within the row's guard span is not groomed — the refusal names its date and the day it becomes editable", () => {
  const { root, notesPath } = shapedNotesPath("steward");
  const lessonsPath = storeIn(notesPath, "feature");
  const today = formatDate(new Date());
  const text = `<!-- next: L2 -->\n- L1 (${today}): a freshly learned lesson\n`;
  plantStore(lessonsPath, text);
  assert.ok(Number.isInteger(guardDays));
  for (const args of [
    ["lesson", "retire", "--role", "feature", "L1"],
    ["lesson", "replace", "--role", "feature", "L1"],
  ]) {
    const res = run(args, notesPath, "the groomed text\n");
    assert.equal(res.status, 1, `${args.join(" ")}: ${res.stderr}`);
    assert.equal(res.stdout, "");
    // The guard span, the lesson's date, and the editable day all come out of the row's own
    // figures — a changed GROOM_GUARD_DAYS drifts from the row and reddens here.
    assert.ok(res.stderr.includes(`L1 is dated ${today}`), res.stderr);
    assert.ok(res.stderr.includes(`within the last ${guardDays} days`), res.stderr);
    assert.ok(res.stderr.includes(`becomes editable ${keyAfter(today, guardDays)}`), res.stderr);
  }
  assert.equal(fs.readFileSync(lessonsPath, "utf8"), text, "the store is untouched");
  assert.equal(groomedRecords(root).length, 0, "no event for a refusal");
});

test("a lesson exactly the row's guard span old is groomed — the span covers the last N days", () => {
  const { notesPath } = shapedNotesPath("steward");
  const lessonsPath = storeIn(notesPath, "feature");
  assert.ok(Number.isInteger(guardDays));
  plantStore(lessonsPath, `<!-- next: L2 -->\n- L1 (${daysAgoKey(guardDays)}): a lesson the span allows\n`);
  const res = run(["lesson", "retire", "--role", "feature", "L1"], notesPath);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout, "L1 retired\n");
});

test("each successful cross-role edit logs the row's event naming the store, id, action and by — and never pages", () => {
  const { root, notesPath } = shapedNotesPath("steward");
  const lessonsPath = storeIn(notesPath, "feature");
  const seed = daysAgoKey(5);
  plantStore(lessonsPath, `<!-- next: L3 -->\n- L1 (${seed}): the old text\n- L2 (${seed}): the second one\n`);
  assert.equal(run(["lesson", "retire", "--role", "feature", "L1"], notesPath).status, 0);
  assert.equal(run(["lesson", "replace", "--role", "feature", "L2"], notesPath, "the groomed text\n").status, 0);

  const groomed = groomedRecords(root);
  assert.equal(groomed.length, 2);
  const byRetired = groomed.find((e) => e.action === "retired");
  const byReplaced = groomed.find((e) => e.action === "replaced");
  assert.ok(byRetired !== undefined, "no retired event");
  assert.ok(byReplaced !== undefined, "no replaced event");
  // The four fields the event carries: the groomed store, the lesson id, the action, and the
  // caller's store name — a renamed field reads undefined and reddens here.
  for (const event of [byRetired, byReplaced]) {
    assert.equal(event.store, "feature");
    assert.equal(event.by, path.basename(notesPath, ".md"));
  }
  assert.equal(byRetired?.id, "L1");
  assert.equal(byReplaced?.id, "L2");
  // The event is deliberately outside NOTIFY_EVENT_TYPES: grooming never pages the operator.
  assert.ok(
    !(NOTIFY_EVENT_TYPES as readonly string[]).includes(eventName ?? ""),
    "the groomed event pages the operator",
  );
});

test("every lessons-store write runs under the store's per-store lock and releases it when it returns", () => {
  // The lock claim has no post-write artifact — the lock dir is released when the write
  // returns — so it is confirmed against the write path itself: the guard a cross-role edit
  // runs inside the store's lock sees the lock held by this process, and the role's own add
  // consumes a lock planted stale at exactly the lock path.
  const { notesPath } = shapedNotesPath("feature");
  const storePath = storeIn(notesPath, "feature");
  const seed = daysAgoKey(5);
  plantStore(storePath, `<!-- next: L3 -->\n- L1 (${seed}): the old text\n- L2 (${seed}): the second one\n`);
  const lockPath = lockPathFor(storePath);
  const today = formatDate(new Date());

  const held = (lesson: { id: string }): string | null => {
    assert.ok(fs.existsSync(lockPath), `no lock held during the write of ${lesson.id}`);
    assert.equal(readLockPid(lockPath), process.pid, "the lock names another holder");
    return null;
  };

  replaceRoleLesson(storePath, "L1", "the groomed text", today, held);
  assert.ok(!fs.existsSync(lockPath), "the replace's lock outlived the write");
  retireRoleLesson(storePath, "L2", held);
  assert.ok(!fs.existsSync(lockPath), "the retire's lock outlived the write");

  // The role's own add, too: a lock dir planted stale at the path (old mtime, no pid) is the
  // one the add breaks — if the add never consulted the lock, the dir would stand afterwards.
  const old = new Date(Date.now() - 11 * 60_000);
  fs.mkdirSync(lockPath);
  fs.utimesSync(lockPath, old, old);
  assert.equal(addRoleLesson(storePath, "the added lesson", today), "L3");
  assert.ok(!fs.existsSync(lockPath), "the add's lock outlived the write");
  assert.ok(fs.readFileSync(storePath, "utf8").includes("- L3 ("), "the add did not land");
});
