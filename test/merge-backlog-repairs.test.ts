/** The in-lock repair driver (src/merge/merge-backlog-repairs.ts): the one sequence both doors
 * that replay a change onto main run — the team merge's lock section (merge-to-main.ts) and
 * `tumwater land`'s replay arm (operator-land.ts). The four passes each have their own tests and
 * the doors exercise them end to end; this file pins what only the driver holds: that both
 * doors route through it instead of building their own pass sequence, and the order the four
 * passes run in — the order the module's doc comment says keeps the two doors from drifting. */
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runBacklogRepairs } from "../src/merge/merge-backlog-repairs.js";
import { makeRepo, seedCommit, headSha, mainSha, tmpdir, assertClean } from "./fixtures/repo-fixtures.js";
import { repoRoot, fileUnder } from "./helpers/repo-root.js";

/** The driver's four passes in the order its doc comment names them: the archive-duplicate
 * repair, the stray-placeholder repair, the planned-twin repair and the finished-replay repair. */
const PASSES = [
  "dropReaddedArchiveCopies",
  "dropStrayPlaceholders",
  "dropReaddedPlannedCopies",
  "dropReaddedFinishedCopies",
];

/** The two doors that replay a change onto main, as paths under src/. */
const DOORS = ["merge/merge-to-main.ts", "operator/operator-land.ts"];

const src = (rel: string): string =>
  fileUnder(repoRoot(fileURLToPath(new URL(".", import.meta.url))), path.join("src", rel));

test("both doors route backlog repairs through the one driver", () => {
  // The driver's contract: one driver owns the order, so a fifth pass joins both doors at
  // once and the two sequences cannot drift apart.
  for (const door of DOORS) {
    const text = src(door);
    assert.ok(
      text.includes("merge-backlog-repairs.js") && text.includes("runBacklogRepairs"),
      `${door} no longer routes through runBacklogRepairs`,
    );
    assert.match(text, /await runBacklogRepairs\(/, `${door} no longer awaits runBacklogRepairs`);
  }
});

test("neither door builds its own repair sequence beside the driver", () => {
  // A door calling a pass directly would run it outside the driver's order — the drift the
  // one-driver module exists to prevent.
  for (const door of DOORS) {
    const text = src(door);
    for (const pass of PASSES) {
      assert.ok(!text.includes(pass), `${door} names ${pass} — the pass order belongs to the driver`);
    }
  }
});

test("the driver runs the four repairs in the order its comment names", () => {
  const text = src("merge/merge-backlog-repairs.ts");
  const at = PASSES.map((pass) => text.indexOf(`await ${pass}(`));
  assert.ok(at.every((i) => i >= 0), "a pass call is missing from the driver");
  assert.deepEqual(
    at,
    [...at].sort((a, b) => a - b),
    "the driver's pass order drifted from archive → stray → planned → finished",
  );
});

test("a landing with no backlog re-adds resolves with head and tree untouched", async () => {
  // The driver's no-op arm through real git: a HEAD ahead of mainTip whose diff reaches no
  // backlog file — every pass finds nothing, nothing amends, and the door proceeds as before.
  const root = makeRepo(tmpdir());
  const mainTip = mainSha(root);
  seedCommit(root, "more.txt", "more\n", "a non-backlog change");
  const before = headSha(root);
  await runBacklogRepairs(root, mainTip);
  assert.equal(headSha(root), before, "the driver amended a head it had nothing to repair");
  assertClean(root);
});
