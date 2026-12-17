// Cut releases and bump for the next one. Main always carries the NEXT version; a
// release tags the version main already has:
//
//   node scripts/release.mjs <patch|minor|major>      # release: check the level, push main, wait for CI, tag `v<version>`
//   node scripts/release.mjs bump [patch|minor|major] # set the version to last release + level, commit `tumwater(release): <version>`, push
//   node scripts/release.mjs --status                 # report version/level/tag/CI state, change nothing
//
// The bump is a separate commit AFTER the tag, never part of the release: a tag then
// always names the exact commit CI green-lit while package.json still said the released
// version (the Release workflow's tag-vs-version check passes trivially), and main's
// version means what's next while npm's `latest` means what shipped. The old flow bumped
// before tagging, which folded a version commit into every release.
// This script never publishes: publishing lives in the Release workflow (trusted
// publishing OIDC), so npm only ever ships what CI just tested.
//
// The level is decided at each cut from what the release carries (DEVELOPMENT.md "Choosing
// the version"): major for a rare, remarkable feature, else minor for any feature, else
// patch for fixes only. The bump right after a cut is a patch placeholder, so the release
// path takes the level as a required argument and refuses when main's version is not that
// step over the last release tag. `bump <level>` counts from that tag rather than from
// main's version, so at cut time it re-levels the placeholder up or down.
//
// Refuses to act when: no level is named, the tree is dirty, HEAD is not on main, main
// diverged from origin/main, the version's tag already exists locally or on the remote, the
// version is not the named level over the last release tag, or paseo-plugin/ changed since
// npm got its current version (the cut must bump it) or npm cannot say.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd(); // npm runs scripts from the package root

function die(msg) {
  process.stderr.write(`release: ${msg}\n`);
  process.exit(1);
}

const sh = (...args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  } catch (err) {
    die(`git ${args.join(" ")} failed:\n${err.stderr || err.message}`);
  }
};

/** git that reports failure instead of dying — for pushes the caller can retry. */
const soft = (...args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
};

/** git that reports failure instead of dying and swallows git's own stderr — for `--status`'s
 * remote probes, whose read-only report must not leak a raw `fatal:` line beside its own. A
 * failed probe (no origin remote, unreachable host) returns null; a successful probe with no
 * match returns "", so the caller can tell the two apart. */
const probe = (...args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch {
    return null;
  }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Run `gh` and classify why it did not answer, so the strict `gh()` (release path, dies) and
 * the tolerant `ghSoft()` (`--status`, reports) share one spawn and one set of causes. Returns
 * `{ kind: "ran", stdout }` on a clean exit, else `{ kind: "missing" }` (not installed),
 * `{ kind: "spawn-error", message }`, `{ kind: "killed", signal }`, or `{ kind: "nonzero" }`.
 * A spawn failure that is not "not installed" (EACCES on a non-executable gh, EMFILE under
 * load) or a gh killed by a signal must read as its own cause, not as "no run yet": reading
 * either as "no run yet" would stall the release for five minutes and then report the
 * misleading "CI never started". */
function ghSpawn(args) {
  const out = spawnSync("gh", args, { cwd: root, encoding: "utf8" });
  if (out.error?.code === "ENOENT") return { kind: "missing" };
  if (out.error) return { kind: "spawn-error", message: out.error.message };
  if (out.status === null) return { kind: "killed", signal: out.signal ?? "an unknown signal" };
  if (out.status !== 0) return { kind: "nonzero" };
  return { kind: "ran", stdout: out.stdout };
}

function gh(args) {
  const r = ghSpawn(args);
  if (r.kind === "missing") die("`gh` is not on PATH — install the GitHub CLI to cut releases.");
  if (r.kind === "spawn-error") die(`could not run \`gh\` (${r.message}) — check that the GitHub CLI is installed and executable.`);
  if (r.kind === "killed") die(`\`gh\` was killed by ${r.signal}`);
  if (r.kind === "nonzero") return null; // e.g. no run yet for this commit
  try {
    return JSON.parse(r.stdout);
  } catch {
    // gh can exit 0 with non-JSON on stdout (a warning, a version that changed its output);
    // a raw SyntaxError here would name neither the command nor the text it choked on.
    die(`gh ${args.join(" ")} exited 0 but printed non-JSON — run it by hand to see why:\n${r.stdout.trim().slice(0, 500)}`);
  }
}

/** gh for `--status`: the latest run, or the reason gh could not answer (absent from PATH, a
 * spawn failure such as a non-executable gh, or output that is not JSON). A non-zero exit
 * stays "no run yet", matching the strict gh(). The release path keeps strict gh(), which
 * dies. */
function ghSoft(args) {
  const r = ghSpawn(args);
  if (r.kind === "missing") return { error: "`gh` is not on PATH" };
  if (r.kind === "spawn-error") return { error: `could not run \`gh\` (${r.message})` };
  if (r.kind === "killed") return { error: `\`gh\` was killed by ${r.signal}` };
  if (r.kind === "nonzero") return { run: null };
  try {
    return { run: latestRun(JSON.parse(r.stdout)) };
  } catch {
    return { error: "gh returned non-JSON output" };
  }
}

/** The latest of a `gh run list` array, or null when it holds no rows. Selects the greatest
 * databaseId rather than trusting the array order: the contract here is "latest", and a commit
 * triggered more than once (a re-run, a re-dispatch) must report the newest row's verdict
 * instead of whichever element gh happened to put last. */
function latestRun(runs) {
  if (!runs?.length) return null;
  return runs.reduce((latest, run) => (run.databaseId > latest.databaseId ? run : latest));
}

function ciRun(commit) {
  return latestRun(gh(["run", "list", "--workflow", "CI", "--commit", commit, "--json", "databaseId,status,conclusion"]));
}

async function ciWait(runId) {
  const deadline = Date.now() + 30 * 60 * 1000; // observed CI wall time is ~3.5 minutes
  let state = null;
  while (Date.now() < deadline) {
    const rows = gh(["run", "view", String(runId), "--json", "databaseId,status,conclusion"]);
    if (rows) state = { ...rows, databaseId: runId };
    if (state?.status === "completed") return state;
    await sleep(30_000);
  }
  return { status: "timed-out", conclusion: null, databaseId: runId };
}

// --- arguments ---------------------------------------------------------------

const usage =
  "usage: node scripts/release.mjs <patch|minor|major>\n" +
  "       node scripts/release.mjs bump [patch|minor|major]\n" +
  "       node scripts/release.mjs --status";
const LEVELS = ["patch", "minor", "major"];
/** The rule a cut decides its level by, first match wins — printed when the level is missing
 * so the operator decides it here rather than taking whatever main happens to carry. */
const LEVEL_RULE =
  "  major  the release carries a major, remarkable feature (rare: it must be truly noteworthy)\n" +
  "  minor  otherwise, it carries any feature\n" +
  "  patch  otherwise: bug fixes only\n" +
  'See DEVELOPMENT.md "Choosing the version".';
const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith("-"));
const flags = args.filter((a) => a.startsWith("-"));
const statusOnly = flags.includes("--status");
if (flags.some((f) => f !== "--status")) die(`unknown flag: ${flags.find((f) => f !== "--status")}\n${usage}`);
const bumpMode = positional[0] === "bump";
const releaseLevel = !bumpMode && LEVELS.includes(positional[0]) ? positional[0] : null;
if (positional.length > (bumpMode ? 2 : 1) || (positional[0] && !bumpMode && !releaseLevel)) {
  die(`unknown argument(s): ${positional.join(" ")}\n${usage}`);
}
// --status reports and exits before the bump and release paths run, so `--status bump` (or
// `--status minor`) would silently report state and change nothing — a no-op a user reads as
// a successful bump or cut. Refuse the combination instead of dropping the action.
if (statusOnly && bumpMode) die(`--status only reports state and never bumps — drop \`bump\`, or drop --status to bump\n${usage}`);
if (statusOnly && releaseLevel) die(`--status only reports state and never releases — drop \`${releaseLevel}\`, or drop --status to cut\n${usage}`);
if (bumpMode && positional[1] && !LEVELS.includes(positional[1])) {
  die(`unknown bump level: ${positional[1]}\n${usage}`);
}
const bumpLevel = bumpMode ? (positional[1] ?? "patch") : null;
if (!statusOnly && !bumpMode && !releaseLevel) {
  die(`name the release level: node scripts/release.mjs <patch|minor|major>\n${LEVEL_RULE}`);
}

// --- state -------------------------------------------------------------------

const head = () => sh("rev-parse", "HEAD");
const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const tag = `v${version}`;

/** Whether the version's tag already exists locally or on the remote. The release path calls
 * this after guardMain and stays strict: `sh` dies on an unreachable origin, so a release never
 * proceeds as if a tag it cannot see were free. `--status` does its own tolerant probes. */
function tagTaken() {
  return Boolean(sh("tag", "-l", tag) || sh("ls-remote", "--tags", "origin", `refs/tags/${tag}`));
}

/** [major, minor, patch] of a plain MAJOR.MINOR.PATCH version, or null for anything else. */
function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  return m ? m.slice(1).map(Number) : null;
}

/** The version one `level` step over `base`: major and minor zero the parts below them. */
function nextVersion(base, level) {
  const [major, minor, patch] = parseVersion(base);
  if (level === "major") return `${major + 1}.0.0`;
  if (level === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

/** The level that takes `base` to `version`, or null when no single step does. */
function levelOf(base, version) {
  return LEVELS.find((level) => nextVersion(base, level) === version) ?? null;
}

/** Negative, zero or positive as parsed version `a` sorts before, with, or after `b`. */
function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** The highest released version among `v<MAJOR.MINOR.PATCH>` tags, or null when there is none
 * yet. Takes `git tag -l` output (bare names) and `git ls-remote --tags --refs` output
 * (`<sha>\trefs/tags/<name>`) alike; any other tag name is ignored. */
function lastRelease(...tagLists) {
  let best = null;
  for (const line of tagLists.join("\n").split("\n")) {
    const name = (line.trim().split(/\s+/).pop() ?? "").replace(/^refs\/tags\//, "");
    const parts = name.startsWith("v") ? parseVersion(name.slice(1)) : null;
    if (parts && (!best || compareVersions(parts, best) > 0)) best = parts;
  }
  return best ? best.join(".") : null;
}

/** The last release the strict release and bump paths count from: local tags and origin's,
 * since a tag cut from another clone may not be fetched here. `sh` dies on an unreachable
 * origin, like tagTaken. */
function lastReleaseStrict() {
  return lastRelease(sh("tag", "-l", "v*"), sh("ls-remote", "--tags", "--refs", "origin"));
}

// --- the Paseo plugin ----------------------------------------------------------
// paseo-plugin/ is its own npm package (DEVELOPMENT.md "The Paseo plugin") and keeps the
// opposite version convention from tumwater's: its package.json holds the version npm last got,
// until a cut bumps it. The Release workflow publishes it only when npm lacks that version, so a
// cut that forgets the bump ships the plugin's changes nowhere and the workflow stays green
// (0.19.0/0.19.1 did exactly that). These helpers let --status show the plugin's state and the
// release path refuse that cut before it tags.

const PLUGIN_DIR = "paseo-plugin";
// npmjs.org, not whatever registry the operator's npmrc names: the workflow publishes there,
// and a mirror that lags it would call a published version new.
const PLUGIN_REGISTRY = "https://registry.npmjs.org/";

/** The plugin's state, or null when this checkout has no plugin. Fields: `name`, `version`,
 * `published` (true, false, or null when npm could not answer, with `error` saying why),
 * `base` (the commit the published version was built from: its npm `gitHead` when this clone
 * has it, else the last commit that set the version) and `changed` (`<sha> <subject>` lines of
 * commits that touched the plugin after `base`). */
function pluginState() {
  const manifest = path.join(root, PLUGIN_DIR, "package.json");
  if (!fs.existsSync(manifest)) return null;
  let name;
  let pluginVersion;
  try {
    ({ name, version: pluginVersion } = JSON.parse(fs.readFileSync(manifest, "utf8")));
  } catch (err) {
    return { name: PLUGIN_DIR, version: "?", published: null, error: `${PLUGIN_DIR}/package.json is unreadable (${err.message})`, changed: [] };
  }
  const state = { name, version: pluginVersion, published: null, error: null, base: null, changed: [] };
  const out = spawnSync("npm", ["view", `${name}@${pluginVersion}`, "--json", "--registry", PLUGIN_REGISTRY], { cwd: root, encoding: "utf8" });
  if (out.error) return { ...state, error: `could not run \`npm\` (${out.error.message})` };
  let answer = null;
  try {
    answer = JSON.parse(out.stdout || "null");
  } catch {
    // Not JSON: fall through to the exit status below.
  }
  if (out.status !== 0) {
    // npm answers E404 both for a version it lacks and for a package it has never seen.
    if (answer?.error?.code === "E404") return { ...state, published: false };
    const why = answer?.error?.summary ?? ((out.stderr || "").trim() || (out.stdout || "").trim() || `exit ${out.status}`);
    return { ...state, error: `npm view ${name}@${pluginVersion} failed: ${why.trim().split("\n")[0]}` };
  }
  // npm 11 answers a version spec with an array of matching manifests; older npms with the one.
  if (Array.isArray(answer)) answer = answer.find((m) => m?.version === pluginVersion) ?? null;
  if (answer?.version !== pluginVersion) {
    return { ...state, error: `npm view ${name}@${pluginVersion} answered no manifest for that version` };
  }
  const gitHead = typeof answer.gitHead === "string" ? answer.gitHead : "";
  const known = gitHead && probe("cat-file", "-e", `${gitHead}^{commit}`) !== null;
  const base = known ? gitHead : probe("log", "-1", "--format=%H", '-G"version"', "--", `${PLUGIN_DIR}/package.json`);
  if (!base) return { ...state, published: true, error: `no commit found that ${name}@${pluginVersion} was built from` };
  const log = probe("log", "--format=%h %s", `${base}..HEAD`, "--", PLUGIN_DIR);
  return { ...state, published: true, base, changed: log ? log.split("\n") : [] };
}

/** One line for --status, and the refusal's opening, from pluginState(). */
function pluginLine(p) {
  if (p.error) return `${p.name} ${p.version}: ${p.error}`;
  if (!p.published) return `${p.name} ${p.version}: not on npm yet — the tag publishes it`;
  if (p.changed.length === 0) return `${p.name} ${p.version}: on npm, unchanged since`;
  return (
    `${p.name} ${p.version}: on npm, but ${PLUGIN_DIR}/ changed in ${p.changed.length} commit(s) since — ` +
    `bump it before the tag (DEVELOPMENT.md "The Paseo plugin")`
  );
}

function guardMain() {
  const branch = sh("rev-parse", "--abbrev-ref", "HEAD");
  if (branch !== "main") die(`HEAD is on ${branch}, not main — cut releases from main.`);
  const dirty = sh("status", "--porcelain");
  if (dirty) die(`working tree is not clean — commit or stash first:\n${dirty}`);
  const remoteMain = sh("ls-remote", "origin", "refs/heads/main").split(/\s+/)[0];
  if (!remoteMain) die("origin has no refs/heads/main — is the repo pushed at all?");
  const mergeBase = sh("merge-base", "HEAD", remoteMain);
  if (mergeBase !== remoteMain) die("main has diverged from origin/main — reconcile (pull/rebase) before releasing.");
  return Number(sh("rev-list", "--count", `${remoteMain}..HEAD`));
}

if (statusOnly) {
  const branch = sh("rev-parse", "--abbrev-ref", "HEAD");
  const dirty = sh("status", "--porcelain");
  // A probe returns null when git could not reach origin (no remote, offline) and "" when the
  // remote answered with no match. Only a reachable remote is worth asking gh about, and only
  // then can the remote tag state be known.
  const remoteMainProbe = probe("ls-remote", "origin", "refs/heads/main");
  const remoteReachable = remoteMainProbe !== null;
  const remoteMain = remoteMainProbe ? remoteMainProbe.split(/\s+/)[0] : null;
  // The remote ref's object is absent locally whenever origin is ahead and this clone has not
  // fetched it; a strict `rev-list` would then die on git's raw fatal, the very leak this
  // read-only report exists to avoid. A failed count is reported, not fatal, like every other
  // probe here.
  const aheadProbe = remoteMain ? probe("rev-list", "--count", `${remoteMain}..HEAD`) : null;
  const ci = remoteReachable
    ? ghSoft(["run", "list", "--workflow", "CI", "--commit", head(), "--json", "databaseId,status,conclusion"])
    : { error: "origin unavailable" };
  const localTag = Boolean(sh("tag", "-l", tag));
  const remoteTagProbe = remoteReachable ? probe("ls-remote", "--tags", "origin", `refs/tags/${tag}`) : null;
  const tagLine = localTag
    ? "already exists"
    : remoteTagProbe
      ? "already exists on origin"
      : !remoteReachable
        ? "not created locally (origin unavailable)"
        : remoteTagProbe === null
          ? "local state only (remote tag probe failed)"
          : "not yet created";
  // The level main's version is over the last release: the step a cut must name. Origin's
  // tags join the local ones when origin answers; otherwise the line says it saw local only.
  const remoteTags = remoteReachable ? probe("ls-remote", "--tags", "--refs", "origin") : null;
  const released = lastRelease(sh("tag", "-l", "v*"), remoteTags ?? "");
  const seen = remoteTags === null ? " (local tags only)" : "";
  const level = released && parseVersion(version) ? levelOf(released, version) : null;
  const levelLine = !parseVersion(version)
    ? `${version} is not MAJOR.MINOR.PATCH`
    : !released
      ? `no release tag yet${seen}`
      : level
        ? `${level} over v${released}${seen}`
        : `${version} is no single step over v${released}${seen} — ` +
          LEVELS.map((l) => `${l} ${nextVersion(released, l)}`).join(", ");
  console.log(`version ${version} → tag ${tag} @ ${head().slice(0, 8)} on ${branch}${dirty ? " (dirty!)" : ""}`);
  console.log(`level: ${levelLine}`);
  console.log(
    `origin/main: ${
      remoteMain
        ? aheadProbe === null
          ? "unavailable (remote main not fetched locally)"
          : `${Number(aheadProbe)} commit(s) to push`
        : "unavailable (no origin remote, or unreachable)"
    }`,
  );
  console.log(`CI: ${ci.error ? ci.error : ci.run ? `run ${ci.run.databaseId}: ${ci.run.status} ${ci.run.conclusion ?? ""}` : "no run yet for HEAD"}`);
  console.log(`tag: ${tagLine}`);
  const plugin = pluginState();
  if (plugin) console.log(`plugin: ${pluginLine(plugin)}`);
  process.exit(0);
}

// --- bump: the version commit that follows a release, or re-levels one -------
// The target counts from the last release tag, not from main's version: right after a cut the
// two agree, and at the next cut `bump minor` over a 0.4.8 placeholder (last release 0.4.7)
// yields 0.5.0, while `bump patch` over a 0.5.0 yields 0.4.8. Re-running is a no-op.

if (bumpMode) {
  const ahead = guardMain();
  const released = lastReleaseStrict();
  const base = released ?? version;
  if (!parseVersion(base)) die(`package.json version ${version} is not MAJOR.MINOR.PATCH — set it by hand.`);
  const target = nextVersion(base, bumpLevel);
  const over = released ? ` over v${released}` : "";
  if (target === version) {
    console.log(`main already carries ${version} (${bumpLevel}${over}); nothing to bump.`);
    process.exit(0);
  }
  const out = spawnSync("npm", ["version", "--no-git-tag-version", target], { cwd: root, encoding: "utf8" });
  // A spawn failure (npm not on PATH, a non-executable npm) leaves status null and stdout/
  // stderr undefined, so the message below would throw a bare TypeError instead of naming
  // the cause — the same distinction ghSpawn draws for gh. Check the spawn error first.
  if (out.error) die(`could not run \`npm\` (${out.error.message}) — \`npm version\` needs the npm CLI on PATH.`);
  if (out.status !== 0) die(`npm version failed: ${(out.stderr || out.stdout || "").trim()}`);
  const newVersion = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
  sh("add", "package.json", "package-lock.json");
  sh("commit", "-m", `tumwater(release): ${newVersion}`);
  if (soft("push", "origin", "main") === null) {
    // The team lands commits continuously; replay the bump on the new main and retry once.
    console.log("push rejected — origin moved; replaying the bump on the new main…");
    if (soft("pull", "--rebase", "origin", "main") === null) die("could not rebase onto origin/main — reconcile manually, then re-run.");
    if (soft("push", "origin", "main") === null) die("push still rejected after rebase — reconcile manually, then re-run.");
  }
  console.log(`bumped ${version} → ${newVersion} (${bumpLevel}${over}); committed and pushed (was ${ahead} commit(s) ahead).`);
  console.log(
    `cut it with RELEASE_NOTES.md headed "# tumwater ${newVersion}": node scripts/release.mjs ${bumpLevel}` +
      ' — re-level first if what it carries calls for another level (DEVELOPMENT.md "Choosing the version").',
  );
  process.exit(0);
}

// --- release: tag what main already carries ----------------------------------

const ahead = guardMain();
if (tagTaken()) die(`tag ${tag} already exists — if it is wrong, delete it on both sides and re-cut.`);
if (!parseVersion(version)) die(`package.json version ${version} is not MAJOR.MINOR.PATCH — set it by hand.`);
// The named level is the decision; main's version must already be that step over the last
// release, so a patch placeholder never ships a release that carries features (or the reverse).
const released = lastReleaseStrict();
if (released && nextVersion(released, releaseLevel) !== version) {
  const want = nextVersion(released, releaseLevel);
  die(
    `main carries ${version}, but a ${releaseLevel} release over v${released} is ${want}.\n` +
      `Re-level first: node scripts/release.mjs bump ${releaseLevel}, head RELEASE_NOTES.md ` +
      `"# tumwater ${want}", then re-run node scripts/release.mjs ${releaseLevel}.`,
  );
}
const kind = released ? `a ${releaseLevel} release over v${released}` : `the first release (${releaseLevel})`;
// The plugin rides every cut: refuse a tag that would leave its changes unpublished, or that
// cannot tell, rather than let the workflow's publish skip them in silence.
const plugin = pluginState();
if (plugin?.error) die(`cannot check the Paseo plugin — ${pluginLine(plugin)}. Fix that, then re-cut.`);
if (plugin?.published && plugin.changed.length > 0) {
  die(
    `${pluginLine(plugin)}:\n  ${plugin.changed.join("\n  ")}\n` +
      `Bump ${PLUGIN_DIR}/package.json and its lockfile, merge it, then re-cut.`,
  );
}

console.log(`releasing ${version} → tag ${tag} @ ${head().slice(0, 8)} (${ahead} commit(s) to push) — ${kind}`);

console.log("pushing main…");
sh("push", "origin", "main");

console.log("waiting for CI on the pushed commit…");
const pushed = head();
const deadline = Date.now() + 5 * 60 * 1000;
while (!ciRun(pushed) && Date.now() < deadline) await sleep(15_000);
const run = ciRun(pushed);
if (!run) die("CI never started for the pushed commit within 5 minutes — check Actions, then re-run with --status.");

const state = await ciWait(run.databaseId);
if (state.status === "timed-out") {
  die(`CI (run ${state.databaseId}) still running after 30 minutes — check it, then re-run with --status.`);
}
if (state.conclusion !== "success") {
  die(`CI run ${state.databaseId} concluded ${state.conclusion} — fix and re-cut.`);
}

console.log(`CI green (run ${state.databaseId}); pushing tag ${tag}…`);
sh("tag", "-a", tag, "-m", `tumwater ${version}`, pushed);
sh("push", "origin", tag);

console.log(`tag ${tag} pushed — release.yml publishes to npm via trusted publishing and creates the GitHub release.`);
console.log("watch it: gh run watch $(gh run list --workflow Release --limit 1 --json databaseId -q '.[0].databaseId')");
console.log("then bump for the next cut: node scripts/release.mjs bump");
