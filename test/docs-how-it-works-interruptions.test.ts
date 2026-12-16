import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { salvageDir, salvagePendingDir, postReviewPath } from "../src/paths.js";
import { EVENT_TYPE_LABELS } from "../src/events/event-labels.js";
import { settlePostReviewOutcome } from "../src/review/post-merge-review-settle.js";
import { readPostReviews } from "../src/review/post-merge-review.js";
import { checkSalvagePatches } from "../src/doctor/doctor-salvage.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { buildStandingAlerts } from "../src/ui/team-alert-standings.js";
import { MERGE_CONFLICT_LIMIT } from "../src/runner/runner-leftover.js";
import { defaultConfig } from "../src/config/config.js";
import { DAY_MS } from "../src/text/datetime.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { quotedClaim, sectionText } from "./helpers/doc-claims.js";

/** docs/how-it-works.md's "Interruptions" section pins — the guard that keeps the operator
 * guide's crash-recovery claims from drifting from the code that emits them. Each test extracts
 * the quoted claim from the section prose with a named regex and compares it against the
 * imported constant or the function's own output, never by recomputing an expected value from
 * the code under test. Anchors: `salvageDir`/`salvagePendingDir` (src/paths.ts), the
 * `maintenance_start`/`maintenance_done` keys (src/events/event-labels.ts),
 * `settlePostReviewOutcome`'s transient arm (src/review/post-merge-review-settle.ts — the
 * section's review-error wait is the reviewer's team hold, not a per-entry clock),
 * `checkSalvagePatches` and its half-second
 * "at the next prune pass" rule (src/doctor/doctor-salvage.ts), the `salvage-patches` standing
 * alert key (src/ui/team-alert-standings.ts), and `MERGE_CONFLICT_LIMIT`
 * (src/runner/runner-leftover.ts). A failure names the doc phrase it pinned, so the stale
 * sentence points at itself. */
const DOC = fileURLToPath(new URL("../../docs/how-it-works.md", import.meta.url));

/** The Interruptions section's prose — the shared sectionText (helpers/doc-claims.ts) from its
 * `## Interruptions` heading to the next `##` heading, whitespace-collapsed so a sentence wrapped
 * across lines still matches one regex. sectionText fails the file (not silently passes), naming
 * the heading, when the heading moved or the section is gone. */
const text = sectionText(DOC, "Interruptions");

/** Find one quoted claim in the section prose; the failure names the phrase so a moved sentence
 * fails pointing at itself. */
function quoted(label: string, re: RegExp): RegExpMatchArray {
  return quotedClaim(text, label, re);
}

test("the section's salvage paths are the directories src/paths.ts builds", () => {
  const pending = quoted(
    "docs/how-it-works.md Interruptions: the pending salvage path",
    /saves the edits as a patch under `([^`]+)`/,
  )![1]!;
  const kept = quoted(
    "docs/how-it-works.md Interruptions: the kept-patch salvage path",
    /are saved directly under `([^`]+)`/,
  )![1]!;
  const root = makeRepo();
  // Compare the doc's literal paths against the functions' output tails under a fixture root, so
  // a changed join or directory name fails the claim by name. The doc's `<role>` placeholder is
  // the role name the function takes.
  assert.equal(
    pending.replace("<role>", "feature"),
    `${path.relative(root, salvagePendingDir(root, "feature"))}/`,
    "the doc's pending salvage path drifted from salvagePendingDir's output",
  );
  assert.equal(
    kept,
    `${path.relative(root, salvageDir(root))}/`,
    "the doc's kept-patch salvage path drifted from salvageDir's output",
  );
});

test("the section's maintenance event pair names event-vocabulary keys", () => {
  quoted(
    "docs/how-it-works.md Interruptions: the maintenance event pair",
    /logs one `(maintenance_start)`\/`(maintenance_done)` event pair/,
  );
  for (const key of ["maintenance_start", "maintenance_done"] as const) {
    assert.ok(
      key in EVENT_TYPE_LABELS,
      `docs/how-it-works.md Interruptions names \`${key}\`, but it is no longer a key of EVENT_TYPE_LABELS`,
    );
  }
});

test("the section's review-error wait is the reviewer's team hold, not a per-entry clock", async () => {
  quoted(
    "docs/how-it-works.md Interruptions: the review-error wait",
    /A review that ends on a transient provider failure stays queued, uncounted, and its next attempt waits on the reviewer's team hold/,
  );
  // The doc's claim, checked against the settle the sentence describes: a transient failure
  // keeps the entry queued and uncounted and stamps no per-entry deadline — the hold is the
  // only brake left (plans/review-as-run.md part 5; the hold's gating half is pinned at the
  // scheduling layer, test/orchestrator-scheduling.test.ts).
  const root = makeRepo();
  fs.mkdirSync(path.dirname(postReviewPath(root)), { recursive: true });
  const entry = { commit: "a".repeat(40), role: "feature", summary: "s" };
  await settlePostReviewOutcome(
    root, entry, { kind: "failed", detail: "429 too many requests", infrastructure: true },
    { fileDropped: async () => {} }, false,
  );
  const kept = readPostReviews(root)[0]!;
  assert.equal(kept.failures ?? 0, 0, "the entry stays uncounted");
  assert.equal(JSON.stringify(kept).includes("notBeforeMs"), false, "no per-entry deadline rides the record");
});

test("the section's doctor row name is a real check name and its warn wording is what checkSalvagePatches prints", () => {
  quoted("docs/how-it-works.md Interruptions: the doctor row name", /a doctor `salvage patches` row/);
  assert.ok(
    DOCTOR_CHECK_NAMES.includes("salvage patches"),
    "docs/how-it-works.md Interruptions names a `salvage patches` doctor row, but it is no longer a check name",
  );
  quoted(
    "docs/how-it-works.md Interruptions: the prune-pass wording",
    /`at the next prune pass` once that deadline is within half a second or has passed/,
  );
  // A deadline under half a second ahead (or passed) rounds to a 0s countdown, so the row says
  // "at the next prune pass" instead — the exact wording the section quotes.
  const now = Date.now();
  const root = makeRepo();
  fs.mkdirSync(salvageDir(root), { recursive: true });
  const file = path.join(salvageDir(root), "a.patch");
  fs.writeFileSync(file, "patch body");
  // Saved so that with a 1-day window the deadline sits 300 ms ahead of `now`: inside the
  // half-second band the row's rule covers.
  fs.utimesSync(file, new Date(now - DAY_MS + 300), new Date(now - DAY_MS + 300));
  const out = checkSalvagePatches(root, 1, now);
  assert.equal(out.level, "warn");
  assert.ok(
    out.detail.includes("goes at the next prune pass"),
    `checkSalvagePatches no longer prints the "at the next prune pass" wording the doc quotes: ${out.detail}`,
  );
});

test("the section's salvage-patches alert name is the standing alert key buildStandingAlerts emits", () => {
  quoted(
    "docs/how-it-works.md Interruptions: the standing alert name",
    /the standing amber `salvage-patches` alert/,
  );
  const root = makeRepo();
  fs.mkdirSync(salvageDir(root), { recursive: true });
  const file = path.join(salvageDir(root), "a.patch");
  fs.writeFileSync(file, "patch body");
  const alerts = buildStandingAlerts({
    snap: { salvagePatches: [{ position: 1, file: "a.patch", savedAt: Date.now() - 3_600_000, bytes: 10 }] },
    config: defaultConfig(),
    root,
  });
  const alert = alerts.find((a) => a.key === "salvage-patches");
  assert.ok(alert,
    "docs/how-it-works.md Interruptions names a `salvage-patches` alert, but buildStandingAlerts no longer emits that key");
  assert.equal(alert.tone, "amber", "the doc calls the salvage-patches alert amber");
});

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

test("the section's merge-conflict drop limit names MERGE_CONFLICT_LIMIT and the hand-back it precedes", () => {
  const match = quoted(
    "docs/how-it-works.md Interruptions: the merge-conflict drop limit",
    /A commit whose last (\w+) merges all hit conflicts/,
  );
  const word = match[1]!.toLowerCase();
  assert.ok(word in NUMBER_WORDS, `the doc's drop limit is the unexpected word "${word}"`);
  assert.equal(NUMBER_WORDS[word]!, MERGE_CONFLICT_LIMIT,
    `the doc says the commit's last "${word}" merges hit conflicts, but MERGE_CONFLICT_LIMIT is ${MERGE_CONFLICT_LIMIT}`);
  // At the cap recovery first hands the pin back to its author; the drop happens only when the
  // lineage already used that one hand-back — the section must say so, not promise a drop at
  // the cap outright.
  assert.match(text, /handed back to its author/,
    "docs/how-it-works.md Interruptions no longer says the cap hands the commit back to its author before dropping it");
});
