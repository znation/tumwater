// The Backlog card's local row controls — the `$("backlog")` click delegation's seriestoggle,
// backlognew, backlognewcancel and `.backloglink` arms in src/ui/gui/gui-client-backlog.ts's
// unregioned band after `// backlog:end` — fired for the first time. The landed file-payload
// test fires the same listener at the backlognewsave selector only (its rig's closest answers
// null for the other three), the team tests pin the series and form paints by markup regex and
// drive the toggles through direct scope calls, and a test/ grep for backloglink finds one
// markup-regex line and no fire — so dropping a dataset handoff, either New-form arm's early
// return, or the `.backloglink` arm's `Number(` ships green while the card's rows deaden:
// series never expand, the New form never opens or closes from a click, and entry rows open
// the drawer with a string index. The rig is the file-payload test's new-Function scope over
// the whole GUI_CLIENT_BACKLOG_JS blob — the esc line, the click-delegate/err-message/format/
// labels/view-model regions, the boot region's own uncommittedTail, and the blob — with a
// recording paintPanel, the real clickClosest running against a fake ev whose target.closest
// answers one selector while recording every selector consulted, and a toggleEntry stand-in
// (gui-client-drawer-entry.ts's, outside the blob, injected as a parameter) recording its
// (file, index) arguments. Each fire asserts the repaint or handoff the arm implements and
// the consult sequence — exactly the arm order's prefix up to the matched selector — so a
// dropped early return (the fall-through runs to `.backloglink`), a reordered arm, a dropped
// dataset handoff, or a dropped `Number(` reddens the fire that carries it.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";
import { clientRegion, ESC_LINE, iconStub, noopStore } from "./helpers/gui-client-scope.js";

/** The real uncommittedTail — the boot region's own function text, extracted from
 * GUI_CLIENT_BOOT_JS's source the way gui-client-scope.ts extracts SERVER_MESSAGE_LINE; the
 * save arm's flash reaches it, and the file-payload rig runs it the same way. */
const UNCOMMITTED_TAIL =
  (/^\s*function uncommittedTail\(d\) \{[\s\S]*?\n\s*\}/m.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";

/** The empty Plans/Bugs-tab status: the card's own "New plan"/"File a bug" button and the
 * painted form are the only rows, so the form arms paint against a plain tab. */
const STATUS = {
  questions: [],
  plans: [],
  bugs: [],
  inboxPrompts: [],
  inboxFiles: [],
  inboxQueuedAt: [],
  roleInboxPrompts: {},
};

/** The blocked series' slot — the team test's "S" shape: two pickable rows first, then the two
 * blocked parts, planSeries marking the parts' series at their own payload indexes. */
const SLOT = { name: "S", label: "S, 2 blocked parts" };
const SERIES_STATUS = {
  ...STATUS,
  plans: ["Ready plan", "First ready", "S part one", "S part two"],
  planHolds: ["", "", " [blocked: requires S]", " [blocked: requires S]"],
  planBlocked: [false, false, true, true],
  planSeries: [null, null, SLOT, SLOT],
};

/** One fire's closest answer: the element stub the matched arm reads, keyed by selector. */
interface RowStub { dataset: Record<string, string>; }

interface RowsRig {
  renderBacklog(d: unknown): void;
  panels: Record<string, string>;
  posts: [string, unknown][];
  flashes: string[];
  toggles: [string, number | string][];
  fire(answers: Record<string, RowStub>): Promise<string[]>;
}

/** The row-surface rig: the whole backlog blob in one function scope — the file-payload rig's
 * stack — with the $ that registers the panel's listeners by type (the "backlog" element's
 * "click" is the listener under test), a paintPanel recorder, a postAction that records
 * [path, body] without invoking the answer-back callback, and the toggleEntry stand-in. The
 * fire asserts the listener registered exactly once, then invokes it at a fake target whose
 * closest answers one selector and records every selector consulted — the real clickClosest
 * from the click-delegate region runs the instanceof-Element guard against it. */
function rowsRig(tab: "plans" | "bugs" = "plans"): RowsRig {
  const panels: Record<string, string> = {};
  const els: Record<string, {
    value?: string;
    checked?: boolean;
    hidden?: boolean;
    innerHTML?: string;
    addEventListener?: (type: string, fn: (ev: unknown) => Promise<void>) => void;
  }> = {};
  const listeners: Record<string, ((ev: unknown) => Promise<void>)[]> = {};
  const posts: [string, unknown][] = [];
  const flashes: string[] = [];
  const toggles: [string, number | string][] = [];
  class ElementStub {}
  const $ = (id: string) =>
    (els[id] ||= {
      addEventListener: (type: string, fn: (ev: unknown) => Promise<void>) => {
        if (id === "backlog") (listeners[type] ||= []).push(fn);
      },
    });
  const code = [
    ESC_LINE,
    clientRegion("click-delegate"),
    clientRegion("err-message"),
    clientRegion("format"),
    clientRegion("labels"),
    clientRegion("view-model"),
    UNCOMMITTED_TAIL,
    GUI_CLIENT_BACKLOG_JS,
    "return { renderBacklog };",
  ].join("\n");
  const run = new Function(
    "$", "Element", "recall", "getJson", "showFlash", "refresh",
    "paintPanel", "icon", "openEntryKey", "store", "lastStatus", "postAction", "toggleEntry",
    code,
  ) as (...args: unknown[]) => { renderBacklog: (d: unknown) => void };
  const scope = run(
    $,
    ElementStub,
    (key: string) => (key === "backlog" ? tab : null),
    async () => ({}),
    (message: string) => { flashes.push(message); },
    () => {},
    (id: string, html: string) => { panels[id] = html; },
    iconStub,
    () => null,
    noopStore,
    undefined,
    async (path: string, body: unknown) => { posts.push([path, body]); },
    (file: string, index: number | string) => { toggles.push([file, index]); },
  );
  return {
    renderBacklog: scope.renderBacklog,
    panels,
    posts,
    flashes,
    toggles,
    fire: async (answers: Record<string, RowStub>) => {
      const fns = listeners["click"] || [];
      assert.equal(fns.length, 1, "the backlog panel registered its click listener exactly once");
      const consulted: string[] = [];
      const target = new ElementStub();
      Object.assign(target, {
        closest: (sel: string) => {
          consulted.push(sel);
          const hit = answers[sel];
          return hit === undefined ? null : hit;
        },
      });
      await fns[0]?.({ target });
      return consulted;
    },
  };
}

test("the seriestoggle arm repaints the series's parts expanded, then collapsed, on the dataset's name", async () => {
  const rig = rowsRig();
  rig.renderBacklog(SERIES_STATUS);
  const collapsed = rig.panels["backlog"] ?? "";
  assert.match(collapsed, /data-action='seriestoggle' data-series='S'/, "the series row paints");
  assert.match(collapsed, /Blocked \(2\)/, "the blocked parts count under the divider");
  assert.ok(!collapsed.includes("data-index='2'"), "the series parts start collapsed");
  const first = await rig.fire({ "button[data-action='seriestoggle']": { dataset: { series: "S" } } });
  assert.deepEqual(first, ["button[data-action='seriestoggle']"],
    "the matched arm returns before any later selector is consulted");
  const expanded = rig.panels["backlog"] ?? "";
  const at = (s: string) => expanded.indexOf(s);
  assert.ok(at("data-index='2'") > at("seriestoggle"), "the series parts expand under the series row");
  assert.ok(at("data-index='2'") < at("data-index='3'"), "the parts keep the payload's order");
  assert.match(expanded, /class='li-open backloglink' data-file='plans' data-index='2'/,
    "each part keeps its drawer address at its payload index");
  assert.match(expanded, /class='li-open backloglink' data-file='plans' data-index='3'/);
  const second = await rig.fire({ "button[data-action='seriestoggle']": { dataset: { series: "S" } } });
  assert.deepEqual(second, ["button[data-action='seriestoggle']"]);
  const recollapsed = rig.panels["backlog"] ?? "";
  assert.ok(!recollapsed.includes("data-index='2'") && !recollapsed.includes("data-index='3'"),
    "the second fire collapses the parts again");
  assert.match(recollapsed, /data-action='seriestoggle' data-series='S'/, "the series row stays");
  assert.deepEqual(rig.posts, [], "no arm's ask fires behind the toggle");
  assert.deepEqual(rig.toggles, [], "the entry handoff does not fire behind the toggle");
  assert.deepEqual(rig.flashes, []);
});

test("the backlognew arm paints the kind's New form — placeholder, body box, Save and Cancel — and stops", async () => {
  const planRig = rowsRig("plans");
  planRig.renderBacklog(STATUS);
  assert.match(planRig.panels["backlog"] ?? "", /data-action='backlognew' data-kind='plan'>New plan</,
    "the closed card carries the kind's button");
  const consulted = await planRig.fire({ "button[data-action='backlognew']": { dataset: { kind: "plan" } } });
  assert.deepEqual(consulted, [
    "button[data-action='seriestoggle']",
    "button[data-action='backlognew']",
  ], "the matched arm returns before the later selectors");
  const form = planRig.panels["backlog"] ?? "";
  assert.match(form, /<input id='backlognew' type='text' placeholder='Plan title'>/,
    "the plan kind's placeholder");
  assert.match(form, /<textarea id='backlognewbody' rows='6'/, "the optional body box");
  assert.match(form, /data-action='backlognewsave' data-kind='plan'/, "the Save carries the kind");
  assert.match(form, /data-action='backlognewcancel'/, "the Cancel rides beside it");
  assert.deepEqual(planRig.posts, [], "opening the form asks nothing");
  assert.deepEqual(planRig.toggles, [], "opening the form does not open an entry");
  // The bug kind: the same arm on the Bugs tab's rig, painting the bug form.
  const bugRig = rowsRig("bugs");
  bugRig.renderBacklog(STATUS);
  await bugRig.fire({ "button[data-action='backlognew']": { dataset: { kind: "bug" } } });
  const bugForm = bugRig.panels["backlog"] ?? "";
  assert.match(bugForm, /<input id='backlognew' type='text' placeholder='Bug symptom'>/,
    "the bug kind's placeholder");
  assert.match(bugForm, /data-action='backlognewsave' data-kind='bug'/);
  assert.deepEqual(bugRig.posts, []);
});

test("the backlognewcancel arm closes the open form and returns the card's New button", async () => {
  const rig = rowsRig();
  rig.renderBacklog(STATUS);
  await rig.fire({ "button[data-action='backlognew']": { dataset: { kind: "plan" } } });
  assert.match(rig.panels["backlog"] ?? "", /<input id='backlognew'/, "the form is open before the cancel");
  const consulted = await rig.fire({ "button[data-action='backlognewcancel']": { dataset: {} } });
  assert.deepEqual(consulted, [
    "button[data-action='seriestoggle']",
    "button[data-action='backlognew']",
    "button[data-action='backlognewcancel']",
  ], "the matched arm returns before the later selectors");
  const closed = rig.panels["backlog"] ?? "";
  assert.ok(!closed.includes("<input id='backlognew'"), "the form's input is gone");
  assert.ok(!closed.includes("backlognewsave"), "the form's Save is gone");
  assert.match(closed, /data-action='backlognew' data-kind='plan'>New plan</, "the card's button returns");
  assert.deepEqual(rig.posts, [], "closing the form asks nothing");
  assert.deepEqual(rig.toggles, [], "closing the form does not open an entry");
});

test("the `.backloglink` arm hands the entry's file and number-typed index to toggleEntry", async () => {
  const rig = rowsRig();
  rig.renderBacklog(SERIES_STATUS);
  const consulted = await rig.fire({ ".backloglink": { dataset: { file: "plans", index: "2" } } });
  assert.deepEqual(consulted, [
    "button[data-action='seriestoggle']",
    "button[data-action='backlognew']",
    "button[data-action='backlognewcancel']",
    "button[data-action='backlognewsave']",
    "button.rowaction[data-action='promptbottom']",
    "button.rowaction[data-action='prompttop']",
    "button.rowaction[data-action='promptcancel']",
    "button.rowaction[data-action='promptview']",
    "button.rowaction[data-action='promptedit']",
    "button.rowaction[data-action='prompteditsave']",
    "button.rowaction[data-action='prompteditcancel']",
    ".backloglink",
  ], "the last arm consults every selector before it, then stops at its own");
  assert.equal(rig.toggles.length, 1, "toggleEntry fires exactly once");
  assert.deepEqual(rig.toggles[0], ["plans", 2], "the file verbatim and the index as the number 2");
  assert.equal(typeof rig.toggles[0]?.[1], "number", "the dataset's string index arrives typed");
  assert.deepEqual(rig.posts, [], "the handoff asks nothing");
  assert.deepEqual(rig.flashes, []);
});
