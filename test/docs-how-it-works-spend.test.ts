import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { modelChecksPath } from "../src/paths.js";
import { NOTIFY_EVENT_TYPES } from "../src/events/event-notify.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { quotedClaim } from "./helpers/doc-claims.js";

/** docs/how-it-works.md's "Spend and pausing" section — the guard that keeps the section's
 * feed-event names, its three notify-page claims, its two doctor row names and its model-check
 * store path from drifting from the code that emits them. Names are extracted from the section
 * text and matched against the union arms in src/events/events.ts (the type is erased at
 * runtime, so the source text is the only machine-checkable surface); the page and row claims
 * are matched against the exported constants. The section's FIGURES ($50 cap, the fixed 80%
 * warning, the 10-run streak, diskReclaimGB, worktreeIdleReclaimHours, the cool-down) are
 * deliberately left out — test/docs-how-it-works.test.ts pins them. */

const DOC = fileURLToPath(new URL("../../docs/how-it-works.md", import.meta.url));
const EVENTS = fileURLToPath(new URL("../../src/events/events.ts", import.meta.url));

/** The section between `## Spend and pausing` and the next `##` heading, whitespace-collapsed so
 * a wrapped sentence still matches one regex; a moved heading fails the file, not silently. */
function sectionText(): string {
  const doc = fs.readFileSync(DOC, "utf8");
  const start = doc.indexOf("## Spend and pausing");
  assert.ok(start >= 0, "docs/how-it-works.md no longer has a `## Spend and pausing` heading");
  const next = doc.indexOf("\n## ", start + 5);
  assert.ok(next > start, "the Spend and pausing section runs to the end of the file — no next heading");
  const section = doc.slice(start, next).replace(/\s+/g, " ");
  assert.ok(section.length > 200, "the Spend and pausing section is nearly empty — the slice looks wrong");
  return section;
}

/** The literal `| "name"` arms of HarnessEvent's type union, read from events.ts's source. */
function harnessEventTypes(): Set<string> {
  const src = fs.readFileSync(EVENTS, "utf8");
  const types = new Set<string>();
  for (const arm of src.matchAll(/\|\s*"([a-z_]+)"/g)) {
    const name = arm[1];
    assert.ok(name, "an empty HarnessEvent union arm matched");
    types.add(name);
  }
  return types;
}

/** The literal path tail under the repo root that a modelChecksPath-style builder produces. */
function tailUnderRoot(full: string): string {
  const root = "/repo";
  assert.ok(full.startsWith(root + path.sep), `${full} is not under ${root}`);
  return full.slice(root.length + 1);
}

test("the section's snake_case backtick names are exactly the eleven feed events the union declares", () => {
  const section = sectionText();
  const quoted = [...section.matchAll(/`([a-z_]+_[a-z_]+)`/g)].map((m) => {
    const name = m[1];
    assert.ok(name, "an empty snake_case token matched");
    return name;
  });
  const distinct = [...new Set(quoted)];
  assert.equal(
    distinct.length,
    11,
    `the section quotes ${distinct.length} distinct snake_case event names (${distinct.join(", ")}), not the eleven the entry pinned — a rename or removal has moved a name`,
  );
  const union = harnessEventTypes();
  for (const name of distinct) {
    assert.ok(
      union.has(name),
      `events.ts's HarnessEvent union no longer declares "${name}", which the section still quotes as a feed event`,
    );
  }
});

test("the section's three notify-page claims name NOTIFY_EVENT_TYPES members", () => {
  const section = sectionText();
  const daily = quotedClaim(section, "docs spend: the team budget page claim", /logs one `([^`]+)` event when spend crosses a fixed 80% of the cap/)[1];
  const perRole = quotedClaim(section, "docs spend: the per-role cap page claim", /the role logs one `([^`]+)` event when its own spend/)[1];
  const disk = quotedClaim(section, "docs spend: the disk page claim", /and `([^`]+)` pages a configured `notify` command\)/)[1];
  assert.ok(daily && perRole && disk, "the notify-page claims no longer match");
  for (const name of [daily, perRole, disk]) {
    assert.ok(
      (NOTIFY_EVENT_TYPES as readonly string[]).includes(name),
      `event-notify.ts's NOTIFY_EVENT_TYPES no longer includes ${name}, which the section still says pages a configured notify command`,
    );
  }
});

test("the section's two doctor row names are DOCTOR_CHECK_NAMES members", () => {
  const section = sectionText();
  const modelCheck = quotedClaim(section, "docs spend: the doctor model-check row", /shows on doctor's `([^`]+)` row/)[1];
  const overCap = quotedClaim(section, "docs spend: the doctor over-cap model row", /the `([^`]+)` row then says whether the fallback answered/)[1];
  assert.ok(modelCheck && overCap, "the doctor row claims no longer match");
  for (const row of [modelCheck, overCap]) {
    assert.ok(
      (DOCTOR_CHECK_NAMES as readonly string[]).includes(row),
      `doctor-check-names.ts no longer lists the ${row} row, which the section still quotes`,
    );
  }
});

test("the section's model-check store path is what modelChecksPath joins", () => {
  const section = sectionText();
  const claimed = quotedClaim(section, "docs spend: the model-check store path", /kept in `([^`]+)`/)[1];
  assert.ok(claimed, "the store path claim no longer matches");
  const built = tailUnderRoot(modelChecksPath("/repo"));
  assert.equal(built, claimed, `modelChecksPath builds ${built}, not the ${claimed} the doc names`);
});
