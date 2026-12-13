/** The git-repo and project-dir fixtures tests stand their scenarios on: the per-process
 * temp root (tmpdir), raw shell plumbing (sh), makeRepo / initializedRepo (a repo, plain or
 * run through initProject), worktreeAt (a linked role worktree), acpRepo (an ACP session cwd —
 * config marker plus a committed seed), writeConfig (a seeded tumwater.json), and mergeWork (a
 * commit on main that counts as work for the deferral rule).
 * Split from the old util.ts grab-bag, now dissolved into the topic-named modules
 * (oracles.ts, log-fixtures.ts, runner-fixtures.ts, gui-fixtures.ts); the live-orchestrator,
 * fake-pi, and fake-command families live in their own modules (orchestrator-fixtures.ts,
 * fake-pi.ts, fake-commands.ts). The dependency runs one way: the other test modules and
 * the tests import from here; this module imports only the leaf fake-command utilities
 * (fake-commands.ts), never another fixture family.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import type { TestContext } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { initProject } from "../../src/init/init.js";
import { ensureWorktree } from "../../src/git/worktree.js";
import { resetResolvedGit } from "../../src/git/git-run.js";
import { ensureParentDir } from "../../src/files/files.js";
import { pathPrepend, projManifest, writeScript } from "../fakes/fake-commands.js";

/** Per-process root for every test temp dir: created on first use, torn down synchronously at
 * process exit. A full suite run (one worker process per test file) therefore abandons at most
 * one directory per file instead of one per tmpdir() call (~500 per run), which kept $TMPDIR
 * growing until mkdtemp itself dominated suite runtime. */
let runRoot: string | undefined;

function testRunRoot(): string {
  if (runRoot === undefined) {
    runRoot = fs.mkdtempSync(path.join(os.tmpdir(), "tumwater-test-run-"));
    process.once("exit", () => {
      if (runRoot === undefined) return;
      try {
        fs.rmSync(runRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
      } catch {
        // Best effort: one leaked root per crashed process is still bounded.
      }
    });
  }
  return runRoot;
}

export function tmpdir(prefix = "tumwater-test-"): string {
  return fs.mkdtempSync(path.join(testRunRoot(), prefix));
}

/** True when the test process runs as root (getuid() is 0) — the one spelling of that probe,
 * shared by every permission-fixture test (chmod cannot stop a root process, so those tests
 * skip or branch on the predicate instead of asserting a failure that cannot fire). */
export function runningAsRoot(): boolean {
  return process.getuid?.() === 0;
}

/** Skip the running test when it runs as root, where a chmod-based permission failure cannot
 * fire (runningAsRoot): one home for the skip-and-return dance and its default reason, shared
 * by the permission fixtures. Callers whose reason differs pass it as `reason`. Returns true
 * when it skipped, so the call site reads `if (skipIfRoot(t)) return;`. */
export function skipIfRoot(t: TestContext, reason = "chmod cannot stop a root process"): boolean {
  if (!runningAsRoot()) return false;
  t.skip(reason);
  return true;
}

export function sh(cwd: string, cmd: string, ...args: string[]): string {
  return execFileSync(cmd, args, { cwd, encoding: "utf8" }).trimEnd();
}

/** A strict git runner over `dir`: spawn git there with the fixture commit identity and no
 * GPG signing, throw naming the failing command on a non-zero exit, and return trimmed
 * stdout. The one home of the github-issue tests' hand-rolled per-fixture `git` closure
 * (close, outcome, scan, queue, ledger-race each carried an identical copy), so the identity
 * flags and the failure message cannot drift between them. Callers that only commit ignore
 * the returned string. Sites that spell their own git invocation differently (a different or
 * absent identity, `-C <repo>`) deliberately keep their own wrapper — see headSha's note. */
export function gitRunner(dir: string): (...args: string[]) => string {
  return (...args: string[]): string => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
      cwd: dir,
      encoding: "utf8",
    });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
}

/** main's current commit sha — the head every "did this merge move main" assertion captures
 * before acting and re-reads after (merger, drain, merge, baseline, review, runner tests), so the
 * pinned-ref spelling cannot drift between them and a typo'd ref fails in one place. */
export function mainSha(dir: string): string {
  return sh(dir, "git", "rev-parse", "main");
}

/** The current commit sha of `dir` (its HEAD), wherever it is a worktree or the repo itself —
 * the one home of the tests' 129 `sh(dir, "git", "rev-parse", "HEAD")` reads, so the ref
 * spelling and the `sh()` trimEnd contract cannot drift between them. (orchestrator-director's
 * shaOnSideBranch keeps its own read through a local spawnSync wrapper, `g`.) */
export function headSha(dir: string): string {
  return sh(dir, "git", "rev-parse", "HEAD");
}

/** Assert a repo or worktree dir has a clean `git status --porcelain` — the single home of the
 * tests' "no stray edits / no uncommitted work" assertion (init, cli, merger, merge, and
 * runner tests carried ~20 identical copies). An optional label is forwarded so the sites that
 * named the assertion keep their failure message. Sites asserting a *non*-clean status (a
 * conflict, an expected untracked file) assert something different and keep their own spelling. */
export function assertClean(dir: string, message?: string): void {
  const status = sh(dir, "git", "status", "--porcelain");
  if (message === undefined) assert.equal(status, "");
  else assert.equal(status, "", message);
}

/** Assert a worktree has no merge or rebase left in progress and is back on its committed
 * branch state — the merge tests' shared "settled" assertion (merge-git and merge-pipeline
 * tests each declared their own copy of this wrapper). The message names the rebase so a
 * mid-conflict leftover is not mistaken for a stray edit. */
export function assertWorktreeSettled(wt: string): void {
  assertClean(wt, "worktree clean, no rebase in progress");
}

/** A scratch bin dir whose only entry is a symlink to the real git: a restricted PATH that
 * keeps git working (repo checks, merge, the worktree helpers) while dropping every other
 * binary — pi, npm — so a test can isolate exactly one missing tool. Tests that need the dir
 * to stay findable in failures pass a distinctive `prefix`. */
/** Install a logging `git` shim at the front of PATH that appends each invocation's args
 * to `logFile` before exec'ing the real git (so behavior stays correct). Returns a restore
 * function. Lets a test assert exactly which subprocesses a code path spawned — the same
 * PATH technique fakePi uses for pi. */
export function loggingGit(logFile: string): () => void {
  const dir = tmpdir("fake-git-");
  const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim().split("\n")[0];
  writeScript(path.join(dir, "git"), `echo "$@" >> ${logFile}\nexec "${real}" "$@"`);
  const restorePath = pathPrepend(dir);
  // The harness resolves its git binary once per process (git-run.ts's resolvedGitBin), so a
  // cache warmed under the original PATH would spawn the cached absolute binary and bypass the
  // fake this fixture just installed — the log would stay empty. Reset both directions so the
  // PATH swap is what the next harness call sees.
  resetResolvedGit();
  return () => {
    restorePath();
    resetResolvedGit();
  };
}

export function gitOnlyBinDir(prefix = "tumwater-test-bin-"): string {
  const binDir = tmpdir(prefix);
  const gitPath = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  fs.symlinkSync(gitPath, path.join(binDir, "git"));
  return binDir;
}

/** Write `content` to `path.join(dir, name)` and commit everything in `dir` with `message` —
 * the standard "advance a repo by one plain commit" move the git tests repeat dozens of times
 * (diverging main, seeding conflicts, laying down history). Sync, using the fixtures' sh()
 * spelling so it relies on gitInit's config-file identity like every other fixture call. */
export function seedCommit(dir: string, name: string, content: string, message: string): void {
  fs.writeFileSync(path.join(dir, name), content);
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-m", message);
}

/** Seed a conflicting divergence for a rebase test: commit a "branch version" of `name` on
 * the worktree's branch, then a different "main version" of the same file on the repo's main,
 * so the next rebase of `wt` onto main stops mid-conflict. The one home of that seed pair,
 * which git.test.ts hand-rolled eight times (in both orders — the two commits touch different
 * branches, so the order is immaterial). The messages default to the shared "seed edit"
 * vocabulary; tests seeding a differently named file pass their plainer "edit" variants. */
export function seedConflict(
  repo: string,
  wt: string,
  name = "seed.txt",
  mainMsg = "main seed edit",
  branchMsg = "branch seed edit",
): void {
  seedCommit(wt, name, "branch version\n", branchMsg);
  seedCommit(repo, name, "main version\n", mainMsg);
}

/** `git init -b main` in `dir` with the fixtures' commit identity. The identity is appended to
 * .git/config directly — byte for byte what `git config user.name test` and `git config
 * user.email …` write — because fixture repos are made ~600 times a suite and each spawn
 * costs more than the whole append. */
export function gitInit(dir: string): void {
  sh(dir, "git", "init", "-b", "main");
  fs.appendFileSync(path.join(dir, ".git", "config"), "[user]\n\tname = test\n\temail = test@example.com\n");
}

/** The environment this worker started with, captured at import: makeRepo's and initializedRepo's
 * templates are built lazily, and a test may by then have put a fake or logging git first on PATH.
 * The templates must come from the real one either way. */
const IMPORT_ENV = { ...process.env };

/** This process's makeRepo template: a repo built once with exactly the init → seed.txt → commit
 * sequence makeRepo documents, which every later makeRepo copies instead of re-running.
 * makeRepo is the suite's most common fixture (~1,400 calls a run), and its three git spawns
 * were about one in seven of the suite's git processes. Process creation, not test code, bounds
 * the suite (DEVELOPMENT.md). The copy is a plain file copy of a loose-object repo whose config
 * holds no absolute path. Every repo it makes in a process shares one seed commit SHA, as repos
 * made within the same second always did. */
let repoTemplate: string | undefined;

function makeRepoTemplate(): string {
  if (repoTemplate !== undefined) return repoTemplate;
  const dir = path.join(testRunRoot(), "make-repo-template");
  fs.mkdirSync(dir);
  const run = (...args: string[]) => execFileSync("git", args, { cwd: dir, env: IMPORT_ENV, stdio: "ignore" });
  run("init", "-b", "main");
  fs.appendFileSync(path.join(dir, ".git", "config"), "[user]\n\tname = test\n\temail = test@example.com\n");
  fs.writeFileSync(path.join(dir, "seed.txt"), "seed\n");
  run("add", "-A");
  run("commit", "-m", "seed");
  repoTemplate = dir;
  return dir;
}

/** True when any file under `dir` — any depth, including .git — contains `needle`. initProject
 * writes no absolute path today, so a hit means a copy of the template would leak the template's
 * path into every per-test repo; the caller falls back to the per-test initProject path then. */
function dirContains(dir: string, needle: string): boolean {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (dirContains(p, needle)) return true;
    } else {
      try {
        if (fs.readFileSync(p, "utf8").includes(needle)) return true;
      } catch {
        // Unreadable entry — not a hit.
      }
    }
  }
  return false;
}

/** The `initializedRepo` template: one initialized tumwater project built once per test process
 * (same shape makeRepoTemplate plays for makeRepo), rooted at `<runRoot>/init-template/project`.
 * Copying it costs ~6 ms against ~40 ms and six git spawns for a fresh initProject. Returns
 * null when the template cannot be trusted (it holds its own absolute path), so the caller
 * falls back to the per-test initProject path. */
let initTemplate: string | undefined | null = undefined;

async function initTemplateDir(): Promise<string | null> {
  if (initTemplate !== undefined) return initTemplate;
  // <runRoot>/init-template/project: a fixed internal basename so every name-derived byte
  // (README.md's project name, the seed commit) stays identical to what the copy reads.
  const dir = path.join(testRunRoot(), "init-template", "project");
  fs.mkdirSync(dir, { recursive: true });
  // makeRepo seeds a tracked seed.txt via the shared makeRepo template (seed commit), then
  // initProject layers the tumwater bootstrap commit on top — the exact shape initializedRepo
  // returns today. Without the makeRepo step a copy would lose the seed.txt that pinLeftover
  // and friends write and commit.
  makeRepo(dir);
  // Build the template off the worker's import-time environment: a test may by then have put a
  // fake or logging git first on PATH, and the template must come from the real one either way.
  const prevEnv = process.env;
  process.env = { ...IMPORT_ENV };
  try {
    await initProject(dir, "A test project.");
  } finally {
    process.env = prevEnv;
  }
  if (dirContains(dir, dir)) {
    process.stderr.write(`initializedRepo: template at ${dir} holds its own path; falling back to per-test initProject\n`);
    initTemplate = null;
    return null;
  }
  initTemplate = dir;
  return dir;
}

/** Per-process counter for the per-copy HEAD amend — keeps one repo's HEAD unique even inside
 * the same wall-clock second. */
let initTemplateCounter = 0;

/** Copy the template into a fresh temp dir and give the copy its own HEAD by amending the init
 * commit once with a per-process counter in GIT_COMMITTER_DATE/GIT_AUTHOR_DATE. One spawn per
 * copy, against today's six. */
async function initializedRepoFromTemplate(): Promise<string | null> {
  const template = await initTemplateDir();
  if (template === null) return null;
  // <tmpdir>/project: the copy has a fixed internal basename (`project`), so every
  // name-derived byte (README.md's project name, the seed commit) stays identical to the
  // template's; the per-call tmpdir still makes each copy land in a unique directory.
  const repo = path.join(tmpdir("init-template-"), "project");
  fs.cpSync(template, repo, { recursive: true });
  const n = ++initTemplateCounter;
  // Base + n seconds: a strictly increasing timestamp per copy, so the SHA cannot repeat even
  // when two copies land in the same wall-clock second.
  const stamp = new Date(Date.UTC(2026, 0, 2, 0, 0, 0) + n * 1000).toISOString();
  execFileSync("git", ["commit", "--amend", "--no-edit"], {
    cwd: repo,
    env: { ...process.env, GIT_COMMITTER_DATE: stamp, GIT_AUTHOR_DATE: stamp },
    stdio: "ignore",
  });
  return repo;
}

/** Create a git repo on branch `main` with one commit — in a fresh temp dir by default, or at
 * `dir` when the test needs a particular location (e.g. nested under an installed root). The
 * repo is a copy of this process's template (makeRepoTemplate), byte for byte what the init →
 * add → commit sequence produced there. A `dir` that already holds files gets the real
 * sequence instead, because `add -A` would commit them into the seed. */
export function makeRepo(dir = tmpdir()): string {
  fs.mkdirSync(dir, { recursive: true });
  if (fs.readdirSync(dir).length > 0) {
    gitInit(dir);
    fs.writeFileSync(path.join(dir, "seed.txt"), "seed\n");
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-m", "seed");
    return dir;
  }
  fs.cpSync(makeRepoTemplate(), dir, { recursive: true });
  return dir;
}

/** A makeRepo'd repo that has run initProject — the standard fixture for tests that drive a
 * full run or merger against an initialized tumwater project. Shared by the runner e2e slices,
 * which each used to carry their own identical copy.
 *
 * Fast path: copies this process's initialized-template project (one git amend per copy). The
 * template is built once on first use off the worker's import-time environment, so a test that
 * has put a fake or logging git first on PATH cannot change the template; a template that
 * itself holds its absolute path — a path leak that would put the template's path into every
 * copy — falls back to a per-test initProject and says so on stderr. */
export async function initializedRepo(): Promise<string> {
  const repo = await initializedRepoFromTemplate();
  if (repo !== null) return repo;
  const fallback = makeRepo();
  await initProject(fallback, "A test project.");
  return fallback;
}

/** An initializedRepo'd repo plus a role's worktree off main — the base the merge-git,
 * merge-pipeline, refusal, retire, run-stage, and run-verdict tests stage their scenarios on,
 * several of which used to carry their own identical initializedRoot/setup copy. The role
 * defaults to improve; pass one for tests that need a specific role's worktree. */
export async function initializedWorktree(role = "improve"): Promise<{ root: string; wt: string }> {
  const root = await initializedRepo();
  const wt = await ensureWorktree(root, role, "main");
  return { root, wt };
}

/** An initialized git repo for an ACP session cwd: `git init -b <branch>`, a `tumwater.json`
 * of `{}` at the toplevel (the marker the session resolver reads), and one committed seed
 * file. The single home of the four ACP test files' copy-pasted initializedRepo/repo fixtures
 * (acp-session-open, acp-reattach, acp-server, acp-role-prompt — identical bodies differing
 * only in their temp-dir prefix, branch argument, and commit-identity spelling); the commits
 * go through gitRunner, and no test asserts on the fixture's author or commit shas. */
export function acpRepo(branch = "main"): string {
  const dir = tmpdir();
  const git = gitRunner(dir);
  git("init", "-b", branch);
  fs.writeFileSync(path.join(dir, "tumwater.json"), "{}\n");
  fs.writeFileSync(path.join(dir, "file.txt"), "seed\n");
  git("add", ".");
  git("commit", "-m", "seed");
  return dir;
}

/** Stage everything and commit in a fixture dir — the tests' one way to put work on a branch
 * or main, so the sweeping `git add -A` + commit pair lives once. */
export function commitIn(dir: string, msg: string): void {
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-m", msg);
}

/** Make an empty commit with `subject` on the current branch and return its new sha — the way
 * tests put a commit on a branch with no file change. Callers: cli-reviews-requeue,
 * gui-post-review-requeue. */
export function commitEmpty(dir: string, subject: string): string {
  sh(dir, "git", "commit", "--allow-empty", "-q", "-m", subject);
  return headSha(dir);
}

/** Stage everything and commit on the current branch with the pinned, far-past committer date
 * (the same PIN_COMMITTER_DATE pinOffMain uses, for the same reason: git equalizes two commits
 * that share tree, parent, identity, message, timezone and wall-clock second into the SAME sha,
 * and a green verdict a sibling test cached on that sha leaks into this one through the shared
 * in-process baseline cache — the redeploy-wiring watch-target flake, BUGS.md 2026-10-25). A
 * pinned date keeps the commit's sha out of every "now" sibling's second, so the test's verdict
 * assumption cannot be poisoned by a timing collision. */
export function pinnedCommit(dir: string, msg: string): void {
  sh(dir, "git", "add", "-A");
  execFileSync("git", ["commit", "-m", msg], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, GIT_COMMITTER_DATE: PIN_COMMITTER_DATE },
  });
}

// Pin commits get a fixed, far-past committer date so a "now" cherry-pick back onto main can
// never fall in the same wall-clock second as the pin. When a pin and its cherry-pick share one
// second and everything else (tree, parent, identity, message, timezone) is identical, git gives
// them the SAME sha — which would make the batch's "the head re-committed" assertion a false
// failure. Backdating the pin makes its committer date always differ from the pick's "now".
const PIN_COMMITTER_DATE = "2001-01-01T00:00:00 -0700";

/** Commit one change on a detached HEAD and hand the repo back on main, returning the new
 * commit's sha — the "a run's leftover, pinned off main" shape the tests build.
 * `change` writes the off-main edit (a file write or append in the common case); `reset`
 * drops any prior detached commit first so each pin stands alone on main's tip. */
export function pinOffMain(
  dir: string,
  change: (dir: string) => void,
  message: string,
  opts: { reset?: boolean } = {},
): string {
  sh(dir, "git", "checkout", "--detach");
  if (opts.reset) sh(dir, "git", "reset", "--hard", "main");
  change(dir);
  sh(dir, "git", "add", "-A");
  execFileSync("git", ["commit", "-m", message], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, GIT_COMMITTER_DATE: PIN_COMMITTER_DATE },
  });
  const sha = headSha(dir);
  sh(dir, "git", "checkout", "main");
  return sha;
}

/** Give a repo a committed package.json carrying `version` — the base the release-script
 * tests stand on, since scripts/release.mjs reads the version from it. */
export function seedPackage(root: string, version: string): void {
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "tumwater", version }));
  commitIn(root, "package");
}

/** A makeRepo'd repo on main with a committed package.json and a bare `origin` it has already
 * pushed main to: the smallest non-diverged base the release path needs to get past guardMain
 * and reach its push/CI/tag behavior. */
export function pushedRepo(version = "0.1.0"): { root: string; origin: string } {
  const root = makeRepo();
  seedPackage(root, version);
  const origin = tmpdir("release-origin-");
  sh(origin, "git", "init", "--bare");
  sh(root, "git", "remote", "add", "origin", origin);
  sh(root, "git", "push", "origin", "main");
  return { root, origin };
}

/** Seed a fixture's tumwater.json with the given (partial) config: the project config file's
 * name and write convention live here, so a test states only the keys under test. Fixtures
 * that deliberately write torn or invalid JSON keep their own raw writeFileSync. */
/** Make a repo's main "red": commit a package.json whose test script fails (appending to
 * `counter` so tests can count how often npm actually ran), plus an untracked node_modules dir
 * at root — the installed-project signature detectBuildCheck walks up to from the worktree. */
export function makeMainRed(repo: string, counter: string): void {
  fs.mkdirSync(path.join(repo, "node_modules")); // untracked install marker (gitignored in real projects)
  fs.writeFileSync(
    path.join(repo, "package.json"),
    projManifest({ test: `echo baseline-failure-line; echo run >> ${counter}; exit 1` }),
  );
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "make main red");
}

export function writeConfig(dir: string, value: unknown): void {
  fs.writeFileSync(path.join(dir, "tumwater.json"), JSON.stringify(value));
}

/** Overwrite `file` with the shared unparseable-JSON payload ("{ not json"): the single home
 * of the malformed-JSON fixture the parse-failure tests used to hand-roll as
 * `fs.writeFileSync(file, "{ not json")` (config, templates, state files, package.json —
 * every "bad bytes degrade gracefully" shape). Returns `file` so a fixture writer that also
 * mints the path composes inline. Only the fully unparseable payload lives here: a torn
 * (truncated but still shapeful) write is a distinct fixture per test, so those stay local.
 * The exact bytes match what the sites hand-rolled, so every JSON.parse failure and error
 * message under test is unchanged. */
export function writeMalformedJson(file: string): string {
  fs.writeFileSync(file, "{ not json");
  return file;
}

/** Write a backlog fixture file (PLANS.md, BUGS.md, or QUESTIONS.md) from its sections. The
 * single home of the skeleton every backlog fixture used to hand-roll — title heading, blank
 * line, each `## ` section heading with its body — so a test states only the entries under
 * test. A section with no body renders the canonical `_None yet._` placeholder the init
 * templates seed; a body is trimmed at its edges (the parsers trim it right back). The exact
 * bytes match the hand-rolled arrays the fixtures used before: title, blank, heading, blank,
 * body, blank, next heading — so the parsers under test see the documents they always did. */
interface BacklogSection {
  /** The section's full heading line, as the real files carry it (e.g. "## Planned"). */
  heading: string;
  /** The section's body below its heading, verbatim; omitted means "empty section". */
  body?: string;
}

export function writeBacklogFile(
  root: string,
  file: "PLANS.md" | "BUGS.md" | "QUESTIONS.md",
  sections: BacklogSection[],
): void {
  const title = file === "PLANS.md" ? "# Plans" : file === "BUGS.md" ? "# Bugs" : "# Questions";
  const out = [title, ""];
  sections.forEach((section, i) => {
    if (i > 0) out.push("");
    const body = section.body === undefined ? "_None yet._" : section.body.trim();
    out.push(section.heading, "", ...body.split("\n"));
  });
  fs.writeFileSync(path.join(root, file), out.join("\n") + "\n");
}

/** A PLANS.md document string with two one-line planned entries, Alpha and Beta, under
 * `## Planned`, and an empty `## Done`: the two-deep eligible queue the instance-claim and
 * staging tests start from. The single home of the byte-identical array three test files
 * hand-rolled (orchestrator.e2e, orchestrator-scheduling, run-stage). */
export function twoPlansDoc(): string {
  const entry = (name: string) => `### ${name} (planned 2026-01-01 by operator)\n\nBody.`;
  return ["# Plans", "", "## Planned", "", entry("Alpha"), "", entry("Beta"), "", "## Done", ""].join("\n");
}

/** Seed one open bug into BUGS.md's `## Open` placeholder: read-modify-write the file the
 * orchestrator e2e scenarios stand on, swapping the section's `_None yet._` body for a single
 * `### An open bug` heading. The section-anchored pattern hits only that placeholder, so
 * `## Fixed` keeps its own. The single home of the copy-pasted block the four orchestrator
 * e2e files used to hand-roll (7 sites). */
export function seedOpenBug(repo: string): void {
  fs.writeFileSync(
    path.join(repo, "BUGS.md"),
    fs.readFileSync(path.join(repo, "BUGS.md"), "utf8").replace("## Open\n\n_None yet._", "## Open\n\n### An open bug\n"),
  );
}

/** A makeRepo'd repo (no package.json — nothing declares a build check) plus a linked
 * worktree for `role` at the real location, checked out to pristine main: the shape the
 * no-check-declared baseline tests need. `dir` is the repo path, created if missing. */
export function worktreeAt(root: string, role: string): string {
  const wt = path.join(root, ".tumwater", "worktrees", role);
  ensureParentDir(wt);
  sh(root, "git", "worktree", "add", "-b", `tumwater/${role}`, wt, "main");
  return wt;
}

/** Merge a commit on main that counts as "work" for need-based prioritization, so deferrable
 * maintenance roles wake and re-run. Tests that pin scheduling-adjacent behavior (config
 * reloads, resets, gates) use it to keep their maintenance roles running — the deferral rule
 * itself is pinned in its own test in orchestrator.e2e.test.ts. */
export function mergeWork(repo: string): void {
  fs.writeFileSync(
    path.join(repo, `work-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`),
    "work\n",
  );
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "tumwater(feature): test work merge");
}

/** A team root `R` (realpathed: macOS `/var` is `/private/var`) holding
 * `.tumwater/worktrees/_slot-1`, a committed repo with no tumwater.json — what a role's cwd looks
 * like inside a team workspace. */
export function teamWorkspace(): { root: string; slot: string } {
  const root = fs.realpathSync(tmpdir());
  const slot = path.join(root, ".tumwater", "worktrees", "_slot-1");
  makeRepo(slot);
  return { root, slot };
}

/** A repo whose BUGS.md is `bugs`, committed, with `.tumwater/` (the locks' and quarantine's
 * parent) kept out of git status. Shared by the bug-waits and main-watch-quarantine suites. */
export function repoWithBugs(bugs: string): string {
  const root = makeRepo();
  seedCommit(root, "BUGS.md", bugs, "seed bugs");
  fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
  fs.mkdirSync(path.join(root, ".git", "info"), { recursive: true });
  fs.appendFileSync(path.join(root, ".git", "info", "exclude"), ".tumwater/\n");
  return root;
}
