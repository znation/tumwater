import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";
import { clientRegion, ESC_LINE } from "./helpers/gui-client-scope.js";

// The boot blob's two document-level submit listeners joined to the calls they drive: the
// settings-row listener routes a painted config row's submit to saveSetting(form), and the
// brief listener routes the Brief card's own form class to saveBrief(form), each behind an
// `if (form)` guard and an ev.preventDefault() that keeps the page from navigating on a
// plain-form Save. Only the wiring text was pinned — test/gui-client-settings.test.ts
// assert.matches the clickClosest→saveX(form) order in the blob and never runs a handler —
// so dropping either `if (form)` guard cross-routes every submit into the other's recorder,
// dropping preventDefault lets the page navigate on every Save, and re-typing or merging the
// two listeners deadens the Settings rows' and the Brief card's Save buttons with every suite
// green. This file extracts each statement from GUI_CLIENT_BOOT_JS's source the way
// test/gui-client-backlog-file-payload.test.ts extracts UNCOMMITTED_TAIL, runs both over
// ESC_LINE plus the click-delegate region (the real clickClosest) with a document stand-in
// that captures the handlers by type and saveSetting/saveBrief recorders, and fires synthetic
// submits. Every assertion reads the rig's own captured log or a seeded form stub, never a
// value recomputed through the code under test.

const SUBMIT_OPENER = 'document.addEventListener("submit", (ev) => {';
const SUBMIT_CLOSE = "\n  });";

/** The rig's Element stand-in: the click-delegate region's clickClosest checks
 * `ev.target instanceof Element`, so synthetic targets must be instances of it. */
class ElementStub {}

/** One of the blob's two document submit listener statements, extracted from
 * GUI_CLIENT_BOOT_JS's source. The opener is not unique — the blob registers submit twice —
 * so the anchor is each listener's unique first body line: the match extends back to the
 * opener immediately preceding it and forward to the statement's own close, the first
 * `\n  });`, which no line inside either body imitates. Every step asserts, so a rename or
 * reformat that loses the match reddens the rig the way clientRegion throws on a missing
 * region. */
function submitStatement(anchor: string): string {
  const occurrences = GUI_CLIENT_BOOT_JS.split(anchor).length - 1;
  assert.equal(occurrences, 1, `the boot blob's submit anchor occurs ${occurrences} times, not once: ${anchor}`);
  const at = GUI_CLIENT_BOOT_JS.indexOf(anchor);
  const open = GUI_CLIENT_BOOT_JS.lastIndexOf(SUBMIT_OPENER, at);
  assert.notEqual(open, -1, `no submit opener precedes the anchor: ${anchor}`);
  const close = GUI_CLIENT_BOOT_JS.indexOf(SUBMIT_CLOSE, at + anchor.length);
  assert.notEqual(close, -1, `no submit close follows the anchor: ${anchor}`);
  const statement = GUI_CLIENT_BOOT_JS.slice(open, close + SUBMIT_CLOSE.length);
  assert.ok(statement.length > 0 && statement.includes(anchor), "the extracted statement carries its anchor");
  return statement;
}

const SETTINGS_SUBMIT = submitStatement('const form = clickClosest(ev, "form.settings-row");');
const BRIEF_SUBMIT = submitStatement('const form = clickClosest(ev, "form.brief-form");');

interface SubmitRig {
  settings: (ev: unknown) => void;
  brief: (ev: unknown) => void;
  saveSettingLog: unknown[][];
  saveBriefLog: unknown[][];
}

/** Build the rig: the two extracted statements run over ESC_LINE plus the click-delegate
 * region in one function scope, with document recording handlers by type, the rig's Element
 * stub, and saveSetting/saveBrief recorders pushing their arguments into per-name logs. The
 * build asserts it captured exactly two handlers, both under "submit" — the statements' own
 * event type — so the rig runs exactly the two extracted statements; the code order (settings
 * statement, then brief) fixes which captured handler is which. */
function submitRig(): SubmitRig {
  const captured: Array<{ type: string; fn: (ev: unknown) => void }> = [];
  const document = {
    addEventListener: (type: string, fn: (ev: unknown) => void) => { captured.push({ type, fn }); },
  };
  const saveSettingLog: unknown[][] = [];
  const saveBriefLog: unknown[][] = [];
  const saveSetting = (...args: unknown[]) => { saveSettingLog.push(args); };
  const saveBrief = (...args: unknown[]) => { saveBriefLog.push(args); };
  const code = [ESC_LINE, clientRegion("click-delegate"), SETTINGS_SUBMIT, BRIEF_SUBMIT].join("\n");
  const run = new Function("document", "Element", "saveSetting", "saveBrief", code) as
    (...args: unknown[]) => void;
  run(document, ElementStub, saveSetting, saveBrief);
  assert.equal(captured.length, 2, "the build runs exactly the two extracted statements");
  assert.deepEqual(captured.map((h) => h.type), ["submit", "submit"], "both statements register submit listeners");
  const [settings, brief] = captured;
  assert.ok(settings && brief, "both captured handlers stand");
  return { settings: settings.fn, brief: brief.fn, saveSettingLog, saveBriefLog };
}

/** Fire one recorded handler with a synthetic submit event — { target, preventDefault },
 * everything else the handler reads off the event. Returns how many times preventDefault ran. */
function fireSubmit(handler: (ev: unknown) => void, target: unknown): number {
  let prevented = 0;
  handler({ target, preventDefault: () => { prevented += 1; } });
  return prevented;
}

/** A synthetic target whose closest answers the test's selector→answer map and null for
 * everything else — an Element instance, so the click-delegate region's instanceof guard
 * lets clickClosest through to closest. */
function targetWith(answers: Record<string, unknown>): ElementStub {
  const target = new ElementStub();
  Object.assign(target, { closest: (sel: string) => answers[sel] ?? null });
  return target;
}

test("A submit on a settings-row form saves that row's form and keeps the page put", () => {
  const rig = submitRig();
  const form = { className: "settings-row" };
  assert.equal(fireSubmit(rig.settings, targetWith({ "form.settings-row": form })), 1,
    "the matched submit prevents the navigation");
  assert.deepEqual(rig.saveSettingLog, [[form]], "saveSetting recorded exactly once with the row's form");
  assert.deepEqual(rig.saveBriefLog, [], "the settings listener never reaches saveBrief");
});

test("A submit on the brief form saves that form and keeps the page put", () => {
  const rig = submitRig();
  const form = { className: "brief-form" };
  assert.equal(fireSubmit(rig.brief, targetWith({ "form.brief-form": form })), 1,
    "the matched submit prevents the navigation");
  assert.deepEqual(rig.saveBriefLog, [[form]], "saveBrief recorded exactly once with the brief form");
  assert.deepEqual(rig.saveSettingLog, [], "the brief listener never reaches saveSetting");
});

test("The two submit listeners never cross-route each other's form class", () => {
  const rig = submitRig();
  const briefForm = { className: "brief-form" };
  const settingsForm = { className: "settings-row" };
  // The settings handler over a brief-only target and the brief handler over a settings-only
  // target: each listener's closest answers null for the other's form class, so the `if (form)`
  // guards — not the selectors — keep the two saves apart.
  assert.equal(fireSubmit(rig.settings, targetWith({ "form.brief-form": briefForm })), 0,
    "the settings listener preventDefaults nothing on a brief-form target");
  assert.equal(fireSubmit(rig.brief, targetWith({ "form.settings-row": settingsForm })), 0,
    "the brief listener preventDefaults nothing on a settings-row target");
  assert.deepEqual(rig.saveSettingLog, [], "the guards keep saveSetting off the brief form");
  assert.deepEqual(rig.saveBriefLog, [], "the guards keep saveBrief off the settings row");
});

test("An inert submit and a non-Element target are no-ops on both listeners", () => {
  const rig = submitRig();
  assert.equal(fireSubmit(rig.settings, targetWith({})), 0, "the settings listener preventDefaults nothing");
  assert.equal(fireSubmit(rig.brief, targetWith({})), 0, "the brief listener preventDefaults nothing");
  // A plain object is not an Element instance: the click-delegate region's instanceof guard
  // answers null before closest is ever read, so both handlers are no-ops — and the object's
  // closest would answer a form should the guard ever be dropped, reddening the pins below.
  const notElement = { closest: () => ({ className: "settings-row" }) };
  assert.equal(fireSubmit(rig.settings, notElement), 0, "a non-Element target is inert to the settings listener");
  assert.equal(fireSubmit(rig.brief, notElement), 0, "a non-Element target is inert to the brief listener");
  assert.deepEqual(rig.saveSettingLog, [], "no recorder call on either inert fire");
  assert.deepEqual(rig.saveBriefLog, [], "no recorder call on either inert fire");
});
