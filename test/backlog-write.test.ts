import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnLockHolder, stopChild } from "./helpers/child-process.js";
import { initProject } from "../src/init/init.js";
import { fileBug, fileBugFromText, filePlan, filePlanFromText, normalizeEntryBody, splitEntryFile } from "../src/backlog/backlog-write.js";
import { DIRECTOR_PROMPT_MAX_CHARS } from "../src/inbox/inbox-submit.js";
import { openBugs, plannedPlans } from "../src/backlog/backlog.js";
import { requiredParts } from "../src/backlog/backlog-parts.js";
import { entryHold } from "../src/backlog/backlog-eligibility.js";
import { queuedRolePrompts } from "../src/inbox/inbox.js";
import { primaryWorktreeLockPath, wakeRequestPath } from "../src/paths.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";

// The filing half of the operator-authored backlog writes (`tumwater bug` / `tumwater plan`):
// the appendEntry semantics (placement before the next `## ` heading, placeholder removal,
// missing-file seeding, fenced safety) in-process, plus the CLI smoke tests (confirmation,
// wake, --json, empty-argument failures, help topics) spawned through the CLI like the prompt
// queue's. The --cancel, --edit, and --list halves live in test/backlog-write-cancel.test.ts,
// test/backlog-write-edit.test.ts, and test/backlog-write-list.test.ts.

test("fileBug appends an operator-stamped entry to ## Open and the readers list it", async () => {
  const repo = makeRepo();
  await initProject(repo, "bug write test");
  const filed = fileBug(repo, "the config parser rejects empty values", 'tumwater bug "<symptom>"');
  const md = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.match(md, /### the config parser rejects empty values \(reported by the user \d{4}-\d{2}-\d{2}\)/);
  assert.equal(filed.file, "BUGS.md");
  assert.equal(filed.title, "the config parser rejects empty values");
  assert.match(filed.stamp, /^reported by the user \d{4}-\d{2}-\d{2}$/);
  // Placement: the entry sits before ## Fixed.
  assert.ok(md.indexOf("### the config parser") < md.indexOf("## Fixed"));
  const expected = `the config parser rejects empty values (${filed.stamp})`;
  assert.deepEqual(openBugs(repo), [expected]);
});

test("a second filed bug goes after the first, and the _None yet._ placeholder goes", async () => {
  const repo = makeRepo();
  await initProject(repo, "bug write two");
  fileBug(repo, "first symptom", 'tumwater bug "<symptom>"');
  fileBug(repo, "second symptom", 'tumwater bug "<symptom>"');
  const md = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(!md.includes("_None yet._\n\n### first"), "placeholder must not sit above the first entry");
  const open = md.slice(md.indexOf("## Open"), md.indexOf("## Fixed"));
  assert.ok(open.indexOf("first symptom") < open.indexOf("second symptom"));
  // Only the Fixed section may still carry a placeholder.
  assert.ok(md.slice(md.indexOf("## Fixed")).includes("_None yet._"));
});

test("filePlan appends to ## Planned with the body as entry text", async () => {
  const repo = makeRepo();
  await initProject(repo, "plan write test");
  const filed = filePlan(repo, "Add an export command", "keep it JSON first", 'tumwater plan "<title>" [body...]');
  const md = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.match(md, /### Add an export command \(reported by the user \d{4}-\d{2}-\d{2}\)/);
  assert.match(md, /keep it JSON first/);
  assert.ok(md.indexOf("### Add an export command") < md.indexOf("## Done"));
  assert.equal(filed.file, "PLANS.md");
  assert.deepEqual(plannedPlans(repo)[0]!.startsWith("Add an export command"), true);
});

test("filePlan keeps a series part's requires clause readable through the appended operator stamp", async () => {
  // End to end: a series part whose title already ends in a parenthetical is filed the documented
  // way; appendOperatorEntry appends a second group, and the dependency parser must still read the
  // requires clause from the first (BUGS.md 2026-11-16). Before the fix requiredParts returned []
  // and the part was handed out before its prerequisite landed.
  const repo = makeRepo();
  const usage = 'tumwater plan "<title>" [body...]';
  filePlan(repo, "S, part 1/2: A", "", usage);
  const filed = filePlan(repo, "S, part 2/2: B (requires S part 1/2 landed)", "", usage);
  assert.deepEqual(filed.title, "S, part 2/2: B (requires S part 1/2 landed)");
  const plans = plannedPlans(repo);
  assert.equal(plans.length, 2);
  assert.match(plans[1]!, /S, part 2\/2: B \(requires S part 1\/2 landed\) \(reported by the user \d{4}-\d{2}-\d{2}\)$/);
  assert.deepEqual(requiredParts(plans[1]!), [{ series: "S", part: "1", of: 2 }]);
  // The held part is not ready: it waits on the still-planned part 1/2.
  const plannedEntries = plans.map((title) => ({ title, body: "" } as never));
  assert.deepEqual(entryHold(plannedEntries[1]!, plannedEntries), { blockedBy: ["S 1/2"] });
});

test("a missing BUGS.md/PLANS.md is seeded with the init scaffolding rather than failing", async () => {
  const repo = makeRepo();
  fileBug(repo, "symptom on a bare repo", 'tumwater bug "<symptom>"');
  filePlan(repo, "title on a bare repo", "", 'tumwater plan "<title>" [body...]');
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.match(bugs, /^# Bugs\n/);
  assert.match(bugs, /## Open/);
  assert.match(bugs, /## Fixed/);
  assert.match(bugs, /### symptom on a bare repo/);
  assert.match(plans, /^# Plans\n/);
  assert.match(plans, /### title on a bare repo/);
});

test("a symptom whose text quotes markdown is folded to one line, never a phantom section", async () => {
  const repo = makeRepo();
  await initProject(repo, "bug write fold");
  fileBug(repo, "crashes on\n## Open\n fenced input", 'tumwater bug "<symptom>"');
  const md = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.equal((md.match(/^## /gm) ?? []).length, 2); // ## Open and ## Fixed only.
  assert.equal(openBugs(repo).length, 1);
});

test("an entry's fenced block quoting ## headings does not end the section early", async () => {
  const repo = makeRepo();
  await initProject(repo, "bug write fence");
  fileBug(repo, "first symptom", 'tumwater bug "<symptom>"');
  const file = path.join(repo, "BUGS.md");
  const seeded = fs.readFileSync(file, "utf8");
  fs.writeFileSync(
    file,
    seeded.replace("### first symptom", '### first symptom\n\n```\n## Fixed\n```\n'),
  );
  fileBug(repo, "second symptom", 'tumwater bug "<symptom>"');
  const md = fs.readFileSync(file, "utf8");
  const open = md.slice(md.indexOf("## Open"));
  assert.ok(open.indexOf("second symptom") > open.indexOf("```"), "the entry must go after the quoted fence");
  assert.ok(open.indexOf("second symptom") < open.lastIndexOf("## Fixed"), "the quoted ## Fixed must not end ## Open");
});

test("a filed entry keeps the blank-line separators the rest of the backlog files use", async () => {
  const repo = makeRepo();
  await initProject(repo, "bug write separators");
  fileBug(repo, "first symptom", 'tumwater bug "<symptom>"');
  fileBug(repo, "second symptom", 'tumwater bug "<symptom>"');
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  // The entry heading never abuts the next ## heading: one blank line between the last
  // line of the section and ## Fixed, like the init template and every role-written move.
  assert.match(bugs, /### second symptom[^\n]*\n\n## Fixed\n/, "entry must be blank-separated from ## Fixed");
  // The same for a plan whose body is the last line before ## Done.
  filePlan(repo, "Add an export command", "keep it JSON first", 'tumwater plan "<title>" [body...]');
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.match(plans, /keep it JSON first\n\n## Done\n/, "plan body must be blank-separated from ## Done");
  // A file that lacks the target section grows it at the end with the body blank-separated
  // under its heading (the no-## Open fallback path).
  const bare = makeRepo();
  fs.writeFileSync(path.join(bare, "BUGS.md"), "# Bugs\n\n## Fixed\n\n_None yet._\n");
  fileBug(bare, "symptom with a body shape", 'tumwater bug "<symptom>"');
  const grown = fs.readFileSync(path.join(bare, "BUGS.md"), "utf8");
  assert.match(grown, /## Open\n\n### symptom with a body shape[^\n]*\n$/, "grown section keeps the template's blank-line shape");
});

test("an unreadable BUGS.md fails the write instead of seeding over it", async () => {
  // A transient read failure (EACCES, EMFILE) is not the same as a missing file: treating
  // it as "absent" makes appendEntry write the init template plus the entry over the real
  // file, destroying every existing entry. The read must tolerate only ENOENT.
  const repo = makeRepo();
  await initProject(repo, "bug write unreadable");
  fileBug(repo, "existing bug", 'tumwater bug "<symptom>"');
  const file = path.join(repo, "BUGS.md");
  const before = fs.readFileSync(file, "utf8");
  fs.chmodSync(file, 0o000);
  let caught: unknown;
  try {
    fileBug(repo, "new bug", 'tumwater bug "<symptom>"');
  } catch (err) {
    caught = err;
  } finally {
    fs.chmodSync(file, 0o644); // restore so the assertion and harness cleanup can read it
  }
  assert.match(String(caught), /EACCES/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
});

test("tumwater bug files the entry, confirms, and wakes the bugfix role", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli bug test");
  const r = await cli(repo, "bug", "the config parser rejects empty values");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /filed bug in BUGS\.md: the config parser rejects empty values/);
  const queued = queuedRolePrompts(repo, "bugfix");
  assert.equal(queued.length, 1);
  assert.match(queued[0]!, /The user filed a new bug with `tumwater bug`/);
  assert.match(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), /### the config parser rejects empty values \(reported by the user/);
});

test("tumwater plan files the entry and wakes the feature role", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli plan test");
  const r = await cli(repo, "plan", "Add an export command", "keep", "it", "JSON", "first");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /filed plan in PLANS\.md: Add an export command/);
  const queued = queuedRolePrompts(repo, "feature");
  assert.equal(queued.length, 1);
  assert.match(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), /keep it JSON first/);
});

test("a CLI filing whose wake write fails exits 0, keeps the entry, and warns on stderr", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli bug wake failure");
  // The marker path holds a directory: the entry is filed and committed, then the wake's
  // tmp+rename fails — the command reports the filed entry, warns on stderr, and stays exit 0.
  fs.mkdirSync(wakeRequestPath(repo), { recursive: true });
  try {
    const r = await cli(repo, "bug", "wake tail failure");
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /filed bug in BUGS\.md: wake tail failure/);
    assert.doesNotMatch(r.stdout, /wake requested/);
    assert.match(r.stderr, /warning: the filing is recorded, but the wake request failed/);
    assert.match(r.stderr, /tumwater wake bugfix/);
    assert.match(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), /### wake tail failure \(reported by the user/);
    assert.equal(queuedRolePrompts(repo, "bugfix").length, 1);
  } finally {
    fs.rmSync(wakeRequestPath(repo), { recursive: true, force: true });
  }
});

test("tumwater bug --json prints the {file, title, stamp} payload", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli bug json");
  const r = await cli(repo, "bug", "a symptom", "--json");
  assert.equal(r.code, 0);
  const payload = JSON.parse(r.stdout) as { file: string; title: string; stamp: string };
  assert.equal(payload.file, "BUGS.md");
  assert.equal(payload.title, "a symptom");
  assert.match(payload.stamp, /^reported by the user \d{4}-\d{2}-\d{2}$/);
});

test("a repeated --json fails with the shared duplicate-flag wording and writes nothing", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli bug dup json");
  const r = await cli(repo, "bug", "a symptom", "--json", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--json may only be given once/);
  // The refusal precedes the write and the wake: the entry is never filed and no prompt queues.
  assert.match(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), /_None yet\._/);
  assert.equal(queuedRolePrompts(repo, "bugfix").length, 0);
});

test("a symptom that fits the cap but whose wake prompt does not fails before any write", async () => {
  // The boundary the preflight exists for: the title itself is under the submission cap,
  // but title plus the wake template's fixed overhead is one char over — the exact window
  // where submitRolePromptAndWake would throw after the write, half-applying the command.
  // Probe: file a 1-char bug on a scratch repo and read the queued wake's length — the
  // template's fixed overhead is that length minus 1.
  const probe = makeRepo();
  await initProject(probe, "wake cap probe");
  await cli(probe, "bug", "x");
  const queued = queuedRolePrompts(probe, "bugfix");
  assert.equal(queued.length, 1);
  const overhead = (queued[0] ?? "").length - 1;
  const title = "x".repeat(DIRECTOR_PROMPT_MAX_CHARS - overhead + 1);
  assert.ok(title.length <= DIRECTOR_PROMPT_MAX_CHARS); // the title alone fits the cap
  const repo = makeRepo();
  await initProject(repo, "wake cap boundary");
  const r = await cli(repo, "bug", title);
  assert.equal(r.code, 1);
  assert.match(r.stderr, new RegExp(`the prompt is ${DIRECTOR_PROMPT_MAX_CHARS + 1} chars`));
  assert.match(r.stderr, /rides into the bugfix run's prefill/);
  assert.match(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), /_None yet\._/);
  assert.equal(queuedRolePrompts(repo, "bugfix").length, 0);
});

test("empty or missing arguments fail with the usage line and write nothing", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli bug empty");
  let r = await cli(repo, "bug");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /tumwater bug "<symptom>"/);
  r = await cli(repo, "plan");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /tumwater plan "<title>"/);
  r = await cli(repo, "bug", "   ");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /bug needs a symptom/);
  assert.match(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), /_None yet\._/);
  assert.equal(queuedRolePrompts(repo, "bugfix").length, 0);
  assert.equal(queuedRolePrompts(repo, "feature").length, 0);
});

// The cross-process primary-worktree race: `tumwater bug` rewrites BUGS.md while the merger
// fast-forwards the same working tree in the primary checkout. Without a shared lock the later
// whole-file write drops the other's change. The child holds the primary-worktree lock, snapshots
// BUGS.md, and writes that stale snapshot back once it has seen the parent's write (an unlocked
// parent's write goes through immediately; a locked one waits for the lock). The fix serializes the
// parent's read→write, so the filed entry survives the child's write-back.
test("a filed bug cannot be clobbered by a merge that fast-forwards the same file", async () => {
  const repo = makeRepo();
  await initProject(repo, "backlog write race");
  const bugsFile = path.join(repo, "BUGS.md");
  const lock = primaryWorktreeLockPath(repo);
  const ready = path.join(repo, "child-ready");
  const holder = spawnLockHolder({
    lock,
    ready,
    withLock: "withStateLock",
    before: `const snapshot = fs.readFileSync(${JSON.stringify(bugsFile)}, "utf8");`,
    until: `fs.readFileSync(${JSON.stringify(bugsFile)}, "utf8").includes("operator symptom")`,
    after: `fs.writeFileSync(${JSON.stringify(bugsFile)}, snapshot);`,
  });
  try {
    await holder.ready;
    fileBug(repo, "operator symptom", 'tumwater bug "<symptom>"');
    await holder.exited;
    assert.ok(
      fs.readFileSync(bugsFile, "utf8").includes("operator symptom"),
      "the filed entry survives the merger's stale write-back",
    );
  } finally {
    await stopChild(holder);
  }
});

test("help topics resolve for bug and plan", async () => {
  const repo = makeRepo();
  for (const [cmd, re] of [
    ["bug", /tumwater bug "<symptom>" \[--json\]/],
    ["plan", /tumwater plan "<title>" \[body\.\.\.\] \[--json\]/],
  ] as const) {
    const r = await cli(repo, "help", cmd);
    assert.equal(r.code, 0);
    assert.match(r.stdout, re);
  }
});


test("splitEntryFile takes the first non-blank line as the title and keeps the body's lines", () => {
  const want = { title: "Title", body: "Goal.\n\n- a\n- b" };
  assert.deepEqual(splitEntryFile("# Title\n\nGoal.\n\n- a\n- b\n"), want);
  assert.deepEqual(splitEntryFile("\n\n### Title\n\nGoal.\n\n- a\n- b\n"), want);
  assert.deepEqual(splitEntryFile("# Title\r\n\r\nGoal.\r\n\r\n- a\r\n- b\r\n"), want);
  assert.deepEqual(splitEntryFile("Only a title\n"), { title: "Only a title", body: "" });
});

test("filePlanFromText and fileBugFromText keep the body's line structure", async () => {
  const repo = makeRepo();
  await initProject(repo, "from text");
  filePlanFromText(repo, "# Plan it\n\nGoal.\n\n- a\n- b\n", "usage");
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.match(plans, /### Plan it \(reported by the user [^)]*\)\n\nGoal\.\n\n- a\n- b\n/);
  fileBugFromText(repo, "Bug sym\n\n1. step\n2. step\n", "usage");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.match(bugs, /### Bug sym \(reported by the user [^)]*\)\n\n1\. step\n2\. step\n/);
});

test("filePlanFromText refuses a structure-breaking body and an empty title, writing nothing", async () => {
  const repo = makeRepo();
  await initProject(repo, "from text bad");
  const before = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const code = (text: string) => assert.throws(() => filePlanFromText(repo, text, "usage"));
  const realExit = process.exit;
  const realWrite = process.stderr.write;
  const msgs: string[] = [];
  process.stderr.write = ((m: unknown) => {
    msgs.push(String(m));
    return true;
  }) as typeof process.stderr.write;
  process.exit = ((c?: number) => {
    throw new Error(`exit ${c}`);
  }) as typeof process.exit;
  try {
    code("T\n\n## Sneaky\n");
    code("T\n\n```\nopen fence\n");
    code("  \n\n");
  } finally {
    process.exit = realExit;
    process.stderr.write = realWrite;
  }
  assert.equal(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), before);
  assert.ok(msgs.some((m) => m.includes("the --file body cannot be filed:")), msgs.join("|"));
  filePlanFromText(repo, "T\n\n```\n## fenced\n```\n", "usage");
  assert.match(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), /\n## fenced\n/);
});

test("tumwater plan --file files from a markdown file; stray positionals and missing paths fail", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli file forms");
  const md = path.join(repo, "req.md");
  fs.writeFileSync(md, "# From file\n\n- one\n- two\n");
  const ok = await cli(repo, "plan", "--file", md);
  assert.equal(ok.code, 0, ok.stderr);
  assert.match(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), /### From file \([^)]*\)\n\n- one\n- two\n/);
  assert.equal(queuedRolePrompts(repo, "feature").length, 1);
  const stray = await cli(repo, "bug", "--file", md, "extra");
  assert.equal(stray.code, 1);
  assert.match(stray.stderr, /unexpected argument "extra" — with --file the entry comes from the file/);
  const noPath = await cli(repo, "bug", "--file");
  assert.match(noPath.stderr, /--file needs a path/);
  const twice = await cli(repo, "bug", "--file", md, "--file", md);
  assert.equal(twice.code, 1);
  assert.match(twice.stderr, /--file may only be given once/);
  const missing = await cli(repo, "bug", "--file", path.join(repo, "nope.md"));
  assert.match(missing.stderr, /cannot read prompt file/);
  assert.match(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), /_None yet\._/);
});

test("normalizeEntryBody converts CRLF, trims line ends and edge blanks, keeps inner blanks", () => {
  assert.equal(normalizeEntryBody("\r\n\nGoal.  \r\n\n- a\t\n\n\n"), "Goal.\n\n- a");
  assert.equal(normalizeEntryBody("  \n"), "");
});
