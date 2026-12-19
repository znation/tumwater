import test from "node:test";
import assert from "node:assert/strict";
import { runCli } from "../src/cli.js";
import { HELP } from "../src/cli/cli-help.js";
import { registerProcessCache } from "../src/process/process-caches.js";
import { initProject } from "../src/init/init.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";

// runCli is the in-process CLI: the same dispatch as the `tumwater` binary, but against a
// caller-owned cwd and output sink. These tests pin the contract the test harness leans on
// (part 2/4): same bytes, no shared state, no process-wide leakage.

function harness(cwd: string) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: { cwd, out: (t: string) => out.push(t), err: (t: string) => err.push(t) },
    text: () => out.join(""),
    errText: () => err.join(""),
  };
}

test("--help resolves 0 and prints exactly the bin's help bytes", async () => {
  const repo = makeRepo();
  const h = harness(repo);
  const code = await runCli(["--help"], h.io);
  assert.equal(code, 0);
  assert.equal(h.text(), HELP);
});

test("a bare invocation (empty argv) resolves 0 and prints exactly the help bytes", async () => {
  // main() passes process.argv.slice(2), so a bare `tumwater` reaches runCliBody as []:
  // command is undefined, the help-topic gate stands down (helpTopicForArgs returns null for
  // an undefined command), and the undefined-command arm answers helpCaseRow with no args —
  // cmdHelpCase's zero-arg else branch, which prints the full HELP listing, exit 0.
  const repo = makeRepo();
  const h = harness(repo);
  const code = await runCli([], h.io);
  assert.equal(code, 0);
  assert.equal(h.text(), HELP);
  assert.equal(h.errText(), "");
});

test("an unknown command resolves 1 and writes the stderr line into the sink", async () => {
  const repo = makeRepo();
  const h = harness(repo);
  const code = await runCli(["nosuchcommand"], h.io);
  assert.equal(code, 1);
  assert.match(h.errText(), /unknown command: "nosuchcommand"/);
});

test("two runCli calls started together keep their outputs apart", async () => {
  const repo = makeRepo();
  const help = harness(repo);
  const unknown = harness(repo);
  const [helpCode, unknownCode] = await Promise.all([
    runCli(["--help"], help.io),
    runCli(["nosuchcommand"], unknown.io),
  ]);
  assert.equal(helpCode, 0);
  assert.equal(unknownCode, 1);
  // Each sink holds its own command's bytes; neither saw the other's.
  assert.equal(help.text(), HELP);
  assert.equal(help.errText(), "");
  assert.match(unknown.errText(), /unknown command: "nosuchcommand"/);
  assert.equal(unknown.text(), "");
});

test("a fail() in a command returns 1 and writes the stderr line into the sink", async () => {
  const repo = makeRepo();
  const h = harness(repo);
  const code = await runCli(["config", "get"], h.io);
  assert.equal(code, 1);
  assert.match(h.errText(), /usage|get/);
});

test("a fail() inside a command's try/catch stays one line and the command's code", async () => {
  const repo = makeRepo();
  await initProject(repo, "in-process nested fail");
  const h = harness(repo);
  // role --retire-lesson's held check calls fail() inside a try whose catch re-fails; the
  // pass must surface the held-check line only, not a second "cli exit 1" line.
  const code = await runCli(["role", "feature", "--retire-lesson", "L9"], h.io);
  assert.equal(code, 1);
  assert.match(h.errText(), /holds no lesson L9/);
  assert.doesNotMatch(h.errText(), /cli exit 1/);
});

test("a fail() inside another command's try/catch stays one line", async () => {
  const repo = makeRepo();
  await initProject(repo, "in-process nested fail wake");
  const h = harness(repo);
  // wake's unknown-role refusal comes from parseRoleFlag inside namedRole's try, whose catch
  // re-fails; the pass must surface the unknown-role line only, not a second "cli exit 1" line.
  const code = await runCli(["wake", "--role", "nosuchrole"], h.io);
  assert.equal(code, 1);
  assert.match(h.errText(), /unknown role: nosuchrole/);
  assert.doesNotMatch(h.errText(), /cli exit 1/);
});

test("process state is unchanged after a pass", async () => {
  const repo = makeRepo();
  const beforeCwd = process.cwd();
  const beforeExitCode = process.exitCode;
  const beforeTitle = process.title;
  const beforeEnvKeys = Object.keys(process.env).sort();
  const beforeExitListeners = process.listenerCount("exit");
  const beforeSigint = process.listenerCount("SIGINT");
  const beforeSigterm = process.listenerCount("SIGTERM");
  const h = harness(repo);
  const code = await runCli(["version"], h.io);
  assert.equal(code, 0);
  assert.equal(process.cwd(), beforeCwd);
  assert.equal(process.exitCode, beforeExitCode);
  assert.equal(process.title, beforeTitle);
  assert.deepEqual(Object.keys(process.env).sort(), beforeEnvKeys);
  assert.equal(process.listenerCount("exit"), beforeExitListeners);
  assert.equal(process.listenerCount("SIGINT"), beforeSigint);
  assert.equal(process.listenerCount("SIGTERM"), beforeSigterm);
});

test("a cache registered with registerProcessCache is reset when the next runCli starts", async () => {
  const repo = makeRepo();
  let hits = 0;
  const unique = `test-registered-${Date.now()}`;
  registerProcessCache(() => {
    hits = 0;
  });
  const h = harness(repo);
  await runCli(["version"], h.io);
  hits = 1;
  await runCli(["version"], h.io);
  // The second pass called this test's reset, which set hits back to 0.
  assert.equal(hits, 0, `expected the test-registered cache to be reset, got ${hits} (${unique})`);
});

test("two concurrent runCli calls in different repos restore the original cwd", async () => {
  const repoA = makeRepo();
  const repoB = makeRepo();
  const beforeCwd = process.cwd();
  const h = (cwd: string) => ({ cwd, out: () => {}, err: () => {} });
  await Promise.all([runCli(["version"], h(repoA)), runCli(["version"], h(repoB))]);
  assert.equal(process.cwd(), beforeCwd);
});

test("an unreachable io.cwd resolves 1 with a tumwater: stderr line, not a rejection", async () => {
  const h = harness("/nonexistent-dir-xyz-12345");
  const code = await runCli(["version"], h.io);
  assert.equal(code, 1);
  assert.match(h.errText(), /^tumwater: .*ENOENT/);
});
