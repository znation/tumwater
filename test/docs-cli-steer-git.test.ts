// Pins docs/cli.md's "Steer the project" table row's operator-git-verb segment — the revert
// forms, the land lock/replay rules and the brief replacement contract — to the code that
// emits them, so a changed stamp, refusal sentence, json field or lock behavior breaks a named
// case instead of silently stale-ing the doc. Emitters measured: cmdRevert in
// src/cli/cli-revert-command.ts (its lock, branch guard and fail-closed ref/conflict handling in
// src/operator/operator-revert.ts), cmdSteer in src/cli/cli-land-command.ts (its lock, refusals
// and replay in src/operator/operator-land.ts), cmdBrief in src/cli/cli-brief-command.ts (its
// replacement checks in src/brief/brief-edit.ts), the dashboard's History drill-down revert
// control in src/ui/gui/gui-client-history-detail.ts and the Settings view's Brief card in
// src/ui/gui/gui-client-settings-cards.ts (both driving the /api/revert and /api/brief routes in
// src/gui/gui-operator-commands.ts, which call the same revertMergedCommit/previewRevert and
// editBriefText cores the CLI calls). Part 1/4 of the row's pin; the siblings pin the row's
// prompt-inbox family and its backlog filing/list/mutation verbs. The behavior side of these
// commands is pinned without the doc by test/cli-operators-revert.test.ts,
// test/cli-land-command.test.ts, test/cli-brief-command.test.ts, test/brief.test.ts and
// test/operator-revert.test.ts / test/operator-land.test.ts; this file pins the doc side of the
// same contract and the doc-to-emitter link, deriving every expected value from the row text or
// the fixture's own commits — never from the emitter's output and never by importing the
// emitter's constants. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { initProject } from "../src/init/init.js";
import { CLI, cli, cliWithEnv } from "./helpers/cli-harness.js";
import { commitIn, headSha, initializedRepo, makeRepo, seedCommit, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { clientScope, iconStub } from "./helpers/gui-client-scope.js";

// --- the row and its git-verb segment ---

/** The clause that ends the row's git-verb segment: everything before it is the revert/land/
 * brief claims this file pins; the prompt-inbox family after it belongs to part 2/4. */
const PROMPT_CLAUSE = '`tumwater prompt "prefer no third-party deps"`';

/** The row's git-verb segment, whitespace-collapsed: from the row's start up to the prompt
 * clause. A moved or renamed prompt clause fails by name so the slice cannot silently widen. */
function gitSegment(): string {
  const row = cliDocRowText("Steer the project");
  const end = row.indexOf(PROMPT_CLAUSE);
  assert.ok(end > 0, `the Steer the project row no longer carries ${PROMPT_CLAUSE} ending the git-verb segment`);
  return row.slice(0, end);
}

/** quotedClaim plus the backticked field tokens of the match's captured list, so a json field
 * pin reads the row's own enumeration instead of a copy of it. */
function quotedFieldList(segment: string, label: string, pattern: RegExp): string[] {
  const match = quotedClaim(segment, label, pattern);
  const list = match[1];
  assert.ok(list !== undefined, `${label}: the row's field list did not capture`);
  return (list.match(/`[^`]+`/g) ?? []).map((token) => token.slice(1, -1));
}

// --- doc-side claims: the row says what the emitters must do ---

test("the row names the three revert forms and the Revert commit stamp under the primary-worktree lock", () => {
  const segment = gitSegment();
  quotedClaim(segment, "docs cli.md Steer row: the three revert forms and the stamp",
    /`tumwater revert <sha>` reverts one merged change on main, committing its inverse as `tumwater\(operator\): Revert <short sha>` under the primary-worktree lock/);
  quotedClaim(segment, "docs cli.md Steer row: the run forms resolve the commit that run merged as",
    /`tumwater revert <role> <n>` and `tumwater revert <role> --last` revert the commit that run merged as/);
  quotedClaim(segment, "docs cli.md Steer row: a run that did not merge is refused",
    /a run that did not merge is refused/);
  quotedClaim(segment, "docs cli.md Steer row: the run forms resolve the sha history names",
    /\(the sha `history <role> <n>` names; `--last` is the run `history <role> --last` shows, and a run that did not merge is refused\)/);
});

test("the row's redo-by-role line names the stamped role and is left out for operator, harness and hand-made commits", () => {
  const segment = gitSegment();
  quotedClaim(segment, "docs cli.md Steer row: the redo-by-role line",
    /the output names the role from the reverted commit's `tumwater\(<role>\):` stamp as the one that may redo the work, and leaves that line out for operator, harness and hand-made commits/);
});

test("the row names the four revert refusals", () => {
  const segment = gitSegment();
  quotedClaim(segment, "docs cli.md Steer row: the revert refusal set",
    /refusing off the base branch, on an unknown or unmerged ref, on a root or merge commit, and on a conflict/);
});

test("the row's revert --dry-run names the commit and paths, answers applies-cleanly, and exits 1 on conflict or refusal", () => {
  const segment = gitSegment();
  quotedClaim(segment, "docs cli.md Steer row: the revert dry-run preview",
    /`tumwater revert <sha> --dry-run` names the commit and the paths its inverse touches and says whether it applies cleanly on main, writing nothing \(exit 1 when the revert would conflict or refuse\)/);
});

test("the row enumerates the revert --json fields of both forms, each with dryRun and the resolved run", () => {
  const segment = gitSegment();
  const preview = quotedFieldList(segment, "docs cli.md Steer row: the preview's json fields",
    /the preview's ((?:`[^`]+`, )+`[^`]+` and `[^`]+`)/);
  const revert = quotedFieldList(segment, "docs cli.md Steer row: the revert's json fields",
    /the revert's ((?:`[^`]+`, )+`[^`]+` and `[^`]+`)/);
  quotedClaim(segment, "docs cli.md Steer row: dryRun and the run, or null",
    /each with `dryRun` and the `run` it was resolved from, or `null`/);
  assert.deepEqual(preview, ["sha", "subject", "paths", "head", "primary", "applies", "dirty"]);
  assert.deepEqual(revert, ["headSha", "beforeSha", "subject", "followUp"]);
});

test("the row's History drill-down claim offers the same revert, preview first", () => {
  const segment = gitSegment();
  quotedClaim(segment, "docs cli.md Steer row: the History drill-down revert",
    /the dashboard's History drill-down offers the same revert, preview first/);
});

test("the row's land claim: the merge lock, the default ref, fast-forward-or-replay, and the refusal set", () => {
  const segment = gitSegment();
  quotedClaim(segment, "docs cli.md Steer row: land puts the operator's commits on main under the merge lock",
    /`tumwater land \[<ref>\]` puts the operator's own commit\(s\) on main under the team's merge lock, so an interactive-agent edit \(to PLANS\.md, BUGS\.md, or code\) reaches main while a team runs/);
  quotedClaim(segment, "docs cli.md Steer row: land waits behind an in-flight merge",
    /taking the merge lock a team merge takes, so it waits behind an in-flight merge instead of racing it/);
  quotedClaim(segment, "docs cli.md Steer row: the default ref and fast-forward-or-replay",
    /the default ref is the cwd's HEAD, and it fast-forwards main when main is behind, or replays the commit\(s\) onto a moved main in a throwaway worktree/);
  quotedClaim(segment, "docs cli.md Steer row: the land refusal set and no model or check",
    /settling backlog insert conflicts and refusing, exit 1, on a code conflict, an already-merged ref, a merge commit in the range, or a range into `\.tumwater\/` — never moving main through one\), running no model or check/);
});

test("the row's land --dry-run and --json claims", () => {
  const segment = gitSegment();
  quotedClaim(segment, "docs cli.md Steer row: the land dry-run preview",
    /`--dry-run` names the commits, the paths they touch, and says whether it would apply, writing nothing \(exit 1 when it would conflict or refuse\)/);
  const fields = quotedFieldList(segment, "docs cli.md Steer row: the land json fields",
    /as data \(((?:`[^`]+`, )+`[^`]+`)\)/);
  assert.deepEqual(fields, ["dryRun", "steered", "beforeSha", "headSha", "replayed", "commits", "refNote"]);
});

test("the row's brief claim: both forms, the three refusals, the Edit brief stamp, and the Brief card twin", () => {
  const segment = gitSegment();
  const match = quotedClaim(segment, "docs cli.md Steer row: the brief replacement contract",
    /`tumwater brief --file <path>` \(`-` for stdin\), or `tumwater brief --edit` \(opens the brief in `\$VISUAL`\/`\$EDITOR`; an unchanged buffer writes nothing\), replaces the brief — refused when empty, over (\d+) characters, or containing a prompt marker — and commits the brief file to main as `tumwater\(operator\): Edit brief`/);
  assert.equal(match[1], "4096", "the row's over-cap number is no longer 4096");
  quotedClaim(segment, "docs cli.md Steer row: the Settings Brief card twin",
    /the dashboard's Settings view edits it the same way, in its Brief card/);
});

// --- revert: the stamp, the redo line, the refusals, the dry-run and the json objects ---

/** A repo with one committed file to undo, plus the sha of that commit. */
async function undoRepo(subject = "work to undo"): Promise<{ repo: string; sha: string }> {
  const repo = makeRepo();
  await initProject(repo, "steer git revert");
  fs.writeFileSync(path.join(repo, "to-undo.txt"), "work\n");
  commitIn(repo, subject);
  return { repo, sha: headSha(repo) };
}

test("revert commits the inverse as the row's stamp on the primary checkout and names the stamped role as the one that may redo the work", async () => {
  const { repo, sha } = await undoRepo("tumwater(feature): add x");
  const segment = gitSegment();
  const stamp = quotedClaim(segment, "docs cli.md Steer row: the Revert stamp", /`tumwater\(operator\): Revert /)[0].slice(1);
  const redo = quotedClaim(segment, "docs cli.md Steer row: the redo phrase", /may redo the work/)[0];
  const role = quotedClaim("tumwater(feature): add x", "the fixture's commit stamp", /^tumwater\(([^)]+)\):/)[1];

  const r = await cli(repo, "revert", sha);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(sh(repo, "git", "log", "-1", "--format=%s"), `${stamp}${sha.slice(0, 8)}`, "the inverse carries the row's stamp and the reverted commit's short sha");
  assert.ok(r.stdout.includes(`the ${role} role ${redo}`), r.stdout);
  assert.notEqual(headSha(repo), sha, "the primary checkout's main moved to the inverse");
  assert.equal(sh(repo, "git", "status", "--porcelain"), "", "the tree is clean after the revert");
});

test("revert leaves the redo line out for operator, harness and hand-made commits", async () => {
  const segment = gitSegment();
  const redo = quotedClaim(segment, "docs cli.md Steer row: the redo phrase", /may redo the work/)[0];
  for (const subject of ["tumwater(operator): my own change", "tumwater(tumwater): a harness change", "a hand-made change"]) {
    const { repo, sha } = await undoRepo(subject);
    const r = await cli(repo, "revert", sha);
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, new RegExp(redo), `the redo line survived for ${subject}`);
  }
});

test("revert refuses off the base branch, writing nothing", async () => {
  const { repo, sha } = await undoRepo();
  sh(repo, "git", "checkout", "--detach");
  const before = headSha(repo);
  const r = await cli(repo, "revert", sha);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /the primary checkout is not on main/);
  assert.equal(headSha(repo), before);
  assert.equal(sh(repo, "git", "status", "--porcelain"), "");
});

test("revert refuses an unknown or unmerged ref, writing nothing", async () => {
  const { repo } = await undoRepo();
  const before = headSha(repo);
  let r = await cli(repo, "revert", "deadbeef");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /no such commit: deadbeef/);
  // A commit that exists but never merged onto main: the unmerged-ref refusal.
  sh(repo, "git", "checkout", "-b", "offmain");
  seedCommit(repo, "off.txt", "off\n", "off-main edit");
  const offSha = sh(repo, "git", "rev-parse", "offmain");
  sh(repo, "git", "checkout", "main");
  r = await cli(repo, "revert", offSha);
  assert.equal(r.code, 1);
  assert.match(r.stderr, new RegExp(`${offSha.slice(0, 8)} is not on main`));
  assert.equal(headSha(repo), before, "no commit was written");
  assert.equal(sh(repo, "git", "status", "--porcelain"), "");
});

test("revert refuses a root or merge commit, writing nothing", async () => {
  const repo = makeRepo();
  await initProject(repo, "steer git revert parents");
  const rootSha = sh(repo, "git", "rev-list", "--max-parents=0", "HEAD");
  let r = await cli(repo, "revert", rootSha);
  assert.equal(r.code, 1);
  assert.match(r.stderr, new RegExp(`${rootSha.slice(0, 8)} has 0 parents`));
  // A merge commit on main: the two-parent refusal.
  sh(repo, "git", "checkout", "-b", "side");
  seedCommit(repo, "side.txt", "side\n", "side edit");
  sh(repo, "git", "checkout", "main");
  seedCommit(repo, "main.txt", "main\n", "main edit");
  sh(repo, "git", "merge", "side", "-m", "merge side");
  const mergeSha = headSha(repo);
  const before = headSha(repo);
  r = await cli(repo, "revert", mergeSha);
  assert.equal(r.code, 1);
  assert.match(r.stderr, new RegExp(`${mergeSha.slice(0, 8)} has 2 parents`));
  assert.equal(headSha(repo), before, "no commit was written");
  assert.equal(sh(repo, "git", "status", "--porcelain"), "");
});

test("revert refuses a conflict, writing nothing", async () => {
  const { repo, sha } = await undoRepo();
  seedCommit(repo, "to-undo.txt", "two\n", "edit it again");
  const tip = headSha(repo);
  const r = await cli(repo, "revert", sha);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /conflicted; nothing was committed and the checkout is unchanged/);
  assert.equal(headSha(repo), tip, "main did not move");
  assert.equal(sh(repo, "git", "status", "--porcelain"), "");
});

/** An event log whose `clean` role has one completed run that merged `merged`. */
function mergedRunEvents(merged: string, result = "merged"): unknown[] {
  return [
    { ts: 1000, source: "clean", type: "run_start", run: 1 },
    { ts: 1100, source: "clean", type: "merge_done", run: 1, commit: merged },
    { ts: 1200, source: "clean", type: "run_end", run: 1, result },
  ];
}

test("revert <role> <n> and --last revert the commit that run merged as, and a run that did not merge is refused", async () => {
  const { repo, sha } = await undoRepo();
  writeEvents(repo, mergedRunEvents(sha));
  const short = sha.slice(0, 8);
  let r = await cli(repo, "revert", "clean", "1");
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.startsWith(`run clean #1 merged as ${short}`), r.stdout);
  assert.equal(sh(repo, "git", "log", "-1", "--format=%s"), `tumwater(operator): Revert ${short}`);
  // --last takes the newest completed run of the role: the same run here.
  const { repo: repo2, sha: sha2 } = await undoRepo();
  writeEvents(repo2, mergedRunEvents(sha2));
  r = await cli(repo2, "revert", "clean", "--last");
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.startsWith(`run clean #1 merged as ${sha2.slice(0, 8)}`), r.stdout);
  // A run that did not merge is refused: --last reads the newest run row even when it failed.
  const { repo: repo3, sha: sha3 } = await undoRepo();
  writeEvents(repo3, mergedRunEvents(sha3, "rejected"));
  r = await cli(repo3, "revert", "clean", "--last");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /did not merge \(result: rejected\)/);
  assert.equal(headSha(repo3), sha3, "no commit was written");
});

test("revert --dry-run names the commit and the paths its inverse touches with the applies answer, and exits 1 when it would conflict", async () => {
  const { repo, sha } = await undoRepo();
  let r = await cli(repo, "revert", sha, "--dry-run");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`^would revert ${sha.slice(0, 8)} work to undo`));
  assert.match(r.stdout, /\n {2}to-undo\.txt\n/);
  assert.match(r.stdout, /applies cleanly/);
  assert.equal(headSha(repo), sha, "a dry run writes nothing");
  assert.equal(sh(repo, "git", "status", "--porcelain"), "");
  // The same revert after the file moved on: the conflict answer, exit 1, nothing written.
  seedCommit(repo, "to-undo.txt", "two\n", "edit it again");
  const tip = headSha(repo);
  r = await cli(repo, "revert", "--dry-run", sha);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /would conflict/);
  assert.equal(headSha(repo), tip);
  assert.equal(sh(repo, "git", "status", "--porcelain"), "");
});

test("revert --dry-run --json prints the preview's row-enumerated fields and writes nothing", async () => {
  const { repo, sha } = await undoRepo();
  const segment = gitSegment();
  const fields = quotedFieldList(segment, "docs cli.md Steer row: the preview's json fields",
    /the preview's ((?:`[^`]+`, )+`[^`]+` and `[^`]+`)/);
  const r = await cli(repo, "revert", sha, "--dry-run", "--json");
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout) as Record<string, unknown>;
  assert.deepEqual(Object.keys(out).sort(), [...fields, "dryRun", "run"].sort());
  assert.equal(out.dryRun, true);
  assert.equal(out.run, null, "a sha positional resolves no run");
  assert.equal(out.sha, sha);
  assert.equal(out.subject, "work to undo");
  assert.deepEqual(out.paths, ["to-undo.txt"]);
  assert.equal(out.head, headSha(repo));
  assert.equal(out.primary, sh(repo, "git", "branch", "--show-current"));
  assert.equal(out.applies, true);
  assert.equal(out.dirty, false);
  assert.equal(headSha(repo), sha, "a dry run writes nothing");
});

test("revert --json prints the revert's row-enumerated fields with the run it resolved from", async () => {
  const { repo, sha } = await undoRepo("tumwater(feature): add x");
  writeEvents(repo, mergedRunEvents(sha));
  const segment = gitSegment();
  const fields = quotedFieldList(segment, "docs cli.md Steer row: the revert's json fields",
    /the revert's ((?:`[^`]+`, )+`[^`]+` and `[^`]+`)/);
  const redo = quotedClaim(segment, "docs cli.md Steer row: the redo phrase", /may redo the work/)[0];
  const r = await cli(repo, "revert", "clean", "1", "--json");
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout) as Record<string, unknown>;
  assert.deepEqual(Object.keys(out).sort(), [...fields, "dryRun", "run"].sort());
  assert.equal(out.dryRun, false);
  assert.deepEqual(out.run, { role: "clean", run: 1 }, "the run the sha resolved from");
  assert.equal(out.subject, "tumwater(feature): add x");
  assert.equal(out.beforeSha, sha);
  assert.equal(out.headSha, headSha(repo));
  assert.ok(typeof out.followUp === "string" && out.followUp.includes("feature") && out.followUp.includes(redo), String(out.followUp));
});

// --- land: the default ref, fast-forward, replay, the refusal set, dry-run and json ---

/** A repo initialised as a tumwater root, plus a second worktree on branch `feat` at main's
 * head — the shape an operator's own branch sits beside the primary checkout (the same fixture
 * shape test/cli-land-command.test.ts builds). `.tumwater/` exists untracked so the merge
 * lock's atomic rename has a parent. */
async function rootWithFeat(label: string): Promise<{ repo: string; feat: string }> {
  const repo = makeRepo();
  await initProject(repo, label);
  fs.mkdirSync(path.join(repo, ".tumwater"), { recursive: true });
  fs.mkdirSync(path.join(repo, ".git", "info"), { recursive: true });
  fs.appendFileSync(path.join(repo, ".git", "info", "exclude"), ".tumwater/\n");
  const feat = path.join(tmpdir(), "feat-wt");
  sh(repo, "git", "worktree", "add", "-b", "feat", feat, "main");
  return { repo, feat };
}

test("land's default ref is the cwd's HEAD: a detached HEAD off main lands as the ref", async () => {
  const { repo, feat } = await rootWithFeat("steer git land default ref");
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  const featSha = sh(repo, "git", "rev-parse", "feat");
  sh(repo, "git", "checkout", "--detach", featSha);
  const r = await cli(repo, "land");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(sh(repo, "git", "rev-parse", "main"), featSha, "HEAD — not main — was the landed ref");
});

test("land fast-forwards main when main is behind and says fast-forwarded", async () => {
  const { repo, feat } = await rootWithFeat("steer git land fast forward");
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  const featSha = sh(repo, "git", "rev-parse", "feat");
  const segment = gitSegment();
  quotedClaim(segment, "docs cli.md Steer row: fast-forwards", /fast-forwards main when main is behind/);
  const r = await cli(repo, "land", "feat");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /fast-forwarded/);
  assert.equal(sh(repo, "git", "rev-parse", "main"), featSha, "main is now the landed commit");
  assert.equal(sh(repo, "git", "status", "--porcelain"), "", "the tree is clean");
});

test("land replays onto a moved main in a throwaway worktree and leaves no worktree behind", async () => {
  const { repo, feat } = await rootWithFeat("steer git land replay");
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  seedCommit(repo, "main.txt", "main\n", "main moves on");
  const segment = gitSegment();
  quotedClaim(segment, "docs cli.md Steer row: replays onto a moved main", /replays the commit\(s\) onto a moved main in a throwaway worktree/);
  const r = await cli(repo, "land", "feat");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /replayed 1 commit onto a moved main/);
  assert.equal(sh(repo, "git", "show", "main:feat.txt"), "feat", "the replayed commit landed");
  assert.equal(sh(repo, "git", "show", "main:main.txt"), "main", "main's own commit survived");
  assert.doesNotMatch(sh(repo, "git", "worktree", "list"), /_steer/, "the replay's throwaway worktree was left behind");
});

test("land settles a backlog insert conflict during the replay, keeping both sides' entries", async () => {
  // The base PLANS.md is seeded on main BEFORE the feat worktree branches off it, so the
  // cherry-pick's merge base is the shared base and each side's change is a pure top-of-section
  // insert — the shape the resolver settles. (Seeding after the branch would make the merge
  // base initProject's template and the conflict a whole-file rewrite, which land refuses.)
  const repo = makeRepo();
  await initProject(repo, "steer git land backlog insert");
  fs.mkdirSync(path.join(repo, ".tumwater"), { recursive: true });
  fs.mkdirSync(path.join(repo, ".git", "info"), { recursive: true });
  fs.appendFileSync(path.join(repo, ".git", "info", "exclude"), ".tumwater/\n");
  seedCommit(repo, "PLANS.md", "# PLANS\n\n## Planned\n\n### base plan\n\nbase body\n", "seed plans");
  const feat = path.join(tmpdir(), "feat-wt");
  sh(repo, "git", "worktree", "add", "-b", "feat", feat, "main");
  seedCommit(feat, "PLANS.md", "# PLANS\n\n## Planned\n\n### feat plan\n\nfeat body\n\n### base plan\n\nbase body\n", "feat inserts");
  seedCommit(repo, "PLANS.md", "# PLANS\n\n## Planned\n\n### main plan\n\nmain body\n\n### base plan\n\nbase body\n", "main inserts");
  const segment = gitSegment();
  quotedClaim(segment, "docs cli.md Steer row: settles backlog insert conflicts", /settling backlog insert conflicts/);
  const r = await cli(repo, "land", "feat");
  assert.equal(r.code, 0, r.stderr);
  const plans = sh(repo, "git", "show", "main:PLANS.md");
  for (const heading of ["### base plan", "### feat plan", "### main plan"])
    assert.ok(plans.includes(heading), `PLANS.md lost ${heading}:\n${plans}`);
  assert.equal(plans.split("\n").filter((l) => l.startsWith("### ")).length, 3, `PLANS.md duplicated an entry:\n${plans}`);
});

test("land refuses a code conflict, an already-merged ref, a merge commit in the range, or a range into .tumwater/, exit 1 with main unmoved", async () => {
  // A code conflict: both sides edit the same line of the same file.
  {
    const { repo, feat } = await rootWithFeat("steer git land conflict");
    seedCommit(repo, "shared.txt", "base\n", "shared base");
    seedCommit(feat, "shared.txt", "feat\n", "feat edits shared");
    seedCommit(repo, "shared.txt", "main\n", "main edits shared");
    const mainBefore = sh(repo, "git", "rev-parse", "main");
    const r = await cli(repo, "land", "feat");
    assert.equal(r.code, 1);
    assert.match(r.stderr, /conflict/);
    assert.equal(sh(repo, "git", "rev-parse", "main"), mainBefore, "main moved through a code conflict");
  }
  // An already-merged ref.
  {
    const { repo } = await rootWithFeat("steer git land nothing");
    const mainBefore = sh(repo, "git", "rev-parse", "main");
    const r = await cli(repo, "land", "main");
    assert.equal(r.code, 1);
    assert.match(r.stderr, /nothing to land/);
    assert.equal(sh(repo, "git", "rev-parse", "main"), mainBefore);
  }
  // A merge commit in the range.
  {
    const { repo, feat } = await rootWithFeat("steer git land merge in range");
    seedCommit(feat, "feat.txt", "feat\n", "feat edit");
    seedCommit(repo, "main.txt", "main\n", "main moves on");
    sh(feat, "git", "merge", "main", "-m", "merge main into feat");
    const mainBefore = sh(repo, "git", "rev-parse", "main");
    const r = await cli(repo, "land", "feat");
    assert.equal(r.code, 1);
    assert.match(r.stderr, /merge commit/);
    assert.equal(sh(repo, "git", "rev-parse", "main"), mainBefore, "main moved through a merge commit");
  }
  // A range into .tumwater/: the state dir is never moved through.
  {
    const { repo, feat } = await rootWithFeat("steer git land state dir");
    fs.mkdirSync(path.join(feat, ".tumwater"), { recursive: true });
    fs.writeFileSync(path.join(feat, ".tumwater", "state.json"), "{}\n");
    sh(feat, "git", "add", "-f", ".tumwater/state.json");
    sh(feat, "git", "commit", "-m", "state edit");
    const mainBefore = sh(repo, "git", "rev-parse", "main");
    const r = await cli(repo, "land", "feat");
    assert.equal(r.code, 1);
    assert.match(r.stderr, /refuses to move main through a change to it/);
    assert.equal(sh(repo, "git", "rev-parse", "main"), mainBefore, "main moved through .tumwater/");
  }
});

test("land runs no model or check: a declared check that would fail is ignored, and the output is only the head lines", async () => {
  const { repo, feat } = await rootWithFeat("steer git land no check");
  // A declared check that fails if anything ran it: land must still land.
  const configPath = path.join(repo, "tumwater.json");
  const config = JSON.parse(fs.readFileSync(configPath, "utf8")) as Record<string, unknown>;
  config.check = { command: "exit 7" };
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  const featSha = sh(repo, "git", "rev-parse", "feat");
  const r = await cli(repo, "land", "feat");
  assert.equal(r.code, 0, `land ran or was blocked by the declared check:\n${r.stdout}${r.stderr}`);
  assert.equal(sh(repo, "git", "rev-parse", "main"), featSha);
  // No model or check output: the complete stdout is the head line and the ref note only —
  // a check run or a model call would add or fail on lines (the refNote's "checked out" wording
  // is the one benign use of the word check, so the line count, not a keyword scan, is the pin).
  assert.equal(r.stdout.trim().split("\n").length, 2, r.stdout);
});

test("land --dry-run names the commits, their paths and the would-apply answer, and exits 1 when it would conflict", async () => {
  const { repo, feat } = await rootWithFeat("steer git land dry run");
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  const mainBefore = sh(repo, "git", "rev-parse", "main");
  let r = await cli(repo, "land", "feat", "--dry-run");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /would land 1 commit on main/);
  assert.ok(r.stdout.includes("feat edit"), r.stdout);
  assert.match(r.stdout, /touches 1 file: feat\.txt/);
  assert.match(r.stdout, /applies cleanly; nothing was written/);
  assert.equal(sh(repo, "git", "rev-parse", "main"), mainBefore, "a dry run writes nothing");
  // A replay that would conflict: exit 1, nothing written.
  const { repo: repo2, feat: feat2 } = await rootWithFeat("steer git land dry conflict");
  seedCommit(repo2, "shared.txt", "base\n", "shared base");
  seedCommit(feat2, "shared.txt", "feat\n", "feat edits shared");
  seedCommit(repo2, "shared.txt", "main\n", "main edits shared");
  const main2Before = sh(repo2, "git", "rev-parse", "main");
  r = await cli(repo2, "land", "feat", "--dry-run");
  assert.equal(r.code, 1);
  assert.match(r.stdout, /would conflict; nothing was written/);
  assert.equal(sh(repo2, "git", "rev-parse", "main"), main2Before);
});

test("land --json prints the preview's claimed fields and the new head's row-enumerated fields", async () => {
  const { repo, feat } = await rootWithFeat("steer git land json");
  seedCommit(feat, "feat.txt", "feat\n", "feat edit");
  const featSha = sh(repo, "git", "rev-parse", "feat");
  const mainBefore = sh(repo, "git", "rev-parse", "main");
  // The preview form carries the fields the row's dry-run sentence names.
  const preview = JSON.parse((await cli(repo, "land", "feat", "--dry-run", "--json")).stdout) as Record<string, unknown>;
  assert.equal(preview.dryRun, true);
  assert.deepEqual(preview.commits, [{ sha: featSha, subject: "feat edit" }]);
  assert.deepEqual(preview.paths, ["feat.txt"]);
  assert.equal(preview.applies, true);
  // The new-head form carries exactly the row's enumerated fields.
  const segment = gitSegment();
  const fields = quotedFieldList(segment, "docs cli.md Steer row: the land json fields",
    /as data \(((?:`[^`]+`, )+`[^`]+`)\)/);
  const r = await cli(repo, "land", "feat", "--json");
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout) as Record<string, unknown>;
  assert.deepEqual(Object.keys(out).sort(), [...fields].sort());
  assert.equal(out.dryRun, false);
  assert.equal(out.steered, true);
  assert.equal(out.beforeSha, mainBefore);
  assert.equal(out.headSha, featSha);
  assert.equal(out.replayed, false);
  assert.deepEqual(out.commits, [{ sha: featSha, subject: "feat edit" }]);
  assert.ok(typeof out.refNote === "string" && out.refNote.length > 0, "refNote is missing");
});

// --- brief: both forms, the unchanged buffer, the refusals and the Edit brief stamp ---

/** A prompt file under $TMPDIR for the --file forms. */
function promptFile(text: string): string {
  const file = path.join(tmpdir(), "brief-pin.md");
  fs.writeFileSync(file, text);
  return file;
}

/** An editor stub: a node script recording the buffer it received, then running `body`. */
function editorStub(name: string, body: string): { env: NodeJS.ProcessEnv; received: string } {
  const dir = tmpdir("tumwater-stub-");
  const received = path.join(dir, `${name}.received`);
  const script = path.join(dir, `${name}.cjs`);
  fs.writeFileSync(
    script,
    `const fs = require("fs"); const file = process.argv[2];\n` +
      `fs.writeFileSync(${JSON.stringify(received)}, fs.readFileSync(file, "utf8"));\n${body}\n`,
  );
  return { env: { EDITOR: `"${process.execPath}" "${script}"` }, received };
}

test("brief --file replaces the brief and commits it as the row's Edit brief stamp", async () => {
  const repo = await initializedRepo();
  const segment = gitSegment();
  const stamp = quotedClaim(segment, "docs cli.md Steer row: the Edit brief stamp", /`tumwater\(operator\): Edit brief`/)[0].slice(1, -1);
  const r = await cli(repo, "brief", "--file", promptFile("Steered from the doc pin.\n"));
  assert.equal(r.code, 0, r.stderr);
  assert.equal(sh(repo, "git", "log", "-1", "--format=%s"), stamp, "the brief commit carries the row's stamp");
  assert.match(fs.readFileSync(path.join(repo, "README.md"), "utf8"), /Steered from the doc pin\./);
});

test("brief --file - reads the replacement from stdin", async () => {
  const repo = await initializedRepo();
  const r = spawnSync(process.execPath, [CLI, "brief", "--file", "-"], {
    cwd: repo, input: "Steered from stdin.\n", encoding: "utf8", timeout: 60_000,
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(repo, "README.md"), "utf8"), /Steered from stdin\./);
  assert.equal(sh(repo, "git", "log", "-1", "--format=%s"), "tumwater(operator): Edit brief");
});

test("brief --edit saves the edited buffer and an unchanged buffer writes nothing", async () => {
  const repo = await initializedRepo();
  const segment = gitSegment();
  quotedClaim(segment, "docs cli.md Steer row: an unchanged buffer writes nothing", /an unchanged buffer writes nothing/);
  const head = sh(repo, "git", "rev-parse", "HEAD");
  const same = editorStub("same", "");
  let r = await cliWithEnv(repo, same.env, ["brief", "--edit"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /brief unchanged/);
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head, "the unchanged buffer committed nothing");
  const changed = editorStub("changed", `fs.writeFileSync(file, "Edited in the doc pin.\\n");`);
  r = await cliWithEnv(repo, changed.env, ["brief", "--edit"]);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(sh(repo, "git", "log", "-1", "--format=%s"), "tumwater(operator): Edit brief");
  assert.match(fs.readFileSync(path.join(repo, "README.md"), "utf8"), /Edited in the doc pin\./);
});

test("brief refuses empty, over-cap and prompt-marker-bearing text without touching the brief", async () => {
  const repo = await initializedRepo();
  const before = fs.readFileSync(path.join(repo, "README.md"), "utf8");
  const head = sh(repo, "git", "rev-parse", "HEAD");
  const segment = gitSegment();
  const max = Number(quotedClaim(segment, "docs cli.md Steer row: the over-cap number", /over (\d+) characters/)[1]);
  // The marker the fixture's own brief file carries: the refusal must name the real one.
  const marker = /<!--\s*tumwater:prompt:start\s*-->/.exec(before)?.[0];
  assert.ok(marker !== undefined, "the fixture brief no longer carries a prompt marker to test against");
  for (const text of ["  \n", "x".repeat(max + 1), `a ${marker} b`]) {
    const r = await cli(repo, "brief", "--file", promptFile(text));
    assert.notEqual(r.code, 0, `the ${JSON.stringify(text.slice(0, 20))} brief was accepted`);
  }
  assert.equal(fs.readFileSync(path.join(repo, "README.md"), "utf8"), before, "a refused edit touched the brief");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head, "a refused edit committed");
});

// --- the dashboard twins: the History drill-down revert and the Settings Brief card ---

const HISTORY_REGIONS = ["format", "labels", "view-model", "err-message", "history-detail", "history-table"];

test("the History drill-down offers the row's revert, preview first", async () => {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  let answer: unknown = { ok: true, preview: { sha: "a".repeat(40), subject: "tumwater(feature): <b>x", paths: ["src/a.ts"], head: "b".repeat(40), primary: "main", applies: true, dirty: false } };
  const scope = clientScope<{
    histDetails: Map<string, Record<string, unknown>>;
    histDetailCardHtml(entry: unknown, key: string): string;
    previewHistRevert(key: string): Promise<void>;
    runHistRevert(key: string): Promise<void>;
  }>(HISTORY_REGIONS, ["histDetails", "histDetailCardHtml", "previewHistRevert", "runHistRevert"], {
    icon: iconStub,
    renderHistory: () => {},
    postJson: (path: string, body: Record<string, unknown>) => {
      posts.push({ path, body });
      return Promise.resolve(answer);
    },
  });
  const { histDetails, histDetailCardHtml, previewHistRevert, runHistRevert } = scope;
  const sha = "a".repeat(40);
  const card = () => histDetailCardHtml(histDetails.get("clean#9"), "clean#9");
  histDetails.set("clean#9", { state: "ok", text: "h", revertSha: sha });
  // Preview first: the revert button exists, the commit button does not, before any preview.
  assert.match(card(), /data-hist-revert='clean#9'/);
  assert.doesNotMatch(card(), /data-hist-revert-go/, "never a commit button before the preview");
  await previewHistRevert("clean#9");
  assert.deepEqual(posts, [{ path: "/api/revert", body: { sha, dryRun: true } }], "the drill-down previews through /api/revert first");
  assert.match(card(), /would revert aaaaaaaa/);
  assert.match(card(), /data-hist-revert-go='clean#9'/, "the commit button appears only after the preview");
  // The same revert, committed: /api/revert without dryRun.
  answer = { ok: true, message: "main is now abc1234" };
  await runHistRevert("clean#9");
  assert.deepEqual(posts[1], { path: "/api/revert", body: { sha } });
  assert.match(card(), /main is now abc1234/);
  // A preview that would conflict offers no commit button — the row's preview-first safety.
  answer = { ok: true, preview: { sha: "a".repeat(40), subject: "s", paths: [], head: "b".repeat(40), primary: "main", applies: false, dirty: false } };
  await previewHistRevert("clean#9");
  assert.match(card(), /would conflict/);
  assert.doesNotMatch(card(), /data-hist-revert-go/);
});

test("the Settings Brief card edits the brief the same way: the textarea's text through /api/brief", async () => {
  const els: Record<string, { innerHTML: string; dataset: Record<string, string>; value: string; textContent: string; addEventListener(ev: string, cb: () => void): void }> = {
    "settings-view": { innerHTML: "", dataset: {}, value: "", textContent: "", addEventListener: () => {} },
    briefcard: { innerHTML: "", dataset: {}, value: "", textContent: "", addEventListener: () => {} },
    "brief-text": { innerHTML: "", dataset: {}, value: "", textContent: "", addEventListener: () => {} },
    "brief-usage": { innerHTML: "", dataset: {}, value: "", textContent: "", addEventListener: () => {} },
  };
  const posts: Array<{ path: string; body: unknown }> = [];
  const flashes: string[] = [];
  const { fetchBrief, saveBrief } = clientScope<{
    fetchBrief(): Promise<void>;
    saveBrief(form: { querySelector(sel: string): { value: string } }): Promise<void>;
  }>(
    ["panel-build", "err-message", "settings-view", "settings-cards", "format"],
    ["fetchBrief", "saveBrief"],
    {
      errorPanel: (title: string) => title,
      // The settings-cards region builds its confirm-slot-backed cards at scope build, so the
      // stub the gui-client-settings.test.ts scope carries is needed even for the Brief card.
      confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
      $: (id: string) => els[id],
      getJson: async () => ({ file: "README.md", prompt: "a <b> & c", chars: 21, maxChars: 4096 }),
      postJson: async (path: string, body: unknown) => {
        posts.push({ path, body });
        return { file: "README.md", changed: true, committed: true };
      },
      showFlash: (msg: string) => void flashes.push(msg),
    },
  );
  await fetchBrief();
  assert.match(els.briefcard!.innerHTML, /<form class='brief-form'>/, "the Settings view carries the Brief card");
  assert.match(els.briefcard!.innerHTML, /a &lt;b&gt; &amp; c<\/textarea>/, "the card is filled with the brief's text");
  els["brief-text"]!.value = "Steered from the dashboard.";
  await saveBrief({ querySelector: () => ({ value: els["brief-text"]!.value }) });
  assert.deepEqual(posts, [{ path: "/api/brief", body: { prompt: "Steered from the dashboard." } }], "the card saves the textarea's text through /api/brief");
  assert.deepEqual(flashes, ["Brief saved (committed to main)"], "the card reports the committed replacement");
});
