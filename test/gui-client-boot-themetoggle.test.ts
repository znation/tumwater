// The dashboard's theme-toggle seam — GUI_CLIENT_BOOT_JS's `$("themetoggle")`
// click listener, the painted button's whole behavior: read the current theme
// from the `data-theme` attribute, falling back to the system
// `prefers-color-scheme` when unset, flip it, write the attribute back on
// documentElement, and persist the choice through store("theme", …) so the
// page's pre-paint script re-applies it on the next load. No test pinned the
// statement — a test/ grep for "themetoggle", "data-theme",
// "prefers-color-scheme" and "tumwater-theme" found no file — so deleting it
// left the button listening for nothing, inverting the ternary deadened the
// toggle, dropping the matchMedia fallback landed every unset-theme toggle on
// dark, and dropping store("theme") reverted the choice on every reload, each
// with every suite green. This file joins the statement to the calls it drives
// the way test/gui-client-backlog-file-payload.test.ts extracts UNCOMMITTED_TAIL:
// it lifts the statement out of the boot blob, runs it in a new Function scope
// with $ / document / matchMedia / store stand-ins, and fires the captured
// handler — pinning both flip directions, the system-preference fallback and its
// verbatim query, the attribute write and the store handoff. It edits no src file.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";

/** The theme-toggle statement — the boot blob's one themetoggle registration,
 * extracted anchored on its unique `$("themetoggle").addEventListener("click",
 * () => {` opening and closing non-greedily at the first `\n  });` (the body's
 * lines are indented four spaces, so the match lands on the statement's own
 * close). A rename or reformat that loses the match leaves this empty and the
 * rig's assert reddens the way clientRegion throws on a missing region. */
const THEME_TOGGLE =
  (/\x24\("themetoggle"\)\.addEventListener\("click", \(\) => \{[\s\S]*?\n  \}\);/
    .exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";

/** The documentElement stand-in: getAttribute answers from the seeded map (null
 * for an unset key, as the DOM does) and every setAttribute call lands in the
 * writes log the arms read. */
class RootStub {
  readonly writes: unknown[][] = [];
  constructor(private readonly seeded: Record<string, string>) {}
  getAttribute(key: string): string | null {
    return this.seeded[key] ?? null;
  }
  setAttribute(key: string, value: string): void {
    this.writes.push([key, value]);
  }
}

interface ThemeRig {
  fire(): void;
  writes: unknown[][];
  matchMediaQueries: string[];
  storeCalls: unknown[][];
}

/** Builds the rig: the extracted statement alone in one new Function scope,
 * with the four stand-ins the statement's body reaches — $ capturing the
 * handler it registers for "themetoggle" under "click", document serving the
 * RootStub, matchMedia recording its query and answering a test-set matches,
 * and store recording its arguments. */
function buildRig(seeded: Record<string, string>, matches: boolean): ThemeRig {
  assert.ok(THEME_TOGGLE.length > 0, "no themetoggle statement found in GUI_CLIENT_BOOT_JS");
  const root = new RootStub(seeded);
  const clickHandlers: Array<() => void> = [];
  const $ = (id: string) => ({
    addEventListener(type: string, handler: () => void) {
      if (id === "themetoggle" && type === "click") clickHandlers.push(handler);
    },
  });
  const matchMediaQueries: string[] = [];
  const matchMedia = (query: string) => {
    matchMediaQueries.push(query);
    return { matches };
  };
  const storeCalls: unknown[][] = [];
  const store = (...args: unknown[]) => { storeCalls.push(args); };
  const code = THEME_TOGGLE;
  const run = new Function("$", "document", "matchMedia", "store", code) as (
    dollar: unknown, doc: unknown, mm: unknown, st: unknown) => void;
  run($, { documentElement: root }, matchMedia, store);
  assert.equal(clickHandlers.length, 1,
    "the statement registered no themetoggle click handler");
  const handler = clickHandlers[0];
  assert.ok(handler, "the captured themetoggle click handler is missing");
  return {
    fire: handler,
    writes: root.writes,
    matchMediaQueries,
    storeCalls,
  };
}

test("a light document flips to dark, writes the attribute and persists the choice", () => {
  const rig = buildRig({ "data-theme": "light" }, true);
  rig.fire();
  assert.deepEqual(rig.writes, [["data-theme", "dark"]]);
  assert.deepEqual(rig.storeCalls, [["theme", "dark"]]);
  // The `||` short-circuit: a set attribute never consults the system.
  assert.deepEqual(rig.matchMediaQueries, []);
});

test("a dark document flips to light", () => {
  const rig = buildRig({ "data-theme": "dark" }, true);
  rig.fire();
  assert.deepEqual(rig.writes, [["data-theme", "light"]]);
  assert.deepEqual(rig.storeCalls, [["theme", "light"]]);
  assert.deepEqual(rig.matchMediaQueries, []);
});

test("an unset theme follows the system dark preference", () => {
  const rig = buildRig({}, true);
  rig.fire();
  // The fallback resolves current to "dark", so the click writes "light".
  assert.deepEqual(rig.writes, [["data-theme", "light"]]);
  assert.deepEqual(rig.storeCalls, [["theme", "light"]]);
  assert.deepEqual(rig.matchMediaQueries, ["(prefers-color-scheme: dark)"]);
});

test("an unset theme follows the system light preference", () => {
  const rig = buildRig({}, false);
  rig.fire();
  assert.deepEqual(rig.writes, [["data-theme", "dark"]]);
  assert.deepEqual(rig.storeCalls, [["theme", "dark"]]);
  assert.deepEqual(rig.matchMediaQueries, ["(prefers-color-scheme: dark)"]);
});

test("any non-dark data-theme value flips to dark", () => {
  const rig = buildRig({ "data-theme": "solarized" }, true);
  rig.fire();
  // Only the exact string "dark" means light; the ternary's else arm wins.
  assert.deepEqual(rig.writes, [["data-theme", "dark"]]);
  assert.deepEqual(rig.storeCalls, [["theme", "dark"]]);
  assert.deepEqual(rig.matchMediaQueries, []);
});
