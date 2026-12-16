import { sleep } from "./helpers/wait.js";
import test from "node:test";
import assert from "node:assert/strict";
import { handleBacklog } from "../src/gui/gui-endpoints.js";
import { GUI_CLIENT_DRAWER_JS } from "../src/ui/gui/gui-client-drawer.js";
import { GUI_CLIENT_DRAWER_CONFIG_JS } from "../src/ui/gui/gui-client-drawer-config.js";
import { GUI_CLIENT_DRAWER_ENTRY_JS } from "../src/ui/gui/gui-client-drawer-entry.js";
import { clientRegion, ESC_LINE, iconStub, noopClickClosest } from "./helpers/gui-client-scope.js";
import { captureJson } from "./fakes/fake-res.js";
import { makeRepo, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";

// The GUI payload-seam family's entry-drawer member: the documents GET
// /api/backlog?file=&index= serves (handleBacklog over a seeded backlog's own entries — the
// { title, body, refused } shape src/gui/gui-backlog-endpoints.ts's sendJson builds) run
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

/** One /api/backlog entry document, as handleBacklog's sendJson shapes it. */
interface EntryDoc {
  title: string;
  body: string;
  refused: boolean;
}

/** Serve one /api/backlog query through the real handler — the serveDiff pattern of
 * test/gui-client-drawer-payload.test.ts — and hand back the status and parsed document. */
async function serveBacklog(root: string, query: string): Promise<{ status: number; doc: EntryDoc }> {
  const { captured, data } = await captureJson((res) => handleBacklog(new URLSearchParams(query), res, root));
  return { status: captured.status ?? 0, doc: data as EntryDoc };
}

/** A seeded repo: PLANS.md with a "### Seeded plan (planned 2026-09-30 by plan role)" entry
 * carrying a multi-line goal body, a bare-heading second planned entry, and a stamped ## Done
 * entry, and BUGS.md with a plain and a refused ## Open bug (the refused one second, so bugs
 * index-1 addresses it — openBugEntries keeps file order). The seed shape of test/gui.test.ts's
 * own /api/backlog pin, so the served documents carry the backlog's real titles and bodies. */
async function seededRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "drawer entry payload");
  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Planned",
      body: "### Seeded plan (planned 2026-09-30 by plan role)\n\n**Goal.** The first seeded goal line.\n\nA second body line, kept verbatim.\n\n### Bare plan (planned 2026-09-29 by plan role)",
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

interface FakeEl {
  innerHTML: string;
  textContent: string;
  hidden: boolean;
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  listeners: Record<string, (ev?: unknown) => void>;
  addEventListener(type: string, fn: (ev?: unknown) => void): void;
}

interface EntryScope {
  toggleEntry(file: string, index: number): void;
  openEntryKey(): string | null;
  splitTitle(t: string): { title: string; meta: string };
  esc(s: unknown): string;
}

/** The drawerScope of test/gui-client-drawer-payload.test.ts: the script's esc(), the real
 * format, labels, view-model and pending-table regions, and the three drawer blobs in one
 * function scope, with `inject` bound as free variables and the named declarations handed
 * back. The view-model region's splitTitle is the real title classifier, so the head
 * assertions run the served title through the served split, not a copy of its result. */
function drawerScope(names: string[], inject: Record<string, unknown>): EntryScope {
  const keys = Object.keys(inject);
  const code = [ESC_LINE, clientRegion("format"), clientRegion("labels"), clientRegion("view-model"), clientRegion("pending-table"), GUI_CLIENT_DRAWER_JS, GUI_CLIENT_DRAWER_ENTRY_JS, GUI_CLIENT_DRAWER_CONFIG_JS,
    `return { ${names.join(", ")} };`].join("\n");
  const run = new Function(...keys, code) as (...args: unknown[]) => EntryScope;
  return run(...keys.map((k) => inject[k]));
}

/** Let the blob's fire-and-forget async loads settle. */
const flush = async () => {
  await sleep(0);
  await sleep(0);
};

/** The DOM stand-ins, paint recorder, and fetch recorder — the drawerEnv of
 * test/gui-client-drawer-payload.test.ts, with getJson answering from `responses` (the served
 * documents, keyed by the exact URL the drawer fetches) and an inert {} for the rest: the entry
 * drawer's open path fetches nothing but its own entry document. */
function drawerEnv(opts: { responses?: Record<string, unknown> } = {}) {
  const els = new Map<string, FakeEl>();
  const el = (id: string): FakeEl => {
    let node = els.get(id);
    if (!node) {
      node = {
        innerHTML: "", textContent: "", hidden: true, scrollTop: 0, clientHeight: 100, scrollHeight: 100,
        listeners: {},
        addEventListener(type, fn) { node!.listeners[type] = fn; },
      };
      els.set(id, node);
    }
    return node;
  };
  const painted: Array<[string, string]> = [];
  const lastPaint: Record<string, string> = {};
  const jsonCalls: string[] = [];
  const responses = opts.responses ?? {};
  const env: Record<string, unknown> = {
    $: el,
    lastPaint,
    paintPanel: (id: string, html: string): boolean => {
      if (lastPaint[id] === html) return false;
      lastPaint[id] = html;
      painted.push([id, html]);
      el(id).innerHTML = html;
      return true;
    },
    lastStatus: null,
    renderTeam: () => {},
    location: { hash: "" },
    history: { replaceState() {} },
    activeView: "team",
    pill: (info: { tone: string; label: string }) => `<pill ${info.tone}:${info.label}>`,
    icon: iconStub,
    abortConfirming: () => false,
    disableConfirming: () => false,
    confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
    editSlot: (_repaint: () => void) => {
      let draft: { role: string } | null = null;
      return {
        get: () => draft,
        roleIs: (role: string) => Boolean(draft?.role === role),
        start(fields: { role: string }) { draft = fields; },
        stop() { draft = null; },
        close() { draft = null; },
      };
    },
    rolePauseMenuOpen: () => false,
    ROLE_PAUSE_CHOICES: [[3600, "1h"]],
    roleWakeMenuOpen: () => false,
    ROLE_WAKE_CHOICES: [[1800, "30m"], [3600, "1h"]],
    phaseDetail: () => "phase detail",
    scheduledWakesFor: (_l: unknown, d: unknown) => (d as { scheduledWakes?: unknown[] }).scheduledWakes ?? [],
    clickClosest: noopClickClosest,
    rowAction: () => {},
    renderMarkdown: (md: string) => `<md>${md}</md>`,
    errorPanel: (title: string) => `<err>${title}</err>`,
    getJson: (url: string) => {
      jsonCalls.push(url);
      return Promise.resolve(responses[url] ?? {});
    },
    pollSignal: () => null,
  };
  const paintedFor = (id: string): string => [...painted].reverse().find(([i]) => i === id)?.[1] ?? "";
  return { env, painted, paintedFor, jsonCalls, el };
}

/** A scope over the drawer with the given names, plus its env. */
function openDrawer(names: string[], opts: Parameters<typeof drawerEnv>[0] = {}): { scope: EntryScope } & ReturnType<typeof drawerEnv> {
  const env = drawerEnv(opts);
  return { scope: drawerScope(names, env.env), ...env };
}

const SCOPE_NAMES = ["toggleEntry", "openEntryKey", "splitTitle", "esc"];

test("the entry drawer's fetch path paints the served backlog documents' own values", async () => {
  const root = await seededRoot();
  const plans = await serveBacklog(root, "file=plans&index=0");
  const done = await serveBacklog(root, "file=done&index=0");
  const bug = await serveBacklog(root, "file=bugs&index=1");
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

  const t = openDrawer(SCOPE_NAMES, {
    responses: {
      "/api/backlog?file=plans&index=0": plans.doc,
      "/api/backlog?file=done&index=0": done.doc,
      "/api/backlog?file=bugs&index=1": bug.doc,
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
