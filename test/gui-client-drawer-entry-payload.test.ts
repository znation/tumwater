import test from "node:test";
import assert from "node:assert/strict";
import { handleBacklog } from "../src/gui/gui-endpoints.js";
import { drawerEnv, drawerScope, flush, type DrawerEnv, type DrawerEnvOpts } from "./helpers/gui-drawer-scope.js";
import { captureJson } from "./fakes/fake-res.js";
import { makeRepo, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";

// The GUI payload-seam family's entry-drawer member: the documents GET
// /api/backlog?file=&index= serves (handleBacklog over a seeded backlog's own entries — the
// { title, body, refused, liftableHold } shape src/gui/gui-backlog-endpoints.ts's sendJson
// builds) run
// through the entry drawer's real fetch-and-paint path — toggleEntry → openEntry →
// refreshEntry over the drawerScope rig chain, the getJson stand-in dispatching the exact
// "/api/backlog?file=…&index=…" URL refreshEntry builds — and the painted drawerhead and
// entrybody are asserted against the served document's own fields. test/gui.test.ts pins the
// served document only self-referentially against the seed's entries, and
// test/gui-client-drawer.test.ts feeds the drawer hand-written literals, so renaming `body`,
// `refused` or `title` on either side — or the "/api/backlog?file=" path string refreshEntry
// builds — would leave both green while the live drawer silently degrades (an empty body
// sentence over every entry, a missing release button, an empty title, or a drawer that never
// paints). This file joins the two halves: every assertion reads a value the served document
// carries, never a literal copied from the seed.

/** One /api/backlog entry document, as handleBacklog's sendJson shapes it. `liftableHold`
 * names the note kind a release would lift, or null when a release would lift nothing. */
interface EntryDoc {
  title: string;
  body: string;
  refused: boolean;
  liftableHold: "refused" | "needs-review" | null;
}

/** Serve one /api/backlog query through the real handler — the serveDiff pattern of
 * test/gui-client-drawer-payload.test.ts — and hand back the status and parsed document. */
async function serveBacklog(root: string, query: string): Promise<{ status: number; doc: EntryDoc }> {
  const { captured, data } = await captureJson((res) => handleBacklog(new URLSearchParams(query), res, root));
  return { status: captured.status ?? 0, doc: data as EntryDoc };
}

/** A seeded repo: PLANS.md with a "### Seeded plan (planned 2026-09-30 by plan role)" entry
 * carrying a multi-line goal body, a bare-heading second planned entry, a third parked by a
 * Needs-review note, and a stamped ## Done entry, and BUGS.md with a plain and a refused ## Open
 * bug (the refused one second, so bugs index-1 addresses it — openBugEntries keeps file order).
 * The seed shape of test/gui.test.ts's own /api/backlog pin, so the served documents carry the
 * backlog's real titles and bodies. */
async function seededRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "drawer entry payload");
  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Planned",
      body: "### Seeded plan (planned 2026-09-30 by plan role)\n\n**Goal.** The first seeded goal line.\n\nA second body line, kept verbatim.\n\n### Bare plan (planned 2026-09-29 by plan role)\n\n### Parked plan (planned 2026-09-28 by plan role)\n\n**Needs review 2026-10-16 by feature: too large for one run**",
    },
    { heading: "## Done", body: "### Shipped plan (done 2026-09-01 by feature role)\n\n**Goal.** The shipped goal line." },
  ]);
  writeBacklogFile(root, "BUGS.md", [
    {
      heading: "## Open",
      body: "### Plain bug (reported 2026-12-10 by qa)\n\n**Symptom.** It breaks.\n\n### Refused bug (reported 2026-12-11 by qa)\n\n**Refused 2026-12-16 by feature: x**",
    },
  ]);
  return root;
}

interface EntryScope {
  toggleEntry(file: string, index: number): void;
  openEntryKey(): string | null;
  splitTitle(t: string): { title: string; meta: string };
  esc(s: unknown): string;
}

/** A scope over the drawer with the given names, plus its env. */
function openDrawer<S = EntryScope>(names: string[], opts: DrawerEnvOpts = {}): { scope: S } & DrawerEnv {
  const env = drawerEnv(opts);
  return { scope: drawerScope<S>(names, env.env), ...env };
}

const SCOPE_NAMES = ["toggleEntry", "openEntryKey", "splitTitle", "esc"];

test("the entry drawer's fetch path paints the served backlog documents' own values", async () => {
  const root = await seededRoot();
  const plans = await serveBacklog(root, "file=plans&index=0");
  const done = await serveBacklog(root, "file=done&index=0");
  const bug = await serveBacklog(root, "file=bugs&index=1");
  const parked = await serveBacklog(root, "file=plans&index=2");
  // The served documents answer 200 and carry the seed's own entries: the refused bug's
  // refused flag tells it from the plain documents, and each document's title and body feed
  // the paint assertions below, read off the served document itself, never a literal copied
  // from the seed.
  assert.equal(plans.status, 200);
  assert.equal(done.status, 200);
  assert.equal(bug.status, 200);
  assert.equal(plans.doc.refused, false);
  assert.equal(bug.doc.refused, true);
  assert.equal(done.doc.refused, false);
  // The parked plan's served document answers the hold a release would lift: the needs-review
  // kind, with the refused flag still false.
  assert.equal(parked.status, 200);
  assert.equal(parked.doc.refused, false);
  assert.equal(parked.doc.liftableHold, "needs-review");

  const t = openDrawer(SCOPE_NAMES, {
    responses: {
      "/api/backlog?file=plans&index=0": plans.doc,
      "/api/backlog?file=done&index=0": done.doc,
      "/api/backlog?file=bugs&index=1": bug.doc,
      "/api/backlog?file=plans&index=2": parked.doc,
    },
  });

  // The plans document: toggleEntry opens the drawer and refreshEntry's real fetch asks for
  // the exact URL, and the painted head splits the served title into its kind kicker and the
  // served stamp meta, with the served title as the h2.
  t.scope.toggleEntry("plans", 0);
  assert.equal(t.scope.openEntryKey(), "plans:0");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/backlog?file=plans&index=0"), "the drawer fetched the served entry URL");
  const head = t.paintedFor("drawerhead");
  const split = t.scope.splitTitle(plans.doc.title);
  assert.ok(head.includes(">Planned feature · " + t.scope.esc(split.meta) + "<"),
    `the kicker does not carry the kind and the served stamp meta: ${head}`);
  assert.ok(head.includes("<h2 id='drawertitle'>" + t.scope.esc(split.title) + "</h2>"),
    `the h2 does not carry the served title: ${head}`);
  // The served body paints verbatim inside the md wrapper, with the mention, edit, retire and
  // cancel buttons at the entry's own key, and no release button on a non-refused document.
  const body = t.paintedFor("entrybody");
  assert.ok(body.includes("<div class='md'><md>" + plans.doc.body + "</md></div>"),
    `the served body does not paint inside the md wrapper (painted: ${body})`);
  for (const act of ["mention", "entry-edit", "entry-retire", "entry-cancel"]) {
    assert.ok(body.includes("data-act='" + act + "' data-arg='plans:0'"), `the ${act} button at plans:0 is missing`);
  }
  assert.doesNotMatch(body, /entry-release/, "a non-refused document paints a release button");

  // The refused bug: the served refused:true paints its release button at the bug's key.
  t.scope.toggleEntry("bugs", 1);
  assert.equal(t.scope.openEntryKey(), "bugs:1");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/backlog?file=bugs&index=1"), "the drawer fetched the refused bug's URL");
  const bugBody = t.paintedFor("entrybody");
  assert.ok(bugBody.includes("data-act='entry-release' data-arg='bugs:1'"), "the refused document's release button is missing");
  assert.ok(bugBody.includes("Clear refusal and retry"));

  // The parked plan: the served liftableHold "needs-review" paints the twin release button at
  // the plan's key — the label and tip the drawer spells for a Needs-review note, naming the
  // note that parks the entry and the role that takes it again once the note is removed.
  t.scope.toggleEntry("plans", 2);
  assert.equal(t.scope.openEntryKey(), "plans:2");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/backlog?file=plans&index=2"), "the drawer fetched the parked plan's URL");
  const parkedBody = t.paintedFor("entrybody");
  assert.ok(parkedBody.includes("data-act='entry-release' data-arg='plans:2'"), "the needs-review document's release button is missing");
  assert.ok(parkedBody.includes("Clear the hold and retry"));
  assert.ok(parkedBody.includes("title='A Needs-review note parks this plan (see the note below), so no role will pick it up. This removes the note so feature takes it again.'"),
    `the needs-review tip does not name the note and the role that takes it again: ${parkedBody}`);

  // The done document: the "Done plan" kicker with its served stamp meta, the served title,
  // the served body in the md wrapper, and no action buttons at all.
  t.scope.toggleEntry("done", 0);
  assert.equal(t.scope.openEntryKey(), "done:0");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/backlog?file=done&index=0"), "the drawer fetched the done document's URL");
  const doneHead = t.paintedFor("drawerhead");
  const doneSplit = t.scope.splitTitle(done.doc.title);
  assert.ok(doneHead.includes(">Done plan · " + t.scope.esc(doneSplit.meta) + "<"),
    `the done kicker does not carry the kind and the served stamp meta: ${doneHead}`);
  assert.ok(doneHead.includes("<h2 id='drawertitle'>" + t.scope.esc(doneSplit.title) + "</h2>"),
    `the done h2 does not carry the served title: ${doneHead}`);
  const doneBody = t.paintedFor("entrybody");
  assert.ok(doneBody.includes("<div class='md'><md>" + done.doc.body + "</md></div>"),
    `the done document's served body does not paint (painted: ${doneBody})`);
  assert.doesNotMatch(doneBody, /data-act=|drawer-actions/, "a done entry paints action buttons");
});

/** The errorPanel stand-in's sentinel: a string no drawer paint produces, so the entrybody
 * pin reddens the moment a success-path repaint lands over the error panel. */
const PANEL_SENTINEL = "entry-error-panel-stand-in";

/** The error arms' scope: the open path's entry point and the fetch-and-paint itself, for
 * the direct refetch fires. */
interface EntryErrorScope {
  toggleEntry(file: string, index: number): void;
  refreshEntry(): Promise<void>;
}

const ERROR_SCOPE_NAMES = ["toggleEntry", "refreshEntry"];

test("the entry drawer's first-load ask that rejects paints the error panel and nothing else", async () => {
  // openEntry's first paint is the "Loading…" div written straight into the drawer body, and
  // showDrawer clears lastPaint.entrybody, so the catch's guard sees undefined here and the
  // panel write is entrybody's first paint. The direct await is the resolves pin: a catch that
  // lost its `return;` falls into splitTitle on the undefined document and rejects.
  const boom = new Error("boom");
  const asks: string[] = [];
  const panelCalls: unknown[][] = [];
  const t = openDrawer<EntryErrorScope>(ERROR_SCOPE_NAMES, {
    overrides: {
      errorPanel: (...args: unknown[]) => { panelCalls.push(args); return PANEL_SENTINEL; },
      getJson: async (path: string) => { asks.push(path); throw boom; },
    },
  });

  t.scope.toggleEntry("plans", 0);
  await flush();
  assert.deepEqual(asks, ["/api/backlog?file=plans&index=0"], "the ask record holds exactly the URL refreshEntry builds");
  assert.deepEqual(panelCalls, [["Could not load this entry", boom]], "the panel record carries the exact title and the identical Error");
  assert.equal(t.paintedFor("entrybody"), PANEL_SENTINEL, "the error panel is entrybody's paint");
  assert.equal(t.paintedFor("drawerhead"), "", "the splitTitle/h2 path never ran");

  // The second fire takes the guard's false side: lastPaint.entrybody now holds the panel, so
  // the re-ask records but paints nothing more.
  await t.scope.refreshEntry();
  assert.deepEqual(panelCalls, [["Could not load this entry", boom]], "the second fire adds no panel call");
});

test("the entry drawer's rejected refetch over a served entry keeps the served entry on screen", async () => {
  // The served document answers the first ask, so entrybody is painted from the document's own
  // values and lastPaint.entrybody is defined; the flipped-mode refetch takes the guard's false
  // side. The flip's await is the resolves pin: a catch that lost its `return;` reads d.title on
  // the undefined document there and rejects.
  const root = await seededRoot();
  const plans = await serveBacklog(root, "file=plans&index=0");
  const boom = new Error("boom");
  let fail = false;
  const asks: string[] = [];
  const panelCalls: unknown[][] = [];
  const t = openDrawer<EntryErrorScope>(ERROR_SCOPE_NAMES, {
    overrides: {
      errorPanel: (...args: unknown[]) => { panelCalls.push(args); return PANEL_SENTINEL; },
      getJson: async (path: string) => {
        asks.push(path);
        if (fail) throw boom;
        return plans.doc;
      },
    },
  });

  t.scope.toggleEntry("plans", 0);
  await flush();
  const body = t.paintedFor("entrybody");
  assert.ok(body.includes("<div class='md'><md>" + plans.doc.body + "</md></div>"),
    `the served entry is painted before the refetch (painted: ${body})`);
  const paintsBefore = t.painted.length;

  fail = true;
  await t.scope.refreshEntry();
  assert.deepEqual(asks, ["/api/backlog?file=plans&index=0", "/api/backlog?file=plans&index=0"],
    "the refetch re-asked the same URL");
  assert.equal(t.painted.length, paintsBefore, "the rejected refetch adds no paint");
  assert.equal(t.paintedFor("entrybody"), body, "the served entry stays on screen");
  assert.deepEqual(panelCalls, [], "the errorPanel recorder stays empty over a served entry");
});
