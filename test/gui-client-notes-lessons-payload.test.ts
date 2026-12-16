// The dashboard's payload-to-render seam for the role drawer's notes editor and lessons
// controls — the notes editor's Save and its two-click Clear, the Lessons section's two-click
// Clear, and each lesson's two-click Retire — the asks the arms actually post, fed into the
// very handlers the live server routes them to (handleRoleNotes, handleRoleLessons and
// handleRoleLessonRetire, named by src/gui/gui-routes.ts), and the documents those handlers
// serve answered back into the flash the client paints. Each half is pinned in isolation
// elsewhere — the client side against hand-built replies (test/gui-client-boot.test.ts's two
// run-act pins, whose note reply carries "notebook saved (8 bytes)", wording the handler never
// serves, saveRoleNote answering "notes saved (8 bytes)"), the served side against hand-built
// bodies (test/gui-endpoints.test.ts's three handler pins) — so a one-sided shape change
// leaves every suite green while the notes/lessons path degrades: renaming `text` in a note
// arm's body build or in handleRoleNotes's requireStringField read posts a body the handler
// answers 400 "text must be a string" on — the note never written, the flash collapsing to the
// "Notes updated" fallback; renaming `id` in the retire body build or in the handler's id read
// answers 400 "the lesson id must look like L<n>" where the arm expects 200 and the store
// keeps the lesson; renaming a "/api/role-notes", "/api/role-lessons" or
// "/api/role-lesson-retire" path string leaves the recorded asks and the route table
// disagreeing; renaming `message` in a handler's sendJson (or `message` in serverMessage's
// read) degrades every flash to the fallback wording — the lesson-clear arm's flash is pinned
// nowhere else, and its fallback "Lessons cleared" and the served "lessons cleared" differ
// only in case. This file reddens instead. It creates no src change and edits no existing file.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import type http from "node:http";
import {
  handleRoleLessonRetire,
  handleRoleLessons,
  handleRoleNotes,
} from "../src/gui/gui-endpoint-commands.js";
import { roleLessonsPath, roleNotesPath } from "../src/paths.js";
import { addRoleLesson, saveRoleNote } from "../src/roles/role-notes-write.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { byId, clientScope } from "./helpers/gui-client-scope.js";

interface RunActFns {
  runAct(act: string, arg: string): void;
}

/** One recorded ask: the path an arm posted and the body it posted. */
interface RoleAsk {
  path: string;
  body: unknown;
}

// The run-act rig test/gui-client-boot.test.ts's two notes/lessons pins build — clientScope
// over ["run-act"] handing back runAct — with the union of the four arms' injection set: the
// `$` stub over the element records (note-save reads $("noteedittext").value), the noteEdit
// { close } stand the note arms' done callback calls, the arm/disarm stands for the three
// two-click slots (note-clear, lesson-clear, lesson-retire), the loadDrawerRole recorder the
// settingDone helper and the retire arm's inline done call, and the posts-recording postAction
// that answers the mutable `reply` through the arm's done callback and records the returned
// string as the painted flash.
function notesLessonsScope(): {
  scope: RunActFns;
  asks: RoleAsk[];
  flashes: string[];
  loads: string[];
  els: Record<string, unknown>;
  state: { reply: unknown };
} {
  const asks: RoleAsk[] = [];
  const flashes: string[] = [];
  const loads: string[] = [];
  const noteClearKeys = new Set<string>();
  const lessonsClearKeys = new Set<string>();
  const retireKeys = new Set<string>();
  const els: Record<string, unknown> = { noteedittext: { value: "new\ntext" } };
  const state: { reply: unknown } = { reply: {} };
  const scope = clientScope<RunActFns>(
    ["run-act"], ["runAct"],
    {
      $: byId(els),
      noteEdit: { close: () => {} },
      noteClearArmed: (key: string) => noteClearKeys.has(key),
      armNoteClear: (key: string) => { noteClearKeys.add(key); },
      disarmNoteClear: () => { noteClearKeys.clear(); },
      lessonsClearArmed: (key: string) => lessonsClearKeys.has(key),
      armLessonsClear: (key: string) => { lessonsClearKeys.add(key); },
      disarmLessonsClear: () => { lessonsClearKeys.clear(); },
      lessonRetireArmed: (key: string) => retireKeys.has(key),
      armLessonRetire: (key: string) => { retireKeys.add(key); },
      disarmLessonRetire: () => { retireKeys.clear(); },
      loadDrawerRole: (role: string) => { loads.push(role); },
      postAction: (path: string, body: unknown, done: (d: unknown) => string) => {
        asks.push({ path, body });
        // postAction toasts the callback's message — record it as the flash.
        flashes.push(done(state.reply));
      },
    },
  );
  return { scope, asks, flashes, loads, els, state };
}

// The serve idiom of test/gui-endpoints.test.ts's three handler pins: the recorded ask's exact
// body through fakeReq(JSON.stringify(body)) into the handler over captureJson.
function serveRole(
  handler: (req: http.IncomingMessage, res: http.ServerResponse, root: string) => Promise<void>,
  root: string,
  body: unknown,
) {
  return captureJson((res) => handler(fakeReq(JSON.stringify(body)), res, root));
}

// The four drives in the heading's order: the note-save (one click, carrying the textarea's
// text), then the three two-click arms — note-clear, lesson-clear and the retire of "feature:
// L2" — each first click arming and posting nothing. `clicks` is how many runAct drives the
// arm needs; a two-click arm's first drive is asserted to post nothing.
const ARMS = [
  { act: "note-save", arg: "feature", clicks: 1 },
  { act: "note-clear", arg: "feature", clicks: 2 },
  { act: "lesson-clear", arg: "feature", clicks: 2 },
  { act: "lesson-retire", arg: "feature:L2", clicks: 2 },
] as const;

test("the role drawer's notes and lessons editors' recorded asks land through the routed handlers and paint their served messages", async () => {
  const { scope, asks, flashes, loads, state } = notesLessonsScope();

  // Pass one: drive each arm and record the ask. The record pass's replies are the empty
  // document, so this half asserts the ask, not the flash.
  for (const arm of ARMS) {
    for (let click = 0; click < arm.clicks; click++) {
      const before = asks.length;
      scope.runAct(arm.act, arm.arg);
      if (click === 0 && arm.clicks === 2) {
        assert.equal(asks.length, before, `the first ${arm.act} click arms and posts nothing`);
      }
    }
  }
  assert.deepEqual(asks, [
    { path: "/api/role-notes", body: { role: "feature", text: "new\ntext" } },
    { path: "/api/role-notes", body: { role: "feature", text: "" } },
    { path: "/api/role-lessons", body: { role: "feature" } },
    { path: "/api/role-lesson-retire", body: { role: "feature", id: "L2" } },
  ]);

  // The roots, seeded the way test/gui-endpoints.test.ts's handler pins seed them: the note
  // root carries the seeded note the two note arms replace then clear; the lessons root
  // carries the two lessons and the seeded note the lesson arms must leave untouched.
  const notesRoot = tmpdir();
  const notesPath = roleNotesPath(notesRoot, "feature");
  saveRoleNote(notesPath, "old note");
  const lessonsRoot = tmpdir();
  const lessonsPath = roleLessonsPath(lessonsRoot, "feature");
  addRoleLesson(lessonsPath, "first lesson", "2026-11-21"); // L1
  addRoleLesson(lessonsPath, "second lesson", "2026-11-22"); // L2
  const seededLessonNote = roleNotesPath(lessonsRoot, "feature");
  saveRoleNote(seededLessonNote, "old note");

  // Pass two: feed each recorded body into the very handler the route table names, and read
  // back what the client's ask produced. The retire is served before the lesson-clear on the
  // shared lessons root: clearing first would leave the retire's id unheld (409), where the
  // arm expects 200 and the store keeps the other lesson.
  const noteSave = await serveRole(handleRoleNotes, notesRoot, asks[0]!.body);
  assert.equal(noteSave.captured.status, 200);
  assert.deepEqual(noteSave.data, { ok: true, message: "notes saved (8 bytes)" });
  assert.equal(fs.readFileSync(notesPath, "utf8"), "new\ntext");

  const noteClear = await serveRole(handleRoleNotes, notesRoot, asks[1]!.body);
  assert.equal(noteClear.captured.status, 200);
  assert.deepEqual(noteClear.data, { ok: true, message: "notes cleared" });
  assert.equal(fs.readFileSync(notesPath, "utf8"), "");

  const retire = await serveRole(handleRoleLessonRetire, lessonsRoot, asks[3]!.body);
  assert.equal(retire.captured.status, 200);
  assert.deepEqual(retire.data, { ok: true, message: "L2 retired" });
  const retiredText = fs.readFileSync(lessonsPath, "utf8");
  assert.ok(retiredText.includes("first lesson"), "the retire keeps the other lesson");
  assert.ok(!retiredText.includes("second lesson"), "the retire drops the retired lesson");

  const lessonClear = await serveRole(handleRoleLessons, lessonsRoot, asks[2]!.body);
  assert.equal(lessonClear.captured.status, 200);
  assert.deepEqual(lessonClear.data, { ok: true, message: "lessons cleared" });
  assert.equal(fs.readFileSync(lessonsPath, "utf8"), "<!-- next: L3 -->\n");
  assert.equal(
    fs.readFileSync(seededLessonNote, "utf8"),
    "old note",
    "the lesson arms leave the note untouched",
  );

  // Pass three: answer each served document itself back into the rig — in arm order — and read
  // the painted flash: the served message verbatim, never the fallback.
  const served = [noteSave.data, noteClear.data, lessonClear.data, retire.data];
  const answered: string[] = [];
  for (let i = 0; i < ARMS.length; i++) {
    state.reply = served[i];
    for (let click = 0; click < ARMS[i]!.clicks; click++) scope.runAct(ARMS[i]!.act, ARMS[i]!.arg);
    answered.push(flashes[flashes.length - 1]!);
  }
  assert.deepEqual(answered, [
    "notes saved (8 bytes)",
    "notes cleared",
    "lessons cleared",
    "L2 retired",
  ]);
  for (const fallback of ["Notes updated", "Lessons cleared"]) {
    assert.ok(!answered.includes(fallback), `the fallback "${fallback}" never paints`);
  }
  // The retire arm's done reloads through the parsed role, never the raw "feature:L2" arg.
  assert.ok(loads.includes("feature"), "the drawer reloaded the parsed role");
  assert.ok(!loads.includes("feature:L2"), "the drawer never reloads the raw role:id arg");
});
