// Pins docs/cli.md's "Read a kept patch" table row's read-only machine-checkable claims to the
// code that emits them, so a changed list row format, empty-dir or grep miss sentence, prune
// phrasing, follow cadence or --json refusal, or --show diffstat/verbatim rule breaks a named
// case instead of silently stale-ing the doc. Part 1/2 of the salvage-row pin — the sibling
// docs-cli-salvage-mutate.test.ts pins the row's mutating claims and the dashboard card.
// Measured 2026-12-13 against: cmdSalvage's readSalvageRows/renderSalvageRows row format, the
// kept-for-you and grep-miss sentences, the sayJsonOrRender { patches } payload and the
// followView wiring in src/cli/cli-salvage-command.ts, cmdSalvageShow's header/saved/diffstat/
// verbatim shape, collectSalvagePatches/grepSalvagePatches/readSalvagePatch/salvagePatchAt in
// src/status/status-salvage.ts, salvagePatchStat in src/git/slot-salvage.ts, formatAge and
// prunePhrase (the sessionRetentionDays: 0 retention-off rule) in src/text/datetime.ts, and
// followView's FOLLOW_VIEW_INTERVAL_MS and parent-death watch in src/follow.ts. The row's
// behavior is pinned by cli-salvage.test.ts, cli-salvage-follow.test.ts and gui-salvage.test.ts;
// this file pins the doc side of the same contract. Tests only; no behavior change.
//
// The list/--show/--grep drives go through the cli() child harness, the mechanism
// test/cli-salvage.test.ts uses for this command: an in-process stdout capture stub also
// captures the node --test runner's own event frames, which flush late under load into any
// window held across an await and break exact-equality and JSON.parse reads (the flake this
// file family quarantined 2026-12-07). The child's stdout pipe carries only the command's
// writes. The one in-process drive is the follow test's mock clock (cli-salvage-follow.test.ts's
// shape), whose assertions count frames and match substrings, never raw lengths.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { makeRepo, writeConfig, tmpdir } from "./fixtures/repo-fixtures.js";
import { OLDER_TEXT, NEWER_TEXT, seedSalvage, seedSalvagePair } from "./fixtures/salvage-fixtures.js";
import { captureStdout } from "./helpers/exit-capture.js";
import { cli } from "./helpers/cli-harness.js";
import { sleep } from "./helpers/wait.js";
import { salvageDir } from "../src/paths.js";
import { cmdSalvage } from "../src/cli/cli-salvage-command.js";
import { prunePhrase } from "../src/text/datetime.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The "Read a kept patch" table row with its whitespace collapsed, so a claim wrapped
 * across the table's lines still matches one regex; a moved row fails the file by name. */
function rowText(): string {
  return cliDocRowText("Read a kept patch");
}

test("docs-cli-salvage: the row's list claim is renderSalvageRows' position-ordered rows naming file, saved-ago, size and the deadline from the patch's own age and the configured window", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage: the list's row format",
    /oldest first, each naming its file, how long ago it was saved, its size and the session retention deadline it goes at/,
  );
  quotedClaim(
    row,
    "docs-cli-salvage: the deadline's window",
    /each row names it from that patch's own age and the live `sessionRetentionDays` window/,
  );
  const repo = makeRepo();
  const { older, newer } = seedSalvagePair(repo);
  writeConfig(repo, { sessionRetentionDays: 1 });
  const r = await cli(repo, "salvage");
  assert.equal(r.code, 0);
  const lines = r.stdout.trimEnd().split("\n");
  // The fixture's own inputs: a.patch is 3h old and b.patch 30s old, so oldest-first puts a at
  // position 1 and b at 2; each row's size is the file's own byte count; the ages are the
  // seeded ages floored to whole minutes (formatAge): 3h stays 3h, 30s floors to 0m.
  assert.equal(lines[0], "salvaged workspace patches: 2");
  assert.equal(
    lines[1],
    `1. a.patch — saved 3h ago, ${fs.statSync(older).size} B, prune deadline in 21h`,
  );
  assert.equal(
    lines[2],
    `2. b.patch — saved 0m ago, ${fs.statSync(newer).size} B, prune deadline in 1d`,
  );
  // The deadlines are worked from the seeded ages and the configured window, not copied:
  // a 24h window minus a's 3h age is 21h (hour bucket); b's 23h59m30s rounds to 24h and so
  // reads in the day bucket as 1d (humanSeconds' rounding rule). The row's phrase is
  // prunePhrase over the patch's own stamp and the configured window — the same
  // sessionRetentionDays the pruner reads — producing exactly what the row printed.
  assert.equal(prunePhrase(fs.statSync(older).mtimeMs, 1, Date.now()), "prune deadline in 21h");
});

test("docs-cli-salvage: the row's retention-off claim is prunePhrase's sessionRetentionDays: 0 rule — no deadline, never pruned", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage: the retention-off rule",
    /so `sessionRetentionDays: 0` prints that retention is off and the patch is never pruned/,
  );
  const repo = makeRepo();
  const { older, newer } = seedSalvagePair(repo);
  writeConfig(repo, { sessionRetentionDays: 0 });
  const r = await cli(repo, "salvage");
  assert.equal(r.code, 0);
  // The phrase is the row's own claim made literal: retention off, the patch never pruned —
  // no row invents a deadline while the window is off.
  assert.ok(
    r.stdout.includes(`1. a.patch — saved 3h ago, ${fs.statSync(older).size} B, retention is off, so this patch is never pruned`),
    r.stdout,
  );
  assert.ok(
    r.stdout.includes(`2. b.patch — saved 0m ago, ${fs.statSync(newer).size} B, retention is off, so this patch is never pruned`),
    r.stdout,
  );
  assert.doesNotMatch(r.stdout, /prune deadline/, "no row names a deadline while retention is off");
});

test("docs-cli-salvage: the row's empty-dir claim is renderSalvageRows' kept-for-you sentence, verbatim", async () => {
  const row = rowText();
  const claim = quotedClaim(row, "docs-cli-salvage: the empty-dir sentence", /an empty dir prints `([^`]+)`/);
  const repo = makeRepo();
  const r = await cli(repo, "salvage");
  assert.equal(r.code, 0);
  // The emitted sentence is the doc's quoted sentence, byte for byte: either side changing
  // fails here, naming the row's claim.
  assert.equal(r.stdout.trim(), claim[1]);
  assert.equal(fs.existsSync(salvageDir(repo)), false, "the empty line reads a missing dir, which stays missing");
});

test("docs-cli-salvage: the row's --json claim is sayJsonOrRender's { patches: [...] } payload carrying position, file, savedAt, bytes and prune", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage: the --json shape",
    /`--json` prints the same patches as `{ patches: \[\.\.\.\] }`, each with `position`, `file`, `savedAt`, `bytes` and `prune`/,
  );
  const repo = makeRepo();
  const { older, newer } = seedSalvagePair(repo);
  writeConfig(repo, { sessionRetentionDays: 7 });
  const r = await cli(repo, "salvage", "--json");
  assert.equal(r.code, 0);
  const payload = JSON.parse(r.stdout) as { patches: { position: number; file: string; savedAt: number; bytes: number; prune: string }[] };
  assert.deepEqual(Object.keys(payload), ["patches"], "the document is { patches: [...] } and nothing else");
  assert.equal(payload.patches.length, 2);
  const [first, second] = payload.patches;
  // The fixture's own inputs: oldest first (a 3h, b 30s), positions 1-based in list order, and
  // each patch's savedAt and bytes are its file's own stat — the stamp the fixture set and the
  // file's size.
  assert.deepEqual(
    Object.keys(first!).sort(),
    ["bytes", "file", "position", "prune", "savedAt"],
    "each patch carries exactly the row's five fields",
  );
  assert.equal(first!.position, 1);
  assert.equal(first!.file, "a.patch");
  assert.equal(first!.savedAt, fs.statSync(older).mtimeMs);
  assert.equal(first!.bytes, fs.statSync(older).size);
  assert.equal(second!.position, 2);
  assert.equal(second!.file, "b.patch");
  assert.equal(second!.savedAt, fs.statSync(newer).mtimeMs);
  assert.ok(second!.savedAt > first!.savedAt, "oldest first");
  assert.equal(second!.bytes, fs.statSync(newer).size);
  // The prune clause is the deadline phrase for the patch's own age under the configured
  // window: 7d minus a's 3h age rounds to 7d in the day bucket.
  assert.equal(first!.prune, "prune deadline in 7d");
});

test("docs-cli-salvage: the row's --grep claim is grepSalvagePatches' case-insensitive name-or-text filter keeping whole-list numbers --show still addresses", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage: the --grep rule",
    /`--grep <text>` keeps only the patches whose file name or patch text contains the text, case-insensitively, each under its whole-list number so `--show <n>` still addresses the same patch/,
  );
  const repo = makeRepo();
  seedSalvage(repo, [
    { name: "a.patch", ageMs: 3 * 3600_000, text: OLDER_TEXT },
    { name: "mid.patch", ageMs: 2 * 3600_000, text: "Mid PATCH body\n" },
    { name: "z.patch", ageMs: 3600_000, text: "zzz body\n" },
  ]);
  // A file-name match in any case keeps the patch under its whole-list number: mid is 2 of 3.
  const byName = await cli(repo, "salvage", "--grep", "MID");
  assert.equal(byName.code, 0);
  assert.match(byName.stdout, /salvaged workspace patches: 1/);
  assert.match(byName.stdout, /^2\. mid\.patch — saved 2h ago/m);
  assert.doesNotMatch(byName.stdout, /a\.patch|z\.patch/, "non-matching patches never print");
  // A patch-text match in any case keeps the patch too: "OLD" hits OLDER_TEXT's "-old" line.
  const byText = await cli(repo, "salvage", "--grep", "OLD");
  assert.equal(byText.code, 0);
  assert.match(byText.stdout, /salvaged workspace patches: 1/);
  assert.match(byText.stdout, /^1\. a\.patch — saved 3h ago/m);
  // The kept number is the whole-list one: --show 2 addresses mid.patch, the patch --grep MID
  // kept under number 2.
  const addressed = await cli(repo, "salvage", "--show", "2");
  assert.equal(addressed.code, 0);
  assert.ok(addressed.stdout.startsWith("salvaged workspace patch 2: mid.patch\n"), addressed.stdout);
  assert.ok(addressed.stdout.includes("Mid PATCH body"), addressed.stdout);
});

test("docs-cli-salvage: the row's grep miss sentence, and the empty-dir rule under --grep", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage: the grep miss sentence",
    /a non-empty dir where nothing matches prints `no salvaged workspace patches match "<pattern>"` while an empty dir keeps `no salvaged workspace patches are kept for you`/,
  );
  const repo = makeRepo();
  seedSalvage(repo, [{ name: "a.patch", ageMs: 3600_000 }]);
  // The miss sentence is the filter's line: the dir is non-empty, nothing matched, and the
  // pattern is named back verbatim.
  const miss = await cli(repo, "salvage", "--grep", "nomatch");
  assert.equal(miss.code, 0);
  assert.equal(miss.stdout.trim(), 'no salvaged workspace patches match "nomatch"');
  // A genuinely empty dir keeps the kept-for-you sentence even under --grep.
  const empty = await cli(makeRepo(), "salvage", "--grep", "x");
  assert.equal(empty.code, 0);
  assert.equal(empty.stdout.trim(), "no salvaged workspace patches are kept for you");
});

test("docs-cli-salvage: the row's follow claim — a couple-of-seconds repaint re-reading the dir and the live window each frame, ending at the parent's death", async (t) => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage: the follow cadence",
    /`-f\/--follow` repaints the list every couple of seconds until Ctrl\+C or the process that started it exits/,
  );
  quotedClaim(
    row,
    "docs-cli-salvage: the per-frame re-read",
    /re-reading `\.tumwater\/salvage\/` each frame so a patch a run keeps while the operator watches appears in the next repaint/,
  );
  const repo = makeRepo();
  seedSalvagePair(repo);
  // Match the death watch's expected ppid the way test/docs-cli-diff.test.ts does (the suite
  // runner's suiteEnv deletes the supervisor mark); flipping the value away ends the follow.
  const expected = process.env.TUMWATER_SUPERVISOR_PID
    ? Number(process.env.TUMWATER_SUPERVISOR_PID)
    : 4242;
  const parent = { value: expected };
  t.mock.timers.enable({ apis: ["setInterval"] });
  const cap = captureStdout();
  let done = false;
  let failure: unknown = null;
  // The default cadence, with no intervalMs seam override: followView's own
  // FOLLOW_VIEW_INTERVAL_MS — the row's "couple of seconds" is that one constant.
  const promise = cmdSalvage(repo, ["-f"], { ppid: () => parent.value, tty: false }).then(
    () => (done = true),
    (err: unknown) => {
      failure = err;
      done = true;
    },
  );
  try {
    // Wait in real time for the first frame (rendered from microtasks, before the mock-clock
    // intervals exist) — the bound depends on the render, not the cadence.
    const heading = /salvaged workspace patches:/g;
    const headings = (out: string): number => (out.match(heading) ?? []).length;
    let out = cap.out();
    for (let i = 0; i < 3000 && headings(out) < 1 && !done; i++) {
      await sleep(10);
      out = cap.out();
    }
    assert.ok(headings(out) >= 1, "the first frame renders");
    // Frame 1 under the default window: a.patch is 3h old, so its deadline is 7d − 3h =
    // 6.875d out, which the day bucket rounds to 7d.
    assert.ok(out.includes("1. a.patch — saved 3h ago"), out);
    assert.ok(out.includes("prune deadline in 7d"), out);
    // Frame ends are read in the same turn they are captured (no await sits between a read
    // and the next tick), so the slices below are exactly one frame each.
    const frameOneEnd = cap.out().length;
    // The couple-of-seconds cadence: no repaint before 2000 ms have elapsed, one at 2000.
    t.mock.timers.tick(1999); // retired-name-ok: node:test mock clock
    assert.equal(headings(cap.out()), 1, "no repaint before the 2000 ms interval elapses");
    // The live window: rewriting tumwater.json between frames flips the prune phrase — the
    // frame re-reads the config, so sessionRetentionDays: 0 prints retention off.
    writeConfig(repo, { sessionRetentionDays: 0 });
    t.mock.timers.tick(1); // retired-name-ok: node:test mock clock
    const frameTwo = cap.out().slice(frameOneEnd);
    assert.ok(frameTwo.includes("retention is off, so this patch is never pruned"), frameTwo);
    assert.doesNotMatch(frameTwo, /prune deadline in/, "the flip replaced the deadline, it did not stack");
    const frameTwoEnd = cap.out().length;
    // The per-frame dir re-read: a patch kept between frames appears in the next repaint.
    fs.writeFileSync(path.join(salvageDir(repo), "c.patch"), "kept while watching\n");
    t.mock.timers.tick(1999); // retired-name-ok: node:test mock clock
    assert.equal(headings(cap.out()), 2, "still one repaint per 2000 ms");
    t.mock.timers.tick(1); // retired-name-ok: node:test mock clock
    const frameThree = cap.out().slice(frameTwoEnd);
    assert.ok(frameThree.includes("salvaged workspace patches: 3"), frameThree);
    assert.ok(frameThree.includes("3. c.patch — saved 0m ago"), frameThree);
    // The parent-death ending: the watch's poll fires, the follow resolves, and nothing
    // repaints once it has.
    parent.value = 1;
    t.mock.timers.tick(5000); // retired-name-ok: node:test mock clock
    await promise;
    assert.ok(done, "the follow resolves at its parent's death");
    assert.equal(failure, null, "the parent-death ending never rejects the follow");
    const settled = cap.out();
    t.mock.timers.tick(60_000); // retired-name-ok: node:test mock clock
    assert.equal(cap.out(), settled, "nothing prints after the follow ended");
  } finally {
    // The death watch polls at the default 5 s cadence (no intervalMs seam here), so the
    // cleanup tick must clear that gap or a failed assertion above would hang the await.
    parent.value = 1;
    t.mock.timers.tick(60_000); // retired-name-ok: node:test mock clock
    try {
      await promise;
    } catch {
      // The follow failed; whatever it printed is already captured. Nothing to rethrow here.
    }
    t.mock.timers.reset();
    cap.restore();
  }
});

test("docs-cli-salvage: the row's follow --json refusal and its --grep composition", async () => {
  const row = rowText();
  quotedClaim(row, "docs-cli-salvage: the follow refusals", /composing with `--grep`, and it refuses `--json`/);
  const repo = makeRepo();
  seedSalvage(repo, [{ name: "a.patch", ageMs: 3 * 3600_000 }]);
  // The refusal fires in parseFollowFlag before any frame: exit 1, the shared rival sentence,
  // and no salvage frame on stdout.
  const r = await cli(repo, "salvage", "-f", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /salvage --json prints one document; -f\/--follow repaints a live view/);
  assert.doesNotMatch(r.stdout, /salvaged workspace patches/, "no frame before the refusal");
  // The composition: the follow frame is renderSalvageRows(readSalvageRows()) — the same
  // per-frame read the --grep filter runs inside, so a followed list stays filtered under
  // whole-list numbers (the behavior test/cli-salvage-follow.test.ts drives at 5 ms).
  const command = fileUnder(ROOT, "src/cli/cli-salvage-command.ts");
  assert.match(command, /await followView\(\(\) => renderSalvageRows\(readSalvageRows\(\)\), seams\);/);
  assert.match(command, /grepSalvagePatches\(root, full, pattern\)/);
});

test("docs-cli-salvage: the row's --show claim — header, saved line, diffstat when the patch is a valid diff and omitted otherwise, verbatim text, read-only in a plain dir", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage: the --show full-patch rule",
    /`--show <n>` prints the Nth patch as the list numbers it, in full — a header naming the position and file, the saved-ago and size line, git's per-file diffstat \(`git apply --stat`\) when the patch is a valid diff \(omitted otherwise\), then the patch text verbatim/,
  );
  quotedClaim(row, "docs-cli-salvage: the --show no-ready-repo stance", /read-only, needing no ready repo, like the list/);
  const repo = makeRepo();
  const { older, newer } = seedSalvagePair(repo);
  const before = [fs.statSync(older).size, fs.statSync(newer).size];
  // a.patch is OLDER_TEXT, a valid single-file diff (f: one line swapped), so `git apply
  // --stat` sums to ` f |    2 +-` and ` 1 file changed, 1 insertion(+), 1 deletion(-)` —
  // worked from the seeded patch's one changed file and one swapped line, not copied from output.
  const shown = await cli(repo, "salvage", "--show", "1");
  assert.equal(shown.code, 0);
  assert.equal(
    shown.stdout,
    "salvaged workspace patch 1: a.patch\nsaved 3h ago, " + fs.statSync(older).size + " B\n"
      + " f |    2 +-\n"
      + " 1 file changed, 1 insertion(+), 1 deletion(-)\n"
      + OLDER_TEXT + "\n",
  );
  // b.patch holds NEWER_TEXT, not a diff git can parse: the stat line is omitted, and the
  // output is exactly the header, the saved line and the patch text verbatim.
  const plain = await cli(repo, "salvage", "--show", "2");
  assert.equal(plain.code, 0);
  assert.equal(plain.stdout, "salvaged workspace patch 2: b.patch\nsaved 0m ago, " + fs.statSync(newer).size + " B\n" + NEWER_TEXT + "\n");
  assert.deepEqual([fs.statSync(older).size, fs.statSync(newer).size], before, "--show never writes a patch");
  // Needing no ready repo: the same read in a plain directory, no git anywhere — the salvage
  // dir's own fixture plus the read-only stance carry it.
  const plainDir = tmpdir();
  const seeded = seedSalvage(plainDir, [{ name: "a.patch", ageMs: 3 * 3600_000, text: OLDER_TEXT }]);
  const plainBefore = fs.statSync(seeded["a.patch"]!).size;
  const noRepo = await cli(plainDir, "salvage", "--show", "1");
  assert.equal(noRepo.code, 0);
  assert.ok(noRepo.stdout.startsWith("salvaged workspace patch 1: a.patch\nsaved 3h ago, "), noRepo.stdout);
  assert.ok(noRepo.stdout.includes(" f |    2 +-"), noRepo.stdout);
  assert.ok(noRepo.stdout.endsWith(OLDER_TEXT + "\n"), noRepo.stdout);
  assert.equal(fs.statSync(seeded["a.patch"]!).size, plainBefore, "the plain-dir read changed no bytes");
});

test("docs-cli-salvage: the row's --show --json claim — the patch's object naming position, file, savedAt, bytes, the diffstat as stat (null when not a valid diff) and the exact patch text as patch", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage: the --show --json shape",
    /`--show <n> --json` prints that patch's object — `position`, `file`, `savedAt`, `bytes`, the diffstat as `stat` \(null when it is not a valid diff\) and the exact patch text as `patch`/,
  );
  const repo = makeRepo();
  const { older } = seedSalvagePair(repo);
  const withStat = await cli(repo, "salvage", "--show", "1", "--json");
  assert.equal(withStat.code, 0);
  const statPayload = JSON.parse(withStat.stdout) as { position: number; file: string; savedAt: number; bytes: number; stat: string | null; patch: string };
  assert.equal(statPayload.position, 1);
  assert.equal(statPayload.file, "a.patch");
  assert.equal(statPayload.savedAt, fs.statSync(older).mtimeMs);
  assert.equal(statPayload.bytes, fs.statSync(older).size);
  // The stat is the same diffstat the text view prints, trimmed: worked from the seeded
  // patch's one changed file and one swapped line.
  assert.equal(statPayload.stat, " f |    2 +-\n 1 file changed, 1 insertion(+), 1 deletion(-)");
  assert.equal(statPayload.patch, OLDER_TEXT, "the exact patch text, verbatim");
  assert.deepEqual(
    Object.keys(statPayload).sort(),
    ["bytes", "file", "patch", "position", "savedAt", "stat"],
    "the object is the patch's fields and nothing else",
  );
  const noStat = await cli(repo, "salvage", "--show", "2", "--json");
  assert.equal(noStat.code, 0);
  const nullPayload = JSON.parse(noStat.stdout) as { position: number; file: string; stat: string | null; patch: string };
  assert.equal(nullPayload.position, 2);
  assert.equal(nullPayload.file, "b.patch");
  assert.equal(nullPayload.stat, null, "a non-diff patch carries no stat");
  assert.equal(nullPayload.patch, NEWER_TEXT, "the exact patch text, verbatim");
});

test("docs-cli-salvage: the row's usage line names the --expect-file guard on --drop and --apply", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage: the usage line's --expect-file slots",
    /`tumwater salvage \[-f\/--follow\] \[--grep <text>\] \[--show <n>\] \[--drop <n> \[--expect-file <path>\]\] \[--apply <n> \[--dry-run\] \[--expect-file <path>\]\] \[--json\]`/,
  );
});
