/** `tumwater paseo tool`'s core (src/paseo/paseo-tools.ts, part 10/13) on real temp
 * checkouts: the file tools add the entry exactly as `fileBacklogEntry` — the core the
 * dashboard's backlog endpoint and the ACP commands use — files it and wakes the owning role;
 * the read-only tools answer the snapshot's and QUESTIONS.md's own facts; bad input and a
 * directory with no git answer `isError: true` with a sentence and change nothing. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initializedRepo, tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { logEvent } from "../src/events/events.js";
import { eventsLogPath, roleInboxDir, wakeRequestPath } from "../src/paths.js";
import { runPaseoTool } from "../src/paseo/paseo-tools.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { snapshotForStatus } from "../src/status/status-data.js";

test("tumwater_file_bug files the bug under BUGS.md ## Open and wakes bugfix", async () => {
  const root = await initializedRepo();
  const result = await runPaseoTool("tumwater_file_bug", root, {
    symptom: "the GUI drops the pause button",
    details: "Seen on the dashboard after a redeploy.",
  });
  assert.equal(result.isError, false);
  const bugs = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.ok(bugs.includes("the GUI drops the pause button"), bugs);
  assert.ok(bugs.includes("Seen on the dashboard after a redeploy."), bugs);
  const inbox = roleInboxDir(root, "bugfix");
  assert.ok(fs.existsSync(inbox), "bugfix should have been woken");
});

test("tumwater_file_plan files the plan under PLANS.md ## Planned", async () => {
  const root = await initializedRepo();
  const result = await runPaseoTool("tumwater_file_plan", root, {
    title: "Sort the merge queue by age",
  });
  assert.equal(result.isError, false);
  const plans = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(plans.includes("Sort the merge queue by age"), plans);
  const inbox = roleInboxDir(root, "feature");
  assert.ok(fs.existsSync(inbox), "feature should have been woken");
});

test("tumwater_file_bug on a failing commit answers isError with the rolled-back sentence, files nothing and wakes no role", async () => {
  const root = await initializedRepo();
  const clean = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  // A planted git-commit failure (a pre-commit hook that exits nonzero): the failed commit
  // rolls the file back, so the tool must not answer the filed sentence and bugfix must not wake.
  fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(root, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n");
  fs.chmodSync(path.join(root, ".git", "hooks", "pre-commit"), 0o755);
  const result = await runPaseoTool("tumwater_file_bug", root, { symptom: "the GUI drops the pause button" });
  assert.equal(result.isError, true);
  assert.equal(
    result.text,
    "Filing rolled back — the commit failed, so BUGS.md is back at HEAD and the entry is discarded; re-file it.",
  );
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), clean, "the file rolled back to HEAD");
  assert.ok(!fs.existsSync(roleInboxDir(root, "bugfix")), "bugfix wakes for no discarded entry");
});

test("tumwater_file_bug reports the filed entry and the wake failure when the wake write fails", async () => {
  const root = await initializedRepo();
  // The marker path holds a directory: the entry commits, then the wake's rename onto the
  // marker fails — the tool keeps isError false and names the wake failure beside the filing.
  fs.mkdirSync(wakeRequestPath(root), { recursive: true });
  try {
    const result = await runPaseoTool("tumwater_file_bug", root, { symptom: "wake tail failure" });
    assert.equal(result.isError, false);
    assert.match(result.text, /Filed a bug entry "wake tail failure" in BUGS\.md, but the wake request failed/);
    assert.match(result.text, /tumwater wake bugfix/);
    assert.match(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), /### wake tail failure \(reported by the user/);
  } finally {
    fs.rmSync(wakeRequestPath(root), { recursive: true, force: true });
  }
});

test("bad input answers isError with a sentence and files nothing", async () => {
  const root = await initializedRepo();
  const before = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  const noSymptom = await runPaseoTool("tumwater_file_bug", root, {});
  assert.equal(noSymptom.isError, true);
  const notAnObject = await runPaseoTool("tumwater_file_plan", root, "a string, not an object");
  assert.equal(notAnObject.isError, true);
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), before);
});

test("tumwater_questions lists the open questions numbered and changes nothing", async () => {
  const root = await initializedRepo();
  writeBacklogFile(root, "QUESTIONS.md", [
    { heading: "## Open", body: "### Which editor should the default be?\n\nAsk it." },
    { heading: "## Answered" },
  ]);
  const before = fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8");
  const result = await runPaseoTool("tumwater_questions", root, undefined);
  assert.equal(result.isError, false);
  assert.ok(result.text.includes("1. Which editor should the default be?"), result.text);
  assert.equal(fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8"), before);
});

test("tumwater_status answers the snapshot's facts", async () => {
  const root = await initializedRepo();
  const result = await runPaseoTool("tumwater_status", root, undefined);
  assert.equal(result.isError, false);
  assert.ok(result.text.includes("Team state:"), result.text);
  assert.ok(result.text.includes("Branch:"), result.text);
  assert.ok(result.text.includes("Today's spend:"), result.text);
});

test("tumwater_status counts the roles running and reports no merges yet", async () => {
  const root = await initializedRepo();
  // The total the plan's criterion names: the snapshot's own enabled-role row count.
  const total = snapshotForStatus(root).roles.length;
  const result = await runPaseoTool("tumwater_status", root, undefined);
  assert.equal(result.isError, false);
  assert.ok(result.text.includes(`Roles: 0 of ${total} running.`), result.text);
  assert.ok(result.text.includes("Last merges: none yet."), result.text);
});

test("tumwater_status's Roles line counts a seeded running role", async () => {
  const root = await initializedRepo();
  const state = freshRunnerState("improve");
  state.running = true;
  saveRunnerState(root, state);
  const total = snapshotForStatus(root).roles.length;
  const result = await runPaseoTool("tumwater_status", root, undefined);
  assert.equal(result.isError, false);
  assert.ok(result.text.includes(`Roles: 1 of ${total} running.`), result.text);
});

test("tumwater_status lists the three newest merges newest-first and cuts the oldest", async () => {
  const root = await initializedRepo();
  // Four 40-hex shas and their summaries, logged in a known order (the log's file order is
  // log order, so equal ts stamps keep it without a sort).
  const commits = ["a1", "b2", "c3", "d4"].map((prefix) => prefix + "0".repeat(38));
  const [oldest, secondOldest, thirdOldest, newest] = commits as [
    string, string, string, string,
  ];
  logEvent(root, { source: "feature", type: "merged", commit: oldest, summary: "first" });
  logEvent(root, { source: "feature", type: "merged", commit: secondOldest, summary: "second" });
  logEvent(root, { source: "feature", type: "merged", commit: thirdOldest, summary: "third" });
  logEvent(root, { source: "feature", type: "merged", commit: newest, summary: "fourth" });
  const result = await runPaseoTool("tumwater_status", root, undefined);
  assert.equal(result.isError, false);
  assert.ok(result.text.includes("Last merges:"), result.text);
  const at = (line: string) => result.text.indexOf(line);
  const newestLine = at(`${newest.slice(0, 8)} — fourth`);
  const thirdLine = at(`${thirdOldest.slice(0, 8)} — third`);
  const secondLine = at(`${secondOldest.slice(0, 8)} — second`);
  assert.ok(newestLine !== -1 && thirdLine !== -1 && secondLine !== -1, result.text);
  assert.ok(newestLine < thirdLine && thirdLine < secondLine, "newest-logged first");
  assert.equal(at(`${oldest.slice(0, 8)} — first`), -1, "the oldest-logged merge is cut");
});

test("tumwater_status's merge lines render a torn summary as a placeholder, never undefined", async () => {
  const root = await initializedRepo();
  const good = "a9".repeat(20);
  const torn = "b8".repeat(20);
  logEvent(root, { source: "feature", type: "merged", commit: good, summary: "real summary" });
  // A hand-edited log line: a merged event whose summary field is absent entirely — the
  // corrupt-field case textOr exists for (the events log is hand-editable runtime state).
  fs.appendFileSync(
    eventsLogPath(root),
    JSON.stringify({ ts: Date.now(), source: "feature", type: "merged", commit: torn }) + "\n",
  );
  const result = await runPaseoTool("tumwater_status", root, undefined);
  assert.equal(result.isError, false);
  assert.ok(result.text.includes(`${torn.slice(0, 8)} — ?`), result.text);
  assert.ok(result.text.includes(`${good.slice(0, 8)} — real summary`), result.text);
  assert.ok(!result.text.includes("undefined"), result.text);
});

test("tumwater_status drops a hand-edited merge whose commit is not a string, keeping the three real merges", async () => {
  const root = await initializedRepo();
  const commits = ["a1", "b2", "c3"].map((prefix) => prefix + "0".repeat(38));
  const [oldest, secondOldest, newest] = commits as [string, string, string];
  logEvent(root, { source: "feature", type: "merged", commit: oldest, summary: "first" });
  logEvent(root, { source: "feature", type: "merged", commit: secondOldest, summary: "second" });
  logEvent(root, { source: "feature", type: "merged", commit: newest, summary: "third" });
  // A hand-edited log line: a merged event whose commit is a JSON number — the filter's
  // `typeof ev.commit === "string"` drop case, the torn-summary test's sibling. shortSha
  // coerces a number through textOr, so a dropped guard renders "123 — ...", not a crash.
  fs.appendFileSync(
    eventsLogPath(root),
    JSON.stringify({ ts: Date.now(), source: "feature", type: "merged", commit: 123, summary: "torn commit merge" }) + "\n",
  );
  const result = await runPaseoTool("tumwater_status", root, undefined);
  assert.equal(result.isError, false);
  const at = (line: string) => result.text.indexOf(line);
  const newestLine = at(`${newest.slice(0, 8)} — third`);
  const secondLine = at(`${secondOldest.slice(0, 8)} — second`);
  const oldestLine = at(`${oldest.slice(0, 8)} — first`);
  assert.ok(newestLine !== -1 && secondLine !== -1 && oldestLine !== -1, result.text);
  assert.ok(newestLine < secondLine && secondLine < oldestLine, "newest-logged first");
  // The torn line never renders, and it takes no slot of the three: a filter after the slice,
  // or a removed guard, would cut the oldest real merge or paint the torn line instead.
  assert.ok(!result.text.includes("torn commit merge"), result.text);
  assert.ok(!result.text.includes("123 — torn commit merge"), result.text);
});

test("a directory with no git answers isError and the not-a-checkout sentence", async () => {
  const result = await runPaseoTool("tumwater_status", tmpdir(), undefined);
  assert.equal(result.isError, true);
  assert.ok(result.text.includes("is not a git checkout"), result.text);
});
