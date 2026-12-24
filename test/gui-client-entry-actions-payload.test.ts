// The dashboard's payload-to-render seam for the entry drawer's Release, Move to top and
// Move to bottom acts — the run-act region's three postEntryAction branches in
// src/ui/gui/gui-client-run-act.ts — fed into the very handleBacklogRelease,
// handleBacklogTop and handleBacklogBottom the live server routes those paths to
// (src/gui/gui-routes.ts), and the painted flash read off the served document. Each half is
// pinned elsewhere and never joined: the client's ask in test/gui-client-boot.test.ts's
// entry-release/entry-top/entry-bottom pins (a postAction stand-in records the ask or
// answers hand-built reply literals over an empty-string uncommittedTail stub), the served
// side self-referentially in test/gui-endpoints.test.ts's handleBacklogRelease/Top/Bottom
// pins (hand-built bodies, deep-equals against their own seeds) — so renaming
// "/api/backlog-release", "/api/backlog-top" or "/api/backlog-bottom" in the run-act
// branches leaves the recorded ask and the route table disagreeing with every suite green,
// and renaming `status`, `title`, `committed`, `lifted` or `heldNote` in the handlers'
// serve paths degrades the flash with every suite green. This file joins the halves: each
// arm records the client's ask, deep-equals it against the body the handler's front half
// reads, feeds it through fakeReq(JSON.stringify(body)) into the very handler the route
// table names over captureJson on a tmpdir root seeded with writeBacklogFile's sections,
// deep-equals the served document, asserts the disk and the wake file, then answers the
// served document itself back into the rig and deep-equals the painted flash. Every
// expected value is one the seed wrote or the handler served — never one recomputed through
// the code under test. The tmpdir root is not a repo, so every served document carries
// `committed: false` and the moved/released flashes carry the real uncommittedTail's tail.
// It edits no src file and no existing test file: the run-act region is already extracted
// by clientScope, the handlers are already re-exported from gui-endpoint-commands.ts, and
// the rig is the shared record-and-answer pair of test/helpers/gui-run-act-scope.ts.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  handleBacklogRelease,
  handleBacklogTop,
  handleBacklogBottom,
} from "../src/gui/gui-endpoint-commands.js";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";
import { wakeRequestPath } from "../src/paths.js";
import { tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { clientScope } from "./helpers/gui-client-scope.js";
import { runActPosts, servePosted } from "./helpers/gui-run-act-scope.js";
import type { RunActAsk, RunActFns } from "./helpers/gui-run-act-scope.js";

/** The real uncommittedTail — the boot region's own function text, extracted from
 * GUI_CLIENT_BOOT_JS's source the way gui-client-scope.ts extracts SERVER_MESSAGE_LINE, so
 * the flashes paint the tail `committed: false` actually draws and a rename of `committed`
 * in the served document or in this read reddens the flash arms instead of silently
 * dropping the tail. The boot pins' empty-string stub is never injected. */
function realUncommittedTail(): (d: { committed?: unknown }) => string {
  const src =
    (/^\s*function uncommittedTail\(d\) \{[\s\S]*?\n\s*\}/m.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";
  assert.match(src, /function uncommittedTail\(d\) \{/);
  return new Function(`${src}\nreturn uncommittedTail;`)() as (d: { committed?: unknown }) => string;
}

/** The tail the real uncommittedTail draws for the served `committed: false` — the contract
 * string the moved/released flash arms deep-equal against. */
const TAIL = ", but the write was rolled back — the commit failed and the file is back at its committed state; it is gone, redo it";
/** The region's gone/moved fallback toast, spelled as the served documents' own gone arm
 * paints it (the branch reaches for its in-region ENTRY_GONE_TOAST constant). */
const GONE_TOAST = "That entry was removed or moved — refreshed";

interface EntryActionRig {
  asks: RunActAsk[];
  flashes: string[];
  state: { doc: unknown };
  closed: () => number;
  run(act: string, arg: string): void;
}

/** The run-act rig for the trio's three branches: clientScope(["run-act"], ["runAct"],
 * stands) — the boot pins' chain — over the shared runActPosts rig: the postAction stand-in
 * records { path, body } and answers from the state doc the test sets per arm, mirroring the
 * core postAction's two branches; the lastStatus rows let entryTarget(arg) resolve the row's
 * file/index/title; closeDrawer records the branch's drawer close; splitTitle is the
 * identity stand-in both boot pins use — the served titles carry no stamp to split. */
function entryActionScope(plans: string[]): EntryActionRig {
  const posts = runActPosts();
  let closed = 0;
  const scope = clientScope<RunActFns>(["run-act"], ["runAct"], {
    lastStatus: { plans, bugs: [] },
    closeDrawer: () => {
      closed += 1;
    },
    showFlash: posts.showFlash,
    postAction: posts.postAction,
    splitTitle: (t: string) => ({ title: t }),
    uncommittedTail: realUncommittedTail(),
  });
  return {
    ...posts,
    closed: () => closed,
    run: (act: string, arg: string) => scope.runAct(act, arg),
  };
}

const readPlans = (root: string): string => fs.readFileSync(path.join(root, "PLANS.md"), "utf8");

function seedPlans(root: string, body: string): void {
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body },
    { heading: "## Done" },
  ]);
}

/** Arm 2's held series: part a plain, part b stamped with the requires clause and carrying a
 * Refused note at its body's end — the gui-endpoints held-pin's shape, dates today. */
const TITLE_A = "Drain series, part 1/2: a";
const TITLE_B = "Drain series, part 2/2: b (planned 2026-12-16; requires part 1/2 landed)";
const HELD_SEED = `### ${TITLE_A}\n\nbody\n\n### ${TITLE_B}\n\nbody\n\n**Refused 2026-12-16 by feature: no**`;

test("entry-release's recorded asks drive handleBacklogRelease across the refused, needs-review, still-held, not_refused and gone arms", async () => {
  // Arm 1 (Refused, not held): the note lifts, the kind's role wakes, and the flash carries
  // the pickup-role phrase and the real uncommittedTail's tail.
  const root = tmpdir();
  seedPlans(root, "### p1\n\n**Refused 2026-12-16 by feature: too big**\n\nbody");
  const rig = entryActionScope(["p1"]);
  rig.run("entry-release", "plans:0");
  assert.deepEqual(rig.asks, [
    { path: "/api/backlog-release", body: { kind: "plan", position: 1, title: "p1" } },
  ]);

  const served = await servePosted(handleBacklogRelease, root, rig.asks[0]!.body);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, {
    ok: true,
    status: "released",
    file: "PLANS.md",
    title: "p1",
    committed: false,
    lifted: "refused",
  });
  const plans = readPlans(root);
  assert.ok(!plans.includes("Refused"), "the Refused note is lifted");
  assert.ok(plans.includes("### p1"), "the entry itself stays");
  const wake = wakeRequestPath(root);
  assert.ok(fs.existsSync(wake), "a released, unheld entry wakes the kind's role");
  assert.match(fs.readFileSync(wake, "utf8"), /feature/);

  const answer = entryActionScope(["p1"]);
  answer.state.doc = served.data;
  answer.run("entry-release", "plans:0");
  assert.equal(
    answer.flashes.at(-1),
    "Cleared the refusal on “p1” in PLANS.md — feature will try it again" + TAIL,
  );
  assert.ok(answer.closed() >= 1, "the branch closes the drawer");

  // Arm 2 (Needs-review, not held): the feature role's too-large note lifts the same way, the
  // flash words the hold it cleared and the role that takes the entry again, and feature wakes.
  const reviewRoot = tmpdir();
  seedPlans(reviewRoot, "### p3\n\n**Needs review 2026-12-16 by feature: too large for one run**\n\nbody");
  const reviewRig = entryActionScope(["p3"]);
  reviewRig.run("entry-release", "plans:0");
  assert.deepEqual(reviewRig.asks, [
    { path: "/api/backlog-release", body: { kind: "plan", position: 1, title: "p3" } },
  ]);

  const reviewServed = await servePosted(handleBacklogRelease, reviewRoot, reviewRig.asks[0]!.body);
  assert.equal(reviewServed.captured.status, 200);
  assert.deepEqual(reviewServed.data, {
    ok: true,
    status: "released",
    file: "PLANS.md",
    title: "p3",
    committed: false,
    lifted: "needs-review",
  });
  const reviewPlans = readPlans(reviewRoot);
  assert.ok(!reviewPlans.includes("Needs review"), "the Needs-review note is lifted");
  assert.ok(reviewPlans.includes("### p3"), "the entry itself stays");
  const reviewWake = wakeRequestPath(reviewRoot);
  assert.ok(fs.existsSync(reviewWake), "a released, unheld needs-review entry wakes the kind's role");
  assert.match(fs.readFileSync(reviewWake, "utf8"), /feature/);

  const reviewAnswer = entryActionScope(["p3"]);
  reviewAnswer.state.doc = reviewServed.data;
  reviewAnswer.run("entry-release", "plans:0");
  assert.equal(
    reviewAnswer.flashes.at(-1),
    "Cleared the Needs-review hold on “p3” in PLANS.md — feature will take it again" + TAIL,
  );

  // Arm 3 (still held): the release lifts the note but the part 1/2 requirement still holds
  // the entry, so the served document carries heldNote, no role wakes, and the flash embeds
  // the served heldNote in the " — " segment instead of the pickup-role phrase.
  const heldRoot = tmpdir();
  seedPlans(heldRoot, HELD_SEED);
  const heldRig = entryActionScope([TITLE_A, TITLE_B]);
  heldRig.run("entry-release", "plans:1");
  assert.deepEqual(heldRig.asks, [
    { path: "/api/backlog-release", body: { kind: "plan", position: 2, title: TITLE_B } },
  ]);

  const heldServed = await servePosted(handleBacklogRelease, heldRoot, heldRig.asks[0]!.body);
  assert.equal(heldServed.captured.status, 200);
  const heldDoc = heldServed.data as {
    ok: boolean;
    status: string;
    file: string;
    title: string;
    committed: boolean;
    heldNote?: string;
  };
  assert.equal(heldDoc.status, "released");
  assert.match(String(heldDoc.heldNote), /^still held \[blocked: requires Drain series 1\/2\]/);
  const { heldNote, ...heldRest } = heldDoc;
  assert.deepEqual(heldRest, {
    ok: true,
    status: "released",
    file: "PLANS.md",
    title: TITLE_B,
    lifted: "refused",
    committed: false,
  });
  assert.ok(!fs.existsSync(wakeRequestPath(heldRoot)), "a still-held entry wakes no role");
  const heldPlans = readPlans(heldRoot);
  assert.ok(heldPlans.includes(`### ${TITLE_A}`), "part a stays");
  assert.ok(heldPlans.includes(`### ${TITLE_B}`), "part b stays, only its note lifts");
  assert.ok(!heldPlans.includes("Refused"), "the held entry's Refused note lifts too");

  const heldAnswer = entryActionScope([TITLE_A, TITLE_B]);
  heldAnswer.state.doc = heldServed.data;
  heldAnswer.run("entry-release", "plans:1");
  assert.equal(
    heldAnswer.flashes.at(-1),
    "Cleared the refusal on “" + TITLE_B + "” in PLANS.md — " + String(heldNote) + TAIL,
  );
  assert.ok(
    !String(heldAnswer.flashes.at(-1)).includes("feature will try it again"),
    "the held arm drops the pickup-role phrase",
  );

  // Arm 4 (not_refused): a plain entry answers the status with no write and no wake, and the
  // flash says the entry carries no Refused or Needs-review note.
  const plainRoot = tmpdir();
  seedPlans(plainRoot, "### p2\n\nbody");
  const plainBefore = readPlans(plainRoot);
  const plainRig = entryActionScope(["p2"]);
  plainRig.run("entry-release", "plans:0");
  assert.deepEqual(plainRig.asks, [
    { path: "/api/backlog-release", body: { kind: "plan", position: 1, title: "p2" } },
  ]);

  const plainServed = await servePosted(handleBacklogRelease, plainRoot, plainRig.asks[0]!.body);
  assert.equal(plainServed.captured.status, 200);
  assert.deepEqual(plainServed.data, { ok: true, status: "not_refused", title: "p2" });
  assert.equal(readPlans(plainRoot), plainBefore, "nothing is written");
  assert.ok(!fs.existsSync(wakeRequestPath(plainRoot)), "no wake file");

  const plainAnswer = entryActionScope(["p2"]);
  plainAnswer.state.doc = plainServed.data;
  plainAnswer.run("entry-release", "plans:0");
  assert.equal(plainAnswer.flashes.at(-1), "That entry carries no Refused or Needs-review note — refreshed");

  // Arm 5 (gone): the list moved between the poll and the click, so the posted title meets a
  // different heading there — okGone, the file untouched, the region's gone toast painted.
  const goneRoot = tmpdir();
  seedPlans(goneRoot, "### p1\n\n**Refused 2026-12-16 by feature: too big**\n\nbody");
  const goneBefore = readPlans(goneRoot);
  const goneRig = entryActionScope(["other"]);
  goneRig.run("entry-release", "plans:0");
  assert.deepEqual(goneRig.asks, [
    { path: "/api/backlog-release", body: { kind: "plan", position: 1, title: "other" } },
  ]);

  const goneServed = await servePosted(handleBacklogRelease, goneRoot, goneRig.asks[0]!.body);
  assert.equal(goneServed.captured.status, 200);
  assert.deepEqual(goneServed.data, { ok: true, status: "gone" });
  assert.equal(readPlans(goneRoot), goneBefore, "the gone arm writes nothing");
  assert.ok(!fs.existsSync(wakeRequestPath(goneRoot)), "no wake file");

  const goneAnswer = entryActionScope(["other"]);
  goneAnswer.state.doc = goneServed.data;
  goneAnswer.run("entry-release", "plans:0");
  assert.equal(goneAnswer.flashes.at(-1), GONE_TOAST);
});

test("entry-top's recorded asks drive handleBacklogTop across the moved_to_top and already_first arms", async () => {
  // Arm 5 (moved_to_top): the second row's ask moves its entry to the head, wakes nobody,
  // and the flash carries the pickup-role phrase and the real tail.
  const root = tmpdir();
  seedPlans(root, "### p1\n\nbody\n\n### p2\n\nbody");
  const rig = entryActionScope(["p1", "p2"]);
  rig.run("entry-top", "plans:1");
  assert.deepEqual(rig.asks, [
    { path: "/api/backlog-top", body: { kind: "plan", position: 2, title: "p2" } },
  ]);

  const served = await servePosted(handleBacklogTop, root, rig.asks[0]!.body);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, {
    ok: true,
    status: "moved_to_top",
    file: "PLANS.md",
    title: "p2",
    committed: false,
  });
  assert.ok(!fs.existsSync(wakeRequestPath(root)), "reordering wakes no role");
  const plans = readPlans(root);
  assert.ok(
    plans.indexOf("### p2") < plans.indexOf("### p1"),
    "p2's heading now precedes p1's under ## Planned",
  );

  const answer = entryActionScope(["p1", "p2"]);
  answer.state.doc = served.data;
  answer.run("entry-top", "plans:1");
  assert.equal(
    answer.flashes.at(-1),
    "Moved “p2” to the top of PLANS.md — feature takes it next" + TAIL,
  );

  // Arm 6 (already_first): the first row's ask answers the status with no write, and the
  // flash says the entry is already first.
  const firstRoot = tmpdir();
  seedPlans(firstRoot, "### p1\n\nbody\n\n### p2\n\nbody");
  const firstBefore = readPlans(firstRoot);
  const firstRig = entryActionScope(["p1", "p2"]);
  firstRig.run("entry-top", "plans:0");
  assert.deepEqual(firstRig.asks, [
    { path: "/api/backlog-top", body: { kind: "plan", position: 1, title: "p1" } },
  ]);

  const firstServed = await servePosted(handleBacklogTop, firstRoot, firstRig.asks[0]!.body);
  assert.equal(firstServed.captured.status, 200);
  assert.deepEqual(firstServed.data, { ok: true, status: "already_first", title: "p1" });
  assert.equal(readPlans(firstRoot), firstBefore, "nothing is written");
  assert.ok(!fs.existsSync(wakeRequestPath(firstRoot)), "no wake file");

  const firstAnswer = entryActionScope(["p1", "p2"]);
  firstAnswer.state.doc = firstServed.data;
  firstAnswer.run("entry-top", "plans:0");
  assert.equal(firstAnswer.flashes.at(-1), "That entry is already first — refreshed");
});

test("entry-bottom's recorded asks drive handleBacklogBottom across the moved_to_bottom and already_last arms", async () => {
  // Arm 7 (moved_to_bottom): the first row's ask defers its entry to the section's end, wakes
  // nobody, and the served document carries no heldNote key — the deep-equal pins that the
  // deferral rides none; the flash carries the tail with no " — " segment.
  const root = tmpdir();
  seedPlans(root, "### p1\n\nbody\n\n### p2\n\nbody");
  const rig = entryActionScope(["p1", "p2"]);
  rig.run("entry-bottom", "plans:0");
  assert.deepEqual(rig.asks, [
    { path: "/api/backlog-bottom", body: { kind: "plan", position: 1, title: "p1" } },
  ]);

  const served = await servePosted(handleBacklogBottom, root, rig.asks[0]!.body);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, {
    ok: true,
    status: "moved_to_bottom",
    file: "PLANS.md",
    title: "p1",
    committed: false,
  });
  assert.ok(!fs.existsSync(wakeRequestPath(root)), "deferring wakes no role");
  const plans = readPlans(root);
  assert.ok(
    plans.indexOf("### p2") < plans.indexOf("### p1"),
    "p1's heading now sits last under ## Planned",
  );

  const answer = entryActionScope(["p1", "p2"]);
  answer.state.doc = served.data;
  answer.run("entry-bottom", "plans:0");
  assert.equal(answer.flashes.at(-1), "Moved “p1” to the bottom of PLANS.md" + TAIL);

  // Arm 8 (already_last): the last row's ask answers the status with no write, and the flash
  // says the entry is already last.
  const lastRoot = tmpdir();
  seedPlans(lastRoot, "### p1\n\nbody\n\n### p2\n\nbody");
  const lastBefore = readPlans(lastRoot);
  const lastRig = entryActionScope(["p1", "p2"]);
  lastRig.run("entry-bottom", "plans:1");
  assert.deepEqual(lastRig.asks, [
    { path: "/api/backlog-bottom", body: { kind: "plan", position: 2, title: "p2" } },
  ]);

  const lastServed = await servePosted(handleBacklogBottom, lastRoot, lastRig.asks[0]!.body);
  assert.equal(lastServed.captured.status, 200);
  assert.deepEqual(lastServed.data, { ok: true, status: "already_last", title: "p2" });
  assert.equal(readPlans(lastRoot), lastBefore, "nothing is written");
  assert.ok(!fs.existsSync(wakeRequestPath(lastRoot)), "no wake file");

  const lastAnswer = entryActionScope(["p1", "p2"]);
  lastAnswer.state.doc = lastServed.data;
  lastAnswer.run("entry-bottom", "plans:1");
  assert.equal(lastAnswer.flashes.at(-1), "That entry is already last — refreshed");
});
