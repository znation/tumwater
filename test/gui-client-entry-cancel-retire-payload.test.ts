// The dashboard's payload-to-render seam for the entry drawer's two destructive acts — the
// run-act region's act === "entry-cancel" and act === "entry-retire" branches in
// src/ui/gui/gui-client-run-act.ts, whose two-click-armed postEntryAction("/api/backlog-cancel", …)
// and postEntryAction("/api/backlog-retire", …) are the drawer's delete-with-no-record and
// close-as-retired asks — fed into the very handleBacklogCancel and handleBacklogRetire the live
// server routes those paths to (src/gui/gui-routes.ts). Each half is pinned elsewhere and never
// joined: the client side in test/gui-client-boot.test.ts's four entry-cancel/entry-retire pins
// (arm stand-ins that ignore the title argument, asks recorded but never answered through a
// handler), and the served side self-referentially in test/gui-endpoints.test.ts's five
// cancel/retire pins (hand-built bodies, served documents deep-equalled against their own seeds).
// So renaming "/api/backlog-cancel" or "/api/backlog-retire" in the branches' postEntryAction
// calls, renaming kind/position/title in the ask build or the handlers' reads, renaming status,
// file, title, committed, workingNote, releasedNote or retiredOn in either sendJson, or dropping
// the title argument from the branches' armed checks, left every suite green over a degraded
// pair — no test feeds a recorded client ask into either handler or reads either flash off a
// served document. This file reddens instead: the arm stand-ins mirror confirmSlot's
// key-and-title contract the boot pins' boolean stand-in cannot exercise, each recorded body
// goes through fakeReq(JSON.stringify(body)) into the handler the route table names, and each
// served document is answered back into the rig's postAction stand-in to paint the flash off
// the real uncommittedTail extracted from GUI_CLIENT_BOOT_JS. It edits no existing file and no
// src behavior changes.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleBacklogCancel, handleBacklogRetire } from "../src/gui/gui-endpoint-commands.js";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";
import { clientScope } from "./helpers/gui-client-scope.js";
import { runActPosts, servePosted } from "./helpers/gui-run-act-scope.js";
import type { RunActAsk, RunActFns } from "./helpers/gui-run-act-scope.js";
import { tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { queuedTexts } from "./helpers/queued-prompts.js";
import { entryKey } from "../src/backlog/backlog-parts.js";
import { saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { formatDate } from "../src/text/datetime.js";

// The headings the seeds carry and the rows the rig's lastStatus serves — the row titles carry
// their stamps, the way the served drawer rows do, so the recorded asks and the flashes'
// captured titles do too.
const P1 = "p1 (planned 2026-12-16 by plan)";
const PLAN_A = "A (planned 2026-12-16 by the plan role)";
const PLAN_B = "B (planned 2026-12-16 by the plan role)";
const BUG_B1 = "b1 (found by qa 2026-12-16)";

// The branch's gone toast — the cancel and retire branches share the release/top/bottom
// branches' ENTRY_GONE_TOAST constant; the stale-title arm below answers a served gone
// document through both acts and reads this wording off the painted flash.
const GONE_TOAST = "That entry was removed or moved — refreshed";

/** The real uncommittedTail — the boot region's own function text, extracted from
 * GUI_CLIENT_BOOT_JS's source the way gui-client-backlog-file-payload.test.ts extracts it,
 * evaluated into a function and injected, so the flash's tail stays the boot region's own and a
 * rename of `committed` in either served document or in this read reddens the flash arms below
 * instead of silently dropping the tail. */
const UNCOMMITTED_TAIL =
  (/^\s*function uncommittedTail\(d\) \{[\s\S]*?\n\s*\}/m.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";
const realUncommittedTail = new Function(`${UNCOMMITTED_TAIL}\nreturn uncommittedTail;`)() as
  (d: { committed?: unknown }) => string;

/** The confirmSlot-mirroring stand-in (confirmSlot in src/ui/gui/gui-client-roles.ts): armed(id,
 * title) matches only when the recorded id matches and a passed title equals the recorded one —
 * the key-and-title contract the boot pins' boolean stand-in (armed: () => armed) cannot
 * exercise, which lets a shifted list fire the confirm on whatever entry now sits at the
 * position. The 5-second timeout disarm is the timer path, out of scope here. */
function confirmStand() {
  let confirm: { id: string; title: string } | null = null;
  return {
    record: () => confirm,
    armed: (key: string, title?: string): boolean =>
      Boolean(confirm?.id === key && (title === undefined || confirm.title === title)),
    arm: (key: string, title: string): void => {
      confirm = { id: key, title };
    },
    disarm: (): void => {
      confirm = null;
    },
  };
}

interface DrawerRig {
  asks: RunActAsk[];
  flashes: string[];
  state: { doc: unknown };
  status: { plans: string[]; bugs: string[] };
  cancelArmed: () => { id: string; title: string } | null;
  retireArmed: () => { id: string; title: string } | null;
  run(act: string, arg: string): void;
}

/** The run-act rig of the boot pins' entry-cancel/entry-retire chain — clientScope(["run-act"],
 * ["runAct"], stands) — over the shared runActPosts rig (test/helpers/gui-run-act-scope.ts):
 * the postAction stand-in records { path, body } and answers from the state doc the test sets,
 * painting done(doc)'s return as the flash. The stands the two branches reach: the two
 * confirmStand pairs behind the arm/disarm/armed names, the mutable lastStatus rows the
 * branches resolve titles from, closeDrawer, splitTitle as the identity stand-in both boot pins
 * use, and the real uncommittedTail above. */
function drawerRig(rows: { plans?: string[]; bugs?: string[] } = {}): DrawerRig {
  const posts = runActPosts();
  const cancel = confirmStand();
  const retire = confirmStand();
  const status = { plans: rows.plans ?? [], bugs: rows.bugs ?? [] };
  const scope = clientScope<RunActFns>(["run-act"], ["runAct"], {
    lastStatus: status,
    entryCancelArmed: cancel.armed,
    armEntryCancel: cancel.arm,
    disarmEntryCancel: cancel.disarm,
    entryRetireArmed: retire.armed,
    armEntryRetire: retire.arm,
    disarmEntryRetire: retire.disarm,
    closeDrawer: () => {},
    splitTitle: (t: string) => ({ title: t }),
    uncommittedTail: realUncommittedTail,
    showFlash: posts.showFlash,
    postAction: posts.postAction,
  });
  return {
    ...posts,
    status,
    cancelArmed: cancel.record,
    retireArmed: retire.record,
    run: (act: string, arg: string) => scope.runAct(act, arg),
  };
}

/** Answer a served document back into the rig: clear the flashes, set the state doc, and drive
 * the act's two clicks. The slot's arm state at entry varies (an earlier fire disarmed it, a
 * re-arm check left it armed), so the pair paints exactly one flash either way — one click
 * fires and paints done(servedDoc), the other re-arms — and the caller reads the flash off
 * rig.flashes. */
function answerBack(rig: DrawerRig, doc: unknown, act: string, arg: string): void {
  rig.flashes.length = 0;
  rig.state.doc = doc;
  rig.run(act, arg);
  rig.run(act, arg);
  assert.equal(rig.flashes.length, 1, "the two-click drive paints exactly one flash off the served doc");
}

test("the drawer's cancel and retire recorded asks drive the very handlers, and the served documents paint the flashes", async () => {
  assert.match(UNCOMMITTED_TAIL, /function uncommittedTail\(d\) \{/);
  const today = formatDate(new Date());
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Planned",
      body: `### ${P1}\n\nbody\n\n### ${PLAN_A}\n\nbody alpha\n\n### ${PLAN_B}\n\nbody beta`,
    },
    { heading: "## Done" },
  ]);
  const rig = drawerRig({ plans: [P1, PLAN_A, PLAN_B] });

  // The cancel's two clicks: the first arms and posts nothing; the second posts the ask the
  // handler's front half reads — the 0-based row +1 as the position, the row's title with its
  // stamp. Firing disarms: the next click on the same position only re-arms.
  rig.run("entry-cancel", "plans:0");
  assert.equal(rig.asks.length, 0, "arming posts nothing");
  assert.equal(rig.cancelArmed()?.id, "plans:0");
  assert.equal(rig.cancelArmed()?.title, P1);
  rig.run("entry-cancel", "plans:0");
  assert.deepEqual(rig.asks, [
    { path: "/api/backlog-cancel", body: { kind: "plan", position: 1, title: P1 } },
  ]);
  const asksAfterCancel = rig.asks.length;
  rig.run("entry-cancel", "plans:0");
  assert.equal(rig.asks.length, asksAfterCancel, "firing disarms: the next click only re-arms");

  // The cancel's recorded body through the very handler the route table names: the entry
  // leaves ## Planned, ## Done keeps no record (cancel keeps none), the siblings stay, and the
  // served document carries no workingNote key — no claim holds the entry.
  const cancelDoc = await servePosted(handleBacklogCancel, root, rig.asks[0]!.body);
  assert.equal(cancelDoc.captured.status, 200);
  assert.deepEqual(cancelDoc.data, {
    ok: true,
    status: "cancelled",
    file: "PLANS.md",
    title: P1,
    committed: false,
  });
  const plansAfterCancel = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(!plansAfterCancel.includes(`### ${P1}`), "the cancel deletes the entry");
  assert.ok(plansAfterCancel.includes(`### ${PLAN_A}`), "the first sibling stays");
  assert.ok(plansAfterCancel.includes(`### ${PLAN_B}`), "the second sibling stays");
  assert.match(plansAfterCancel, /## Done\n\n_None yet\._\n$/, "## Done gains no record");

  // The served document answered back into the rig's postAction: the flash reads the captured
  // title with its stamp and the real uncommittedTail's tail off the served committed false —
  // never the boot pin's empty-string stub. The rows still carry p1, so plans:0 captures it.
  answerBack(rig, cancelDoc.data, "entry-cancel", "plans:0");
  assert.equal(
    rig.flashes.at(-1),
    `Deleted “${P1}” from PLANS.md (no record kept), but the write was rolled back — the commit failed and the file is back at its committed state; it is gone, redo it`,
  );

  // The cancel shifted the list: the rig's rows follow the poll, so plans:1 is now B's row.
  // The retire's two clicks post the same body shape at the shifted row's 1-based position.
  rig.status.plans = [PLAN_A, PLAN_B];
  const asksBeforeRetire = rig.asks.length;
  rig.run("entry-retire", "plans:1");
  assert.equal(rig.asks.length, asksBeforeRetire, "the first retire click only arms");
  rig.run("entry-retire", "plans:1");
  assert.equal(rig.asks.length, asksBeforeRetire + 1);
  assert.deepEqual(rig.asks.at(-1), {
    path: "/api/backlog-retire",
    body: { kind: "plan", position: 2, title: PLAN_B },
  });

  // The retire's recorded body through the very handler: A stays under ## Planned while ## Done
  // carries B's retired record — retirePlan's shape, the same move the CLI makes.
  const retireDoc = await servePosted(handleBacklogRetire, root, rig.asks.at(-1)!.body);
  assert.equal(retireDoc.captured.status, 200);
  assert.deepEqual(retireDoc.data, {
    ok: true,
    status: "retired",
    file: "PLANS.md",
    title: "B",
    retiredOn: today,
    committed: false,
  });
  const plansAfter = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(plansAfter.includes(`### ${PLAN_A}`), "A stays under ## Planned");
  assert.ok(!plansAfter.includes(`### ${PLAN_B}\n\nbody beta`), "B leaves ## Planned");
  assert.match(
    plansAfter,
    new RegExp(
      `## Done\\n\\n### B \\(planned 2026-12-16 by the plan role, retired ${today} by the user\\)` +
        `\\n\\n\\*\\*Retired ${today} by the user\\*\\*\\n\\nbody beta\\n`,
    ),
  );

  // The served document answered back: the flash words the not-built close off the captured
  // title with its stamp and the served committed false.
  answerBack(rig, retireDoc.data, "entry-retire", "plans:1");
  assert.equal(
    rig.flashes.at(-1),
    `Closed “${PLAN_B}” without building it — kept in PLANS.md under Done as retired,` +
      ` but the write was rolled back — the commit failed and the file is back at its committed state; it is gone, redo it`,
  );

  for (const role of ["feature", "bugfix", "director"]) {
    assert.deepEqual(queuedTexts(root, role), [], `${role} wakes no role`);
  }
});

test("a bugs:1 cancel and a bugs:0 retire serve the BUGS.md wording off the same ask shape", async () => {
  const today = formatDate(new Date());
  const root = tmpdir();
  writeBacklogFile(root, "BUGS.md", [
    { heading: "## Open", body: `### ${BUG_B1}\n\nbody\n\n### two\n\nbody` },
    { heading: "## Fixed" },
  ]);
  writeBacklogFile(root, "PLANS.md", [{ heading: "## Planned" }, { heading: "## Done" }]);
  const rig = drawerRig({ bugs: [BUG_B1, "two"] });

  // The cancel at bugs:1: the served document names BUGS.md and the heading it carries, and
  // the flash reads the same wording the plan cancel paints, off the file's own name.
  rig.run("entry-cancel", "bugs:1");
  rig.run("entry-cancel", "bugs:1");
  assert.deepEqual(rig.asks, [
    { path: "/api/backlog-cancel", body: { kind: "bug", position: 2, title: "two" } },
  ]);
  const cancelDoc = await servePosted(handleBacklogCancel, root, rig.asks[0]!.body);
  assert.equal(cancelDoc.captured.status, 200);
  assert.deepEqual(cancelDoc.data, {
    ok: true,
    status: "cancelled",
    file: "BUGS.md",
    title: "two",
    committed: false,
  });
  const bugsMd = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.ok(!bugsMd.includes("### two"), "the bug leaves ## Open");
  assert.ok(bugsMd.includes(`### ${BUG_B1}`), "the sibling stays");
  answerBack(rig, cancelDoc.data, "entry-cancel", "bugs:1");
  assert.equal(
    rig.flashes.at(-1),
    `Deleted “two” from BUGS.md (no record kept), but the write was rolled back — the commit failed and the file is back at its committed state; it is gone, redo it`,
  );

  // The retire at bugs:0 moves the bug to ## Fixed under the same retired-record shape and
  // paints the not-fixed close with the served tail.
  rig.run("entry-retire", "bugs:0");
  rig.run("entry-retire", "bugs:0");
  assert.deepEqual(rig.asks.at(-1), {
    path: "/api/backlog-retire",
    body: { kind: "bug", position: 1, title: BUG_B1 },
  });
  const retireDoc = await servePosted(handleBacklogRetire, root, rig.asks.at(-1)!.body);
  assert.equal(retireDoc.captured.status, 200);
  assert.deepEqual(retireDoc.data, {
    ok: true,
    status: "retired",
    file: "BUGS.md",
    title: "b1",
    retiredOn: today,
    committed: false,
  });
  const bugsAfter = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.ok(!bugsAfter.includes(`## Open\n\n### ${BUG_B1}`), "the bug leaves ## Open");
  assert.match(
    bugsAfter,
    new RegExp(
      `## Fixed\\n\\n### b1 \\(found by qa 2026-12-16, retired ${today} by the user\\)` +
        `\\n\\n\\*\\*Retired ${today} by the user\\*\\*\\n\\nbody\\n`,
    ),
  );
  answerBack(rig, retireDoc.data, "entry-retire", "bugs:0");
  assert.equal(
    rig.flashes.at(-1),
    `Closed “${BUG_B1}” without fixing it — kept in BUGS.md under Fixed as retired,` +
      ` but the write was rolled back — the commit failed and the file is back at its committed state; it is gone, redo it`,
  );

  for (const role of ["feature", "bugfix", "director"]) {
    assert.deepEqual(queuedTexts(root, role), [], `${role} wakes no role`);
  }
});

test("a claimed entry's cancel serves the workingNote and paints it; an unclaimed one carries no such key", async () => {
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: "### p1\n\nbody\n\n### p2\n\nbody" },
    { heading: "## Done" },
  ]);
  saveRunnerState(root, {
    ...loadRunnerState(root, "feature-2"),
    claim: { file: "PLANS.md", key: entryKey("p1"), title: "p1", at: 1, source: "assigned" },
  });
  const rig = drawerRig({ plans: ["p1", "p2"] });

  rig.run("entry-cancel", "plans:0");
  rig.run("entry-cancel", "plans:0");
  assert.deepEqual(rig.asks, [
    { path: "/api/backlog-cancel", body: { kind: "plan", position: 1, title: "p1" } },
  ]);
  const claimed = await servePosted(handleBacklogCancel, root, rig.asks[0]!.body);
  assert.equal(claimed.captured.status, 200);
  const claimedDoc = claimed.data as { status: string; workingNote?: string };
  assert.equal(claimedDoc.status, "cancelled");
  assert.match(claimedDoc.workingNote ?? "", /tumwater abort --role feature-2/);

  // The served workingNote painted verbatim after the em-dash segment, off the served document.
  answerBack(rig, claimed.data, "entry-cancel", "plans:0");
  assert.equal(
    rig.flashes.at(-1),
    `Deleted “p1” from PLANS.md (no record kept), but the write was rolled back — the commit failed` +
      ` and the file is back at its committed state; it is gone, redo it — ${claimedDoc.workingNote}`,
  );

  // The unclaimed sibling: the cancel shifted the list, so the rig's rows follow the poll and
  // p2's row sits at 0 now — its document carries no workingNote key, which the deep-equal
  // below proves: a stray key reddens the assert.
  rig.status.plans = ["p2"];
  rig.run("entry-cancel", "plans:0");
  rig.run("entry-cancel", "plans:0");
  assert.deepEqual(rig.asks.at(-1), {
    path: "/api/backlog-cancel",
    body: { kind: "plan", position: 1, title: "p2" },
  });
  const free = await servePosted(handleBacklogCancel, root, rig.asks.at(-1)!.body);
  assert.deepEqual(free.data, {
    ok: true,
    status: "cancelled",
    file: "PLANS.md",
    title: "p2",
    committed: false,
  });
  assert.ok(!("workingNote" in (free.data as object)), "the unclaimed document carries no workingNote");
});

test("a series-part cancel serves the releasedNote naming the planned part that required it", async () => {
  const today = formatDate(new Date());
  const first = `S, part 1/2: a (planned ${today} by the plan role)`;
  const sibling = `S, part 2/2: b (planned ${today} by the plan role; requires part 1/2 landed)`;
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: `### ${first}\n\nbody\n\n### ${sibling}\n\nbody` },
    { heading: "## Done" },
  ]);
  const rig = drawerRig({ plans: [first, sibling] });

  rig.run("entry-cancel", "plans:0");
  rig.run("entry-cancel", "plans:0");
  assert.deepEqual(rig.asks, [
    { path: "/api/backlog-cancel", body: { kind: "plan", position: 1, title: first } },
  ]);
  const doc = await servePosted(handleBacklogCancel, root, rig.asks[0]!.body);
  assert.equal(doc.captured.status, 200);
  const served = doc.data as { status: string; releasedNote?: string };
  assert.equal(served.status, "cancelled");
  assert.match(served.releasedNote ?? "", /plan #1 required it/);
  assert.ok((served.releasedNote ?? "").includes("S, part 2/2: b"), "the note names the sibling");

  // The served releasedNote painted verbatim after the em-dash segment, off the served document.
  answerBack(rig, doc.data, "entry-cancel", "plans:0");
  assert.equal(
    rig.flashes.at(-1),
    `Deleted “${first}” from PLANS.md (no record kept), but the write was rolled back — the commit failed` +
      ` and the file is back at its committed state; it is gone, redo it — ${served.releasedNote}`,
  );
});

test("a stale-title cancel and a stale-title retire each serve gone, leave the files untouched, and paint the gone toast", async () => {
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: `### ${P1}\n\nbody\n\n### ${PLAN_A}\n\nbody alpha\n\n### ${PLAN_B}\n\nbody beta` },
    { heading: "## Done" },
  ]);
  const rig = drawerRig({ plans: [P1, PLAN_A, PLAN_B] });
  const plansBefore = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");

  // The cancel's recorded ask with a stale title — a title that is not the entry at the
  // position: the handler answers gone with nothing written.
  rig.run("entry-cancel", "plans:0");
  rig.run("entry-cancel", "plans:0");
  const cancelAsk = rig.asks[0]!;
  const cancelGone = await servePosted(
    handleBacklogCancel,
    root,
    { ...(cancelAsk.body as Record<string, unknown>), title: "not the entry at this position" },
  );
  assert.equal(cancelGone.captured.status, 200);
  assert.deepEqual(cancelGone.data, { ok: true, status: "gone" });
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), plansBefore, "the cancel wrote nothing");

  // The retire at the second position with the first entry's title: the same gone refusal, the
  // file byte-identical (position 2 carries PLAN_A, so P1 there is stale).
  rig.run("entry-retire", "plans:1");
  rig.run("entry-retire", "plans:1");
  const retireAsk = rig.asks.at(-1)!;
  const retireGone = await servePosted(
    handleBacklogRetire,
    root,
    { ...(retireAsk.body as Record<string, unknown>), title: P1 },
  );
  assert.equal(retireGone.captured.status, 200);
  assert.deepEqual(retireGone.data, { ok: true, status: "gone" });
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), plansBefore, "the retire wrote nothing");

  // Both served documents answered back into the rig: the gone toast through both acts, with no
  // tail — the served gone document carries no committed field for uncommittedTail to read.
  for (const doc of [cancelGone.data, retireGone.data]) {
    answerBack(rig, doc, "entry-cancel", "plans:0");
    assert.equal(rig.flashes.at(-1), GONE_TOAST);
    answerBack(rig, doc, "entry-retire", "plans:1");
    assert.equal(rig.flashes.at(-1), GONE_TOAST);
  }
});

test("a title-shift re-arm: the shifted list re-arms under the new title and the third click posts it", async () => {
  const shifted = "B (planned 2026-12-16 by the plan role; shifted)";
  const root = tmpdir();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: `### ${P1}\n\nbody\n\n### ${shifted}\n\nbody` },
    { heading: "## Done" },
  ]);

  // The cancel branch: click plans:1 arms under the row's title; the rig's lastStatus row
  // changes underneath (the list shifted between clicks); the second click re-arms under the
  // freshly resolved title and posts nothing; the third click posts the new title — the armed
  // check reads the freshly resolved title, so the confirm cannot fire on whatever entry now
  // sits at the position.
  const rig = drawerRig({ plans: [P1, PLAN_B] });
  rig.run("entry-cancel", "plans:1");
  assert.equal(rig.asks.length, 0, "the first click arms");
  assert.equal(rig.cancelArmed()?.title, PLAN_B);
  rig.status.plans = [P1, shifted];
  rig.run("entry-cancel", "plans:1");
  assert.equal(rig.asks.length, 0, "the shifted second click re-arms and posts nothing");
  assert.equal(rig.cancelArmed()?.title, shifted, "the re-arm recorded the freshly resolved title");
  rig.run("entry-cancel", "plans:1");
  assert.deepEqual(rig.asks, [
    { path: "/api/backlog-cancel", body: { kind: "plan", position: 2, title: shifted } },
  ]);

  // The retire branch: the same contract on its own slot — the shift does not carry the stale
  // armed title over, and the fired post reads the new title.
  const retireRoot = tmpdir();
  writeBacklogFile(retireRoot, "PLANS.md", [
    { heading: "## Planned", body: `### ${P1}\n\nbody\n\n### ${shifted}\n\nbody` },
    { heading: "## Done" },
  ]);
  const retireRig = drawerRig({ plans: [P1, shifted] });
  retireRig.run("entry-retire", "plans:1");
  assert.equal(retireRig.retireArmed()?.title, shifted);
  retireRig.status.plans = [P1, PLAN_B];
  retireRig.run("entry-retire", "plans:1");
  assert.equal(retireRig.asks.length, 0, "the shifted second click re-arms and posts nothing");
  assert.equal(retireRig.retireArmed()?.title, PLAN_B);
  retireRig.run("entry-retire", "plans:1");
  assert.deepEqual(retireRig.asks, [
    { path: "/api/backlog-retire", body: { kind: "plan", position: 2, title: PLAN_B } },
  ]);
});
