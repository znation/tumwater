// The dashboard's Settings-card document delegates joined to the calls they drive: the boot
// blob's two `document.addEventListener("click", …)` statements — the config rows' Clear-row
// listener and the fourteen Health/Salvage/issues card buttons' listener — and its one
// `document.addEventListener("change", …)` statement, the five filter controls' listener. No
// test fired them: test/gui-client-settings.test.ts matches the blob's source regex and the
// settings payload seams drive the card functions directly, so deleting a branch, dropping
// preventDefault, breaking a dataset read, or dropping the trim or a composition read deadened
// the Settings cards' buttons and filters with every suite green. This file extracts each of
// the three statements from GUI_CLIENT_BOOT_JS the way test/gui-client-backlog-file-payload
// .test.ts extracts UNCOMMITTED_TAIL, runs them over ESC_LINE plus the real click-delegate
// region in one function scope with a document stand-in that captures the listeners by type
// and a recorder per called function, and fires synthetic events through the captured
// handlers. Every assertion reads an arm constant's own handoff, never a value recomputed
// through the code under test.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";
import { clientRegion, ESC_LINE } from "./helpers/gui-client-scope.js";

/** The card and settings functions the three delegates call — one recorder per name, each
 * pushing its arguments into the per-name log the arms read. */
const CALLED_FUNCTIONS = [
  "fetchDoctor", "killOrphansClick", "dropBrokenPinsClick", "commitBacklogClick",
  "resyncInstallClick", "retireLeftoversClick", "archiveBacklogClick", "testNotify",
  "confirmRetire", "enableRole", "issueViewClick", "salvageApplyClick", "salvageDropClick",
  "salvageViewClick", "clearSetting", "toggleDoctorProblems", "setDoctorGrep",
  "setSalvageFilter", "setIssuesFilter",
] as const;

/** The rig's Element stand-in: the real clickClosest checks `ev.target instanceof Element`,
 * so a synthetic target must be an instance of this class for the narrowing to run. */
class ElementStub {
  closest: (selector: string) => unknown = () => null;
}

/** A synthetic click/change target whose closest answers from a selector→answer map; every
 * selector the map does not name answers null, the way a target no card selector matches does. */
function targetFor(answers: Record<string, unknown>): ElementStub {
  const target = new ElementStub();
  target.closest = (selector: string) => (selector in answers ? answers[selector] : null);
  return target;
}

/** Extract one document listener statement from the boot blob: the opener immediately before
 * the anchor — no other `document.addEventListener` in between, so an anchor that sits after
 * another opener cannot pull that opener's statement in — through the first `\n  });` after
 * it. Each anchor is a unique body line (the bare openers are not: click occurs twice), so a
 * rename or reformat that loses the anchor reddens the rig at import, the way clientRegion
 * throws on a missing region. */
function extractStatement(anchor: string): string {
  assert.equal(
    GUI_CLIENT_BOOT_JS.split(anchor).length - 1,
    1,
    `the boot blob does not carry ${anchor} exactly once`,
  );
  const escaped = anchor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const statement = new RegExp(
    'document\\.addEventListener\\("(?:click|change)", \\(ev\\) => \\{' +
      '(?:(?!document\\.addEventListener)[\\s\\S])*?' +
      escaped +
      '[\\s\\S]*?\\n  \\}\\);',
  ).exec(GUI_CLIENT_BOOT_JS)?.[0];
  assert.ok(statement, `no document listener statement anchored on ${anchor} in the boot blob`);
  return statement;
}

const CLEAR_CLICK = extractStatement("button[data-action='unset']");
const CARDS_CLICK = extractStatement("button[data-action='doctor-rerun']");
const CHANGE = extractStatement("input[data-action='doctor-problems']");

/** One fire's observable handoffs: the per-name argument logs (cleared by the fire that
 * produced them) and the preventDefault count that fire earned. */
interface Rig {
  calls: Record<string, unknown[][]>;
  fire(type: "click" | "change", index: number, target: unknown): number;
  seedIssuesFilter(filter: { state: string; grep: string }): void;
}

/** Run ESC_LINE, the real click-delegate region (the real clickClosest) and the three
 * extracted statements in one function scope, with a document stand-in that records the
 * listeners by type and a recorder per called function plus a seedable currentIssuesFilter.
 * The build asserts it captured exactly the two click and one change delegates, so the rig
 * runs exactly the three extracted statements and no other listener of the blob. */
function buildRig(): Rig {
  const calls: Record<string, unknown[][]> = {};
  const listeners: Record<string, Array<(ev: { target: unknown; preventDefault: () => void }) => void>> = {};
  let issuesFilter: { state: string; grep: string } = { state: "", grep: "" };
  const inject: Record<string, unknown> = {
    document: {
      addEventListener(type: string, fn: (ev: { target: unknown; preventDefault: () => void }) => void) {
        (listeners[type] ||= []).push(fn);
      },
    },
    Element: ElementStub,
    currentIssuesFilter: () => issuesFilter,
  };
  for (const name of CALLED_FUNCTIONS) {
    inject[name] = (...args: unknown[]) => {
      (calls[name] ||= []).push(args);
    };
  }
  const code = [ESC_LINE, clientRegion("click-delegate"), CLEAR_CLICK, CARDS_CLICK, CHANGE].join("\n");
  new Function(...Object.keys(inject), code)(...Object.values(inject));
  assert.equal(listeners.click?.length, 2, "the rig captured exactly the two extracted click delegates");
  assert.equal(listeners.change?.length, 1, "the rig captured exactly the one extracted change delegate");
  assert.equal(listeners.submit, undefined, "the rig captured no submit listener");
  return {
    calls,
    fire(type, index, target) {
      // Every fire is a fresh event: the log clears first, so what the arms read after a
      // fire is exactly that event's handoff.
      for (const name of Object.keys(calls)) delete calls[name];
      const handler = listeners[type]?.[index];
      assert.ok(handler, `the rig captured no ${type} handler at index ${index}`);
      let prevented = 0;
      handler({ target, preventDefault: () => { prevented += 1; } });
      return prevented;
    },
    seedIssuesFilter(filter) {
      issuesFilter = filter;
    },
  };
}

// The build order above fixes the capture order: click[0] is the Clear-row delegate, click[1]
// the cards delegate, change[0] the filters delegate.

/** The fourteen buttons the cards listener routes, in the blob's branch order: the eight
 * no-argument buttons, the two role buttons that read dataset.role, and the four position
 * buttons that read dataset.position — each row's dataset the stub carries and its args the
 * recorder must receive, the painted data-position string the cards' builders emit. */
const CARD_BUTTONS: ReadonlyArray<{
  action: string;
  fn: string;
  args: unknown[];
  dataset: Record<string, string>;
}> = [
  { action: "doctor-rerun", fn: "fetchDoctor", args: [], dataset: {} },
  { action: "doctor-kill-orphans", fn: "killOrphansClick", args: [], dataset: {} },
  { action: "doctor-drop-broken-pins", fn: "dropBrokenPinsClick", args: [], dataset: {} },
  { action: "doctor-commit-backlog", fn: "commitBacklogClick", args: [], dataset: {} },
  { action: "doctor-resync-install", fn: "resyncInstallClick", args: [], dataset: {} },
  { action: "doctor-retire-leftovers", fn: "retireLeftoversClick", args: [], dataset: {} },
  { action: "doctor-archive-backlog", fn: "archiveBacklogClick", args: [], dataset: {} },
  { action: "notify-test", fn: "testNotify", args: [], dataset: {} },
  { action: "retire", fn: "confirmRetire", args: ["feature"], dataset: { role: "feature" } },
  { action: "enable", fn: "enableRole", args: ["feature"], dataset: { role: "feature" } },
  { action: "issues-view", fn: "issueViewClick", args: ["3"], dataset: { position: "3" } },
  { action: "salvage-apply", fn: "salvageApplyClick", args: ["3"], dataset: { position: "3" } },
  { action: "salvage-drop", fn: "salvageDropClick", args: ["3"], dataset: { position: "3" } },
  { action: "salvage-view", fn: "salvageViewClick", args: ["3"], dataset: { position: "3" } },
];

test("the cards click delegate routes each of the fourteen buttons to its function", () => {
  const rig = buildRig();
  for (const { action, fn, args, dataset } of CARD_BUTTONS) {
    const prevented = rig.fire(
      "click",
      1,
      targetFor({ [`button[data-action='${action}']`]: { dataset } }),
    );
    assert.deepEqual(rig.calls[fn], [args], `${action}'s click calls ${fn} with the button's handoff`);
    assert.equal(prevented, 1, `${action}'s click preventDefaults`);
    for (const other of CARD_BUTTONS) {
      if (other.fn !== fn) {
        assert.equal(rig.calls[other.fn], undefined, `${action}'s click leaves ${other.fn} untouched`);
      }
    }
  }
});

test("the Clear-row click delegate calls clearSetting with the row's form, and skips a formless click", () => {
  const rig = buildRig();
  const form = { className: "settings-row" };
  const withForm = rig.fire(
    "click",
    0,
    targetFor({
      "button[data-action='unset']": {
        closest: (selector: string) => (selector === "form.settings-row" ? form : null),
      },
    }),
  );
  assert.deepEqual(rig.calls.clearSetting, [[form]], "the Clear click hands its row's form to clearSetting");
  assert.equal(withForm, 1, "the Clear click preventDefaults");
  const formless = rig.fire(
    "click",
    0,
    targetFor({ "button[data-action='unset']": { closest: () => null } }),
  );
  assert.equal(rig.calls.clearSetting, undefined, "a Clear click whose row matches no form calls nothing");
  assert.equal(formless, 0, "a formless Clear click never preventDefaults");
});

test("the cards click delegate ignores a click no selector matches", () => {
  const rig = buildRig();
  const prevented = rig.fire("click", 1, targetFor({}));
  assert.deepEqual(rig.calls, {}, "an unmatched click calls no recorder");
  assert.equal(prevented, 0, "an unmatched click never preventDefaults");
});

test("the cards click delegate is a no-op on a non-Element target", () => {
  const rig = buildRig();
  // A target whose closest would answer a retire stub if it ran: the instanceof guard in the
  // real clickClosest must keep it away from every branch.
  const prevented = rig.fire("click", 1, { closest: () => ({ dataset: { role: "feature" } }) });
  assert.deepEqual(rig.calls, {}, "the instanceof guard keeps a non-Element target away from every recorder");
  assert.equal(prevented, 0, "a non-Element click never preventDefaults");
});

test("the change delegate routes the Problems-only checkbox's checked", () => {
  const rig = buildRig();
  const prevented = rig.fire(
    "change",
    0,
    targetFor({ "input[data-action='doctor-problems']": { checked: true } }),
  );
  assert.deepEqual(rig.calls.toggleDoctorProblems, [[true]], "the checkbox hands its checked to toggleDoctorProblems");
  assert.equal(prevented, 0, "the change delegate never preventDefaults");
});

test("the change delegate passes the doctor grep through raw", () => {
  const rig = buildRig();
  rig.fire(
    "change",
    0,
    targetFor({ "input[data-action='doctor-grep']": { value: "  pin  " } }),
  );
  assert.deepEqual(
    rig.calls.setDoctorGrep,
    [["  pin  "]],
    "the doctor grep reaches setDoctorGrep untrimmed, the one control that keeps its edge spaces",
  );
});

test("the change delegate trims the salvage grep", () => {
  const rig = buildRig();
  rig.fire(
    "change",
    0,
    targetFor({ "input[data-action='salvage-grep']": { value: "  patch  " } }),
  );
  assert.deepEqual(rig.calls.setSalvageFilter, [["patch"]], "the trimmed salvage text reaches setSalvageFilter");
});

test("the change delegate composes the issues state and search", () => {
  const rig = buildRig();
  rig.seedIssuesFilter({ state: "all", grep: "kept" });
  rig.fire(
    "change",
    0,
    targetFor({ "select[data-action='issues-state']": { value: "open" } }),
  );
  assert.deepEqual(
    rig.calls.setIssuesFilter,
    [[{ state: "open", grep: "kept" }]],
    "the state pick keeps the current search text",
  );
  rig.seedIssuesFilter({ state: "open", grep: "kept" });
  rig.fire(
    "change",
    0,
    targetFor({ "input[data-action='issues-grep']": { value: "  word  " } }),
  );
  assert.deepEqual(
    rig.calls.setIssuesFilter,
    [[{ state: "open", grep: "word" }]],
    "the search keeps the current state and trims its own text",
  );
});
