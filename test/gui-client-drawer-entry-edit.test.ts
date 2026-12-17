import test from "node:test";
import assert from "node:assert/strict";
import { handleBacklog } from "../src/gui/gui-endpoints.js";
import { drawerEnv, drawerScope, flush, type DrawerEnv, type DrawerEnvOpts } from "./helpers/gui-drawer-scope.js";
import { captureJson } from "./fakes/fake-res.js";
import { makeRepo, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";

// The GUI payload-seam family's edit-draft member: startEntryEdit arms the drawer's one open
// edit draft and refreshEntry's entryEditing branch paints the form once — the key match,
// the `painted` one-shot guard, and the Save/Discard buttons with the entryedittitle and
// entryeditbody boxes. This file drives the blob's real open path — toggleEntry →
// startEntryEdit → refreshEntry over the drawerScope rig chain — with the served plans
// document handleBacklog shapes from a seeded backlog, so every form read comes off the
// served document's own fields, never a literal copied from the seed. The boot pin injects a
// recording startEntryEdit stand-in and the Save-act rig injects entryEditing directly, so
// nothing else runs the blob's startEntryEdit through a real refreshEntry fire; a dropped
// painted guard, a dropped key match, or a dropped openEntry reset reddens nothing today.

/** One /api/backlog entry document, as handleBacklog's sendJson shapes it. */
interface EntryDoc {
  title: string;
  body: string;
  refused: boolean;
}

/** The one URL refreshEntry builds for the seeded plans entry — the exact path string the
 * responses map and the recording getJson override answer. */
const ENTRY_URL = "/api/backlog?file=plans&index=0";

/** Serve one /api/backlog query through the real handler — the serveBacklog pattern of
 * test/gui-client-drawer-entry-payload.test.ts — and hand back the status and document. */
async function serveBacklog(root: string, query: string): Promise<{ status: number; doc: EntryDoc }> {
  const { captured, data } = await captureJson((res) => handleBacklog(new URLSearchParams(query), res, root));
  return { status: captured.status ?? 0, doc: data as EntryDoc };
}

/** A seeded repo: PLANS.md with a "### Seeded plan (planned 2026-09-30 by plan role)" entry
 * carrying a multi-line goal body — the seed shape of the payload member, so the served
 * document carries the backlog's real title and body. */
async function seededRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "drawer entry edit");
  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Planned",
      body: "### Seeded plan (planned 2026-09-30 by plan role)\n\n**Goal.** The first seeded goal line.\n\nA second body line, kept verbatim.",
    },
    { heading: "## Done", body: "### Shipped plan (done 2026-09-01 by feature role)\n\n**Goal.** The shipped goal line." },
  ]);
  return root;
}

interface EntryScope {
  toggleEntry(file: string, index: number): void;
  openEntry(file: string, index: number): void;
  startEntryEdit(key: string, title: string): void;
  refreshEntry(): Promise<void>;
  openEntryKey(): string | null;
  splitTitle(t: string): { title: string; meta: string };
  esc(s: unknown): string;
}

/** A scope over the drawer with the given names, plus its env. */
function openDrawer(names: string[], opts: DrawerEnvOpts = {}): { scope: EntryScope } & DrawerEnv {
  const env = drawerEnv(opts);
  return { scope: drawerScope<EntryScope>(names, env.env), ...env };
}

const SCOPE_NAMES = ["toggleEntry", "openEntry", "startEntryEdit", "refreshEntry", "openEntryKey", "splitTitle", "esc"];

/** Count the entrybody pairs in the paint record — the growth check the guards turn on. */
const entrybodyPairs = (env: DrawerEnv): number => env.painted.filter(([id]) => id === "entrybody").length;

test("the open edit draft paints the form once, from the served document's own values", async () => {
  const root = await seededRoot();
  const plans = await serveBacklog(root, "file=plans&index=0");
  assert.equal(plans.status, 200);

  const t = openDrawer(SCOPE_NAMES, { responses: { [ENTRY_URL]: plans.doc } });

  // The open first paints the normal view: the entry-edit button at the entry's own key and
  // no form boxes — the draft is not open yet.
  t.scope.toggleEntry("plans", 0);
  assert.equal(t.scope.openEntryKey(), "plans:0");
  await flush();
  const normal = t.paintedFor("entrybody");
  assert.ok(normal.includes("data-act='entry-edit' data-arg='plans:0'"), `the normal view lacks the edit button: ${normal}`);
  assert.ok(!normal.includes("entryedittitle") && !normal.includes("entryeditbody") && !normal.includes("entry-edit-save"),
    `the normal view carries form boxes: ${normal}`);

  // startEntryEdit arms the draft and fires the fetch; the served document arrives and the
  // branch paints the form once — Save at the entry's own key, Discard beside it, the title
  // box from the split served title with the stamp meta stripped, and the body box from the
  // served body — every value read off the served document, never the seed literal.
  t.scope.startEntryEdit("plans:0", plans.doc.title);
  await flush();
  const form = t.paintedFor("entrybody");
  assert.ok(form.includes("data-act='entry-edit-save' data-arg='plans:0'"), `the Save button at plans:0 is missing: ${form}`);
  assert.ok(form.includes("data-act='entry-edit-discard'"), `the Discard button is missing: ${form}`);
  const split = t.scope.splitTitle(plans.doc.title);
  assert.notEqual(split.meta, "", "the served title carries no stamp meta to split");
  assert.ok(form.includes("<input id='entryedittitle' type='text' value='" + t.scope.esc(split.title) + "'>"),
    `the title box does not carry the split served title: ${form}`);
  assert.ok(!form.includes(t.scope.esc(split.meta)), `the form carries the title's stamp meta: ${form}`);
  assert.ok(form.includes("<textarea id='entryeditbody' rows='14'>" + t.scope.esc(plans.doc.body) + "</textarea>"),
    `the body box does not carry the served body: ${form}`);
});

test("a changed document underneath never overwrites the open draft", async () => {
  const root = await seededRoot();
  const plans = await serveBacklog(root, "file=plans&index=0");
  // The second document: the served one with an added body line. The override matters — the
  // rig's paintPanel dedupes identical html, so an unchanged document cannot observe the guard.
  const second: EntryDoc = { ...plans.doc, body: plans.doc.body + "\n\nA second document adds this body line." };
  const asks: string[] = [];
  let served: EntryDoc = plans.doc;
  const t = openDrawer(SCOPE_NAMES, {
    overrides: {
      getJson: (path: string) => {
        asks.push(path);
        return Promise.resolve(path === ENTRY_URL ? served
          : path.includes("/api/transcript") ? { lines: [] }
            : path.includes("/api/history") ? { rows: [] } : {});
      },
    },
  });

  // Open the form over the first document, exactly as the previous arm does.
  t.scope.toggleEntry("plans", 0);
  await flush();
  t.scope.startEntryEdit("plans:0", plans.doc.title);
  await flush();
  const firstForm = t.paintedFor("entrybody");
  const pairsBefore = entrybodyPairs(t);

  // The document changes underneath, then a poll's refreshEntry fires over it: the ask goes
  // out (the override's own record — the rig's jsonCalls belongs to the replaced stand-in)
  // and resolves, but the painted guard returns before any repaint.
  served = second;
  const asksBefore = asks.length;
  await t.scope.refreshEntry();
  assert.equal(asks.length, asksBefore + 1, "the refetch did not ask the entry URL once");
  assert.equal(asks[asks.length - 1], ENTRY_URL, `the refetch asked a different URL: ${asks[asks.length - 1]}`);
  assert.equal(t.paintedFor("entrybody"), firstForm, "the refetch repainted the entrybody over the open draft");
  assert.equal(entrybodyPairs(t), pairsBefore, "the refetch added an entrybody paint pair");
  assert.ok(firstForm.includes(t.scope.esc(plans.doc.body)), "the first form does not carry the first document's body");
  assert.ok(!firstForm.includes("A second document adds this body line."),
    "the first form carries the second document's body line");
});

test("a draft keyed to another entry never paints over this drawer", async () => {
  const root = await seededRoot();
  const plans = await serveBacklog(root, "file=plans&index=0");
  const t = openDrawer(SCOPE_NAMES, { responses: { [ENTRY_URL]: plans.doc } });

  // The plans drawer is open on its normal view; a draft armed for bugs:1 — a foreign key —
  // fires refreshEntry over the plans drawer. The key match sends the foreign draft's form
  // to the bugs drawer's paint, not this one's, so the entrybody stays the normal view.
  t.scope.toggleEntry("plans", 0);
  await flush();
  t.scope.startEntryEdit("bugs:1", "a foreign title");
  await flush();
  const body = t.paintedFor("entrybody");
  assert.ok(body.includes("data-act='mention' data-arg='plans:0'"), `the foreign draft replaced the mention button: ${body}`);
  assert.ok(body.includes("data-act='entry-edit' data-arg='plans:0'"), `the foreign draft replaced the edit button: ${body}`);
  assert.ok(!body.includes("entryedittitle") && !body.includes("entryeditbody") && !body.includes("entry-edit-save"),
    `a foreign draft painted its form over the plans drawer: ${body}`);
});

test("reopening an entry clears its draft", async () => {
  const root = await seededRoot();
  const plans = await serveBacklog(root, "file=plans&index=0");
  const t = openDrawer(SCOPE_NAMES, { responses: { [ENTRY_URL]: plans.doc } });

  // The form is open on plans:0, then the same entry reopens: openEntry's entryEditing reset
  // lets the fresh fire paint the normal view again — showDrawer clears lastPaint, so the
  // fresh paint must push a new entrybody pair; without the reset the stale draft's painted
  // flag returns early and no pair lands after the reopen.
  t.scope.toggleEntry("plans", 0);
  await flush();
  t.scope.startEntryEdit("plans:0", plans.doc.title);
  await flush();
  assert.ok(t.paintedFor("entrybody").includes("entry-edit-save"), "the form is not open before the reopen");
  const pairsBefore = entrybodyPairs(t);

  t.scope.openEntry("plans", 0);
  await flush();
  assert.equal(entrybodyPairs(t), pairsBefore + 1, "the reopen's fresh fire painted no new entrybody pair");
  const body = t.paintedFor("entrybody");
  assert.ok(body.includes("data-act='mention' data-arg='plans:0'"), `the reopened view lacks the mention button: ${body}`);
  assert.ok(body.includes("data-act='entry-edit' data-arg='plans:0'"), `the reopened view lacks the edit button: ${body}`);
  assert.ok(!body.includes("entryedittitle") && !body.includes("entryeditbody") && !body.includes("entry-edit-save"),
    `the reopened drawer still carries the form: ${body}`);
  assert.ok(!body.includes("Loading"), `the reopened drawer is stuck on the Loading div: ${body}`);
  assert.ok(!t.el("entrybody").innerHTML.includes("Loading"), "the entrybody element still holds the Loading div");
});
