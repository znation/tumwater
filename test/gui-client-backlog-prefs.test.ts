// The Backlog card's remembered view state — the three view-state setters of
// src/ui/gui/gui-client-backlog.ts and the five scope-build recall lines above
// the region's // backlog:start marker — pinned to the remember-across-reload
// contract they implement. The store/recall wrappers are pinned by
// test/gui-client-viewer-prefs.test.ts, the Ready/Held pair's stores by
// test/gui-client-team.test.ts, and the role key's store by a source-text
// inclusion pin in test/docs-cli-steer-prompt.test.ts, but no test anywhere
// asserts the tab and Search writes' stored pairs or runs the five restore
// lines: every rig injects the state lets directly, and the head block sits
// outside the region markers. A one-sided change ships green — dropping
// store("backlog", tab) resets the card to its default tab on every reload, an
// untrimmed store remembers a value the picker and box never showed, and a
// changed === "1" or || "" read breaks the restore for every remembered
// choice. Two rigs, no src edit: the write side runs the team rig's backlog
// chain (clientScope over the format/labels/view-model/backlog regions) with
// its inject minus the paint asserts, `store` swapped from noopStore to a pair
// recorder and `lastStatus` left unset so the setters store without
// repainting, and the restore side lifts the head block — the asset text from
// its String.raw opener to the // backlog:start marker, the themetoggle rig's
// extract shape — into one new Function scope with a recording recall over
// seeded and null answers. Six arms: the tab write, the trimmed Role writes
// (pick and cleared), the trimmed Search write, the seeded restore's five reads
// and resolved values, the null fallback, and the lift's anchor on the five
// head lines.

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope, iconStub } from "./helpers/gui-client-scope.js";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";

interface WriteScope {
  setBacklogTab(tab: string): void;
  setBacklogRole(role: string): void;
  setBacklogGrep(text: string): void;
}

interface RestoredState {
  backlogTab: string;
  backlogGrep: string;
  backlogReady: boolean;
  backlogHeld: boolean;
  backlogRole: string;
}

/** The five scope-build recall lines, verbatim — the restore contract's own
 * literals. The restore rig asserts the lift carries each one, so a rename or
 * reformat that loses a line reddens every restore arm. */
const HEAD_LINES = [
  'let backlogTab = recall("backlog") || "";',
  'let backlogGrep = recall("backlog-grep") || "";',
  'let backlogReady = recall("backlog-ready") === "1";',
  'let backlogHeld = recall("backlog-held") === "1";',
  'let backlogRole = recall("backlog-role") || "";',
];

/** The keys the block reads, in the block's order. */
const RESTORE_KEYS = ["backlog", "backlog-grep", "backlog-ready", "backlog-held", "backlog-role"];

/** The head block: the asset text from its start (the String.raw opener) to the
 * `// backlog:start` marker. The marker keeps the interpolated INBOX_PROMPT_MAX
 * line and the region's bodies out of the lift; a rename or reformat that loses
 * the anchor leaves this empty and the rig's assert reddens (the themetoggle
 * rig's missing-statement shape). */
const HEAD_BLOCK = (/^([\s\S]*?)\/\/ backlog:start/.exec(GUI_CLIENT_BACKLOG_JS))?.[1] ?? "";

/** The write-side rig: the team rig's backlogScope chain — clientScope over the
 * format/labels/view-model/backlog regions — with its inject minus the paint
 * asserts, `store` swapped from noopStore to a pair recorder, and `lastStatus`
 * left unset so the setters store without repainting. setBacklogGrep's
 * fetchBacklogMatch still runs; the getJson recorder answers {} as the team
 * rig's does. */
function writeRig(): { scope: WriteScope; pairs: [string, string][]; getJsonPaths: string[] } {
  const pairs: [string, string][] = [];
  const getJsonPaths: string[] = [];
  const scope = clientScope<WriteScope>(
    ["format", "labels", "view-model", "backlog"],
    ["setBacklogTab", "setBacklogRole", "setBacklogGrep"],
    {
      backlogTab: "queued",
      backlogGrep: "",
      backlogRole: "",
      backlogReady: false,
      backlogHeld: false,
      backlogBodyHits: null,
      getJson: async (path: string) => { getJsonPaths.push(path); return {}; },
      paintPanel: () => {},
      icon: iconStub,
      openEntryKey: () => null,
      store: (key: string, value: string) => { pairs.push([key, value]); },
      lastStatus: undefined,
      $: () => ({ addEventListener: () => {} }),
    },
  );
  return { scope, pairs, getJsonPaths };
}

/** The restore-side rig: the lifted head block alone in one new Function scope,
 * with `recall` as a recording stand-in answering from `answer`, returning the
 * five state lets. Per-line asserts guard the lift before it runs. */
function restoreRig(answer: (key: string) => string | null): { state: RestoredState; reads: string[] } {
  assert.ok(HEAD_BLOCK.length > 0, "no head block found between the String.raw opener and // backlog:start");
  for (const line of HEAD_LINES) {
    assert.ok(HEAD_BLOCK.includes(line), `the head lift lost a line: ${line}`);
  }
  const reads: string[] = [];
  const recall = (key: string): string | null => { reads.push(key); return answer(key); };
  const run = new Function("recall",
    `${HEAD_BLOCK}\nreturn { backlogTab, backlogGrep, backlogReady, backlogHeld, backlogRole };`) as
    (r: (key: string) => string | null) => RestoredState;
  return { state: run(recall), reads };
}

test("a tab switch is remembered", () => {
  const rig = writeRig();
  rig.scope.setBacklogTab("bugs");
  assert.deepEqual(rig.pairs, [["backlog", "bugs"]],
    "exactly one store pair — the tab under its key, and no other key");
});

test("a Role pick is remembered trimmed, and the cleared pick is remembered empty", () => {
  const rig = writeRig();
  rig.scope.setBacklogRole(" qa ");
  rig.scope.setBacklogRole("  ");
  assert.deepEqual(rig.pairs, [["backlog-role", "qa"], ["backlog-role", ""]],
    "the picker's raw text never stores; the cleared picker is what the reload restores");
});

test("a Search text is remembered trimmed", () => {
  const rig = writeRig();
  rig.scope.setBacklogGrep(" hold ");
  assert.deepEqual(rig.pairs, [["backlog-grep", "hold"]],
    "the box's raw text never stores");
});

test("load restores each remembered choice", () => {
  const seeded: Record<string, string> = {
    backlog: "bugs",
    "backlog-grep": "hold",
    "backlog-ready": "1",
    "backlog-held": "0",
    "backlog-role": "qa",
  };
  const rig = restoreRig((key) => seeded[key] ?? null);
  assert.deepEqual(rig.reads, RESTORE_KEYS,
    "the five keys, once each, in the block's order");
  assert.equal(rig.state.backlogTab, "bugs", "the remembered tab is the restored tab");
  assert.equal(rig.state.backlogGrep, "hold", "the remembered Search text is restored");
  assert.equal(rig.state.backlogReady, true, 'the Ready toggle resolves through === "1"');
  assert.equal(rig.state.backlogHeld, false, '"0" is not "1", so Held stays off');
  assert.equal(rig.state.backlogRole, "qa", "the remembered Role pick is restored");
});

test("null answers fall back on a first visit", () => {
  const rig = restoreRig(() => null);
  assert.deepEqual(rig.reads, RESTORE_KEYS, "the block still reads all five keys");
  assert.equal(rig.state.backlogTab, "", 'the page\'s || "" fallback on the tab');
  assert.equal(rig.state.backlogGrep, "", 'the page\'s || "" fallback on the Search text');
  assert.equal(rig.state.backlogRole, "", 'the page\'s || "" fallback on the Role pick');
  assert.equal(rig.state.backlogReady, false, 'null is not "1", so Ready stays off');
  assert.equal(rig.state.backlogHeld, false, "Held stays off too");
});

test("the head lift is anchored on all five recall lines", () => {
  assert.ok(HEAD_BLOCK.length > 0, "no head block found between the String.raw opener and // backlog:start");
  for (const line of HEAD_LINES) {
    assert.ok(HEAD_BLOCK.includes(line), `the lift lost a head line: ${line}`);
    assert.equal(HEAD_BLOCK.split(line).length - 1, 1, `the lift carries a head line twice: ${line}`);
  }
  assert.ok(!HEAD_BLOCK.includes("INBOX_PROMPT_MAX"),
    "the region marker keeps the interpolated line out of the lift");
  assert.ok(!HEAD_BLOCK.includes("function setBacklog"),
    "the setters live past the region marker, out of the lift");
});
