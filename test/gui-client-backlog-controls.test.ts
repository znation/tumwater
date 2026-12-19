// The dashboard's Backlog card static controls — the Questions/Plans/Bugs/Inbox tab bar, the
// Search box, the Role picker and the Ready/Held toggles — fire their five listeners for the
// first time here. The band after `// backlog:end` in src/ui/gui/gui-client-backlog.ts registers
// them, and the landed pins drive the setters they call by direct scope call (the backlog-prefs
// entry's store pairs, the team test's Ready/Held stores and mutual exclusion, the match-payload
// and payload tests' setBacklogTab/setBacklogGrep calls), so dropping a registration, retyping
// an event, or reading the wrong target field left every suite green while the card's controls
// deadened. The rig is the file-payload test's new-Function stack over the whole blob — the same
// five shared regions, the boot region's uncommittedTail, and GUI_CLIENT_BACKLOG_JS itself — with
// the team test's feedScope per-(id, type) listener capture in place of the $ that took only the
// "backlog" click, a recording store for the remember side, a getJson ask recorder, and the
// injected lastStatus the tab's repaint reads. Every assertion reads a value the fire wrote into
// a recorder or a painted panel — never one recomputed through the code under test.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";
import { clientRegion, ESC_LINE, iconStub } from "./helpers/gui-client-scope.js";

/** The real uncommittedTail — the boot region's own function text, extracted from
 * GUI_CLIENT_BOOT_JS's source the way the file-payload and backlog-rows rigs extract it; the
 * save arm's flash reaches it, and no fire in this file calls it. */
const UNCOMMITTED_TAIL =
  (/^\s*function uncommittedTail\(d\) \{[\s\S]*?\n\s*\}/m.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";

/** The setup payload — the team test's status literal shape carrying one plans row and one
 * bugs row: the tab bar's badges count one each, and each tab paints its row under its own
 * data-file, so the tab fire's repaint has a row to show and drop. */
const STATUS = {
  questions: [],
  plans: ["Ready plan"],
  bugs: ["Crash on start"],
  inboxPrompts: [],
  inboxFiles: [],
  inboxQueuedAt: [],
  roleInboxPrompts: {},
};

/** The URL fetchBacklogMatch builds for the needle — encodeURIComponent folds the space. */
const MATCH_URL = "/api/backlog-match?grep=hold%20me";

/** One element stub: the fields the load seeds and renderBacklog write, plus the capture hook. */
interface StubEl {
  value?: string;
  checked?: boolean;
  hidden?: boolean;
  innerHTML?: string;
  addEventListener?: (type: string, fn: (ev: unknown) => void) => void;
}

interface ControlsRig {
  renderBacklog(d: unknown): void;
  els: Record<string, StubEl>;
  panels: Record<string, string>;
  /** Every paintPanel call's panel id, in order — the repaint observable for fires whose
   * painted HTML is identical to the last paint (the Role pick on a Plans-tab paint). */
  paints: string[];
  /** Every store call as a [key, value] pair, in order — the remember side. */
  pairs: [string, string][];
  /** Every getJson ask's url, in order. */
  asks: string[];
  /** The feedScope capture: listeners keyed "id:type", each an array of registered fns. */
  listeners: Record<string, ((ev: unknown) => void)[]>;
  /** Invoke the one listener captured at "id:type", asserting the capture holds exactly one. */
  fire(id: string, type: string, ev: unknown): void;
  /** A synthetic click target: closest answers "button[data-tab]" with the dataset's tab when
   * tab is non-null and null for every other selector; the real clickClosest's
   * instanceof-Element guard runs against it. */
  tabTarget(tab: string | null): object;
}

/** The static-controls rig: the whole backlog blob in one function scope — the file-payload
 * rig's stack — with the $ recording every registration into the per-(id, type) map, the
 * store collecting pairs, the getJson recording asks and answering {}, and lastStatus injected
 * with the setup payload the way the page's own last poll leaves it. recall("backlog") is the
 * tab the page restores on load — "plans", the tab the setup render and the Role fire paint. */
function controlsRig(): ControlsRig {
  const panels: Record<string, string> = {};
  const paints: string[] = [];
  const pairs: [string, string][] = [];
  const asks: string[] = [];
  const els: Record<string, StubEl> = {};
  const listeners: Record<string, ((ev: unknown) => void)[]> = {};
  class ElementStub {}
  const $ = (id: string) =>
    (els[id] ||= {
      addEventListener: (type: string, fn: (ev: unknown) => void) => {
        (listeners[id + ":" + type] ||= []).push(fn);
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
    "paintPanel", "icon", "openEntryKey", "store", "lastStatus", "postAction",
    code,
  ) as (...args: unknown[]) => { renderBacklog: (d: unknown) => void };
  const scope = run(
    $,
    ElementStub,
    (key: string) => (key === "backlog" ? "plans" : null),
    async (url: string) => { asks.push(url); return {}; },
    () => {},
    () => {},
    (id: string, html: string) => { panels[id] = html; paints.push(id); },
    iconStub,
    () => null,
    (key: string, value: string) => { pairs.push([key, String(value)]); },
    STATUS,
    async () => {},
  );
  return {
    renderBacklog: scope.renderBacklog,
    els,
    panels,
    paints,
    pairs,
    asks,
    listeners,
    fire: (id: string, type: string, ev: unknown) => {
      const fns = listeners[id + ":" + type] || [];
      assert.equal(fns.length, 1, `${id} registered its "${type}" listener exactly once`);
      fns[0]!(ev);
    },
    tabTarget: (tab: string | null) => {
      const target = new ElementStub();
      Object.assign(target, {
        closest: (sel: string) =>
          tab !== null && sel === "button[data-tab]" ? { dataset: { tab } } : null,
      });
      return target;
    },
  };
}

test("the tab bar's click routes the button's dataset.tab, and a null-closest click routes nothing", () => {
  const rig = controlsRig();
  rig.renderBacklog(STATUS);
  assert.match(rig.panels["backlogtabs"] ?? "", /data-tab='plans' aria-selected='true'/,
    "the setup render paints the recalled plans tab");
  // The fire: the real clickClosest narrows the target, the arm reads dataset.tab, and
  // setBacklogTab's repaint reads the injected lastStatus — the same payload renderBacklog saw.
  rig.fire("backlogtabs", "click", { target: rig.tabTarget("bugs") });
  assert.deepEqual(rig.pairs, [["backlog", "bugs"]], "the tab routes to the store under its own key");
  const tabs = rig.panels["backlogtabs"] ?? "";
  assert.match(tabs, /data-tab='bugs' aria-selected='true'/, "the bugs button carries the selection");
  assert.match(tabs, /data-tab='plans' aria-selected='false'/, "the plans button loses it");
  const panel = rig.panels["backlog"] ?? "";
  assert.match(panel, /data-file='bugs' data-index='0'/, "the bugs tab paints the bugs row");
  assert.match(panel, /Crash on start/);
  assert.doesNotMatch(panel, /Ready plan/, "the plans row is gone on the bugs tab");
  // The guard: a click whose closest answers null routes nothing — no store, no repaint.
  const beforePairs = rig.pairs.length;
  const beforeTabs = rig.panels["backlogtabs"];
  const beforePanel = rig.panels["backlog"];
  rig.fire("backlogtabs", "click", { target: rig.tabTarget(null) });
  assert.equal(rig.pairs.length, beforePairs, "the null-closest click stores nothing");
  assert.equal(rig.panels["backlogtabs"], beforeTabs, "the null-closest click leaves the tab bar");
  assert.equal(rig.panels["backlog"], beforePanel, "the null-closest click leaves the panel");
});

test("the Search box's input routes its trimmed value and asks /api/backlog-match for it", () => {
  const rig = controlsRig();
  rig.renderBacklog(STATUS);
  rig.fire("backloggrep", "input", { target: { value: "  hold me  " } });
  assert.deepEqual(rig.pairs, [["backlog-grep", "hold me"]],
    "the box's raw text never stores; the setter's trim does");
  // The setter's repaint runs renderBacklog's stale-guard refetch — backlogMatchAt is still
  // the load's 0, so the guard's Date.now() gap passes — and the fire can record the same ask
  // twice. Every ask is the needle's exact URL (the match-payload test's every-ask idiom).
  assert.ok(rig.asks.length >= 1, "the search drew the match document");
  assert.ok(rig.asks.every((u) => u === MATCH_URL), "every ask is the trimmed needle's URL");
});

test("the Role picker's change routes its value and repaints the backlog panel", () => {
  const rig = controlsRig();
  rig.renderBacklog(STATUS);
  const paintsBefore = rig.paints.length;
  rig.fire("backlogrole", "change", { target: { value: "qa" } });
  assert.deepEqual(rig.pairs, [["backlog-role", "qa"]], "the picker's value routes under its own key");
  // The Plans-tab paint carries no role filter (activeRole stays "" off the Role tabs), so the
  // repaint's HTML equals the last one — the paint log is the observable that the fire repainted.
  assert.ok(rig.paints.slice(paintsBefore).includes("backlog"),
    "the role pick repaints the backlog panel");
});

test("the toggles route their checked state, each turn-on un-remembering the other", () => {
  const rig = controlsRig();
  rig.renderBacklog(STATUS);
  rig.fire("backlogheld", "change", { target: { checked: true } });
  assert.equal(rig.els["backlogheld"]?.checked, true, "the Held toggle paints checked from the fire");
  assert.equal(rig.els["backlogready"]?.checked, false, "the Ready toggle stays unchecked");
  rig.fire("backlogready", "change", { target: { checked: true } });
  assert.equal(rig.els["backlogready"]?.checked, true, "the Ready toggle paints checked from the fire");
  assert.equal(rig.els["backlogheld"]?.checked, false, "Ready only clears the Held toggle");
  // Each turn-on also un-remembers the other key through the setter's own `if (on)` clear —
  // the pair the team test pins by direct call, observed here through the listener fire:
  // held on stores its "1" then the Ready key's "", ready on its "1" then the Held key's "".
  assert.deepEqual(rig.pairs, [
    ["backlog-held", "1"], ["backlog-ready", ""],
    ["backlog-ready", "1"], ["backlog-held", ""],
  ], "the toggles' store pairs in fire order, each clear un-remembering the other side");
});

test("each static control registers exactly one listener on its own element and event type", () => {
  const rig = controlsRig();
  rig.renderBacklog(STATUS);
  // The five control keys and no retyped twin — the $("backlog") click delegation is excluded:
  // its registration belongs to the band's row-control entries, which fire it in their own files.
  const captured = Object.keys(rig.listeners).filter((k) => k !== "backlog:click").sort();
  assert.deepEqual(captured, [
    "backloggrep:input", "backlogheld:change", "backlogready:change",
    "backlogrole:change", "backlogtabs:click",
  ], "the five control registrations on their own elements and event types");
  for (const key of captured) {
    assert.equal(rig.listeners[key]!.length, 1, `${key} registered exactly one listener`);
    assert.equal(typeof rig.listeners[key]![0], "function", `${key} captured a function`);
  }
});
