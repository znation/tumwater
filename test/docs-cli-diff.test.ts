// Pins docs/cli.md's "See a role's pending change" table row's machine-checkable claims to the
// code that emits them, so a renamed json field, a reworded miss sentence, a changed
// overlaps-filter rule or a changed follow cadence breaks a test instead of drifting the doc.
// Measured 2026-12-13 against: `cmdDiff` in src/cli/cli-query-commands.ts (the flag gate, the
// `parseFollowFlag(args, "diff --json")` refusal and the `followView` frames), src/change/
// change-data.ts (the collectors, `parseLog`'s `sec * 1000`, `fileOverlaps`, the two overlap
// scopers), src/change/change-render.ts (the four renderers and the miss sentence),
// src/follow.ts (`FOLLOW_VIEW_INTERVAL_MS = 2000`, the parent-death rule), roleInScope in
// src/roles/runner-ids.ts, and the help twin at src/cli/cli-help-text.ts's `HELP` diff stanza.
// test/cli-diff.test.ts and test/cli-diff-follow.test.ts pin the command's behavior through the
// CLI; this file pins the doc side of the same contract. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { initProject } from "../src/init/init.js";
import { ensureWorktree } from "../src/git/worktree.js";
import { commitIn, makeRepo, sh } from "./fixtures/repo-fixtures.js";
import {
  collectTeamChanges,
  collectRoleChanges,
  collectRoleChange,
  collectChangeOverlaps,
  parseLog,
  scopeChangeOverlaps,
  scopeChangeOverlapsToPath,
  type ChangeOverlapsView,
} from "../src/change/change-data.js";
import {
  renderTeamChange,
  renderRoleChange,
  renderRoleChanges,
  renderChangeOverlaps,
} from "../src/change/change-render.js";
import { roleInScope } from "../src/roles/runner-ids.js";
import { followView } from "../src/follow.js";
import {
  parseFollowFlag,
  ROLE_FLAG,
  JSON_FLAG,
  STAT_FLAG,
  OVERLAPS_FLAG,
  DIFF_PATH_FLAG,
  FOLLOW_FLAG,
} from "../src/cli/cli-flag-specs.js";
import { HELP } from "../src/cli/cli-help-text.js";
import { runInCliIo, CliExit, type CliIo } from "../src/terminal.js";
import { captureStdout } from "./helpers/exit-capture.js";
import { humanAgo } from "../src/text/datetime.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DOC_PATH = `${ROOT}/docs/cli.md`;
const QUERY_COMMANDS_PATH = `${ROOT}/src/cli/cli-query-commands.ts`;
const FOLLOW_PATH = `${ROOT}/src/follow.ts`;
const LOG_COMMANDS_PATH = `${ROOT}/src/cli/cli-log-commands.ts`;

const MSG_WIDGET = "add widget.md";
const MSG_DOCS = "add docs/a.md";

/** The row: the one table line of the "Watch, check, steer, control, audit" table that opens
 * with this entry's name. */
function diffRow(): string {
  const row = fs
    .readFileSync(DOC_PATH, "utf8")
    .split("\n")
    .find((line) => line.startsWith("| See a role's pending change |"));
  assert.ok(row, "docs/cli.md no longer has a `| See a role's pending change |` table row");
  return row;
}

/** Every dashed flag token in a text, read with the leading character a flag may follow
 * (space, backtick, `(`, `[`, or the `/` of a `-f/--follow` pairing) so prose hyphenations
 * like `per-file` and `ahead-of-main` never count as flags. */
function dashedFlags(text: string): string[] {
  return [...text.matchAll(/(?:^|[\s`(/[])(-{1,2}[a-z][a-z-]*)/g)].map((m) => m[1]!);
}

/** The flag spellings cmdDiff's gate accepts: the six specs the gate lists, in gate order. */
const DIFF_FLAGS = [ROLE_FLAG, JSON_FLAG, STAT_FLAG, OVERLAPS_FLAG, DIFF_PATH_FLAG, FOLLOW_FLAG];
const FLAG_SPELLINGS = DIFF_FLAGS.flatMap((spec) => spec.names);

/** The help twin's diff stanza: from the first `tumwater diff` usage line to the next command. */
function helpDiffStanza(): string {
  const start = HELP.indexOf("tumwater diff ");
  assert.notEqual(start, -1, "the help text no longer carries a `tumwater diff` usage line");
  const end = HELP.indexOf("tumwater reviews", start);
  assert.notEqual(end, -1, "the help's diff stanza never ends before `tumwater reviews`");
  return HELP.slice(start, end);
}

/** An initialized repo whose feature worktree holds one unmerged commit, `MSG_WIDGET`. */
async function seededFeatureRepo(name: string): Promise<{ repo: string; wt: string }> {
  const repo = makeRepo();
  await initProject(repo, name);
  const wt = await ensureWorktree(repo, "feature", "main");
  fs.writeFileSync(path.join(wt, "widget.md"), "# widget\n");
  commitIn(wt, MSG_WIDGET);
  return { repo, wt };
}

/** The doc fixture: feature's worktree holds two commits (widget.md, docs/a.md), a staged and
 * an unstaged edit to widget.md, and an unstaged edit to docs/a.md — one fixture that feeds
 * the age, stat, path and comma-list claims. */
async function docFixture(): Promise<{ repo: string; wt: string }> {
  const { repo, wt } = await seededFeatureRepo("docs-cli-diff fixture");
  fs.mkdirSync(path.join(wt, "docs"));
  fs.writeFileSync(path.join(wt, "docs", "a.md"), "# a doc\n");
  commitIn(wt, MSG_DOCS);
  fs.appendFileSync(path.join(wt, "widget.md"), "staged line\n");
  sh(wt, "git", "add", "-A");
  fs.appendFileSync(path.join(wt, "widget.md"), "unstaged line\n");
  fs.appendFileSync(path.join(wt, "docs", "a.md"), "more doc\n");
  return { repo, wt };
}

test("docs-cli-diff: the row's flag list matches cmdDiff's gate and the help stanza", () => {
  const row = diffRow();
  // Forward: every spelling the gate's specs carry appears in the row.
  for (const spelling of FLAG_SPELLINGS) {
    assert.ok(row.includes(spelling), `the row never names the gate's flag ${spelling}`);
  }
  // Backward: no dashed token in the row is a flag outside the gate's set.
  for (const token of dashedFlags(row)) {
    assert.ok(
      FLAG_SPELLINGS.includes(token),
      `the row carries the flag ${token}, which cmdDiff's gate does not accept`,
    );
  }
  // The gate itself: cmdDiff accepts exactly these six specs, no more, no fewer.
  const source = fs.readFileSync(QUERY_COMMANDS_PATH, "utf8");
  assert.ok(
    source.includes("rejectUnknownArgs(\"diff\", args, [ROLE_FLAG, JSON_FLAG, STAT_FLAG, OVERLAPS_FLAG, DIFF_PATH_FLAG, FOLLOW_FLAG])"),
    "cmdDiff's rejectUnknownArgs flag set drifted from the six specs the row names",
  );
  // The help twin's diff stanza names the same spellings, both ways.
  const stanza = helpDiffStanza();
  for (const spelling of FLAG_SPELLINGS) {
    assert.ok(stanza.includes(spelling), `the help's diff stanza never names ${spelling}`);
  }
  for (const token of dashedFlags(stanza)) {
    assert.ok(
      FLAG_SPELLINGS.includes(token),
      `the help's diff stanza carries the flag ${token}, which cmdDiff's gate does not accept`,
    );
  }
});

test("docs-cli-diff: the row's per-role claim names the age beside the subject the renderer builds", async () => {
  const { repo, wt } = await docFixture();
  assert.ok(
    diffRow().includes("each naming its committer age beside the subject, with the patch"),
    "the row must claim each commit names its committer age beside the subject",
  );
  // The fixture's own committer time for the widget commit, times 1000, is the epoch-ms
  // field the row claims (the branch's newest commit is docs/a.md, so name the path).
  const ct = Number(sh(wt, "git", "log", "-1", "--format=%ct", "main..HEAD", "--", "widget.md"));
  const change = await collectRoleChange(repo, "feature");
  const commit = change.commits.find((c) => c.subject === MSG_WIDGET)!;
  assert.ok(commit, "the fixture's widget commit is in the view");
  assert.equal(commit.committedAt, ct * 1000);
  // The rendered commit line is the sha, the subject and the age suffix — the age computed
  // from the fixture's own committer time, beside the subject on the same line.
  const now = ct * 1000 + 5000;
  const line = renderRoleChange(change, now)
    .split("\n")
    .find((l) => l.startsWith(`${commit.sha} `))!;
  assert.equal(line, `${commit.sha} ${MSG_WIDGET} · ${humanAgo(ct * 1000, now)}`);
});

test("docs-cli-diff: the row's uncommitted claim is the staged-and-unstaged git diff HEAD view", async () => {
  const { repo } = await docFixture();
  assert.ok(
    diffRow().includes("uncommitted edits (staged and unstaged)"),
    "the row must claim the worktree's uncommitted edits are staged and unstaged alike",
  );
  const change = await collectRoleChange(repo, "feature");
  // One patch carries the staged edit and the later unstaged edit — the `git diff HEAD` shape
  // a plain `git diff` would split (unstaged only, dropping the staged line).
  assert.deepEqual(change.dirtyFiles, ["docs/a.md", "widget.md"], "git's porcelain order");
  assert.ok(change.uncommittedDiff.includes("+staged line"));
  assert.ok(change.uncommittedDiff.includes("+unstaged line"));
  assert.ok(change.diff.includes("+# widget"), "the committed half carries its patch too");
});

test("docs-cli-diff: the row's --stat claim swaps each patch for its per-file summary", async () => {
  const { repo } = await docFixture();
  assert.ok(
    diffRow().includes("swaps each patch for its per-file `git diff --stat` summary"),
    "the row must claim --stat swaps each patch for its per-file summary",
  );
  const stat = await collectRoleChange(repo, "feature", { stat: true });
  for (const half of [stat.diff, stat.uncommittedDiff]) {
    assert.ok(half.includes("widget.md |"), "each --stat half is a per-file summary line");
    assert.ok(!half.includes("+# widget"), "no patch body survives under --stat");
    assert.ok(!half.includes("+staged line"), "no patch body survives under --stat");
  }
});

test("docs-cli-diff: the row's --path claim keeps only the scope's commits, patch and edits", async () => {
  const { repo } = await docFixture();
  assert.ok(
    diffRow().includes("keeps only the commits, patch and uncommitted edits under that repo-relative file or directory"),
    "the row must claim --path keeps only the commits, patch and uncommitted edits under the path",
  );
  const file = await collectRoleChange(repo, "feature", { path: "widget.md" });
  assert.equal(file.path, "widget.md");
  assert.deepEqual(
    file.commits.map((c) => c.subject),
    [MSG_WIDGET],
  );
  assert.deepEqual(file.dirtyFiles, ["widget.md"]);
  assert.ok(file.diff.includes("+# widget"));
  assert.ok(!file.diff.includes("docs/a.md"));
  assert.ok(file.uncommittedDiff.includes("+staged line"));
  assert.ok(!file.uncommittedDiff.includes("more doc"));
  const dir = await collectRoleChange(repo, "feature", { path: "docs" });
  assert.deepEqual(
    dir.commits.map((c) => c.subject),
    [MSG_DOCS],
  );
  assert.deepEqual(dir.dirtyFiles, ["docs/a.md"]);
  assert.ok(dir.uncommittedDiff.includes("+more doc"));
  assert.ok(!dir.uncommittedDiff.includes("staged line"));
});

test("docs-cli-diff: the row's --path miss sentence is the one renderRoleChange builds", async () => {
  const { repo } = await docFixture();
  assert.ok(
    diffRow().includes("no pending change to <path> for <id>"),
    "the row must name the miss sentence as `no pending change to <path> for <id>`",
  );
  const miss = await collectRoleChange(repo, "feature", { path: "nothing.md" });
  assert.equal(miss.commits.length, 0);
  assert.deepEqual(miss.dirtyFiles, []);
  // The sentence is the row's template with the view's own path and role filled in.
  assert.equal(renderRoleChange(miss), `no pending change to ${miss.path} for ${miss.role}`);
});

test("docs-cli-diff: the row's comma-list claim is the listed order, a blank line apart", async () => {
  const { repo } = await docFixture();
  await ensureWorktree(repo, "clean", "main");
  assert.ok(
    diffRow().includes("prints each listed role's view in the listed order, separated by a blank line"),
    "the row must claim the comma list prints in the listed order, a blank line apart",
  );
  const listed = renderRoleChanges(await collectRoleChanges(repo, ["feature", "clean"]));
  assert.ok(listed.startsWith("feature: "), "the first listed role's view opens the text");
  assert.ok(listed.includes("\n\nno pending change for clean"), "the second block sits a blank line after the first");
  const reversed = renderRoleChanges(await collectRoleChanges(repo, ["clean", "feature"]));
  assert.ok(reversed.startsWith("no pending change for clean"), "reversing the list reverses the blocks");
  assert.ok(reversed.includes("\n\nfeature: "), "the blank-line separator holds in the reversed list");
});

test("docs-cli-diff: the row's list --json claim is {mainBranch, roles} with stat on every one", async () => {
  const { repo, wt } = await docFixture();
  await ensureWorktree(repo, "clean", "main");
  assert.ok(
    diffRow().includes("`--json` is `{mainBranch, roles}` with one per-role payload each"),
    "the row must claim the list form's --json is {mainBranch, roles} with one payload per role",
  );
  assert.ok(
    diffRow().includes("`--stat` applies to every one; each commit carries a `committedAt` epoch-ms field"),
    "the row must claim --stat applies to every listed role and commits carry committedAt epoch-ms",
  );
  const ct = Number(sh(wt, "git", "log", "-1", "--format=%ct", "main..HEAD", "--", "widget.md"));
  const view = await collectRoleChanges(repo, ["feature", "clean"], { stat: true });
  assert.equal(view.mainBranch, sh(repo, "git", "rev-parse", "--abbrev-ref", "HEAD"));
  assert.deepEqual(
    view.roles.map((r) => r.role),
    ["feature", "clean"],
  );
  for (const role of view.roles) {
    assert.ok(!("path" in role), "an unscoped --path never rides the list payload");
  }
  assert.ok(view.roles[0]!.diff.includes("widget.md |"), "--stat applies to the first listed role");
  assert.ok(!view.roles[0]!.diff.includes("+# widget"));
  assert.equal(view.roles[1]!.diff, "");
  const widgetCommit = view.roles[0]!.commits.find((c) => c.subject === MSG_WIDGET)!;
  assert.equal(widgetCommit.committedAt, ct * 1000);
});

test("docs-cli-diff: parseLog keeps the epoch-ms committedAt only when readable", () => {
  const sec = 1700000000;
  assert.deepEqual(parseLog(`abc1234\0${sec}\0${MSG_WIDGET}`), [
    { sha: "abc1234", committedAt: sec * 1000, subject: MSG_WIDGET },
  ]);
  const unreadable = parseLog("abc1234\0not-a-time\0subject");
  assert.equal(unreadable.length, 1);
  assert.ok(!("committedAt" in unreadable[0]!), "an unreadable committer time omits the field");
  assert.deepEqual(parseLog(null), []);
});

test("docs-cli-diff: the row's roster claim is one line per role holding pending work", async () => {
  const { repo } = await docFixture();
  assert.ok(
    diffRow().includes("without `--role`, one line per role holding pending work"),
    "the row must claim the no-role form prints one line per role holding pending work",
  );
  const view = await collectTeamChanges(repo);
  const holding = view.roles.filter((r) => r.ahead > 0 || r.dirtyFiles.length > 0);
  assert.equal(holding.length, 1, "only feature holds pending work in this fixture");
  // The rendered roster is exactly the holding role's line, counts derived from the fixture:
  // two commits ahead of main and two dirty files.
  assert.equal(renderTeamChange(view), "feature: 2 commits ahead of main, 2 uncommitted files");
  assert.deepEqual(Object.keys(view).sort(), ["mainBranch", "roles"]);
  const entry = view.roles.find((r) => r.role === "feature")!;
  assert.equal(entry.state, "ready");
  assert.equal(entry.ahead, 2);
  assert.ok(!("diff" in entry), "the roster payload drops the patch fields");
  assert.ok(!("uncommittedDiff" in entry), "the roster payload drops the patch fields");
});

test("docs-cli-diff: -f refuses --json through parseFollowFlag's diff --json label", async () => {
  assert.ok(
    diffRow().includes("refusing `--json`"),
    "the row must claim -f/--follow refuses --json",
  );
  // The refusal runs under a CLI io scope, so fail() throws CliExit(1) with its sentence on
  // the scope's err sink instead of exiting this test process.
  let stderr = "";
  const io: CliIo = { cwd: ROOT, out: () => {}, err: (text: string) => { stderr += text; } };
  await assert.rejects(
    runInCliIo(io, () => parseFollowFlag(["--role", "feature", "-f", "--json"], "diff --json")),
    (err: unknown) => err instanceof CliExit && err.code === 1,
  );
  // The refusal sentence names the view, the way the row's command form does.
  assert.match(stderr, /diff --json prints one document/);
  assert.equal(await runInCliIo(io, () => parseFollowFlag(["--role", "feature", "-f"], "diff --json")), true);
  const source = fs.readFileSync(QUERY_COMMANDS_PATH, "utf8");
  assert.ok(
    source.includes("parseFollowFlag(args, \"diff --json\")"),
    "cmdDiff no longer gates -f/--follow through parseFollowFlag's \"diff --json\" label",
  );
});

test("docs-cli-diff: -f repaints on the 2 s default cadence and ends at its parent's death", async (t) => {
  assert.ok(
    diffRow().includes("repaints the view every couple of seconds until Ctrl+C or its parent process exits"),
    "the row must claim the follow repaints every couple of seconds until its parent exits",
  );
  // The default cadence, with no seam override: followView's own FOLLOW_VIEW_INTERVAL_MS.
  t.mock.timers.enable({ apis: ["setInterval"] });
  // Match the death watch's expected ppid the way test/follow.test.ts does (the suite runner's
  // suiteEnv deletes the supervisor mark); flipping the value away ends the follow.
  const expected = process.env.TUMWATER_SUPERVISOR_PID
    ? Number(process.env.TUMWATER_SUPERVISOR_PID)
    : 4242;
  const parent = { value: expected };
  let frames = 0;
  let done = false;
  let failure: unknown = null;
  const cap = captureStdout();
  const promise = followView(
    () => {
      frames += 1;
      return `frame${frames}`;
    },
    { ppid: () => parent.value, tty: false },
  ).then(
    () => (done = true),
    (err: unknown) => {
      failure = err;
      done = true;
    },
  );
  try {
    // Let the first-paint chain settle so the repaint and death-watch intervals register.
    for (let i = 0; i < 50; i++) await Promise.resolve();
    assert.equal(frames, 1, "the first frame paints before the interval registers");
    t.mock.timers.tick(1999); // retired-name-ok: node:test mock clock
    assert.equal(frames, 1, "no repaint before the 2000 ms default interval elapses");
    t.mock.timers.tick(1); // retired-name-ok: node:test mock clock
    assert.equal(frames, 2, "the repaint lands exactly at the 2000 ms default interval");
    assert.match(cap.out(), /frame1/);
    assert.match(cap.out(), /frame2/);
    // The parent-death rule the row claims: the follow ends when its parent exits.
    parent.value = 1;
    t.mock.timers.tick(5000); // retired-name-ok: node:test mock clock
    await promise;
    assert.ok(done, "the follow resolves at its parent's death");
    assert.equal(failure, null, "the parent-death ending never rejects the follow");
  } finally {
    parent.value = 1;
    t.mock.timers.tick(5000); // retired-name-ok: node:test mock clock
    try {
      await promise;
    } catch {
      // Rejection already recorded above.
    }
    t.mock.timers.reset();
    cap.restore();
  }
});

test("docs-cli-diff: the row's parent-death claim rides the shared follow rule", () => {
  assert.ok(
    diffRow().includes("a backgrounded follow not outliving its parent like `status -f`"),
    "the row must claim the follow does not outlive its parent, like status -f",
  );
  // Both follow mechanisms arm the same parent-death watch, in one leaf module.
  const follow = fs.readFileSync(FOLLOW_PATH, "utf8");
  assert.ok(follow.includes("export function followUntilParentGone"));
  assert.ok(follow.includes("export async function followView"));
  assert.ok(
    follow.split("startParentDeathWatch(").length - 1 >= 2,
    "both follow halves must arm startParentDeathWatch",
  );
  // `status -f`'s frame rides followView; `logs -f` rides followUntilParentGone.
  const query = fs.readFileSync(QUERY_COMMANDS_PATH, "utf8");
  assert.ok(query.includes("await followView(() => renderStatus("), "status -f no longer rides followView");
  const logs = fs.readFileSync(LOG_COMMANDS_PATH, "utf8");
  assert.ok(logs.includes("await followUntilParentGone("), "logs -f no longer rides followUntilParentGone");
});

test("docs-cli-diff: the row's --overlaps claim is the shared-file list with its json shape", async () => {
  assert.ok(
    diffRow().includes("lists each file two or more roles' pending changes touch, one line per path naming those roles"),
    "the row must claim --overlaps lists each file two or more roles' pending changes touch",
  );
  assert.ok(
    diffRow().includes("`--json`: `{mainBranch, state, overlaps}`"),
    "the row must claim the overlaps --json is {mainBranch, state, overlaps}",
  );
  // Two roles hold widget.md, two hold solo.md: the shared files, in code-unit path order.
  const repo = makeRepo();
  await initProject(repo, "docs-cli-diff overlaps");
  const featureWt = await ensureWorktree(repo, "feature", "main");
  fs.writeFileSync(path.join(featureWt, "widget.md"), "# widget\n");
  commitIn(featureWt, MSG_WIDGET);
  const cleanWt = await ensureWorktree(repo, "clean", "main");
  fs.writeFileSync(path.join(cleanWt, "widget.md"), "# other\n");
  fs.writeFileSync(path.join(cleanWt, "solo.md"), "# solo\n");
  const bugWt = await ensureWorktree(repo, "bugfix", "main");
  fs.writeFileSync(path.join(bugWt, "solo.md"), "# solo2\n");
  const view = await collectChangeOverlaps(repo);
  const mainBranch = sh(repo, "git", "rev-parse", "--abbrev-ref", "HEAD");
  assert.deepEqual(view, {
    mainBranch,
    state: "ready",
    overlaps: [
      { path: "solo.md", roles: ["bugfix", "clean"] },
      { path: "widget.md", roles: ["feature", "clean"] },
    ],
  });
  assert.equal(renderChangeOverlaps(view), "solo.md: bugfix, clean\nwidget.md: feature, clean");
});

test("docs-cli-diff: the overlaps --role filter takes a base id's instances, naming every holder", () => {
  assert.ok(
    diffRow().includes("keeps only the files a listed role holds (a base id includes its instances), each still naming every holder"),
    "the row must claim the --role filter takes a base id's instances and names every holder",
  );
  // roleInScope is the membership rule the overlaps filter runs through.
  assert.equal(roleInScope("feature-2", ["feature"]), true, "a base id takes its instances");
  assert.equal(roleInScope("feature", ["feature-2"]), false, "an instance is not its base's member");
  assert.equal(roleInScope("clean", ["feature"]), false, "an unlisted role stays out");
  const view: ChangeOverlapsView = {
    mainBranch: "main",
    state: "ready",
    overlaps: [
      { path: "shared.md", roles: ["feature-2", "clean"] },
      { path: "solo.md", roles: ["clean"] },
    ],
  };
  const scoped = scopeChangeOverlaps(view, ["feature"]);
  // The kept entry still names every holder — the instance and the clean role beside it.
  assert.deepEqual(scoped.overlaps, [{ path: "shared.md", roles: ["feature-2", "clean"] }]);
});

test("docs-cli-diff: the overlaps --path filter keeps files at or under the path, composing", () => {
  assert.ok(
    diffRow().includes("keeps only the files at or under that file or directory, combining with `--role`"),
    "the row must claim the overlaps --path keeps files at or under the path, combining with --role",
  );
  const view: ChangeOverlapsView = {
    mainBranch: "main",
    state: "ready",
    overlaps: [
      { path: "docs/a.md", roles: ["bugfix", "clean"] },
      { path: "docs/deep/b.md", roles: ["feature", "clean"] },
      { path: "widget.md", roles: ["feature", "bugfix"] },
    ],
  };
  const under = scopeChangeOverlapsToPath(view, "docs");
  assert.deepEqual(
    under.overlaps.map((o) => o.path),
    ["docs/a.md", "docs/deep/b.md"],
    "the path itself and everything under it stay",
  );
  const composed = scopeChangeOverlapsToPath(scopeChangeOverlaps(view, ["bugfix"]), "docs");
  assert.deepEqual(composed.overlaps, [{ path: "docs/a.md", roles: ["bugfix", "clean"] }]);
});
