/** The shared test-fake catalog's own pin (test/fakes/, PLANS.md 2026-10-04; extended by the
 * 2026-12-19 plan): a contract test for each of its twelve modules — the transient-failure
 * script and texts, the fake clock and sleep recorder, the event-log builders, the four model
 * shims (fake-pi, fake-claude, fake-opencode, fake-codex), the gh fake, the command-runner
 * helpers, the response-capture fake, the process probe and the session-record builder — each
 * pinning the shape the module's own doc comment promises. Everything runs with no network, no
 * model call, and no real clock; the only spawned processes are the suite's own sh-script
 * fakes, the boundary the transient script's test already runs at. The pinned shapes are the
 * ones the recurring `no-fake` validation gap could not confirm until the catalog existed. */
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { readEvents } from "../src/events/event-read.js";
import type { ProcessRow } from "../src/process/process-table.js";
import { claudeTranscriptPath } from "../src/agent/claude/claude-backend.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { setEnv } from "./helpers/env.js";
import { failingThenIdle, transientErrorText, type TransientFailure } from "./fakes/transient.js";
import { fakeClock, sleepRecorder } from "./fakes/time.js";
import { reviewVerdict, buildCheck, runEnd, runStart, writeEventLog } from "./fakes/log.js";
import { fakePi, logFlagsTo, logPromptsTo } from "./fakes/fake-pi.js";
import { fakeClaudeReplay } from "./fakes/fake-claude.js";
import { fakeOpencodeReplay } from "./fakes/fake-opencode.js";
import { withCodexReplay } from "./fakes/fake-codex.js";
import { fakeGh } from "./fakes/fake-gh.js";
import { projManifest, readRunBlocks, RUN_MARKER, writeScript } from "./fakes/fake-commands.js";
import { captureJson } from "./fakes/fake-res.js";
import { fakeProbe, noProcesses } from "./fakes/process.js";
import { record } from "./fakes/session-record.js";

test("failingThenIdle's script fails the first N runs on the chosen class, then succeeds", () => {
  const marker = path.join(tmpdir(), "fakes-retry");
  const script = failingThenIdle(marker, 2, "rateLimit", undefined, { hint: 3 }).join("\n");
  // Run the script three times with sh — the same boundary the fake-pi shim installs it at,
  // with no pi run at all: the retry sequence is the fake's own contract.
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = spawnSync("sh", ["-c", script], { env: { ...process.env } });
    if (attempt <= 2) {
      assert.equal(r.status, 1, `attempt ${attempt} must fail`);
      assert.ok(!String(r.stdout).includes('429 "Rate limit exceeded"') && String(r.stdout).includes("429") && String(r.stdout).includes("retry after 3s"),
        `attempt ${attempt} must carry the rate-limit error line (quotes are JSON-escaped)`);
    } else {
      assert.equal(r.status, 0, `attempt ${attempt} succeeds`);
      assert.ok(String(r.stdout).includes("TUMWATER_NOTHING_TO_DO"));
    }
  }
});

test("transientErrorText covers every class the retry policy distinguishes", () => {
  const classes: TransientFailure[] = ["timeout", "rateLimit", "backend", "connection"];
  for (const kind of classes) assert.ok(transientErrorText(kind).length > 0, `${kind} has an error text`);
  assert.match(transientErrorText("rateLimit"), /^429 /);
  assert.match(transientErrorText("timeout"), /timed out/);
  assert.match(transientErrorText("backend"), /^HTTP 5/);
});

test("fakeClock's sleep advances the clock, so sleep-then-recheck sees time pass", async () => {
  const clock = fakeClock(1_000);
  assert.equal(clock.now(), 1_000);
  await clock.sleep(5_000);
  assert.equal(clock.now(), 6_000, "the sleep moved the clock a real setTimeout would have");
  clock.advance(60_000);
  assert.equal(clock.now(), 66_000);
  clock.advance(-60_000);
  assert.equal(clock.now(), 6_000, "window-boundary cases may step the clock backwards");
});

test("sleepRecorder records every wait and resolves instantly", async () => {
  const { sleeps, sleep } = sleepRecorder();
  await sleep(60_000);
  await sleep(1);
  assert.deepEqual(sleeps, [60_000, 1]);
});

test("the event-log builders stamp well-formed events a scratch repo's log reads back", () => {
  const root = tmpdir();
  writeEventLog(root, [
    runStart({ ts: 1 }),
    runEnd({ ts: 2, summary: "added a widget", tokens: 100, costUsd: 0.01 }),
    reviewVerdict("a".repeat(40), { ts: 3, reason: "principles upheld" }),
    buildCheck({ ts: 4, scope: "gate", status: "passed", script: "npm test", durationMs: 57_000 }),
  ]);
  const events = readEvents(root);
  assert.equal(events.length, 4);
  assert.equal(events[1]!.type, "run_end");
  assert.equal((events[1] as { result?: string }).result, "changed");
  assert.equal(events[2]!.type, "review_verdict");
  assert.equal((events[3] as { scope?: string }).scope, "gate");
});

// The nine modules the 2026-12-19 plan extended the pin to: one contract test each, pinning
// the shape the module's own doc comment promises. Expected values come from those doc comments
// and from the formats the fakes' consumers read (claudeTranscriptPath, findRollout's naming,
// the RUN_MARKER split) — never from copying the code under test's output.

test("fake-pi's shim appends the piped prompt as the last argument, and logFlagsTo logs one run line per run", () => {
  const dir = tmpdir("fakes-pi-");
  const promptsFile = path.join(dir, "runs.prompts");
  const flagsFile = path.join(dir, "runs.flags");
  const restore = fakePi(
    [logPromptsTo(promptsFile), logFlagsTo(flagsFile), "printf '%s\\n' 'done'"].join("\n"),
  );
  try {
    // The prompt rides stdin on a --print run (the pi backend delivers it there, never in
    // argv — BUGS.md 2026-10-18): the shim appends it to the positional args, so the recorded
    // run's last argument is the prompt, its trailing newlines trimmed as real pi trims them.
    const first = spawnSync("pi", ["--print", "--continue", "-n", "sess-1"], {
      input: "VERDICT: please review\n",
    });
    assert.equal(first.status, 0);
    const blocks = readRunBlocks(promptsFile);
    assert.equal(blocks.length, 1, "one RUN_MARKER block per run");
    assert.deepEqual(blocks[0]!.trim().split("\n"), [
      "--print",
      "--continue",
      "-n",
      "sess-1",
      "VERDICT: please review",
    ]);
    // An empty stdin adds no argument: the second run records only its real argv.
    const second = spawnSync("pi", ["--print"], { input: "" });
    assert.equal(second.status, 0);
    assert.deepEqual(readRunBlocks(promptsFile)[1]!.trim().split("\n"), ["--print"]);
    // logFlagsTo appends one `run:<flags>` line per run — the resume flags pi was invoked with.
    const flagLines = fs.readFileSync(flagsFile, "utf8").split("\n").filter((l) => l !== "");
    assert.deepEqual(flagLines, ["run: --continue -n", "run:"]);
  } finally {
    restore();
  }
});

test("fake-claude's replay leaves the transcript where the resume check reads, extraScript lines first", () => {
  const home = tmpdir("fakes-claude-home-");
  const restoreHome = setEnv("HOME", home);
  const line = '{"type":"system","subtype":"init","session_id":"sess-abc"}';
  const fake = fakeClaudeReplay([line], { extraScript: ["echo EXTRA"] });
  try {
    const run = spawnSync("claude", ["--print", "--session-id", "sess-abc"], { input: "read this\n" });
    assert.equal(run.status, 0);
    // extraScript's shell lines run before the replay: its output leads the streamed lines.
    assert.equal(String(run.stdout), `EXTRA\n${line}\n`);
    // The transcript sits at the adapter's own claudeTranscriptPath for the run's cwd and
    // session id — the file the resumableSession check requires before passing --resume.
    const expected = claudeTranscriptPath(process.cwd(), "sess-abc", { HOME: home }, home);
    assert.ok(fs.existsSync(expected), `the transcript is at ${expected}`);
    assert.equal(fs.readFileSync(expected, "utf8"), "", "the replay opens the transcript for the run");
  } finally {
    fake.restore();
    restoreHome();
  }
});

test("fake-opencode's session export serves the run ledger, failExport fails a known id, delete is a no-op", () => {
  const fake = fakeOpencodeReplay([], { cannedExport: "CANNED-EXPORT" });
  try {
    const run = spawnSync("opencode", ["run", "--session", "sess-1"], { input: "" });
    assert.equal(run.status, 0);
    assert.equal(fs.readFileSync(fake.ledgerFile, "utf8").trim(), "sess-1", "the run records its session id");
    const known = spawnSync("opencode", ["session", "export", "sess-1"]);
    assert.equal(known.status, 0);
    assert.equal(String(known.stdout), "CANNED-EXPORT", "a known id gets the canned export");
    const unknown = spawnSync("opencode", ["session", "export", "sess-9"]);
    assert.equal(unknown.status, 1, "an unknown id exits 1");
    const deleted = spawnSync("opencode", ["session", "delete", "sess-1"]);
    assert.equal(deleted.status, 0, "session delete is a no-op");
    assert.equal(fs.readFileSync(fake.ledgerFile, "utf8").trim(), "sess-1", "delete leaves the ledger alone");
    assert.equal(fs.readFileSync(fake.exportsFile, "utf8"), "export sess-1\nexport sess-9\n");
  } finally {
    fake.restore();
  }
  const failing = fakeOpencodeReplay([], { failExport: true });
  try {
    spawnSync("opencode", ["run", "--session", "sess-2"], { input: "" });
    const out = spawnSync("opencode", ["session", "export", "sess-2"]);
    assert.equal(out.status, 1, "failExport fails a known id too");
  } finally {
    failing.restore();
  }
});

test("fake-codex's exec replays the stream and names its thread id, and its app-server arm answers the handshake", async () => {
  const threadLine = '{"type":"event_msg","payload":{"type":"thread_started","thread_id":"th-42"}}';
  const codexHome = tmpdir("fakes-codex-home-");
  const restoreHome = setEnv("CODEX_HOME", codexHome);
  try {
    await withCodexReplay([threadLine], async (fake) => {
      const run = spawnSync("codex", ["exec", "--json"], { input: "" });
      assert.equal(run.status, 0);
      assert.equal(String(run.stdout), `${threadLine}\n`, "the scripted run replays its stream");
      assert.equal(fs.readFileSync(fake.ledgerFile, "utf8").trim(), "th-42", "the stream's thread id lands in the ledger");
      // The app-server arm: `-c <toml> app-server` reads JSON-RPC on stdin and answers the
      // trust lookup's handshake — initialize with {}, hooks/list with one sessionFlags hook
      // per command= occurrence in the -c argument, each hashed as sha256 of its command.
      const toml = "x command=\"alpha\" y command=\"beta\"";
      const rpc = [
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "hooks/list" }),
      ].join("\n") + "\n";
      const srv = spawnSync("codex", ["-c", toml, "app-server"], { input: rpc });
      assert.equal(srv.status, 0);
      const replies = String(srv.stdout).trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
      assert.deepEqual(replies[0], { jsonrpc: "2.0", id: 1, result: {} });
      const data = (replies[1]!.result as {
        data: Array<{ hooks: Array<{ source: string; command: string; key: string; currentHash: string }> }>;
      }).data;
      const hooks = data[0]!.hooks;
      assert.equal(hooks.length, 2, "one hook per command= occurrence in the -c argument");
      assert.equal(hooks[0]!.command, "alpha");
      assert.equal(hooks[1]!.command, "beta");
      assert.equal(hooks[0]!.source, "sessionFlags");
      assert.ok(hooks[0]!.key.endsWith("pre_tool_use:0:0"));
      assert.ok(hooks[1]!.key.endsWith("pre_tool_use:1:0"));
      const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
      assert.equal(hooks[0]!.currentHash, `sha256:${sha256("alpha")}`);
      assert.equal(hooks[1]!.currentHash, `sha256:${sha256("beta")}`);
      assert.equal(fs.readFileSync(fake.serverCallsFile, "utf8"), "start\n", "one app-server start recorded");
    });
  } finally {
    restoreHome();
  }
});

test("fake-gh answers issue pages and an empty list past the last, fails on apiFail and version:false, records calls", async () => {
  const gh = fakeGh({ issues: [[{ number: 1 }], [{ number: 2 }]] });
  const page1 = await gh.probe(["api", "repos/o/r/issues?state=open&page=1"]);
  assert.equal(page1!.code, 0);
  assert.deepEqual(JSON.parse(page1!.stdout), [{ number: 1 }], "page 1 of the given pages");
  const page2 = await gh.probe(["api", "repos/o/r/issues?state=open&page=2"]);
  assert.deepEqual(JSON.parse(page2!.stdout), [{ number: 2 }]);
  const pastLast = await gh.probe(["api", "repos/o/r/issues?state=open&page=3"]);
  assert.equal(pastLast!.code, 0);
  assert.equal(pastLast!.stdout, "[]", "an empty list past the last page");
  const missing = await fakeGh({ version: false }).probe(["--version"]);
  assert.equal(missing!.code, null, "version:false fails gh --version as if gh were missing");
  const failing = fakeGh({ apiFail: true });
  const api = await failing.probe(["api", "repos/o/r/issues"]);
  assert.equal(api!.code, 1, "apiFail fails every api call");
  assert.deepEqual(failing.calls, [["api", "repos/o/r/issues"]], "every invocation is recorded");
  assert.deepEqual(gh.calls, [
    ["api", "repos/o/r/issues?state=open&page=1"],
    ["api", "repos/o/r/issues?state=open&page=2"],
    ["api", "repos/o/r/issues?state=open&page=3"],
  ]);
});

test("fake-commands' writeScript pairs each fake with its body, projManifest shapes the manifest, readRunBlocks splits on RUN_MARKER", () => {
  const dir = tmpdir("fakes-commands-");
  const fake = path.join(dir, "tool");
  writeScript(fake, "echo body-one");
  assert.ok(fs.lstatSync(fake).isSymbolicLink(), "the fake is a symlink to the committed shim");
  assert.equal(fs.readFileSync(`${fake}.sh`, "utf8"), "echo body-one\n", "the body lives beside the link");
  assert.equal(spawnSync(fake, []).stdout?.toString().trim(), "body-one", "the link executes the body");
  // A rewrite goes through writeScript again: the body file is replaced and the link stays —
  // writing through the link itself would corrupt the shared shim for every other fake.
  writeScript(fake, "echo body-two");
  assert.equal(fs.readFileSync(`${fake}.sh`, "utf8"), "echo body-two\n");
  assert.equal(spawnSync(fake, []).stdout?.toString().trim(), "body-two");
  assert.ok(fs.lstatSync(fake).isSymbolicLink(), "the rewrite replaced the body, not the pairing");
  const manifest = projManifest({ test: "node --test", build: null });
  assert.deepEqual(JSON.parse(manifest), {
    name: "proj",
    version: "1.0.0",
    scripts: { test: "node --test", build: null },
  });
  const blocksFile = path.join(dir, "runs.log");
  fs.writeFileSync(blocksFile, `alpha\n${RUN_MARKER}   \n${RUN_MARKER}beta\ngamma\n${RUN_MARKER}`);
  assert.deepEqual(readRunBlocks(blocksFile), ["alpha\n", "beta\ngamma\n"], "blank blocks dropped");
  assert.deepEqual(readRunBlocks(path.join(dir, "missing.log")), [], "a missing file is no run captured");
});

test("captureJson captures the handler's status, content-type and parsed body", async () => {
  const { captured, data } = await captureJson(async (res) => {
    res.writeHead(201, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, port: 8080 }));
  });
  assert.equal(captured.status, 201);
  assert.equal(captured.contentType, "application/json");
  assert.equal(captured.body, '{"ok":true,"port":8080}');
  assert.deepEqual(data, { ok: true, port: 8080 }, "the body parses as the JSON the handler sent");
});

test("fakeProbe answers the scripted rows, cwds, runMarkers and port count and records asked; noProcesses answers the empty host", async () => {
  const seed: Array<Partial<ProcessRow> & { pid: number; command: string }> = [
    { pid: 7, command: "pi run" },
  ];
  const { probe, asked } = fakeProbe(seed, { 7: "/wt" }, { 7: "feat-9,feat-10" }, { ports: 3 });
  const listed = await probe.list();
  assert.equal(listed.length, 1);
  assert.equal(listed[0]!.pid, 7);
  assert.equal(listed[0]!.command, "pi run");
  assert.equal(listed[0]!.ppid, 1, "a row defaults to a parentless process");
  assert.equal(listed[0]!.uid, process.getuid?.() ?? 0, "of this user");
  assert.match(listed[0]!.etime, /^\d\d:\d\d$/, "etime stays ps's own string");
  const cwds = await probe.cwds([7, 8]);
  assert.deepEqual([...cwds], [[7, "/wt"]], "only the pids the map knows answer");
  assert.deepEqual(asked, [[7, 8]], "every cwd lookup is recorded");
  const marks = await probe.runMarkers([7]);
  assert.deepEqual(marks.get(7), ["feat-9", "feat-10"], "marks split on the comma");
  assert.equal(await probe.launchServicesPorts(), 3, "the scripted port count");
  assert.equal(await fakeProbe(seed).probe.launchServicesPorts(), null, "unset ports read as null");
  assert.deepEqual(await noProcesses.list(), [], "the empty host lists nothing");
  assert.equal((await noProcesses.cwds([1])).size, 0);
  assert.equal((await noProcesses.runMarkers([1])).size, 0);
  assert.equal(typeof (await noProcesses.launchServicesPorts()), "number", "a healthy host reads ports");
});

test("record()'s field defaults and override application", () => {
  const base = record();
  assert.equal(base.agent, "pi");
  assert.equal(base.id, "id");
  assert.equal(base.kind, "author");
  assert.equal(base.name, "tumwater-feature-1");
  assert.equal(base.cwd, "/wt");
  assert.equal(typeof base.at, "number", "at stamps when the test does not override it");
  const over = record({ id: "sess-2", kind: "gate", at: 7 });
  assert.equal(over.id, "sess-2");
  assert.equal(over.kind, "gate");
  assert.equal(over.at, 7);
  assert.equal(over.agent, base.agent, "the untouched defaults carry over");
  assert.equal(over.name, base.name);
  assert.equal(over.cwd, base.cwd);
});
