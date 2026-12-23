// The dashboard's payload-to-render seam for the entry drawer's Save act — the run-act
// region's `act === "entry-edit-save"` branch in src/ui/gui/gui-client-run-act.ts, whose
// postAction("/api/backlog-edit", …) is the drawer's one edit ask — fed into the very
// handleBacklogEdit the live server routes POST /api/backlog-edit to (src/gui/gui-routes.ts),
// and the document that handler serves answered back into the flash the client paints. Each
// half is pinned in isolation and never joined: the client's ask in
// test/gui-client-boot.test.ts's "entry-edit starts the form; entry-edit-save posts the edit
// unless the title is blank" pin (its postAction stand-in records the ask but never invokes
// the done callback) and its wording in the same file's "entry-edit-save words an edited,
// unchanged and gone reply" pin (the captured callback fired over hand-built reply literals
// with an empty-string uncommittedTail stub), the served side self-referentially in
// test/gui-endpoints.test.ts's two handleBacklogEdit pins (hand-built bodies deep-equalled
// against their own seeds) — so renaming "/api/backlog-edit" in the branch's postAction call
// leaves the recorded ask and the route table disagreeing with every suite green, renaming
// `kind`/`position`/`title`/`newTitle`/`newBody` in the ask build or the handler's body reads
// posts the wrong field into the edit with every suite green, and renaming `status`, `title`,
// `committed` or `heldNote` in the serve path degrades the flash with every suite green — the
// boot wording pin answers literals that move with the rename, the live pins read the served
// document's own fields, and no pin reads the Save flash off the client's own ask. This file
// reddens instead. It creates no src change and edits no existing file.
//
// The file's second seam is the drawer's silent close: the run-act region's
// `entry-edit-discard` branch — `stopEntryEdit(); refreshEntry(); return;`, the region's only
// refreshEntry reference — which reads no arg, posts nothing and flashes nothing. Its two
// fires (the painted button's empty arg and a foreign key over the seeded draft) pin the
// closing behavior: a dropped branch, a swapped pair, a grown key guard or a posted/flashed
// close each redden them.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleBacklogEdit } from "../src/gui/gui-endpoint-commands.js";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { queuedTexts } from "./helpers/queued-prompts.js";
import { clientScope } from "./helpers/gui-client-scope.js";

/** The real uncommittedTail — the boot region's own function text, extracted from
 * GUI_CLIENT_BOOT_JS's source the way gui-client-scope.ts extracts SERVER_MESSAGE_LINE and
 * evaluated into a function, so the tail wording stays the boot region's own: a rename of
 * `committed` in the served document or in this read reddens the flash arms below instead of
 * silently dropping the tail the way the boot pin's empty-string stub does. */
const UNCOMMITTED_TAIL =
  (/^\s*function uncommittedTail\(d\) \{[\s\S]*?\n\s*\}/m.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";
assert.match(UNCOMMITTED_TAIL, /function uncommittedTail\(d\) \{/);
const realUncommittedTail = new Function(`${UNCOMMITTED_TAIL}\nreturn uncommittedTail;`)() as (
  d: { committed?: boolean },
) => string;

/** The entry the seed files and the edit captures: the heading the drawer row shows, stamp
 * included — the captured title the ask carries is the full heading, the stamp and all. */
const ENTRY_TITLE = "p1 (planned 2026-12-16 by plan)";
const REFUSED_NOTE = "**Refused 2026-10-01 by feature: too big**";

/** One recorded ask: the path the branch posted and the body it posted. */
interface EditAsk {
  path: string;
  body: unknown;
}

interface RunActScopeFns {
  runAct(act: string, arg: string): void;
}

/** The entry-edit-save rig: test/gui-client-boot.test.ts's "entry-edit-save words an edited,
 * unchanged and gone reply" pin's injection set — the single run-act region with lastStatus,
 * entryEditing, the $ box pair, stopEntryEdit/closeDrawer, showFlash, postAction and an
 * identity splitTitle — with the boot pin's empty-string uncommittedTail stub replaced by the
 * real function above. The postAction stand-in keeps the record-and-answer shape of
 * test/gui-client-backlog-file-payload.test.ts: it records { path, body } and answers from the
 * `served` map while calling the client's done callback into the showFlash recorder, the real
 * postAction's success shape — so the ask-side fire (the map still empty) answers {} and the
 * answer-back fire (the test seeds the map with the served document) paints the flash off the
 * served document's own fields. */
function editRig(
  capturedTitle: string,
  boxes: Record<string, { value: string }>,
): {
  asks: EditAsk[];
  flashes: string[];
  served: Record<string, unknown>;
  scope: RunActScopeFns;
} {
  const asks: EditAsk[] = [];
  const flashes: string[] = [];
  const served: Record<string, unknown> = {};
  const scope = clientScope<RunActScopeFns>(["run-act"], ["runAct"], {
    lastStatus: { plans: [ENTRY_TITLE] },
    entryEditing: { key: "plans:0", title: capturedTitle },
    $: (id: string) => boxes[id],
    stopEntryEdit: () => {},
    closeDrawer: () => {},
    showFlash: (m: string) => void flashes.push(m),
    postAction: (p: string, body: unknown, okMsg: (d: unknown) => string) => {
      asks.push({ path: p, body });
      const d = served[p] ?? {};
      flashes.push(okMsg(d));
    },
    splitTitle: (t: string) => ({ title: t }),
    uncommittedTail: realUncommittedTail,
  });
  return { asks, flashes, served, scope };
}

/** The Discard act's rig: the same run-act region, with the discard branch's whole reach as
 * its injection set — stopEntryEdit and refreshEntry as one shared order recorder, a
 * path-recording postAction stand-in, a message-recording showFlash, and entryEditing seeded
 * as the open draft { key: "plans:0", title: ENTRY_TITLE } so a regression that grows a key
 * guard reads the seeded draft and fails to match. The region's top level is declarations and
 * the branch reads no other name, so no lastStatus, $ or splitTitle stand-in is needed: a
 * discard that grew a box read or a flash call would throw on the undeclared identifier or
 * record nothing, reddening the fires. */
function discardRig(): {
  calls: string[];
  asks: string[];
  flashes: string[];
  scope: RunActScopeFns;
} {
  const calls: string[] = [];
  const asks: string[] = [];
  const flashes: string[] = [];
  const scope = clientScope<RunActScopeFns>(["run-act"], ["runAct"], {
    entryEditing: { key: "plans:0", title: ENTRY_TITLE },
    stopEntryEdit: () => void calls.push("stop"),
    refreshEntry: () => void calls.push("refresh"),
    postAction: (p: string) => void asks.push(p),
    showFlash: (m: string) => void flashes.push(m),
  });
  return { calls, asks, flashes, scope };
}

/** A fresh tmpdir root with PLANS.md seeded under ## Planned with the one entry (plus an empty
 * ## Done below it) — the gui-endpoints handleBacklogEdit seed shape. */
function seededRoot(entryBody: string): string {
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: entryBody },
    { heading: "## Done" },
  ]);
  return root;
}

/** The recorded body through fakeReq(JSON.stringify(body)) into the very handler the route
 * table names (src/gui/gui-routes.ts's "POST /api/backlog-edit"), over captureJson. */
function serveEdit(root: string, body: unknown) {
  return captureJson((res) => handleBacklogEdit(fakeReq(JSON.stringify(body)), res, root));
}

/** The entry drawer's edit form's box pair for one arm: the trimmed title box and the raw body
 * box the branch reads. */
function editBoxes(newTitle: string, newBody: string): Record<string, { value: string }> {
  return { entryedittitle: { value: newTitle }, entryeditbody: { value: newBody } };
}

test("the Save act's ask is the recorded body handleBacklogEdit rewrites in place, and the served document paints the Edited flash", async () => {
  const root = seededRoot(`### ${ENTRY_TITLE}\n\nold`);
  const rig = editRig(ENTRY_TITLE, editBoxes("  p2  ", "l1\n\nl2"));
  rig.scope.runAct("entry-edit-save", "plans:0");

  // The recorded ask: the route table's path, the 0-based row +1 as the position, the title
  // the edit captured at start (the full heading, stamp included), the trimmed title box and
  // the raw body box.
  assert.deepEqual(rig.asks, [{
    path: "/api/backlog-edit",
    body: { kind: "plan", position: 1, title: ENTRY_TITLE, newTitle: "p2", newBody: "l1\n\nl2" },
  }]);

  // The very recorded body through the handler: the served 200 document, the in-place rewrite
  // on disk keeping the entry's original stamp, and no wake for any role — whichever run picks
  // the entry up refines it.
  const [ask] = rig.asks;
  assert.ok(ask, "the Save fired recorded exactly one ask");
  const served = await serveEdit(root, ask.body);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, {
    ok: true,
    status: "edited",
    file: "PLANS.md",
    title: "p2",
    committed: false,
  }, "the tmpdir root is not a repo, so the edit commits nothing");
  const plans = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(
    plans.includes("### p2 (planned 2026-12-16 by plan)\n\nl1\n\nl2"),
    "the splice rewrote the entry in place, keeping its original stamp",
  );
  for (const role of ["feature", "bugfix", "director"]) {
    assert.deepEqual(queuedTexts(root, role), [], `no wake queued for ${role}`);
  }

  // The answer-back: the served document itself — not a hand-built reply — into the rig's
  // postAction stand-in, re-fired; the flash reads the served title and carries the boot
  // region's uncommitted tail off the served committed false.
  rig.served["/api/backlog-edit"] = served.data;
  rig.scope.runAct("entry-edit-save", "plans:0");
  assert.equal(
    rig.flashes.at(-1),
    "Edited \u201cp2\u201d in PLANS.md, but the write was rolled back — the commit failed and the file is back at its committed state; it is gone, redo it",
  );
});

test("the held arm's Save serves a heldNote the flash carries, and the unchanged and gone arms serve their own documents off the same rig", async () => {
  // The held arm: the entry's body keeps its Refused note through the edit, so the entry stays
  // held and the served document carries the heldNote the flash appends.
  const heldRoot = seededRoot(`### ${ENTRY_TITLE}\n\nold\n\n${REFUSED_NOTE}`);
  const held = editRig(ENTRY_TITLE, editBoxes("p2", `new\n\n${REFUSED_NOTE}`));
  held.scope.runAct("entry-edit-save", "plans:0");
  const heldAsk = held.asks[0];
  assert.ok(heldAsk, "the held arm's Save recorded one ask");
  const heldServed = await serveEdit(heldRoot, heldAsk.body);
  assert.equal(heldServed.captured.status, 200);
  const heldDoc = heldServed.data as {
    ok: true;
    status: string;
    file: string;
    title: string;
    committed: boolean;
    heldNote: string;
  };
  assert.equal(heldDoc.status, "edited");
  assert.equal(heldDoc.title, "p2");
  assert.match(heldDoc.heldNote, /^still held \[blocked: refused\]/);
  held.served["/api/backlog-edit"] = heldServed.data;
  held.scope.runAct("entry-edit-save", "plans:0");
  assert.equal(
    held.flashes.at(-1),
    `Edited \u201cp2\u201d in PLANS.md — ${heldDoc.heldNote}, but the write was rolled back — the commit failed and the file is back at its committed state; it is gone, redo it`,
    "the served heldNote rides the flash after an em dash",
  );

  // The unchanged arm: the entry's own title and body — the serve writes nothing, the file
  // stays byte-identical, and the flash says so.
  const sameRoot = seededRoot(`### ${ENTRY_TITLE}\n\nold`);
  const before = fs.readFileSync(path.join(sameRoot, "PLANS.md"), "utf8");
  const same = editRig(ENTRY_TITLE, editBoxes("p1", "old"));
  same.scope.runAct("entry-edit-save", "plans:0");
  const sameAsk = same.asks[0];
  assert.ok(sameAsk, "the unchanged arm's Save recorded one ask");
  const sameServed = await serveEdit(sameRoot, sameAsk.body);
  assert.equal(sameServed.captured.status, 200);
  assert.deepEqual(sameServed.data, { ok: true, status: "unchanged", file: "PLANS.md", title: "p1" });
  assert.equal(fs.readFileSync(path.join(sameRoot, "PLANS.md"), "utf8"), before, "nothing written");
  same.served["/api/backlog-edit"] = sameServed.data;
  same.scope.runAct("entry-edit-save", "plans:0");
  assert.equal(
    same.flashes.at(-1),
    "No change to \u201cp1\u201d — PLANS.md was not written",
  );

  // The gone arm: the captured title the save carries is stale — the disk no longer holds it —
  // so the serve answers gone, the file stays untouched, and the flash is the shared gone toast.
  const staleRoot = seededRoot(`### ${ENTRY_TITLE}\n\nold`);
  const staleBefore = fs.readFileSync(path.join(staleRoot, "PLANS.md"), "utf8");
  const stale = editRig("p1 (planned 2026-12-10 by plan)", editBoxes("p2", "l1\n\nl2"));
  stale.scope.runAct("entry-edit-save", "plans:0");
  assert.deepEqual(stale.asks, [{
    path: "/api/backlog-edit",
    body: { kind: "plan", position: 1, title: "p1 (planned 2026-12-10 by plan)", newTitle: "p2", newBody: "l1\n\nl2" },
  }], "the ask carries the stale captured title, not the disk's");
  const staleAsk = stale.asks[0];
  assert.ok(staleAsk, "the gone arm's Save recorded one ask");
  const staleServed = await serveEdit(staleRoot, staleAsk.body);
  assert.equal(staleServed.captured.status, 200);
  assert.deepEqual(staleServed.data, { ok: true, status: "gone" });
  assert.equal(fs.readFileSync(path.join(staleRoot, "PLANS.md"), "utf8"), staleBefore, "nothing written");
  stale.served["/api/backlog-edit"] = staleServed.data;
  stale.scope.runAct("entry-edit-save", "plans:0");
  assert.equal(
    stale.flashes.at(-1),
    "That entry was removed or moved — refreshed",
  );
});

test("the Discard act closes the open draft with one stop then one refresh, asking and flashing nothing — over the painted button's empty arg and a foreign key alike", () => {
  // Arm 1: the painted button's empty arg — the arg the dispatcher's `|| ""` fallback feeds
  // for the button's missing data-arg — over the seeded draft.
  const painted = discardRig();
  painted.scope.runAct("entry-edit-discard", "");
  assert.deepEqual(painted.calls, ["stop", "refresh"], "one stop recorded before the refresh");
  assert.deepEqual(painted.asks, [], "the silent close posts nothing");
  assert.deepEqual(painted.flashes, [], "the silent close flashes nothing");

  // Arm 2: a foreign key over the draft keyed "plans:0" — the branch reads no arg, so a
  // stale or mismatched arg still closes the open draft (the form exists only over the draft).
  const foreign = discardRig();
  foreign.scope.runAct("entry-edit-discard", "bugs:1");
  assert.deepEqual(foreign.calls, ["stop", "refresh"], "the foreign key records the same pair");
  assert.deepEqual(foreign.asks, [], "the foreign-key fire posts nothing");
  assert.deepEqual(foreign.flashes, [], "the foreign-key fire flashes nothing");
});
