// The dashboard's payload-to-render seam for the Backlog card's Inbox row controls — the
// $("backlog") click delegation's six prompt arms the landed file-payload, prompt-text-payload
// and team tests leave unfired: promptbottom, prompttop, promptcancel, promptview,
// prompteditsave and prompteditcancel. Each fire runs the registered listener for real over the
// full GUI_CLIENT_BACKLOG_JS blob in the file-payload rig's new-Function scope, through a
// synthetic target whose closest answers the fired arm's selector and records every selector
// consulted — so dropping a listener, swapping a path, dropping a dataset read, a flash branch,
// the "the director" fallback, prompteditsave's trim or empty-text guard, either endQueuedEdit
// call, or any arm's `return` reddens this file instead of shipping green over deadened Inbox
// controls. The promptedit arm stays out: the landed prompt-text-payload entry pins its getJson
// ask and gone path, and the team test pins its catch. Served documents seed the client-side
// outcome contract only — the server half keeps its own pins in the gui-endpoints and
// gui-server-api tests.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";
import { clientRegion, ESC_LINE, iconStub, noopStore } from "./helpers/gui-client-scope.js";

/** The six fired arms' selectors, spelled exactly as the listener's clickClosest calls them. */
const SEL_BOTTOM = "button.rowaction[data-action='promptbottom']";
const SEL_TOP = "button.rowaction[data-action='prompttop']";
const SEL_CANCEL = "button.rowaction[data-action='promptcancel']";
const SEL_VIEW = "button.rowaction[data-action='promptview']";
const SEL_SAVE = "button.rowaction[data-action='prompteditsave']";
const SEL_EDIT_CANCEL = "button.rowaction[data-action='prompteditcancel']";

/** The status literal the gui-client-team queued tests render: the director's a.md row and the
 * qa q.md row ("run the qa suite") — the Inbox tab's rows and the open editor's row. */
const STATUS = {
  questions: [],
  plans: [],
  bugs: [],
  inboxPrompts: ["docs pass"],
  inboxFiles: ["a.md"],
  inboxQueuedAt: [null],
  roleInboxPrompts: { qa: [{ file: "q.md", preview: "run the qa suite", queuedAtMs: null }] },
};

/** One recorded ask: the path the blob posted and the body it posted. */
interface ArmAsk {
  path: string;
  body: unknown;
}

interface Rig {
  renderBacklog(d: unknown): void;
  beginQueuedEdit(role: string, file: string, text: string): void;
  els: Record<string, {
    value?: string;
    checked?: boolean;
    hidden?: boolean;
    addEventListener?: (type: string, fn: (ev: unknown) => void) => void;
  }>;
  panels: Record<string, string>;
  posts: ArmAsk[];
  flashes: string[];
  served: Record<string, unknown>;
  openPromptCalls: { role: string; file: string }[];
  setQueueditValue(value: string): void;
  fire(selector: string, dataset: { role?: string; file?: string }): Promise<string[]>;
}

/** The file-payload rig's stack over the whole blob — ESC_LINE plus the click-delegate,
 * err-message, format, labels and view-model regions in one new Function scope — with the four
 * adjustments this entry's arms need: recall("backlog") answers "queued" (the tab the painted
 * rows and the editor live on); the scope exports beginQueuedEdit beside renderBacklog (the
 * editor setup the Save/Cancel arms close); openPrompt joins the parameter list as a recorder
 * (the blob's free variable from gui-client-drawer.ts); and postAction keeps the file-payload
 * rig's { path, body } recorder, served-document map and okMsg-into-showFlash shape. The
 * queuedit value stand-in seeds the Save arm's textarea read. */
function promptArmsRig(): Rig {
  const posts: ArmAsk[] = [];
  const flashes: string[] = [];
  const panels: Record<string, string> = {};
  const served: Record<string, unknown> = {};
  const openPromptCalls: { role: string; file: string }[] = [];
  // The queuedit value stand-in — the Save arm's $("queuedit").value read — held as a direct
  // reference the setter writes, beside its els["queuedit"] seed for the $ stub.
  const queuedit = { value: "" };
  const els: Record<string, {
    value?: string;
    checked?: boolean;
    hidden?: boolean;
    addEventListener?: (type: string, fn: (ev: unknown) => void) => void;
  }> = { queuedit };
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
  const openPrompt = (role: string, file: string) => {
    openPromptCalls.push({ role, file });
  };
  const code = [
    ESC_LINE,
    clientRegion("click-delegate"),
    clientRegion("err-message"),
    clientRegion("format"),
    clientRegion("labels"),
    clientRegion("view-model"),
    GUI_CLIENT_BACKLOG_JS,
    "return { renderBacklog, beginQueuedEdit };",
  ].join("\n");
  const run = new Function(
    "$", "Element", "recall", "getJson", "showFlash", "refresh",
    "paintPanel", "icon", "openEntryKey", "store", "lastStatus", "postAction", "openPrompt",
    code,
  ) as (...args: unknown[]) => {
    renderBacklog: (d: unknown) => void;
    beginQueuedEdit: (role: string, file: string, text: string) => void;
  };
  const scope = run(
    $,
    ElementStub,
    (key: string) => (key === "backlog" ? "queued" : null),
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
    openPrompt,
  );
  assert.ok(captured.fn, "the backlog panel registered its click listener");
  // One fire per selector: the synthetic target's closest answers the fired arm's selector with
  // the row's dataset and null for every other selector, recording each selector consulted —
  // the file-payload rig's clickSave idiom generalized to one selector per fire.
  const fire = async (selector: string, dataset: { role?: string; file?: string }) => {
    const consulted: string[] = [];
    const target = new ElementStub();
    Object.assign(target, {
      closest: (sel: string) => {
        consulted.push(sel);
        return sel === selector ? { dataset } : null;
      },
    });
    await captured.fn?.({ target });
    return consulted;
  };
  return {
    renderBacklog: scope.renderBacklog,
    beginQueuedEdit: scope.beginQueuedEdit,
    els,
    panels,
    posts,
    flashes,
    served,
    openPromptCalls,
    setQueueditValue: (value: string) => {
      queuedit.value = value;
    },
    fire,
  };
}

/** Assert the fire recorded exactly one ask and hand back its recorded { path, body }. */
function onlyAsk(rig: Rig, before: number): ArmAsk {
  assert.equal(rig.posts.length, before + 1, "the fire recorded exactly one ask");
  const ask = rig.posts.at(-1);
  assert.ok(ask, "the recorded ask exists");
  return ask;
}

test("the move controls post the row's address and flash the served outcome's line", async () => {
  const rig = promptArmsRig();
  rig.renderBacklog(STATUS);
  const dataset = { role: "qa", file: "q.md" };
  // Move to back: the ask is the path and the button's dataset; each served outcome flashes its
  // own line — the bottomed preview, "Already last", and the gone taken-it line whose role word
  // is the labels region's own roleLabel ("qa" its own label).
  rig.served["/api/prompt-bottom"] = { status: "bottomed", preview: "run the qa suite" };
  let before = rig.posts.length;
  await rig.fire(SEL_BOTTOM, dataset);
  assert.deepEqual(onlyAsk(rig, before), {
    path: "/api/prompt-bottom",
    body: { role: "qa", file: "q.md" },
  });
  assert.equal(rig.flashes.at(-1), "Moved to the back: run the qa suite");

  rig.served["/api/prompt-bottom"] = { status: "already_last" };
  before = rig.posts.length;
  await rig.fire(SEL_BOTTOM, dataset);
  onlyAsk(rig, before);
  assert.equal(rig.flashes.at(-1), "Already last");

  rig.served["/api/prompt-bottom"] = { status: "gone" };
  before = rig.posts.length;
  await rig.fire(SEL_BOTTOM, dataset);
  onlyAsk(rig, before);
  assert.equal(rig.flashes.at(-1), "No longer in the inbox — qa already took it");

  // An empty dataset role falls to the "the director" literal, not roleLabel("").
  before = rig.posts.length;
  await rig.fire(SEL_BOTTOM, { role: "", file: "q.md" });
  assert.deepEqual(onlyAsk(rig, before), {
    path: "/api/prompt-bottom",
    body: { role: "", file: "q.md" },
  });
  assert.equal(rig.flashes.at(-1), "No longer in the inbox — the director already took it");

  // Move to top mirrors each: the front flash, "Already first", and the same taken-it line.
  rig.served["/api/prompt-top"] = { status: "topped", preview: "run the qa suite" };
  before = rig.posts.length;
  await rig.fire(SEL_TOP, dataset);
  assert.deepEqual(onlyAsk(rig, before), {
    path: "/api/prompt-top",
    body: { role: "qa", file: "q.md" },
  });
  assert.equal(rig.flashes.at(-1), "Moved to the front: run the qa suite");

  rig.served["/api/prompt-top"] = { status: "already_first" };
  before = rig.posts.length;
  await rig.fire(SEL_TOP, dataset);
  onlyAsk(rig, before);
  assert.equal(rig.flashes.at(-1), "Already first");

  rig.served["/api/prompt-top"] = { status: "gone" };
  before = rig.posts.length;
  await rig.fire(SEL_TOP, dataset);
  onlyAsk(rig, before);
  assert.equal(rig.flashes.at(-1), "No longer in the inbox — qa already took it");
});

test("cancel posts the row's address and flashes the served outcome", async () => {
  const rig = promptArmsRig();
  rig.renderBacklog(STATUS);
  const dataset = { role: "qa", file: "q.md" };
  rig.served["/api/prompt-cancel"] = { status: "cancelled", preview: "run the qa suite" };
  let before = rig.posts.length;
  await rig.fire(SEL_CANCEL, dataset);
  assert.deepEqual(onlyAsk(rig, before), {
    path: "/api/prompt-cancel",
    body: { role: "qa", file: "q.md" },
  });
  assert.equal(rig.flashes.at(-1), "Cancelled: run the qa suite");
  rig.served["/api/prompt-cancel"] = { status: "gone" };
  before = rig.posts.length;
  await rig.fire(SEL_CANCEL, dataset);
  onlyAsk(rig, before);
  assert.equal(rig.flashes.at(-1), "No longer in the inbox — qa already took it");
});

test("view hands the drawer the row's address and asks nothing", async () => {
  const rig = promptArmsRig();
  rig.renderBacklog(STATUS);
  await rig.fire(SEL_VIEW, { role: "director", file: "a.md" });
  assert.deepEqual(rig.openPromptCalls, [{ role: "director", file: "a.md" }]);
  assert.equal(rig.posts.length, 0, "the view arm posts nothing");
  assert.equal(rig.flashes.length, 0, "the view arm flashes nothing");
});

test("save posts the trimmed textarea, guards the empty, and closes the editor", async () => {
  const rig = promptArmsRig();
  rig.renderBacklog(STATUS);
  // The editor open: beginQueuedEdit's repaint paints the row as the #queuedit textarea, and
  // the trim folds the stand-in's edge spaces into the posted text.
  rig.beginQueuedEdit("qa", "q.md", "new body");
  assert.match(rig.panels["backlog"] ?? "", /<textarea id='queuedit'/);
  rig.setQueueditValue("  edited body  ");
  rig.served["/api/prompt-edit"] = { status: "edited", newText: "edited body" };
  let before = rig.posts.length;
  await rig.fire(SEL_SAVE, { role: "qa", file: "q.md" });
  assert.deepEqual(onlyAsk(rig, before), {
    path: "/api/prompt-edit",
    body: { role: "qa", file: "q.md", text: "edited body" },
  });
  assert.equal(rig.flashes.at(-1), "Edited: edited body");
  // endQueuedEdit ran: the repaint is the plain queued row with its Cancel and Edit back.
  let html = rig.panels["backlog"] ?? "";
  assert.doesNotMatch(html, /id='queuedit'/, "the save closed the editor");
  assert.match(html, /data-action='promptcancel' data-file='q\.md' data-role='qa'/);
  assert.match(html, /data-action='promptedit' data-file='q\.md' data-role='qa'/);

  // A served document that is not "edited" flashes the taken-it line and still closes.
  rig.served["/api/prompt-edit"] = { status: "gone" };
  rig.beginQueuedEdit("qa", "q.md", "new body");
  await rig.fire(SEL_SAVE, { role: "qa", file: "q.md" });
  assert.equal(rig.flashes.at(-1), "No longer in the inbox — qa already took it");
  assert.doesNotMatch(rig.panels["backlog"] ?? "", /id='queuedit'/, "the save closed the editor");

  // The empty-text guard: a whitespace-only textarea flashes the error, posts nothing, and the
  // panel keeps the #queuedit textarea — the guard returns before the post and the close.
  rig.beginQueuedEdit("qa", "q.md", "new body");
  rig.setQueueditValue("   ");
  before = rig.posts.length;
  const flashesBefore = rig.flashes.length;
  await rig.fire(SEL_SAVE, { role: "qa", file: "q.md" });
  assert.equal(rig.flashes.at(-1), "error: prompt text is empty");
  assert.equal(rig.posts.length, before, "the guard posts nothing");
  assert.equal(rig.flashes.length, flashesBefore + 1, "the guard flashes exactly once");
  assert.match(rig.panels["backlog"] ?? "", /<textarea id='queuedit'/, "the guard keeps the editor");
});

test("edit's Cancel closes the editor without asking", async () => {
  const rig = promptArmsRig();
  rig.renderBacklog(STATUS);
  rig.beginQueuedEdit("qa", "q.md", "new body");
  assert.match(rig.panels["backlog"] ?? "", /<textarea id='queuedit'/);
  await rig.fire(SEL_EDIT_CANCEL, { role: "qa", file: "q.md" });
  assert.equal(rig.posts.length, 0, "the edit cancel posts nothing");
  assert.equal(rig.flashes.length, 0, "the edit cancel flashes nothing");
  assert.doesNotMatch(rig.panels["backlog"] ?? "", /id='queuedit'/, "the edit cancel closed the editor");
});

test("each arm stops the delegation at its own selector", async () => {
  const rig = promptArmsRig();
  rig.renderBacklog(STATUS);
  rig.beginQueuedEdit("qa", "q.md", "new body");
  rig.setQueueditValue("edited body");
  rig.served["/api/prompt-edit"] = { status: "edited", newText: "edited body" };
  const arms = [SEL_BOTTOM, SEL_TOP, SEL_CANCEL, SEL_VIEW, SEL_SAVE, SEL_EDIT_CANCEL];
  for (const selector of arms) {
    const consulted = await rig.fire(selector, { role: "qa", file: "q.md" });
    assert.equal(consulted.at(-1), selector, `the ${selector} fire stopped at its own selector`);
    assert.ok(
      !consulted.includes(".backloglink"),
      `the ${selector} fire never reached .backloglink`,
    );
  }
});
