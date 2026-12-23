// Pins docs/cli.md's "Read a kept patch" table row's mutating machine-checkable claims to the
// code that emits them, so a changed --drop/--apply sentence, a changed dry-run outcome or
// exit code, a changed --dry-run unknown-flag rule, or a changed dashboard-card twin breaks a
// named case instead of silently stale-ing the doc. Part 2/2 of the salvage-row pin — the
// sibling docs-cli-salvage.test.ts pins the row's read-only claims. Measured 2026-12-13
// against: cmdSalvageDrop/cmdSalvageApply in src/cli/cli-salvage-command.ts (the `dropped
// salvaged workspace patch …` and `applied salvaged workspace patch …` sentences, the `would
// apply …` preview, the DRY_RUN_FLAG extra-boolean slot through scanPositionArgs, and the
// `{ dropped }`, `{ applied }` and `{ dryRun, position, file, applies }` json),
// dropSalvagePatch in src/status/status-salvage.ts (direct children only, never reaching
// `pending/<role>/`), checkSalvagePatchForOperator/applySalvagePatchForOperator/
// salvageNotAppliedMessage/SALVAGE_APPLY_NEEDS_CHECKOUT in src/git/slot-salvage.ts (the `git
// apply --check` read behind both apply branches), the four salvage routes
// handleSalvageList/handleSalvageShow/handleSalvageApply/handleSalvageDrop in
// src/gui/gui-salvage-commands.ts, and the Settings "Salvaged patches" card in
// src/ui/gui/gui-client-settings-cards.ts. The row's behavior is pinned by cli-salvage.test.ts
// and gui-salvage.test.ts; this file pins the doc side of the same contract. Tests only; no
// behavior change.
//
// The CLI drives go through the cli() child harness, the mechanism test/cli-salvage.test.ts
// uses for this command: an in-process stdout capture also captures node --test's own event
// frames, which flush late under load into any window held across an await and break
// exact-equality and JSON.parse reads (the flake this file family quarantined 2026-12-07).
// The child's stdout pipe carries only the command's writes. The dashboard handlers run
// in-process through the fake response (test/gui-salvage.test.ts's mechanism): they answer
// through writeHead/end only, never stdout.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { makeRepo, sh, headSha, tmpdir } from "./fixtures/repo-fixtures.js";
import { OLDER_TEXT, seedSalvagePair } from "./fixtures/salvage-fixtures.js";
import { cli } from "./helpers/cli-harness.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { salvageDir, salvagePendingDir } from "../src/paths.js";
import { SALVAGE_APPLY_NEEDS_CHECKOUT, salvageNotAppliedMessage } from "../src/git/slot-salvage.js";
import {
  handleSalvageList,
  handleSalvageShow,
  handleSalvageApply,
  handleSalvageDrop,
} from "../src/gui/gui-endpoint-commands.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The "Read a kept patch" table row with its whitespace collapsed, so a claim wrapped
 * across the table's lines still matches one regex; a moved row fails the file by name. */
function rowText(): string {
  return cliDocRowText("Read a kept patch");
}

/** A one-commit repo whose file `f` holds the content OLDER_TEXT expects ("old"), with the
 * patch seeded into its salvage dir as the only kept patch — the shape cli-salvage.test.ts's
 * apply fixture uses, so the patch applies exactly to the tree the fixture left. */
function applyFixture(): { repo: string; patch: string } {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "f"), "old\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "old");
  const patch = path.join(salvageDir(repo), "a.patch");
  fs.mkdirSync(salvageDir(repo), { recursive: true });
  fs.writeFileSync(patch, OLDER_TEXT);
  return { repo, patch };
}

test("docs-cli-salvage-mutate: the row's --drop claim — deletes the Nth patch as the list numbers it, leaving every other kept patch and pending/<role>/ alone, printing the dropped sentence (or { dropped: { position, file } } with --json)", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage-mutate: the --drop sentence and scope",
    /`--drop <n>` deletes the Nth patch as the list numbers it, leaving every other kept patch and `pending\/<role>\/` alone, printing `dropped salvaged workspace patch <n>: <file>` \(or `\{ dropped: \{ position, file \} \}` with `--json`\); `--expect-file <path>` pins `--drop` and `--apply` to the file the row printed, and a position now holding another patch refuses with `salvage patch <n> is now <file> — the list changed since you read it; nothing changed`, writing nothing \(`--apply` refuses the `--dry-run` preview too\)/,
  );
  // The fixture's own inputs: a.patch (3h old) is position 1 and b.patch (30s old) position
  // 2, so position 2 addresses b.patch — derived from the seed order, not the run's output.
  const repo = makeRepo();
  const { older, newer } = seedSalvagePair(repo);
  const before = fs.statSync(older).size;
  const r = await cli(repo, "salvage", "--drop", "2");
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trimEnd(), "dropped salvaged workspace patch 2: b.patch");
  assert.equal(fs.existsSync(newer), false, "the Nth patch is deleted");
  assert.equal(fs.statSync(older).size, before, "every other kept patch is left alone");
  assert.equal(
    fs.existsSync(path.join(salvagePendingDir(repo, "feature"), "x.patch")),
    true,
    "pending/<role>/ is left alone",
  );
  // `--json` serves { dropped: { position, file } }: the dropped position and file, same scope.
  const second = makeRepo();
  const secondPair = seedSalvagePair(second);
  const j = await cli(second, "salvage", "--drop", "2", "--json");
  assert.equal(j.code, 0);
  assert.deepEqual(JSON.parse(j.stdout), { dropped: { position: 2, file: "b.patch" } });
  assert.equal(fs.existsSync(secondPair.newer), false, "the json drop deletes the same patch");
  assert.equal(fs.existsSync(secondPair.older), true, "the json drop leaves the rest alone");
});

test("docs-cli-salvage-mutate: the row's --apply claim — an unstaged-edit apply that needs a git checkout, refuses an unclean patch changing no files, never commits or deletes the patch, printing the applied sentence (or its json object)", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage-mutate: the --apply sentence and safety rules",
    /`--apply <n>` applies the Nth patch to the current checkout as unstaged edits — it needs a git checkout, refuses when the patch does not apply cleanly \(changing no files\), and never commits or deletes the patch, printing `applied salvaged workspace patch <n>: <file>` \(or `\{ applied: \{ position, file \} \}` with `--json`\)/,
  );
  // The clean apply: f gains the patch's "new" line, the edit stays unstaged, the head does
  // not move (never commits) and the patch file stays (never deletes) — every expected value
  // worked from the fixture's own patch content and git state.
  const { repo, patch } = applyFixture();
  const headBefore = headSha(repo);
  const r = await cli(repo, "salvage", "--apply", "1");
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), "applied salvaged workspace patch 1: a.patch");
  assert.equal(
    fs.readFileSync(path.join(repo, "f"), "utf8"),
    "new\n",
    "the patch's content is in the tree",
  );
  const status = sh(repo, "git", "status", "--porcelain").split("\n");
  assert.ok(status.includes(" M f"), "the edit is modified and unstaged");
  assert.equal(sh(repo, "git", "diff", "--cached"), "", "the index is untouched");
  assert.equal(headSha(repo), headBefore, "nothing was committed");
  assert.equal(fs.readFileSync(patch, "utf8"), OLDER_TEXT, "the patch is kept");
  // `--json` serves `{ applied: { position, file } }` in place of the prose line.
  const second = applyFixture();
  const j = await cli(second.repo, "salvage", "--apply", "1", "--json");
  assert.equal(j.code, 0);
  assert.deepEqual(JSON.parse(j.stdout), { applied: { position: 1, file: "a.patch" } });
  assert.equal(fs.readFileSync(path.join(second.repo, "f"), "utf8"), "new\n");
  // Needs a git checkout: the same apply in a plain directory fails with the code's own
  // checkout sentence, creating nothing.
  const plain = tmpdir("tumwater-salvage-mutate-plain-");
  try {
    const noCheckout = await cli(plain, "salvage", "--apply", "1");
    assert.equal(noCheckout.code, 1);
    assert.ok(noCheckout.stderr.includes(SALVAGE_APPLY_NEEDS_CHECKOUT), noCheckout.stderr);
    assert.equal(fs.existsSync(path.join(plain, ".tumwater")), false, "the refusal creates nothing");
  } finally {
    fs.rmSync(plain, { recursive: true, force: true });
  }
  // Refuses an unclean patch, changing no files: the branch moved under the patch, so the
  // apply's own refusal wording — the exported message, worked from the fixture's file and
  // the list position — is the refusal, and the tree and the patch are byte-identical after.
  const moved = applyFixture();
  fs.writeFileSync(path.join(moved.repo, "f"), "moved\n");
  sh(moved.repo, "git", "add", "-A");
  sh(moved.repo, "git", "commit", "-m", "move");
  const refusal = await cli(moved.repo, "salvage", "--apply", "1");
  assert.equal(refusal.code, 1);
  assert.ok(refusal.stderr.includes(salvageNotAppliedMessage("a.patch", 1)), refusal.stderr);
  assert.equal(fs.readFileSync(path.join(moved.repo, "f"), "utf8"), "moved\n", "no file changed");
  assert.equal(sh(moved.repo, "git", "status", "--porcelain"), "", "the tree is untouched");
  assert.equal(fs.readFileSync(moved.patch, "utf8"), OLDER_TEXT, "the patch is kept");
});

test("docs-cli-salvage-mutate: the row's --dry-run claim — the git apply --check question alone, writing nothing: would apply … and exit 0 when the patch fits, the apply's refusal and exit 1 when it no longer does, and the { dryRun, position, file, applies } json exiting 1 when applies is false", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage-mutate: the --dry-run outcomes and json",
    /`--apply <n> --dry-run` asks the apply's `git apply --check` question alone and writes nothing — it needs a git checkout, prints `would apply …` and exits 0 when the patch fits \("nothing was written"\), and fails \(exit 1\) with the apply's refusal when it no longer does \("no files were changed"\), with `--json` printing `\{ dryRun: true, position, file, applies \}` and exiting 1 when `applies` is false/,
  );
  // The "git apply --check question alone" is checkSalvagePatchForOperator's read — the same
  // question the real apply runs first, so the two cannot disagree — and the preview branch
  // asks it through the DRY_RUN_FLAG slot scanPositionArgs carries only on --apply.
  assert.match(
    fileUnder(ROOT, "src/git/slot-salvage.ts"),
    /gitTryStarted\(root, "apply", "--check"/,
    "the preview asks the apply's git apply --check question",
  );
  assert.match(
    fileUnder(ROOT, "src/cli/cli-salvage-command.ts"),
    /scanPositionArgs\(withoutExpect, "--apply", "--apply 2", \[DRY_RUN_FLAG\.names\[0\]!\]\)/,
    "the apply branch carries the --dry-run boolean slot",
  );
  // The fitting preview: the would-apply sentence, exit 0, and nothing written — the tracked
  // file, the tree, the index, the head and the patch are all byte-identical after.
  const { repo, patch } = applyFixture();
  const headBefore = headSha(repo);
  const treeBefore = sh(repo, "git", "status", "--porcelain");
  const indexBefore = sh(repo, "git", "diff", "--cached");
  const preview = await cli(repo, "salvage", "--apply", "1", "--dry-run");
  assert.equal(preview.code, 0);
  assert.equal(
    preview.stdout.trim(),
    "would apply salvaged workspace patch 1: a.patch — applies cleanly to this checkout; nothing was written",
  );
  assert.equal(fs.readFileSync(path.join(repo, "f"), "utf8"), "old\n", "the tracked file is untouched");
  assert.equal(sh(repo, "git", "status", "--porcelain"), treeBefore, "the working tree is untouched");
  assert.equal(sh(repo, "git", "diff", "--cached"), indexBefore, "the index is untouched");
  assert.equal(headSha(repo), headBefore, "no commit was made");
  assert.equal(fs.readFileSync(patch, "utf8"), OLDER_TEXT, "the patch is kept");
  // `--json` serves { dryRun: true, position, file, applies } on the fitting outcome, exit 0.
  const jsonFit = await cli(repo, "salvage", "--apply", "1", "--dry-run", "--json");
  assert.equal(jsonFit.code, 0);
  assert.deepEqual(JSON.parse(jsonFit.stdout), {
    dryRun: true,
    position: 1,
    file: "a.patch",
    applies: true,
  });
  // The no-longer-fitting preview: the branch moved under the patch, so the preview fails
  // with the apply's own refusal wording and exit 1 — and --json reports applies: false,
  // exiting 1. Neither writes anything.
  fs.writeFileSync(path.join(repo, "f"), "moved\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "move");
  const stale = await cli(repo, "salvage", "--apply", "1", "--dry-run");
  assert.equal(stale.code, 1);
  assert.ok(stale.stderr.includes(salvageNotAppliedMessage("a.patch", 1)), stale.stderr);
  assert.equal(fs.readFileSync(path.join(repo, "f"), "utf8"), "moved\n", "the refusal writes nothing");
  const jsonStale = await cli(repo, "salvage", "--apply", "1", "--dry-run", "--json");
  assert.equal(jsonStale.code, 1);
  assert.deepEqual(JSON.parse(jsonStale.stdout), {
    dryRun: true,
    position: 1,
    file: "a.patch",
    applies: false,
  });
  assert.equal(fs.readFileSync(patch, "utf8"), OLDER_TEXT, "the patch is kept");
});

test("docs-cli-salvage-mutate: the row's --dry-run unknown-flag claim — refused on the list, --show and --drop, changing nothing", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage-mutate: the --dry-run unknown-flag rule",
    /`--dry-run` is an unknown flag on the list, `--show` and `--drop`/,
  );
  const repo = makeRepo();
  const { older, newer } = seedSalvagePair(repo);
  const before = [fs.statSync(older).size, fs.statSync(newer).size];
  const cases = [
    { args: ["--dry-run"], named: "the list" },
    { args: ["--show", "1", "--dry-run"], named: "--show" },
    { args: ["--drop", "1", "--dry-run"], named: "--drop" },
  ];
  for (const { args, named } of cases) {
    const r = await cli(repo, "salvage", ...args);
    assert.equal(r.code, 1, args.join(" "));
    assert.ok(r.stderr.includes("--dry-run"), `the refusal on ${named} names --dry-run`);
  }
  assert.deepEqual(
    [fs.statSync(older).size, fs.statSync(newer).size],
    before,
    "a refused preview deletes and writes no patch",
  );
});

test("docs-cli-salvage-mutate: the row's dashboard-card claim — the Settings Salvaged-patches card's View/Apply/Drop twins of --show/--apply/--drop, listing the same kept patches and reading the same --show", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage-mutate: the dashboard-card twin claim",
    /the dashboard's Settings "Salvaged patches" card lists the same kept patches and offers a per-patch View that reads the same `--show` \(the same header, diffstat and patch text, in place in the card\), and a per-patch Apply and Drop that run the same `--apply`\/`--drop` operations and, like them, never commit or delete a patch on apply/,
  );
  // The card's three per-row buttons, each keyed to its row's list position, and the two
  // action tails: a confirmed click posts { position } to /api/salvage-<action>, and the View
  // reads /api/salvage-show — the endpoints the CLI's --show/--apply/--drop twin below.
  const cards = fileUnder(ROOT, "src/ui/gui/gui-client-settings-cards.ts");
  for (const action of ["view", "apply", "drop"]) {
    assert.match(
      cards,
      new RegExp(`data-action='salvage-${action}' data-position='" \\+ p\\.position \\+ "'>`),
      `the card's per-row ${action} button carries its row's position`,
    );
  }
  assert.match(
    cards,
    /postSetting\("\/api\/salvage-" \+ action, \{ position: Number\(position\) \}/,
    "the card's Apply/Drop post the row's position to the salvage endpoint",
  );
  assert.match(
    cards,
    /"\/api\/salvage-show"/,
    "the card's View reads the salvage-show endpoint",
  );
  // The handlers' default operations are the CLI's own domain functions, so the card runs the
  // same --apply/--drop operations (the injection points exist only for tests).
  const routes = fileUnder(ROOT, "src/gui/gui-salvage-commands.ts");
  assert.match(
    routes,
    /apply: \(root: string, file: string\) => Promise<boolean> = applySalvagePatchForOperator/,
    "the apply handler defaults to the CLI's apply operation",
  );
  assert.match(
    routes,
    /drop: \(root: string, file: string\) => boolean = dropSalvagePatch/,
    "the drop handler defaults to the CLI's drop operation",
  );
  // The list twin: the handler answers the same kept patches the CLI list numbers — the
  // fixture's own pair, oldest first under the seed order, each row carrying the prune clause
  // the CLI's list prints.
  const listed = makeRepo();
  seedSalvagePair(listed);
  const list = await captureJson((res) => handleSalvageList(new URLSearchParams(), res, listed));
  assert.equal(list.captured.status, 200);
  const rows = (list.data as { patches: Array<{ position: number; file: string; prune: string }>; total: number }).patches;
  assert.deepEqual(
    rows.map((p) => [p.position, p.file]),
    [[1, "a.patch"], [2, "b.patch"]],
    "the card lists the same kept patches under the same numbers",
  );
  for (const p of rows) assert.ok(p.prune.length > 0, `row ${p.position} carries a prune clause`);
  // The View twin: the show handler answers the same fields --show --json prints for that
  // position — the exact patch text and the diffstat worked from the seeded patch's one
  // changed file and one swapped line.
  const shown = await captureJson((res) =>
    handleSalvageShow(new URLSearchParams({ position: "1" }), res, listed),
  );
  assert.equal(shown.captured.status, 200);
  const detail = shown.data as { position: number; file: string; stat: string | null; patch: string };
  assert.equal(detail.position, 1);
  assert.equal(detail.file, "a.patch");
  assert.equal(detail.patch, OLDER_TEXT, "the exact patch text");
  assert.equal(
    detail.stat,
    " f |    2 +-\n 1 file changed, 1 insertion(+), 1 deletion(-)",
    "the diffstat of the seeded one-line swap",
  );
});

test("docs-cli-salvage-mutate: the row's dashboard-card claim, operational half — the card's Apply/Drop run the same --apply/--drop operations and never commit or delete a patch on apply", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-salvage-mutate: the card's apply/drop operations",
    /a per-patch Apply and Drop that run the same `--apply`\/`--drop` operations and, like them, never commit or delete a patch on apply/,
  );
  // The apply twin, driven through the handler's default operation (the real
  // applySalvagePatchForOperator): the patch lands as unstaged edits, the head does not move,
  // and the patch file stays — never commits or deletes on apply.
  const { repo, patch } = applyFixture();
  const headBefore = headSha(repo);
  const applied = await captureJson((res) =>
    handleSalvageApply(fakeReq(JSON.stringify({ position: 1 })), res, repo),
  );
  assert.equal(applied.captured.status, 200);
  const appliedData = applied.data as { ok: boolean; applied?: { position: number; file: string }; message: string };
  assert.equal(appliedData.ok, true);
  assert.deepEqual(appliedData.applied, { position: 1, file: "a.patch" });
  assert.equal(appliedData.message, "applied salvaged workspace patch 1: a.patch");
  assert.equal(fs.readFileSync(path.join(repo, "f"), "utf8"), "new\n", "the patch's content is in the tree");
  assert.ok(
    sh(repo, "git", "status", "--porcelain").split("\n").includes(" M f"),
    "the edit is modified and unstaged",
  );
  assert.equal(headSha(repo), headBefore, "no commit was made");
  assert.equal(fs.readFileSync(patch, "utf8"), OLDER_TEXT, "the applied patch is kept");
  // The drop twin, driven through the handler's default operation (the real dropSalvagePatch):
  // the Nth patch goes, every other kept patch and pending/<role>/ stay.
  const dropping = makeRepo();
  const { older, newer } = seedSalvagePair(dropping);
  const dropped = await captureJson((res) =>
    handleSalvageDrop(fakeReq(JSON.stringify({ position: 2 })), res, dropping),
  );
  assert.equal(dropped.captured.status, 200);
  const droppedData = dropped.data as { ok: boolean; dropped?: { position: number; file: string }; message: string };
  assert.equal(droppedData.ok, true);
  assert.deepEqual(droppedData.dropped, { position: 2, file: "b.patch" });
  assert.equal(droppedData.message, "dropped salvaged workspace patch 2: b.patch");
  assert.equal(fs.existsSync(newer), false, "the Nth patch is deleted");
  assert.equal(fs.existsSync(older), true, "the other kept patch stays");
  assert.equal(
    fs.existsSync(path.join(salvagePendingDir(dropping, "feature"), "x.patch")),
    true,
    "pending/<role>/ stays",
  );
});
