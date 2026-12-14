import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initializedRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";
import { setConfigKey } from "../src/config/config-write.js";
import { runNotifyHook, testNotifyHook, NOTIFY_TEST_TIMEOUT_MS } from "../src/events/notify-test.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { oneLine } from "./helpers/oracles.js";

// The `notify --test` command: run the configured notify hook once with a synthetic event, via
// the CLI — an initialized repo, child-process runs, output assertions. The real hook is a shell
// echo appending its env to a temp file.

/** A command that appends `TYPE|ROLE|MESSAGE` to `out` — the recorder `tumwater notify --test`
 * runs. Double quotes keep a message with spaces whole through the shell. */
function recorderCommand(out: string): string {
  return `echo "$TUMWATER_EVENT_TYPE|$TUMWATER_EVENT_SOURCE|$TUMWATER_EVENT_MESSAGE" >> ${out}`;
}

function recordedLines(out: string): string[] {
  try {
    return fs.readFileSync(out, "utf8").split("\n").filter((line) => line !== "");
  } catch {
    return [];
  }
}

test("bare notify exits non-zero naming the --test usage", async () => {
  const repo = await initializedRepo();
  const r = await cli(repo, "notify");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /usage: tumwater notify --test/);
});

test("notify --test with no configured hook exits non-zero naming the missing setting", async () => {
  const repo = await initializedRepo();
  const r = await cli(repo, "notify", "--test");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /notify is not configured/);
});

test("notify --test runs the hook once with the synthetic event and reports exit 0", async () => {
  const repo = await initializedRepo();
  const out = path.join(repo, "notify-out.txt");
  const result = setConfigKey(repo, "notify", recorderCommand(out));
  assert.ok(result.ok, `setConfigKey failed: ${result.ok ? "" : result.error}`);
  const r = await cli(repo, "notify", "--test");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /running the notify hook/);
  assert.match(r.stdout, /notify hook exited 0/);
  assert.deepEqual(recordedLines(out), ["merge_failed|tumwater|tumwater notify --test"]);
});

test("a hook that exits non-zero makes notify --test exit non-zero and print the code", async () => {
  const repo = await initializedRepo();
  const result = setConfigKey(repo, "notify", "exit 3");
  assert.ok(result.ok, `setConfigKey failed: ${result.ok ? "" : result.error}`);
  const r = await cli(repo, "notify", "--test");
  assert.equal(r.code, 1);
  assert.match(r.stdout, /notify hook exited with code 3/);
});

test("a hook that cannot be found names the command-not-found exit rather than a bare code", async () => {
  const repo = await initializedRepo();
  const result = setConfigKey(repo, "notify", "definitely-not-a-real-command-77xyz");
  assert.ok(result.ok, `setConfigKey failed: ${result.ok ? "" : result.error}`);
  const r = await cli(repo, "notify", "--test");
  assert.equal(r.code, 1);
  assert.match(r.stdout, /notify hook exited with code 127 \(command not found\)/);
});

test("a hook that never exits is killed at the timeout and reported, not awaited forever", async () => {
  const repo = await initializedRepo();
  const result = setConfigKey(repo, "notify", "sleep 60");
  assert.ok(result.ok, `setConfigKey failed: ${result.ok ? "" : result.error}`);
  const r = await cli(repo, "notify", "--test");
  assert.equal(r.code, 1);
  assert.match(r.stdout, new RegExp(`did not finish within ${NOTIFY_TEST_TIMEOUT_MS / 1000}s and was killed`));
});

test("notify --test --json answers the recorder hook's pass as one object, recording the same event", async () => {
  const repo = await initializedRepo();
  const out = path.join(repo, "notify-out.txt");
  assert.ok(setConfigKey(repo, "notify", recorderCommand(out)).ok);
  const r = await cli(repo, "notify", "--test", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), { command: "notify", status: "passed", exitCode: 0, timedOut: false });
  // The recorder appends in a spawned grandchild; the CLI's close event can settle before the
  // write lands on a loaded host, so poll for it rather than asserting on the raw file.
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.deepEqual(recordedLines(out), ["merge_failed|tumwater|tumwater notify --test"]);
});

test("notify --test --json answers a failing, chatty hook as one object without its output or prose", async () => {
  const repo = await initializedRepo();
  assert.ok(setConfigKey(repo, "notify", "echo noisy; exit 3").ok);
  const r = await cli(repo, "notify", "--test", "--json");
  assert.equal(r.code, 1);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc, { command: "notify", status: "failed", exitCode: 3, timedOut: false });
  assert.doesNotMatch(r.stdout, /noisy/);
  assert.doesNotMatch(r.stdout, /running the notify hook/);
});

test("notify --test --json without a configured hook prints the existing refusal and no JSON", async () => {
  const repo = await initializedRepo();
  const r = await cli(repo, "notify", "--test", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /notify is not configured \(set `notify` in tumwater\.json\)/);
  assert.equal(r.stdout, "");
});

test("notify --test --json reports a hook killed at the timeout as failed with a null exit code", async () => {
  const repo = await initializedRepo();
  assert.ok(setConfigKey(repo, "notify", "sleep 60").ok);
  const r = await cli(repo, "notify", "--test", "--json");
  assert.equal(r.code, 1);
  assert.deepEqual(JSON.parse(r.stdout), { command: "notify", status: "failed", exitCode: null, timedOut: true });
});

// The notify topic's single --json ack brace list and the ack object cmdNotify emits are one
// contract written twice: the stanza promises --json "answers one { … } object instead of
// prose", but nothing tied the list to the payload — a top-level key added to or renamed in the
// ack without the help's list growing ships silent on the help side, the drift class the
// init/questions/bug/plan/backlog/history/prompt/role keys-only checks were built to stop.
// cmdNotify is the command's own entry, so the ack is measured through the CLI: the file's
// recorder-hook pass fixture run with --json, its Object.keys deepEqual'd against the parsed
// list in insertion order. The failed and timeout acks carry the same four keys — the file's
// whole-object deepEquals pin them exactly — so one measured ack pins the list; the
// not_configured refusal emits no JSON and is not an ack.

/** The notify topic's single --json ack brace list's keys in help order: each item is a bare
 * double-quoted field name, so an item's quotes and surrounding whitespace are stripped. A
 * stanza rewording that breaks the extraction fails the count loudly, never passing silently. */
function notifyAckFieldList(topic: string): string[] {
  const lists = [...topic.matchAll(/\{([^}]*)\}/g)];
  assert.ok(lists.length === 1, `the notify topic carries ${lists.length} brace lists, expected exactly one`);
  return lists[0]![1]!
    .split(",")
    .map((item) => item.trim().replaceAll('"', ""))
    .filter((word) => word.length > 0);
}

/** The init check's drift message, naming the surface whose list moved. */
function assertNotifyAckFields(helpFields: string[], codeFields: string[]): void {
  assert.deepEqual(
    helpFields,
    codeFields,
    `help notify's --json ack field list drifted from the ack object's keys — help says [${helpFields.join(", ")}], ` +
      `code returns [${codeFields.join(", ")}]`,
  );
}

test("notify help's --json ack field list deepEqual the ack object cmdNotify emits", async () => {
  const repo = await initializedRepo();
  const out = path.join(repo, "notify-out.txt");
  assert.ok(setConfigKey(repo, "notify", recorderCommand(out)).ok);
  const r = await cli(repo, "notify", "--test", "--json");
  assert.equal(r.code, 0);
  const ack = JSON.parse(r.stdout) as Record<string, unknown>;
  assertNotifyAckFields(notifyAckFieldList(oneLine(helpTopic("notify")!)), Object.keys(ack));
});

test("notify --json without --test still names the --test usage and prints no JSON", async () => {
  const repo = await initializedRepo();
  const r = await cli(repo, "notify", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /usage: tumwater notify --test/);
  assert.equal(r.stdout, "");
});

test("runNotifyHook resolves a never-ending hook at the injected timeout", async () => {
  const r = await runNotifyHook("sleep 30", {}, 150);
  assert.deepEqual(r, { timedOut: true });
});

test("testNotifyHook runs the saved hook once and reports the outcome line", async () => {
  const repo = await initializedRepo();
  assert.deepEqual(await testNotifyHook(repo, "ignore"), { status: "not_configured" });
  const out = path.join(repo, "notify-out.txt");
  assert.ok(setConfigKey(repo, "notify", "exit 3").ok);
  assert.deepEqual(await testNotifyHook(repo, "ignore"), { status: "ran", passed: false, message: "notify hook exited with code 3", exitCode: 3, timedOut: false });
  assert.ok(setConfigKey(repo, "notify", recorderCommand(out)).ok);
  assert.deepEqual(await testNotifyHook(repo, "ignore"), { status: "ran", passed: true, message: "notify hook exited 0", exitCode: 0, timedOut: false });
});
