// The dashboard page's pre-paint theme script — the inline `<script>` in the head of
// src/ui/gui/gui-page.ts's GUI_PAGE, the only script before the `<style>` tag — pinned to
// the read side of the "tumwater-" theme round trip. The write half persists the toggle's
// choice under "tumwater-theme" (the landed viewer-prefs and themetoggle entries pin the
// wrappers and the listener); this read half runs before first paint: it reads
// localStorage.getItem("tumwater-theme"), guards the value to "light"/"dark", and writes
// data-theme on documentElement so the saved palette applies with no flash. No test pinned
// the script — a test/ grep for "tumwater-theme" and "pre-paint" found only header comments
// and the write-side rig's assertions — so a one-sided change shipped green: a dropped
// prefix reads a key nothing writes (every saved theme lost on reload), a dropped guard
// applies any stored string as the theme attribute (breaking the gui-styles.ts palette
// rules and the boot blob's current-theme read), a dropped catch turns disabled storage
// into a parse-time throw, and any other attribute or target deadens the re-apply. This rig
// lifts the head script out of the served page and runs it in one new Function scope with
// localStorage and document stand-ins, firing four arms: the saved-dark and saved-light
// re-applies, the unrecognized value's non-apply, and the throwing storage's silent
// completion. It edits no src file.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_PAGE } from "../src/ui/gui/gui-page.js";

/** The pre-paint head script's body — the page's one `<script>…</script>` block immediately
 * before the `<style>` tag, lifted from the served GUI_PAGE (the template's second script
 * block inlines the client JS near its end, so the style anchor keeps this extraction on
 * the head script alone). A rename or reformat that loses the block leaves this empty and
 * the rig's assert reddens the way the themetoggle rig's missing-statement assert does. */
const PRE_PAINT =
  (/<script>([\s\S]*?)<\/script>\s*<style>/.exec(GUI_PAGE))?.[1] ?? "";

/** The localStorage stand-in: every getItem records its key, then answers the seeded value
 * (null when unset, as the DOM does) or throws when throwGet is set — the disabled-storage
 * arm's storage. */
class StorageStub {
  readonly gets: string[] = [];
  constructor(private readonly answer: string | null, private readonly throwGet: boolean) {}
  getItem(key: string): string | null {
    this.gets.push(key);
    if (this.throwGet) throw new Error("storage unavailable");
    return this.answer;
  }
}

/** The documentElement stand-in: every setAttribute call lands in the writes log the arms
 * read. */
class ElementStub {
  readonly writes: unknown[][] = [];
  setAttribute(key: string, value: string): void {
    this.writes.push([key, value]);
  }
}

interface PrePaintRig {
  gets: string[];
  writes: unknown[][];
}

/** Builds the rig: the lifted script alone in one new Function("localStorage", "document",
 * …) scope over the two stand-ins the script's body reaches, then invokes it — the script is
 * synchronous and runs to completion on invocation, so a throw escaping the run fails the
 * arm that built the rig. */
function buildRig(opts: { answer?: string | null; throwGet?: boolean } = {}): PrePaintRig {
  assert.ok(PRE_PAINT.length > 0, "no pre-paint head script found in GUI_PAGE");
  const storage = new StorageStub(opts.answer ?? null, opts.throwGet ?? false);
  const element = new ElementStub();
  const run = new Function("localStorage", "document", PRE_PAINT) as (
    ls: unknown, doc: unknown) => void;
  run(storage, { documentElement: element });
  return { gets: storage.gets, writes: element.writes };
}

test("pre-paint theme: a saved dark theme re-applies on the documentElement", () => {
  const rig = buildRig({ answer: "dark" });
  // The read side's key: exactly one getItem, the prefixed key the write side writes.
  assert.deepEqual(rig.gets, ["tumwater-theme"]);
  // Exactly one attribute write, on the documentElement, re-applying the saved palette.
  assert.deepEqual(rig.writes, [["data-theme", "dark"]]);
});

test("pre-paint theme: a saved light theme re-applies on the documentElement", () => {
  const rig = buildRig({ answer: "light" });
  assert.deepEqual(rig.gets, ["tumwater-theme"]);
  assert.deepEqual(rig.writes, [["data-theme", "light"]]);
});

test("pre-paint theme: an unrecognized saved value is read but not applied", () => {
  const rig = buildRig({ answer: "solarized" });
  assert.deepEqual(rig.gets, ["tumwater-theme"]);
  // The guard holds: zero writes, so data-theme stays unset, the page follows the system
  // preference, and the boot blob's current-theme read still falls back to matchMedia.
  assert.deepEqual(rig.writes, []);
});

test("pre-paint theme: disabled storage never throws and writes nothing", () => {
  const rig = buildRig({ throwGet: true });
  // The script reached the guarded read; the catch swallowed the throw and the run completed.
  assert.deepEqual(rig.gets, ["tumwater-theme"]);
  assert.deepEqual(rig.writes, []);
});
