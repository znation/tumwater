// The dashboard's payload-to-render seam for the Backlog card's New form — the Plans/Bugs
// tabs' Save control, the dashboard's filing door for plans and bugs: the ask the form posts
// to /api/backlog-file, the very handleBacklogFile the live server routes that path to, and
// the document it serves answered back into the Filed flash. The client half is pinned in
// test/gui-client-team.test.ts (the painted form plus a source regex over the blob, never a
// recorded ask) and the served half self-referentially in test/gui-endpoints.test.ts, so a
// field renamed on either side — `kind`/`title`/`body` in the ask build, the path string,
// `title`/`committed` in the served document or uncommittedTail's read — left every suite
// green over a degraded filing path. This file joins the halves over the full
// GUI_CLIENT_BACKLOG_JS blob in the new-Function rig of
// test/gui-client-prompt-text-payload.test.ts, with the real uncommittedTail extracted from
// GUI_CLIENT_BOOT_JS's source the way gui-client-scope.ts extracts SERVER_MESSAGE_LINE, and
// feeds each recorded body into the handler: every assertion reads a value the seed wrote,
// the recorded ask's own fields, or a served document's own projection of them — never one
// recomputed through the code under test.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleBacklogFile } from "../src/gui/gui-endpoint-commands.js";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";
import { clientRegion, ESC_LINE, iconStub, noopStore } from "./helpers/gui-client-scope.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { queuedTexts } from "./helpers/queued-prompts.js";

/** The real uncommittedTail — the boot region's own function text, extracted from
 * GUI_CLIENT_BOOT_JS's source the way gui-client-scope.ts extracts SERVER_MESSAGE_LINE, so the
 * tail wording stays the boot region's own and a rename of `committed` in the served document
 * or in this read reddens the flash arms below instead of silently dropping the tail. */
const UNCOMMITTED_TAIL =
  (/^\s*function uncommittedTail\(d\) \{[\s\S]*?\n\s*\}/m.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";

/** The status literal the gui-client-team New form test renders — the blob's backlogStatus the
 * beginBacklogNew repaint reads, and the questions row the tab badges count. */
const STATUS = {
  questions: ["Q (asked 2026-10-01)"],
  plans: [],
  bugs: [],
  inboxPrompts: [],
  inboxFiles: [],
  inboxQueuedAt: [],
  roleInboxPrompts: {},
};

/** The two filings' typed values. The titles' edge spaces are what the client's trim folds;
 * the bug title's inner run survives the trim and reaches the served document folded —
 * fileBacklogEntry collapseWhitespace's it, not the client. The plan body's CRLF, trailing
 * whitespace and edge blanks are what the core's normalizeEntryBody strips on disk while the
 * recorded ask keeps the textarea's raw value. */
const PLAN_TITLE_RAW = "  add z ";
const PLAN_BODY_RAW = "Goal.\r\n\r\n- a  \n";
const BUG_TITLE_RAW = "  crash   on start ";
const BUG_BODY_RAW = "Steps.\n1. go";

/** One recorded ask: the path the blob posted and the body it posted. */
interface FilingAsk {
  path: string;
  body: unknown;
}

/** The served 200 document's contract: the filed file, the folded title, and whether the
 * write committed on main (a tmpdir root is not a repo, so it answers false). */
interface FiledDoc {
  ok: true;
  file: string;
  title: string;
  committed: boolean;
}

interface Rig {
  renderBacklog(d: unknown): void;
  beginBacklogNew(kind: string): void;
  els: Record<string, { value?: string }>;
  panels: Record<string, string>;
  posts: FilingAsk[];
  flashes: string[];
  served: Record<string, unknown>;
  clickSave(kind: string): Promise<void>;
}

/** The full-blob rig of test/gui-client-prompt-text-payload.test.ts's scope — ESC_LINE, the
 * click-delegate, err-message, format, labels and view-model regions and the whole
 * GUI_CLIENT_BACKLOG_JS in one function scope, with the $ that captures the panel's registered
 * "backlog" click listener — plus the two stand-ins the save arm reaches: a postAction that
 * records { path, body } and answers from the `served` map while calling the client's okMsg
 * callback into the showFlash recorder (the real postAction's shape — apiFetch throws on a
 * non-2xx, so the stand-in carries no error arm; it answers {} until the test seeds the map,
 * so the ask-side fires record without a document to answer), and the real uncommittedTail
 * above, run in the blob's scope. recall("backlog") is the tab the page restores on load —
 * the form paints only on the tab its kind belongs to, so the plan rig remembers "plans" and
 * the bug rig "bugs". The $ stubs carry .value for #backlognew and #backlognewbody. */
function newFormRig(tab: "plans" | "bugs"): Rig {
  const posts: FilingAsk[] = [];
  const flashes: string[] = [];
  const panels: Record<string, string> = {};
  const served: Record<string, unknown> = {};
  const els: Record<string, {
    value?: string;
    checked?: boolean;
    hidden?: boolean;
    addEventListener?: (type: string, fn: (ev: unknown) => void) => void;
  }> = {};
  const captured: { fn?: (ev: unknown) => Promise<void> } = {};
  class ElementStub {}
  const $ = (id: string) =>
    (els[id] ||= {
      addEventListener: (_type: string, fn: (ev: unknown) => void) => {
        if (id === "backlog") captured.fn = fn as (ev: unknown) => Promise<void>;
      },
    });
  const showFlash = (message: string) => {
    flashes.push(message);
  };
  const postAction = async (p: string, body: unknown, okMsg: ((d: unknown) => string) | string) => {
    posts.push({ path: p, body });
    const d = served[p] ?? {};
    showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg);
  };
  const code = [
    ESC_LINE,
    clientRegion("click-delegate"),
    clientRegion("err-message"),
    clientRegion("format"),
    clientRegion("labels"),
    clientRegion("view-model"),
    UNCOMMITTED_TAIL,
    GUI_CLIENT_BACKLOG_JS,
    "return { renderBacklog, beginBacklogNew };",
  ].join("\n");
  const run = new Function(
    "$", "Element", "recall", "getJson", "showFlash", "refresh",
    "paintPanel", "icon", "openEntryKey", "store", "lastStatus", "postAction",
    code,
  ) as (...args: unknown[]) => {
    renderBacklog: (d: unknown) => void;
    beginBacklogNew: (kind: string) => void;
  };
  const scope = run(
    $,
    ElementStub,
    (key: string) => (key === "backlog" ? tab : null),
    async () => ({}),
    showFlash,
    () => {},
    (id: string, html: string) => {
      panels[id] = html;
    },
    iconStub,
    () => null,
    noopStore,
    undefined,
    postAction,
  );
  assert.ok(captured.fn, "the backlog panel registered its click listener");
  return {
    renderBacklog: scope.renderBacklog,
    beginBacklogNew: scope.beginBacklogNew,
    els,
    panels,
    posts,
    flashes,
    served,
    clickSave: async (kind: string) => {
      // The synthetic target: closest answers the Save button's selector with the dataset kind
      // the form painted, and null for the seriestoggle/backlognew/backlognewcancel selectors
      // the listener checks first.
      const target = new ElementStub();
      Object.assign(target, {
        closest: (sel: string) =>
          sel === "button[data-action='backlognewsave']" ? { dataset: { kind } } : null,
      });
      await captured.fn?.({ target });
    },
  };
}

/** A fresh root with both backlog files seeded — the gui-endpoints serveBacklogFile seed. */
function seededRoot(): string {
  const root = tmpdir();
  writeBacklogFile(root, "BUGS.md", [{ heading: "## Open" }, { heading: "## Fixed" }]);
  writeBacklogFile(root, "PLANS.md", [{ heading: "## Planned" }, { heading: "## Done" }]);
  return root;
}

/** The recorded body through fakeReq into the very handler the live server routes POST
 * /api/backlog-file to — the serveBacklogFile idiom of test/gui-endpoints.test.ts. */
async function serveFiling(root: string, body: unknown) {
  return captureJson((res) => handleBacklogFile(fakeReq(JSON.stringify(body)), res, root));
}

/** Drive the form and fire its Save: renderBacklog the status literal, beginBacklogNew the
 * kind — the repaint painting the form the assertions read — set the input/textarea stand-ins'
 * values, and fire the registered listener at the Save button's selector. */
async function drive(rig: Rig, kind: "plan" | "bug", title: string, body: string) {
  rig.renderBacklog(STATUS);
  rig.beginBacklogNew(kind);
  const painted = rig.panels["backlog"] ?? "";
  assert.match(painted, /<input id='backlognew'/);
  assert.match(painted, /<textarea id='backlognewbody'/);
  assert.match(painted, new RegExp(`data-action='backlognewsave' data-kind='${kind}'`));
  rig.els["backlognew"] = { value: title };
  rig.els["backlognewbody"] = { value: body };
  await rig.clickSave(kind);
}

/** Fire the Save control again after the first fire closed the form: the stand-ins' values
 * persist (the same objects the first fire read), so only the repaint and the click repeat. */
async function refire(rig: Rig, kind: "plan" | "bug") {
  rig.beginBacklogNew(kind);
  await rig.clickSave(kind);
}

test("the New form's plan ask is the recorded body the handler files, and the served document paints the rolled-back flash", async () => {
  assert.match(UNCOMMITTED_TAIL, /function uncommittedTail\(d\) \{/);
  const root = seededRoot();
  const rig = newFormRig("plans");
  await drive(rig, "plan", PLAN_TITLE_RAW, PLAN_BODY_RAW);
  // The recorded ask: the path the route table serves, the kind the painted Save button
  // carries, the title the client's trim, and the textarea's raw value.
  assert.deepEqual(rig.posts, [{
    path: "/api/backlog-file",
    body: { kind: "plan", title: "add z", body: PLAN_BODY_RAW },
  }]);
  // The very recorded body through the handler: the served 200 document, the filing on disk
  // under its normalized body (a temp dir is not a repo, so the write cannot roll back and
  // stays), and no wake — a rolled-back filing wakes no role.
  const [ask] = rig.posts;
  assert.ok(ask, "the Save fired recorded exactly one ask");
  const served = await serveFiling(root, ask.body);
  assert.equal(served.captured.status, 200);
  const doc = served.data as FiledDoc;
  assert.deepEqual(doc, { ok: true, file: "PLANS.md", title: "add z", committed: false });
  const today = new Date().getFullYear().toString();
  const plans = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.match(plans, new RegExp(`### add z \\(reported by the user ${today}`));
  assert.match(plans, /### add z \(reported by the user[^\n]*\n\nGoal\.\n\n- a\n/);
  assert.deepEqual(queuedTexts(root, "feature"), [], "a rolled-back filing wakes no role");
  // The served document answered back into the rig's postAction: the flash reads the served
  // title and carries the boot region's uncommitted tail off the served committed false.
  rig.served["/api/backlog-file"] = doc;
  await refire(rig, "plan");
  assert.equal(
    rig.flashes.at(-1),
    "Filed: add z, but the write was rolled back — the commit failed and the file is back at its committed state; it is gone, redo it",
  );
  // The same document spread with committed true: the flash drops the tail.
  rig.served["/api/backlog-file"] = { ...doc, committed: true };
  await refire(rig, "plan");
  assert.equal(rig.flashes.at(-1), "Filed: add z");
  // A landed filing whose wake write failed: the flash keeps the Filed line and appends the
  // served wakeError plus the kind's role in the `tumwater wake` step.
  rig.served["/api/backlog-file"] = { ...doc, committed: true, wakeError: "EISDIR: illegal operation on a directory" };
  await refire(rig, "plan");
  assert.equal(
    rig.flashes.at(-1),
    "Filed: add z, but the wake request failed (EISDIR: illegal operation on a directory) — run 'tumwater wake feature' if it must run sooner",
  );
  // The empty-title guard: an empty or whitespace-only input records no ask and flashes
  // nothing — the listener returns before the postAction.
  const postsBefore = rig.posts.length;
  const flashesBefore = rig.flashes.length;
  for (const value of ["", "   "]) {
    rig.beginBacklogNew("plan");
    rig.els["backlognew"] = { value };
    await rig.clickSave("plan");
  }
  assert.equal(rig.posts.length, postsBefore);
  assert.equal(rig.flashes.length, flashesBefore);
});

test("the New form's bug ask files the bug under BUGS.md ## Open, wakes no role on the rollback, and the served document paints the rolled-back flash", async () => {
  const root = seededRoot();
  const rig = newFormRig("bugs");
  await drive(rig, "bug", BUG_TITLE_RAW, BUG_BODY_RAW);
  // The recorded ask: the kind the painted Save button carries, the title the client's trim
  // (its inner run survives the trim — the fold to "crash on start" is the handler's), and
  // the textarea's raw value.
  assert.deepEqual(rig.posts, [{
    path: "/api/backlog-file",
    body: { kind: "bug", title: "crash   on start", body: BUG_BODY_RAW },
  }]);
  const [ask] = rig.posts;
  assert.ok(ask, "the Save fired recorded exactly one ask");
  const served = await serveFiling(root, ask.body);
  assert.equal(served.captured.status, 200);
  const doc = served.data as FiledDoc;
  assert.deepEqual(doc, { ok: true, file: "BUGS.md", title: "crash on start", committed: false });
  const today = new Date().getFullYear().toString();
  const bugs = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.match(bugs, new RegExp(`### crash on start \\(reported by the user ${today}`));
  assert.match(bugs, /### crash on start \(reported by the user[^\n]*\n\nSteps\.\n1\. go\n/);
  assert.deepEqual(queuedTexts(root, "bugfix"), [], "a rolled-back filing wakes no role");
  // The served document answered back: the flash reads the served (folded) title and the
  // rolled-back tail off the served committed false.
  rig.served["/api/backlog-file"] = doc;
  await refire(rig, "bug");
  assert.equal(
    rig.flashes.at(-1),
    "Filed: crash on start, but the write was rolled back — the commit failed and the file is back at its committed state; it is gone, redo it",
  );
});
