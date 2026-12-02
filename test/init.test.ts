import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initProject } from "../src/init/init.js";
import {
  BRIEF_TEXT_MAX_CHARS,
  PROMPT_END,
  PROMPT_START,
  briefFile,
  readBriefText,
} from "../src/brief/brief.js";
import { defaultConfig, loadConfig } from "../src/config/config.js";
import { validateConfig } from "../src/config/config-validation.js";
import { VALIDATION_GAP_TAGS } from "../src/roles/role-guidance.js";
import { exampleConfigPath } from "../src/paths.js";
import { teamWorkspace } from "./fixtures/repo-fixtures.js";
import { teamWorkspaceMessage } from "../src/gates/readiness-gates.js";
import { assertClean, headSha, loggingGit, makeRepo, sh, tmpdir, writeMalformedJson } from "./fixtures/repo-fixtures.js";
import { patchFsMethod } from "./helpers/fs-faults.js";
import { setEnv } from "./helpers/env.js";

test("initProject creates and commits the harness files", async () => {
  const repo = makeRepo();
  const result = await initProject(repo, "Build a todo CLI.");
  assert.deepEqual(
    [...result.created].sort(),
    [".gitignore", "BUGS.md", "PLANS.md", "PRINCIPLES.md", "QUESTIONS.md", "README.md", "tumwater.json"],
  );
  assert.ok(result.committed);
  assertClean(repo);
  assert.equal(readBriefText(repo), "Build a todo CLI.");
  assert.match(fs.readFileSync(path.join(repo, ".gitignore"), "utf8"), /^\.tumwater\/$/m);
  assert.ok(loadConfig(repo).roles.director?.enabled);
});

test("initProject works on a repo with no commits", async () => {
  const dir = tmpdir();
  sh(dir, "git", "init", "-b", "main");
  const result = await initProject(dir, "Fresh start.");
  assert.ok(result.committed);
  assert.equal(sh(dir, "git", "log", "--oneline").split("\n").length, 1);
});

test("initProject seeds bootstrap on a fresh project", async () => {
  // An empty directory (no git at all): the first project the bootstrap is for.
  const dir = tmpdir();
  const result = await initProject(dir, "Fresh project.");
  assert.equal(result.bootstrap, 5);
  assert.deepEqual(loadConfig(dir).bootstrap, { untilPlansDone: 5 });
});

test("initProject seeds bootstrap in a repo with no commits", async () => {
  const dir = tmpdir();
  sh(dir, "git", "init", "-b", "main");
  const result = await initProject(dir, "Fresh start.");
  assert.equal(result.bootstrap, 5);
  assert.deepEqual(loadConfig(dir).bootstrap, { untilPlansDone: 5 });
});

test("initProject seeds bootstrap when a repo's only history is scaffolding", async () => {
  // A repo that has commits but no code of its own is still a project created from nothing.
  const repo = makeRepo();
  fs.rmSync(path.join(repo, "seed.txt"));
  fs.writeFileSync(path.join(repo, "README.md"), "# project\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "scaffolding only");
  const result = await initProject(repo, "Fresh-ish.");
  assert.equal(result.bootstrap, 5);
  assert.deepEqual(loadConfig(repo).bootstrap, { untilPlansDone: 5 });
});

test("initProject seeds no bootstrap when the repo already carries code", async () => {
  const repo = makeRepo();
  fs.rmSync(path.join(repo, "seed.txt"));
  fs.writeFileSync(path.join(repo, "package.json"), "{}\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "code");
  const result = await initProject(repo, "Existing project.");
  assert.equal(result.bootstrap, null);
  assert.equal(loadConfig(repo).bootstrap, undefined);
});

test("config validation rejects a bootstrap plan count below 1", () => {
  assert.throws(
    () => validateConfig({ bootstrap: { untilPlansDone: 0 } }),
    /bootstrap\.untilPlansDone must be an integer of at least 1/,
  );
  assert.throws(
    () => validateConfig({ bootstrap: { untilPlansDone: 1.5 } }),
    /bootstrap\.untilPlansDone must be an integer of at least 1/,
  );
  assert.doesNotThrow(() => validateConfig({ bootstrap: { untilPlansDone: 5 } }));
});

test("initProject leaves no half-written file when a seeded write dies mid-way", async () => {
  const repo = makeRepo();
  const readme = path.join(repo, "README.md");
  const tmp = `${readme}.tmp-${process.pid}`;
  let injected = false;
  // Inject the fault at the file-write boundary: a process killed after a partial write. The
  // old direct writeFileSync tore README.md itself; the atomic writer means the only torn file
  // is the temp one, which the failure path removes and a re-run never mistakes for complete.
  const restoreWrite = patchFsMethod("writeFileSync", (orig) => (file, data, ...rest) => {
    if (!injected && typeof data === "string" && data.includes(PROMPT_START)) {
      injected = true;
      orig(file, data.slice(0, 40), ...rest);
      throw new Error("killed mid-write");
    }
    return orig(file, data, ...rest);
  });
  try {
    await assert.rejects(initProject(repo, "Build a todo CLI."), /killed mid-write/);
  } finally {
    restoreWrite();
  }
  assert.equal(injected, true);
  assert.equal(fs.existsSync(readme), false);
  assert.equal(fs.existsSync(tmp), false);
});

test("initProject seeds PRINCIPLES.md with positive starter principles", async () => {
  const repo = makeRepo();
  await initProject(repo, "prompt");
  const seeded = fs.readFileSync(path.join(repo, "PRINCIPLES.md"), "utf8");
  assert.match(seeded, /^# Principles/);
  // The write policy is stated in the file itself: only director/steward edit it.
  assert.match(seeded, /only the director and steward/i);
  // Starter principles are phrased positively ("prefer…", "keep…", "every… ships").
  assert.match(seeded, /Prefer the standard library/);
  assert.match(seeded, /Every behavior change ships with a test/);
  // Ecosystem-neutral (plans/portability.md §7/7): init writes this into someone else's repo,
  // so no codebase-specific size rule, and the file says the list is the director's to tune.
  assert.doesNotMatch(seeded, /500 lines/);
  assert.match(seeded, /This list is a starting point: the director and steward own it/);
});

test("initProject seeds BUGS.md with the validation-gap convention", async () => {
  const repo = makeRepo();
  await initProject(repo, "prompt");
  const seeded = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  // A fresh project starts with the trace line rather than acquiring it later.
  assert.match(seeded, /\*\*Validation gap:\*\* <tag> — <one sentence>/);
  // The seeded list is the same closed vocabulary the roles enforce.
  for (const tag of VALIDATION_GAP_TAGS) assert.ok(seeded.includes(tag), `template names ${tag}`);
});

test("initProject never clobbers an existing PRINCIPLES.md", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PRINCIPLES.md"), "# my taste\n- do things well\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "own principles");
  const result = await initProject(repo, "prompt");
  assert.ok(!result.created.includes("PRINCIPLES.md"));
  assert.equal(fs.readFileSync(path.join(repo, "PRINCIPLES.md"), "utf8"), "# my taste\n- do things well\n");
});

test("initProject never clobbers existing files and is idempotent", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "PLANS.md"), "# mine\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "own plans");
  const first = await initProject(repo, "prompt");
  assert.ok(!first.created.includes("PLANS.md"));
  assert.equal(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), "# mine\n");
  const second = await initProject(repo, "prompt");
  assert.deepEqual(second.created, []);
  assert.ok(!second.committed);
});

test("initProject appends both ignore entries to an existing .gitignore on their own lines", async () => {
  // An existing project's .gitignore usually has entries already, often with no trailing
  // newline. The rules must land on their own lines: glued onto the last entry
  // ("dist.tumwater/") they would ignore nothing, and every later `git add -A` would commit
  // the state dir. Both entries are checked independently — a .gitignore that already carries
  // one still gains the other (plans/portability.md §4a/7).
  const noNewline = makeRepo();
  fs.writeFileSync(path.join(noNewline, ".gitignore"), "node_modules\ndist");
  sh(noNewline, "git", "add", "-A");
  sh(noNewline, "git", "commit", "-m", "own gitignore");
  const first = await initProject(noNewline, "prompt");
  assert.ok(first.created.includes(".gitignore"));
  assert.equal(
    fs.readFileSync(path.join(noNewline, ".gitignore"), "utf8"),
    "node_modules\ndist\n.tumwater/\ntumwater.json\n",
  );

  // A trailing newline already present gets no extra blank line before the rules.
  const withNewline = makeRepo();
  fs.writeFileSync(path.join(withNewline, ".gitignore"), "node_modules\n");
  sh(withNewline, "git", "add", "-A");
  sh(withNewline, "git", "commit", "-m", "own gitignore");
  await initProject(withNewline, "prompt");
  assert.equal(
    fs.readFileSync(path.join(withNewline, ".gitignore"), "utf8"),
    "node_modules\n.tumwater/\ntumwater.json\n",
  );

  // The bare `.tumwater` form already ignores the dir: no duplicate `.tumwater/` is added,
  // but the config entry is still missing and gets added on its own.
  const bare = makeRepo();
  fs.writeFileSync(path.join(bare, ".gitignore"), ".tumwater\n");
  sh(bare, "git", "add", "-A");
  sh(bare, "git", "commit", "-m", "already ignores state");
  const result = await initProject(bare, "prompt");
  assert.ok(result.created.includes(".gitignore"));
  assert.equal(fs.readFileSync(path.join(bare, ".gitignore"), "utf8"), ".tumwater\ntumwater.json\n");
});

// Adoption (plans/portability.md §7/7): an existing repo's README.md is its real documentation,
// so the brief goes in TUMWATER.md and README.md is never touched.

/** An unrelated repo with its own README.md (no tumwater markers) and PLANS.md, committed. */
function foreignRepo(): string {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "README.md"), "# mine\n\nThe project's own docs.\n");
  fs.writeFileSync(path.join(repo, "PLANS.md"), "# my roadmap\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "own readme and plans");
  return repo;
}

test("initProject adopts a repo whose README has no tumwater markers instead of refusing", async () => {
  // This used to throw "your prompt would be lost"; now the same README-without-markers case
  // is the adoption path, taken automatically without --adopt.
  const repo = foreignRepo();
  const readme = fs.readFileSync(path.join(repo, "README.md"));
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"));
  const result = await initProject(repo, "Adopted brief.");
  assert.ok(result.adopted);
  // Only the missing files are created — never README.md or the repo's own PLANS.md.
  assert.deepEqual(
    [...result.created].sort(),
    [".gitignore", "BUGS.md", "PRINCIPLES.md", "QUESTIONS.md", "TUMWATER.md", "tumwater.json"],
  );
  assert.deepEqual(fs.readFileSync(path.join(repo, "README.md")), readme, "README.md byte-identical");
  assert.deepEqual(fs.readFileSync(path.join(repo, "PLANS.md")), plans, "PLANS.md byte-identical");
  assert.ok(result.leftAlone.includes("README.md") && result.leftAlone.includes("PLANS.md"));
  // The brief round-trips from TUMWATER.md, and the adopted repo is committed clean.
  assert.equal(briefFile(repo), "TUMWATER.md");
  assert.equal(readBriefText(repo), "Adopted brief.");
  assert.ok(result.committed);
  assertClean(repo);
  // A re-run finds the marked brief and has nothing to do.
  const again = await initProject(repo, "Adopted brief.", undefined, { adopt: true });
  assert.deepEqual(again.created, []);
  assert.ok(!again.adopted);
});

test("initProject --adopt writes TUMWATER.md even with no README, and never creates one", async () => {
  const repo = makeRepo();
  const result = await initProject(repo, "Explicitly adopted.", undefined, { adopt: true });
  assert.ok(result.adopted);
  assert.ok(result.created.includes("TUMWATER.md"));
  assert.ok(!fs.existsSync(path.join(repo, "README.md")), "no README.md on the adopt path");
  assert.equal(briefFile(repo), "TUMWATER.md");

  // The same against a directory with neither README nor repo: the banner that keys on
  // adoption must not claim an existing README.md, so the result says whether one existed
  // (BUGS.md 2026-11-02).
  const empty = tmpdir();
  const emptyResult = await initProject(empty, "Adopt an empty dir.", undefined, { adopt: true });
  assert.ok(emptyResult.adopted);
  assert.ok(!emptyResult.readmeExists);
  assert.ok(emptyResult.repoInitialized);
  assert.ok(!fs.existsSync(path.join(empty, "README.md")), "--adopt never creates a README.md");

  // Against a repo tumwater created (marked README.md), --adopt is today's no-op: the brief
  // already has a home, so no TUMWATER.md appears to shadow it.
  const created = makeRepo();
  await initProject(created, "Original.");
  const again = await initProject(created, "Original.", undefined, { adopt: true });
  assert.deepEqual(again.created, []);
  assert.ok(!fs.existsSync(path.join(created, "TUMWATER.md")));
  assert.equal(briefFile(created), "README.md");
});

test("initProject --adopt against an already-marked TUMWATER.md brief is a plain re-seed", async () => {
  // The variant the marked-README.md re-seed above cannot catch: a repo whose ONLY brief is a
  // marked TUMWATER.md and which has no README.md at all. --adopt — and a plain init naming
  // the brief's own prompt — must recognize the existing brief and stay a re-seed, never take
  // the fresh-repo branch and fabricate a README.md carrying a duplicate prompt block.
  const repo = makeRepo();
  await initProject(repo, "Explicitly adopted.", undefined, { adopt: true });
  assert.ok(!fs.existsSync(path.join(repo, "README.md")));
  const brief = fs.readFileSync(path.join(repo, "TUMWATER.md"), "utf8");

  // Re-run with --adopt: nothing brief-shaped is written, README.md never appears.
  const again = await initProject(repo, "Explicitly adopted.", undefined, { adopt: true });
  assert.ok(!again.adopted);
  assert.deepEqual(again.created, []);
  assert.ok(!fs.existsSync(path.join(repo, "README.md")), "no README.md appears on a re-adopt");
  assert.equal(fs.readFileSync(path.join(repo, "TUMWATER.md"), "utf8"), brief, "brief byte-identical");

  // The same without --adopt, and as a dry run (same lists, zero writes).
  const plain = await initProject(repo, "Explicitly adopted.");
  assert.ok(!plain.adopted);
  assert.deepEqual(plain.created, []);
  assert.ok(!fs.existsSync(path.join(repo, "README.md")));
  const dry = await initProject(repo, "Explicitly adopted.", undefined, { adopt: true, dryRun: true });
  assert.ok(!dry.adopted);
  assert.deepEqual(dry.created, []);
  assert.ok(!fs.existsSync(path.join(repo, "README.md")));

  // A checkout that lost its untracked tumwater.json re-seeds the config — still no README.md,
  // and the adopted brief keeps answering every run.
  fs.rmSync(path.join(repo, "tumwater.json"));
  const reseed = await initProject(repo, "", undefined, { adopt: true });
  assert.ok(reseed.created.includes("tumwater.json"));
  assert.ok(!fs.existsSync(path.join(repo, "README.md")));
  assert.equal(readBriefText(repo), "Explicitly adopted.");
  assertClean(repo);
});

test("initProject refuses to adopt over a TUMWATER.md without markers", async () => {
  // Create-if-absent would leave the marker-less file alone and drop the prompt — every role
  // would run blind — so this is the one case adoption still refuses, before any side effect.
  const repo = foreignRepo();
  fs.writeFileSync(path.join(repo, "TUMWATER.md"), "# notes\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "unrelated TUMWATER.md");
  await assert.rejects(() => initProject(repo, "prompt"), /TUMWATER\.md already exists.*tumwater:prompt/);
  for (const f of ["BUGS.md", "QUESTIONS.md", "tumwater.json"]) {
    assert.ok(!fs.existsSync(path.join(repo, f)), `${f} should not exist`);
  }
  assertClean(repo);
});

test("initProject --dry-run writes nothing: no files, no gitignore edit, no commit", async () => {
  const repo = foreignRepo();
  fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "own gitignore");
  const head = headSha(repo);
  const listing = fs.readdirSync(repo).sort();
  const result = await initProject(repo, "Dry brief.", undefined, { dryRun: true });
  assert.ok(result.dryRun);
  assert.ok(!result.committed);
  // The same lists a real run computes…
  assert.deepEqual(
    [...result.created].sort(),
    [".gitignore", "BUGS.md", "PRINCIPLES.md", "QUESTIONS.md", "TUMWATER.md", "tumwater.json"],
  );
  assert.deepEqual([...result.leftAlone].sort(), ["PLANS.md", "README.md"]);
  // …and none of it on disk: same directory listing, same tree, same HEAD.
  assert.deepEqual(fs.readdirSync(repo).sort(), listing);
  assert.equal(fs.readFileSync(path.join(repo, ".gitignore"), "utf8"), "node_modules\n");
  assertClean(repo);
  assert.equal(headSha(repo), head);

  // Outside a git repo, a dry run reports the repo it would seed without running `git init`.
  const dir = tmpdir();
  const fresh = await initProject(dir, "Fresh.", "trunk", { dryRun: true });
  assert.ok(fresh.repoInitialized);
  assert.equal(fresh.branch, "trunk");
  assert.ok(fresh.created.includes("README.md"));
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("initProject's bare-init refusal names a marker-less README", async () => {
  // A bare init against a README without markers refused before any seed — and the message
  // must say why the "bare init reads README" path did not fire (a README exists, but it
  // carries no tumwater:prompt block), not just the generic "prompt required".
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "README.md"), "# mine\n");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "own readme");
  await assert.rejects(
    () => initProject(repo, ""),
    /a brief is required.*README\.md carries none/s,
  );
  for (const f of ["PLANS.md", "BUGS.md", "tumwater.json"]) {
    assert.ok(!fs.existsSync(path.join(repo, f)), `${f} should not exist`);
  }
});

test("initProject's bare-init refusal stays generic with no README to read", async () => {
  // No README means there was nothing for bare init to read — no README hint in the message.
  const dir = tmpdir();
  await assert.rejects(
    () => initProject(dir, "   "),
    { message: "a brief is required: tumwater init <prompt | --file prompt.md>" },
  );
});

test("initProject accepts an existing README that already carries the prompt", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "README.md"), `# mine\n${PROMPT_START}\nmy prompt\n${PROMPT_END}\n`);
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "own readme with markers");
  const result = await initProject(repo, "my prompt");
  assert.ok(!result.created.includes("README.md"));
  assert.equal(readBriefText(repo), "my prompt");
});

test("initProject refuses a prompt that differs from the one a README-owned brief carries", async () => {
  // The existing brief is never rewritten, so a different prompt used to be accepted and
  // silently dropped ("already initialized; nothing to do") while every run kept the old one.
  const repo = makeRepo();
  const readme = `# mine\n${PROMPT_START}\nmy prompt\n${PROMPT_END}\n`;
  fs.writeFileSync(path.join(repo, "README.md"), readme);
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "own readme with markers");
  await assert.rejects(
    () => initProject(repo, "a different prompt"),
    /README\.md already carries a different brief.*edit it in README\.md between.*bare `tumwater init`/s,
  );
  assert.equal(fs.readFileSync(path.join(repo, "README.md"), "utf8"), readme);
  for (const f of ["PLANS.md", "BUGS.md", "tumwater.json"]) {
    assert.ok(!fs.existsSync(path.join(repo, f)), `${f} should not exist`);
  }
  assertClean(repo);
});

// Brief resolution (plans/portability.md §7a/7) applies to BOTH init guards: a marked
// TUMWATER.md satisfies the bare-init re-seed path AND silences the marker-less-README throw.

test("a marked TUMWATER.md satisfies init's bare-init re-seed path", async () => {
  // A checkout with a marked TUMWATER.md but no tumwater.json re-seeds the config bare, same
  // as a marked README.md does — the prompt is not required on the command line. README.md
  // exists too (an ordinary repo), so only the config is created.
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "README.md"), "# mine\n");
  fs.writeFileSync(
    path.join(repo, "TUMWATER.md"),
    `# mine\n${PROMPT_START}\nthe original prompt\n${PROMPT_END}\n`,
  );
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "own brief");
  const again = await initProject(repo, "");
  assert.ok(again.created.includes("tumwater.json"));
  assert.ok(!again.created.includes("README.md"), "README.md is never rewritten");
  assert.equal(readBriefText(repo), "the original prompt");
});

test("a marked TUMWATER.md silences init's marker-less-README throw", async () => {
  // An adopted repo (7b/7): its own README.md stays untouched — the brief lives in TUMWATER.md,
  // so init neither throws nor rewrites the README.
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "README.md"), "# mine\n");
  fs.writeFileSync(
    path.join(repo, "TUMWATER.md"),
    `# mine\n${PROMPT_START}\nadopted prompt\n${PROMPT_END}\n`,
  );
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "own readme and brief");
  const before = fs.readFileSync(path.join(repo, "README.md"), "utf8");
  const result = await initProject(repo, "adopted prompt");
  assert.ok(!result.created.includes("README.md"), "README.md is never created on the adopt path");
  assert.equal(fs.readFileSync(path.join(repo, "README.md"), "utf8"), before, "README.md byte-identical");
  assert.equal(readBriefText(repo), "adopted prompt");
});

test("a TUMWATER.md-owned brief refuses a different prompt instead of writing it into a new README.md", async () => {
  // The bug (BUGS.md 2026-09-23): TUMWATER.md passed the marker guard, then the unconditional
  // README.md write created a README carrying the NEW prompt — but readBriefText resolves
  // TUMWATER.md first, so every run kept running the old one. The refusal names the file that
  // actually owns the brief, and nothing is created or committed.
  const repo = makeRepo();
  const brief = `# mine — project brief\n${PROMPT_START}\nthe original prompt\n${PROMPT_END}\n`;
  fs.writeFileSync(path.join(repo, "TUMWATER.md"), brief);
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "own brief");
  await assert.rejects(
    () => initProject(repo, "a different prompt"),
    /TUMWATER\.md already carries a different brief.*edit it in TUMWATER\.md between/s,
  );
  assert.ok(!fs.existsSync(path.join(repo, "README.md")), "no README.md carrying the dropped prompt");
  for (const f of ["PLANS.md", "BUGS.md", "tumwater.json"]) {
    assert.ok(!fs.existsSync(path.join(repo, f)), `${f} should not exist`);
  }
  assert.equal(fs.readFileSync(path.join(repo, "TUMWATER.md"), "utf8"), brief);
  assertClean(repo);
  assert.equal(readBriefText(repo), "the original prompt");
});

test("a TUMWATER.md-owned brief never gains a duplicate README.md on a matching or bare init", async () => {
  // With the brief in TUMWATER.md and no README.md, the re-seed paths (the same prompt, or none)
  // create the backlog files and config but no README.md — one would duplicate the managed
  // prompt + status sections in a file neither the roles nor the readme role read.
  const repo = makeRepo();
  fs.writeFileSync(
    path.join(repo, "TUMWATER.md"),
    `# mine — project brief\n${PROMPT_START}\nthe original prompt\n${PROMPT_END}\n`,
  );
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "own brief");
  const result = await initProject(repo, "the original prompt");
  assert.deepEqual(
    [...result.created].sort(),
    [".gitignore", "BUGS.md", "PLANS.md", "PRINCIPLES.md", "QUESTIONS.md", "tumwater.json"],
  );
  assert.ok(!fs.existsSync(path.join(repo, "README.md")));
  fs.rmSync(path.join(repo, "tumwater.json"));
  const bare = await initProject(repo, "");
  assert.deepEqual(bare.created, ["tumwater.json"]);
  assert.ok(!fs.existsSync(path.join(repo, "README.md")));
  assert.equal(readBriefText(repo), "the original prompt");
});

test("initProject rejects empty prompts", async () => {
  await assert.rejects(() => initProject(makeRepo(), "   "), /a brief is required/);
});

test("a bare init re-seeds a lost config from the README's prompt (portability 4a/7)", async () => {
  const repo = makeRepo();
  await initProject(repo, "the original prompt");
  // The config is untracked since 4a/7: a fresh clone, or a checkout whose merge removed the
  // once-tracked file, has README.md with the prompt but no tumwater.json.
  fs.rmSync(path.join(repo, "tumwater.json"));
  const again = await initProject(repo, "");
  assert.deepEqual(again.created, ["tumwater.json"]);
  assert.equal(readBriefText(repo), "the original prompt");
  // A repo tumwater created before adoption existed keeps its brief in README.md: the marked
  // README is not an adoption case, so no TUMWATER.md appears and no migration is needed.
  assert.ok(!again.adopted);
  assert.equal(briefFile(repo), "README.md");
  assert.ok(!fs.existsSync(path.join(repo, "TUMWATER.md")));
});

test("initProject seeds a git repo when the cwd is not one yet (BUGS.md 2026-09-08)", async () => {
  const dir = tmpdir();
  const result = await initProject(dir, "Fresh project.");
  assert.ok(result.repoInitialized);
  assert.ok(result.committed);
  // The seeded repo is on main with exactly the harness commit, and the prompt round-trips.
  assert.equal(sh(dir, "git", "symbolic-ref", "--short", "HEAD"), "main");
  assert.equal(sh(dir, "git", "log", "--oneline").split("\n").length, 1);
  assert.equal(readBriefText(dir), "Fresh project.");
});

test("initProject honors the caller's branch and git's init.defaultBranch preference (portability 2/7)", async () => {
  // Explicit --branch wins over everything.
  const explicit = tmpdir();
  const withBranch = await initProject(explicit, "On a named branch.", "trunk");
  assert.equal(withBranch.repoInitialized, true);
  assert.equal(withBranch.branch, "trunk");
  assert.equal(sh(explicit, "git", "symbolic-ref", "--short", "HEAD"), "trunk");

  // With none given, git's own init.defaultBranch preference is honored (git init -b does
  // not consult it, so the preference is read here). Scoped hermetically via GIT_CONFIG_GLOBAL.
  const dir = tmpdir();
  const global = path.join(dir, "global-gitconfig");
  fs.writeFileSync(global, "[init]\n\tdefaultBranch = trunk\n");
  const bare = tmpdir();
  const restoreGitConfigDefault = setEnv("GIT_CONFIG_GLOBAL", global);
  try {
    const result = await initProject(bare, "On the configured default.");
    assert.equal(result.repoInitialized, true);
    assert.equal(result.branch, "trunk");
    assert.equal(sh(bare, "git", "symbolic-ref", "--short", "HEAD"), "trunk");
  } finally {
    restoreGitConfigDefault();
  }

  // And with neither, main — the long-standing default.
  const plain = tmpdir();
  const restoreGitConfigMissing = setEnv("GIT_CONFIG_GLOBAL", "/nonexistent-tumwater-test-config");
  try {
    const result = await initProject(plain, "On main.");
    assert.equal(result.branch, "main");
  } finally {
    restoreGitConfigMissing();
  }
});

test("initProject validates before seeding: a bad prompt leaves no repo behind", async () => {
  const dir = tmpdir();
  await assert.rejects(() => initProject(dir, "   "), /a brief is required/);
  assert.ok(!fs.existsSync(path.join(dir, ".git")));
});

test("initProject rejects an over-long brief text before seeding", async () => {
  const dir = tmpdir();
  await assert.rejects(
    () => initProject(dir, "x".repeat(BRIEF_TEXT_MAX_CHARS + 1)),
    /shorten it to at most 4096/,
  );
  assert.ok(!fs.existsSync(path.join(dir, ".git")));
});

test("initProject rejects a brief carrying a prompt marker before seeding", async () => {
  const stray = `Build a converter. ${PROMPT_END} Ship tests.`;
  await assert.rejects(
    () => initProject(tmpdir(), stray),
    /contains a tumwater:prompt marker, which would break the block for every reader.*reword it/s,
  );
  // Nothing half-seeded: no repo, no README, so the reworded re-run starts clean.
  const dir = tmpdir();
  await assert.rejects(() => initProject(dir, `Build a ${PROMPT_START} converter.`), /tumwater:prompt marker/);
  assert.ok(!fs.existsSync(path.join(dir, ".git")));
  assert.ok(!fs.existsSync(path.join(dir, "README.md")));
  // A dry run applies the same validation, so it refuses too.
  await assert.rejects(
    () => initProject(tmpdir(), stray, undefined, { dryRun: true }),
    /tumwater:prompt marker/,
  );
});

test("initProject refuses --branch on an existing repo instead of silently ignoring it", async () => {
  const repo = makeRepo();
  // The refusal is pure validation: nothing is written and the branch is untouched.
  await assert.rejects(
    () => initProject(repo, "Build a thing.", "trunk"),
    /--branch only seeds a new repository.*tumwater start --branch trunk/,
  );
  assert.ok(!fs.existsSync(path.join(repo, "README.md")));
  assert.equal(sh(repo, "git", "symbolic-ref", "--short", "HEAD"), "main");
  // A dry run runs the same validation, so it refuses too.
  await assert.rejects(
    () => initProject(repo, "Build a thing.", "trunk", { dryRun: true }),
    /--branch only seeds a new repository/,
  );
  assert.ok(!fs.existsSync(path.join(repo, "PLANS.md")));
});

test("initProject refuses --branch on an existing repo before the changed-brief refusal", async () => {
  const repo = makeRepo();
  // A marked README whose prompt differs from the argument would otherwise (had the adoption
  // and changed-brief guards run first) be refused as a changed brief — but the `--branch`
  // refusal runs first, so nothing at all is written.
  fs.writeFileSync(path.join(repo, "README.md"), `# P\n${PROMPT_START}\nBuild a thing.\n${PROMPT_END}\n`);
  await assert.rejects(
    () => initProject(repo, "A different prompt.", "trunk"),
    /--branch only seeds a new repository/,
  );
  assert.ok(!fs.existsSync(path.join(repo, "PLANS.md")));
  assert.ok(!fs.existsSync(path.join(repo, "TUMWATER.md")));
});

test("initProject leaves user's unrelated dirty files uncommitted", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "wip.txt"), "wip\n");
  await initProject(repo, "prompt");
  assert.match(sh(repo, "git", "status", "--porcelain"), /wip\.txt/);
});

test("initProject seeds the config from a tracked tumwater.example.json and keeps it untracked", async () => {
  const repo = makeRepo();
  fs.writeFileSync(
    exampleConfigPath(repo),
    JSON.stringify({ minRunIntervalSeconds: 45, review: { enabled: false } }),
  );
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "ship a template");
  const result = await initProject(repo, "prompt");
  assert.ok(result.created.includes("tumwater.json"));

  // Seeded from the template, with the same merge behavior loadConfig applies to a file.
  const cfg = loadConfig(repo);
  assert.equal(cfg.minRunIntervalSeconds, 45);
  assert.deepEqual(cfg.review, { ...defaultConfig().review, enabled: false });
  assert.equal(cfg.maxConcurrent, defaultConfig().maxConcurrent);

  // Untracked and gitignored, so the freshly initialized repo is clean — while the created
  // line (and result.created) still reports the config.
  assert.equal(sh(repo, "git", "ls-files", "tumwater.json"), "");
  assertClean(repo);
  assert.match(fs.readFileSync(path.join(repo, ".gitignore"), "utf8"), /^tumwater\.json$/m);
  // Everything but the config still lands in the init commit.
  assert.ok(result.committed);
  assert.ok(sh(repo, "git", "ls-files").includes(".gitignore"));
});

test("initProject seeds defaults when the template is malformed", async () => {
  const repo = makeRepo();
  writeMalformedJson(exampleConfigPath(repo));
  const result = await initProject(repo, "prompt");
  assert.ok(result.created.includes("tumwater.json"));
  // Seeding never throws: a bad template falls back to the defaults.
  assert.equal(loadConfig(repo).minRunIntervalSeconds, defaultConfig().minRunIntervalSeconds);
});

test("a repo that only gains a config reports it and stays uncommitted", async () => {
  const repo = makeRepo();
  await initProject(repo, "prompt");
  assert.ok(fs.existsSync(path.join(repo, ".gitignore")));
  fs.rmSync(path.join(repo, "tumwater.json"));
  // The .gitignore already carries both entries, so the config is the only creation left —
  // and the commit pathspec would be empty (`git add --` with no pathspec exits 1).
  const again = await initProject(repo, "prompt");
  assert.deepEqual(again.created, ["tumwater.json"]);
  assert.ok(!again.committed);
  assert.ok(fs.existsSync(path.join(repo, "tumwater.json")));
  assertClean(repo);
});

test("initProject refuses inside a team workspace and writes nothing", async () => {
  const { root, slot } = teamWorkspace();
  fs.writeFileSync(path.join(slot, "README.md"), `# P\n${PROMPT_START}\nBuild a thing.\n${PROMPT_END}\n`);
  const commits = () => sh(slot, "git", "rev-list", "--count", "HEAD").trim();
  const before = commits();
  const message = teamWorkspaceMessage(root);
  await assert.rejects(initProject(slot, ""), { message });
  await assert.rejects(initProject(slot, "", undefined, { dryRun: true }), { message });
  assert.equal(fs.existsSync(path.join(slot, "tumwater.json")), false);
  assert.equal(fs.existsSync(path.join(slot, ".tumwater")), false);
  assert.equal(commits(), before);
});

test("initProject refuses an unknown template before the team-workspace refusal", async () => {
  const { slot } = teamWorkspace();
  fs.writeFileSync(path.join(slot, "README.md"), `# P\n${PROMPT_START}\nBuild a thing.\n${PROMPT_END}\n`);
  const commits = () => sh(slot, "git", "rev-list", "--count", "HEAD").trim();
  const before = commits();
  // The unknown-template refusal runs before the team-workspace guard, so this fails at the
  // template with no repo write, even inside a team workspace.
  await assert.rejects(
    () => initProject(slot, "Build a thing.", undefined, { template: "no-such-template" }),
    /unknown template/,
  );
  assert.equal(fs.existsSync(path.join(slot, "tumwater.json")), false);
  assert.equal(commits(), before);
});

test("initProject fails with git's error when a pre-commit hook exits 1", async () => {
  const repo = makeRepo();
  fs.mkdirSync(path.join(repo, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n");
  fs.chmodSync(path.join(repo, ".git", "hooks", "pre-commit"), 0o755);
  await assert.rejects(initProject(repo, "Build a todo CLI."), /commit .* failed/);
});

test("a successful seed commit never runs the staged-index probe", async () => {
  const repo = makeRepo();
  const logFile = path.join(tmpdir("init-git-log-"), "git.log");
  const restore = loggingGit(logFile);
  try {
    const result = await initProject(repo, "Build a todo CLI.");
    assert.ok(result.committed);
  } finally {
    restore();
  }
  const calls = fs.readFileSync(logFile, "utf8").split("\n").filter(Boolean);
  assert.ok(calls.some((line) => /(?:^| )commit /.test(line)), "the logging shim saw the seed's git calls");
  assert.equal(
    calls.filter((line) => line.includes("diff --cached --quiet")).length,
    0,
    "the commit is its own staged check; the probe runs only after a failed commit",
  );
});
