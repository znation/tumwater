// Pins docs/cli.md's "Answer the Paseo plugin", "Watch a checkout for Paseo" and "Point other
// agents at the team" table rows' machine-checkable claims to the code that emits them, so a
// renamed action, a changed cap, a changed answer shape, a changed exit rule, a drifted sentence
// or drifted row text breaks a test instead of drifting the doc. Measured 2026-12-13 against:
// the dispatch and every flag parser (`usageAnswer`, the status/control/worktree-created/watch/
// test-notify/context/tool/search parses) in src/cli/cli-paseo.ts, `PASEO_CONTRACT`,
// `SUPPORTED_PASEO_CONTRACTS`, `contractErrorDocument` and `tumwaterVersion` in
// src/paseo/paseo-contract.ts, `buildStatusRow`, `collectStatusRow` and `readDashboardUrl` with
// the state names in src/paseo/paseo-status.ts, `PASEO_CONTROL_ACTIONS` and
// `runPaseoControlAction` in src/paseo/paseo-control.ts, `copyTumwaterConfigToWorktree` in
// src/paseo/paseo-worktree.ts, `PASEO_SEARCH_MAX_ITEMS`, `PASEO_SEARCH_MAX_TEXT_BYTES`,
// `PASEO_SEARCH_TRUNCATION_NOTE`, `clampText` and `searchItems` in src/paseo/paseo-search.ts,
// `PASEO_WATCH_REPLAY_MAX_MS`, `PASEO_WATCH_REPLAY_MAX_LINES`, `PASEO_WATCH_CURSOR_GAP_MS` and
// `runPaseoWatch` in src/paseo/paseo-watch.ts, `appendPaseoNotifyTest` in
// src/paseo/paseo-notify-test.ts, `PASEO_NOTIFY_TEST_EVENT_TYPE`, `isPaseoNotifyWorthy` and
// `paseoNotifyLine` in src/paseo/paseo-notify-line.ts, `buildContextText` and `paseoContext` in
// src/paseo/paseo-context.ts, `PASEO_AGENT_TOOLS` and `runPaseoTool` in src/paseo/paseo-tools.ts,
// and `NOTIFY_EVENT_TYPES`, `NOTIFY_MIN_GAP_MS`, `createNotifyGapGate` and `notifyBurstSuffix` in
// src/events/event-notify.ts. The behavior is already pinned by test/cli-paseo.test.ts and the
// test/paseo-*.test.ts files; this file pins the doc side of the same contract — what the three
// rows say about it — so every case asserts the row's claim, never the behavior again.
// Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { execFileSync, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { cliDocRowText } from "./helpers/doc-claims.js";
import { cli, spawnCli, exitCode, exitOutcome, type ExitOutcome } from "./helpers/cli-harness.js";
import { tmpdir, initializedRepo, makeRepo, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { writeEvents, writeLogLines, writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { kindMarker, userLine, assistantBlocks } from "./fixtures/pi-events.js";
import { waitFor, sleep } from "./helpers/wait.js";
import { PASEO_CONTRACT, SUPPORTED_PASEO_CONTRACTS, contractErrorDocument } from "../src/paseo/paseo-contract.js";
import { PASEO_CONTROL_ACTIONS } from "../src/paseo/paseo-control.js";
import {
  PASEO_SEARCH_MAX_ITEMS,
  PASEO_SEARCH_MAX_TEXT_BYTES,
  PASEO_SEARCH_TRUNCATION_NOTE,
  clampText,
} from "../src/paseo/paseo-search.js";
import {
  PASEO_WATCH_REPLAY_MAX_MS,
  PASEO_WATCH_REPLAY_MAX_LINES,
  PASEO_WATCH_CURSOR_GAP_MS,
  runPaseoWatch,
  type PaseoWatchOptions,
} from "../src/paseo/paseo-watch.js";
import { PASEO_NOTIFY_TEST_EVENT_TYPE, isPaseoNotifyWorthy } from "../src/paseo/paseo-notify-line.js";
import { buildContextText } from "../src/paseo/paseo-context.js";
import { PASEO_AGENT_TOOLS } from "../src/paseo/paseo-tools.js";
import { NOTIFY_EVENT_TYPES, NOTIFY_MIN_GAP_MS } from "../src/events/event-notify.js";
import { TUMWATER_SOURCE } from "../src/events/events.js";
import { NO_HARNESS_ERROR } from "../src/operator/operator-intent.js";
import { eventsLogPath, piLogPath } from "../src/paths.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const CLI_PASEO_TS = `${ROOT}/src/cli/cli-paseo.ts`;
const PASEO_STATUS_TS = `${ROOT}/src/paseo/paseo-status.ts`;
const PASEO_WATCH_TS = `${ROOT}/src/paseo/paseo-watch.ts`;
const EVENT_NOTIFY_TS = `${ROOT}/src/events/event-notify.ts`;
const PLUGIN_WORKTREE_TS = `${ROOT}/paseo-plugin/server/worktree.ts`;

/** The three rows, each read with the family's row reader and whitespace-collapsed so a claim
 * matches one regex. */
function answerRow(): string {
  return cliDocRowText("Answer the Paseo plugin");
}
function watchRow(): string {
  return cliDocRowText("Watch a checkout for Paseo");
}
function pointRow(): string {
  return cliDocRowText("Point other agents at the team");
}

function readSource(file: string): string {
  return fs.readFileSync(file, "utf8");
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", ...args], { cwd });
}

/** One parse of the CLI's one-JSON-value stdout. */
function answer(stdout: string): Record<string, unknown> {
  return JSON.parse(stdout) as Record<string, unknown>;
}

/** The captured-schedule seam the event-notify tests use: the delay and the cancel flag are the
 * assertions, the flush fires on demand. */
function capturingSchedule(): {
  schedule: (fn: () => void, delayMs: number) => () => void;
  scheduled: { fn: () => void; delayMs: number; cancelled: boolean }[];
} {
  const scheduled: { fn: () => void; delayMs: number; cancelled: boolean }[] = [];
  return {
    schedule: (fn, delayMs) => {
      const entry = { fn, delayMs, cancelled: false };
      scheduled.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    scheduled,
  };
}

/** One started in-process watch plus its seams: append events, read the parsed output lines,
 * end it. The target carries an optional `--since` stamp. */
interface WatchHarness {
  lines: Record<string, unknown>[];
  notifyLines: () => Record<string, unknown>[];
  stdin: PassThrough;
  done: Promise<number>;
  end: () => Promise<number>;
}

function startWatch(
  root: string,
  sinceMs?: number,
  extra: Omit<PaseoWatchOptions, "write" | "stdin" | "followIntervalMs" | "configPollMs"> = {},
): WatchHarness {
  const stdin = new PassThrough();
  const lines: Record<string, unknown>[] = [];
  const target = { toplevel: root, ...(sinceMs === undefined ? {} : { sinceMs }) };
  const done = runPaseoWatch(target, {
    ...extra,
    followIntervalMs: 10,
    configPollMs: 10,
    write: (line) => void lines.push(JSON.parse(line) as Record<string, unknown>),
    stdin,
  });
  return {
    lines,
    notifyLines: () => lines.filter((l) => l.kind === "notify"),
    stdin,
    done,
    end: () => {
      stdin.end();
      return done;
    },
  };
}

/** Append one event to the log with an explicit ts (the replay tests need stamps `logEvent`'s
 * own `Date.now()` cannot give) and any event-specific extra fields. */
function appendRawEvent(root: string, ts: number, type: string, extra: Record<string, unknown> = {}): void {
  const file = eventsLogPath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ ts, source: TUMWATER_SOURCE, type, ...extra }) + "\n");
}

/** Spawn `paseo watch` as a child whose stdin stays open, then wait for it to be armed: the
 * watch prints nothing until an event reaches its follow loop, so append one every 200 ms and
 * wait for the cursor line the follow emits for it. A cursor can only come from the follow —
 * which starts inside the same synchronous block that arms the stdin-close and SIGTERM/SIGINT
 * endings and measures the follow's start offset — so a visible cursor proves the watch is
 * armed and the endings the tests drive (stdin close, SIGTERM, a test-notify append) all land
 * on it. The repeat covers the one race a single append has: an append landing before the
 * start offset is measured is never delivered. The fixed startup sleep this replaces lost the
 * endings race under load — a SIGTERM before the handler was armed killed the child by signal
 * instead of the documented exit 0 (BUGS.md 2026-12-14's quarantined endings flake). */
async function spawnWatch(root: string): Promise<ReturnType<typeof spawnCli>> {
  const spawned = spawnCli(root, ["paseo", "watch", "--contract", "1", "--cwd", root]);
  const append = setInterval(() => appendRawEvent(root, Date.now(), "merge_failed"), 200);
  try {
    await spawned.waitFor((out) => out.includes('"kind":"cursor"'), "the watch's first cursor", 30_000);
  } catch (err) {
    // A readiness failure must not leave the watch running: the callers' finally blocks never
    // run (this await precedes them), and the child holds its stdin open against this process,
    // so it would outlive the failed test until the suite's own timeout. Sweep it as they would.
    spawned.kill();
    throw err;
  } finally {
    clearInterval(append);
  }
  return spawned;
}

/** The SIGTERM ending, hardened against the stray signal death of the BUGS.md 2026-12-16
 * recurrence: a watch that died by a signal never ran its handler, so the ending under test was
 * never exercised — the close path reports a null exit code, not the documented 0. On this
 * shared host a pattern killer elsewhere can SIGKILL the detached child (an external SIGTERM
 * would still exit 0 through the armed handler, so the killer must be an untrappable kill).
 * Retry once with a fresh watch; a second signal death, a hang, or a nonzero exit fails at once,
 * naming its cause. `strayKill`, when given, is an extra pre-step after readiness that stands in
 * for the external killer — the regression test injects the stray kill with it and awaits the
 * child's close, so the arm's own SIGTERM below is then a no-op on the dead child. */
async function sigtermEnding(
  root: string,
  strayKill?: (child: ChildProcess) => Promise<void>,
): Promise<number> {
  for (let attempt = 1; ; attempt++) {
    const spawned = await spawnWatch(root);
    let outcome: ExitOutcome;
    try {
      if (strayKill !== undefined) await strayKill(spawned.child);
      spawned.child.kill("SIGTERM");
      outcome = await exitOutcome(spawned.child, 10_000);
    } finally {
      spawned.kill();
    }
    if (outcome.timedOut) {
      assert.fail(`the SIGTERM'd watch did not exit within 10 s (attempt ${attempt})`);
    }
    if (outcome.code === 0) return outcome.code;
    if (outcome.signal !== null && attempt === 1) continue; // a stray signal death — retry once
    assert.fail(
      `the SIGTERM'd watch exited by ${outcome.signal ?? `code ${outcome.code}`}, not 0 ` +
        `(attempt ${attempt})` +
        (outcome.signal !== null ? " — a signal death means the handler never ran" : ""),
    );
  }
}

/** A git checkout the search walks, holding `plans` planned entries whose headings all carry
 * `token`: the 10-item cap fixture, one token matching every entry of both checkouts. */
function capCheckout(token: string, plans: number): string {
  const root = tmpdir("paseo-doc-search-cap-");
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.writeFileSync(path.join(root, "tumwater.json"), "{}\n");
  const entries = ["# Plans", "", "## Planned", ""];
  for (let n = 1; n <= plans; n++) {
    entries.push(`### ${token} entry ${n} (planned 2026-12-01 by the plan role)`, "");
  }
  fs.writeFileSync(path.join(root, "PLANS.md"), entries.join("\n"));
  return root;
}

/** A git checkout with one entry in each searched section and one named run, the search-match
 * fixture: the `<role> <run>` query, the summary-word query (the run's model cell), and the
 * entry-number / heading-word / body-word queries. */
function matchCheckout(): string {
  const root = tmpdir("paseo-doc-search-match-");
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.writeFileSync(path.join(root, "tumwater.json"), "{}\n");
  writeEvents(root, [
    { ts: 1000, source: "bugfix", type: "run_start", run: 812, model: "claude-sonnet-4.5" },
  ]);
  writeLogLines(piLogPath(root, "bugfix"), [
    kindMarker("author"),
    userLine("Why did the flake fail?", 1500),
    assistantBlocks([{ type: "text", text: "I fixed the flake by pinning the clock." }]),
  ]);
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    ["# Plans", "", "## Planned", "",
     "### Fix the widget flake (planned 2026-12-01 by the plan role)", "",
     "**Goal.** Make the widget suite deterministic.", "",
     "## Done", ""].join("\n"),
  );
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    ["# Bugs", "", "## Open", "",
     "### Widget flickers on hover (found by the qa role 2026-12-02)", "",
     "**Repro.** Hover the widget.", "",
     "## Fixed", ""].join("\n"),
  );
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    ["# Questions", "", "## Open", "",
     "### Which theme should ship? (asked by the director role 2026-12-03)", "",
     "Pick a theme.", ""].join("\n"),
  );
  return root;
}

/** A checkout with two planned entries and no date digits in either heading or body: the
 * entry-number query fixture, where a position token matches only the entry at that position. */
function numberCheckout(): string {
  const root = tmpdir("paseo-doc-search-number-");
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.writeFileSync(path.join(root, "tumwater.json"), "{}\n");
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    ["# Plans", "", "## Planned", "",
     "### Alpha (planned by the plan role)", "", "First body.", "",
     "### Beta (planned by the plan role)", "", "Second body.", "",
     "## Done", ""].join("\n"),
  );
  return root;
}

// ---------------------------------------------------------------------------
// "Answer the Paseo plugin" — status, control, worktree-created, search.
// ---------------------------------------------------------------------------

test("docs-cli-paseo: the row's handshake claim is status's no-`--cwd` answer", async () => {
  assert.match(
    answerRow(),
    /With no `--cwd` it is the handshake: `\{ contract, tumwaterVersion, checkouts: \[\] \}`\./,
    "the row must claim the handshake shape",
  );
  const res = await cli(tmpdir("paseo-doc-handshake-"), "paseo", "status", "--contract", "1");
  assert.equal(res.code, 0);
  const value = answer(res.stdout);
  assert.deepEqual(Object.keys(value), ["contract", "tumwaterVersion", "checkouts"]);
  assert.equal(value.contract, PASEO_CONTRACT);
  assert.equal(typeof value.tumwaterVersion, "string");
  assert.deepEqual(value.checkouts, []);
  assert.equal(SUPPORTED_PASEO_CONTRACTS.includes(PASEO_CONTRACT), true);
});

test("docs-cli-paseo: the row's six team states are the builder's state vocabulary, and the no-ready-repo degradation answers `none` and `uninitialized`", async () => {
  assert.match(
    answerRow(),
    /one row per checkout with its team state \(`none`, `uninitialized`, `running`, `restarting`, `elsewhere`, `down`\)/,
    "the row must name the six team states",
  );
  assert.match(
    readSource(PASEO_STATUS_TS),
    /type PaseoState = "none" \| "uninitialized" \| "running" \| "restarting" \| "elsewhere" \| "down"/,
    "the builder's state vocabulary must be the six the row names",
  );
  assert.match(
    answerRow(),
    /Needs no ready repo — a directory with no git answers state `none`, a checkout with no `tumwater\.json` answers `uninitialized`\./,
    "the row must claim the no-ready-repo degradation",
  );
  const noGit = tmpdir("paseo-doc-nogit-");
  const noConfig = makeRepo();
  const running = await initializedRepo();
  writeOrchestratorMarker(running, ["director"]);
  const res = await cli(
    tmpdir("paseo-doc-states-"),
    "paseo",
    "status",
    "--contract",
    "1",
    "--cwd",
    noGit,
    "--cwd",
    noConfig,
    "--cwd",
    running,
  );
  assert.equal(res.code, 0);
  const checkouts = answer(res.stdout).checkouts as Record<string, unknown>[];
  assert.deepEqual(
    checkouts.map((row) => row.state),
    ["none", "uninitialized", "running"],
    "the three fixture checkouts answer the three degraded and live states",
  );
});

test("docs-cli-paseo: the row's one-row-per-checkout-in-order claim holds across repeatable `--cwd`", async () => {
  assert.match(
    answerRow(),
    /with each repeatable `--cwd` resolved to its git toplevel, in order — one row per checkout/,
    "the row must claim one row per `--cwd`, in order",
  );
  const first = await initializedRepo();
  const second = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-doc-order-"),
    "paseo",
    "status",
    "--contract",
    "1",
    "--cwd",
    first,
    "--cwd",
    second,
  );
  assert.equal(res.code, 0);
  const checkouts = answer(res.stdout).checkouts as Record<string, unknown>[];
  assert.equal(checkouts.length, 2);
  assert.equal(fs.realpathSync(checkouts[0]!.toplevel as string), fs.realpathSync(first));
  assert.equal(fs.realpathSync(checkouts[1]!.toplevel as string), fs.realpathSync(second));
});

test("docs-cli-paseo: the row's row-shape claim: badges, spend budget, usage report and dashboard address ride every row", async () => {
  assert.match(
    answerRow(),
    /badges, spend budget, usage report and dashboard address/,
    "the row must name the row's four payload claims",
  );
  const root = await initializedRepo();
  const res = await cli(tmpdir("paseo-doc-rowshape-"), "paseo", "status", "--contract", "1", "--cwd", root);
  assert.equal(res.code, 0);
  const row = (answer(res.stdout).checkouts as Record<string, unknown>[])[0]!;
  assert.ok(Array.isArray(row.badges), "the row carries badges");
  const budget = row.budget as Record<string, unknown>;
  assert.equal(typeof budget.spentUsd, "number");
  assert.equal(typeof budget.capUsd, "number");
  assert.equal(typeof budget.resetsAt, "number");
  const usage = row.usage as Record<string, unknown>;
  assert.ok(Array.isArray(usage.windows));
  assert.ok(Array.isArray(usage.balances));
  assert.ok(Array.isArray(usage.details));
  assert.equal(row.dashboardUrl, null, "no live loopback bind, so no dashboard address");
});

test("docs-cli-paseo: the row's contract-error claim: a missing or unsupported `--contract` exits 2 with the four-field document", async () => {
  assert.match(
    answerRow(),
    /A missing or unsupported `--contract` prints a contract error \(`error`, `asked`, `supported`, `tumwaterVersion`\) and exits 2\./,
    "the row must name the contract-error document's fields and the exit code",
  );
  const missing = await cli(tmpdir("paseo-doc-ctrmiss-"), "paseo", "status");
  assert.equal(missing.code, 2);
  const missingValue = answer(missing.stdout);
  assert.deepEqual(Object.keys(missingValue), [
    "contract",
    "error",
    "asked",
    "supported",
    "tumwaterVersion",
  ]);
  assert.equal(missingValue.error, "contract");
  assert.equal(missingValue.asked, null);
  assert.deepEqual(missingValue.supported, [...SUPPORTED_PASEO_CONTRACTS]);
  assert.equal(typeof missingValue.tumwaterVersion, "string");
  const unsupported = await cli(tmpdir("paseo-doc-ctrbad-"), "paseo", "status", "--contract", "2");
  assert.equal(unsupported.code, 2);
  const unsupportedValue = answer(unsupported.stdout);
  assert.equal(unsupportedValue.error, "contract");
  assert.equal(unsupportedValue.asked, 2);
  // The emitter side: the document is contractErrorDocument's shape, spread under the contract.
  assert.deepEqual(Object.keys(contractErrorDocument(2)), ["error", "asked", "supported", "tumwaterVersion"]);
  const source = readSource(CLI_PASEO_TS);
  assert.match(source, /contractErrorDocument\(null\)/, "a missing contract asks null");
  assert.match(source, /contractErrorDocument\(asked\)/, "an unsupported contract names what was asked");
});

test("docs-cli-paseo: the row's six control actions are the parser's action list", async () => {
  assert.match(
    answerRow(),
    /--action pause\|resume\|wake\|stop\|abort\|answer \[--question <n> --decision <text> --expect-title <title>\]/,
    "the row must name the six actions and the answer flag pair plus its guard",
  );
  assert.deepEqual(PASEO_CONTROL_ACTIONS, ["pause", "resume", "wake", "stop", "abort", "answer"]);
});

test("docs-cli-paseo: the row's pause sentence is the sentence `tumwater pause` prints", async () => {
  const cliRepo = await initializedRepo();
  const ctlRepo = await initializedRepo();
  const cliRes = await cli(cliRepo, "pause");
  assert.equal(cliRes.code, 0);
  const ctlRes = await cli(
    tmpdir("paseo-doc-ctlpause-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    ctlRepo,
    "--action",
    "pause",
  );
  assert.equal(ctlRes.code, 0);
  const value = answer(ctlRes.stdout);
  assert.equal(value.contract, 1);
  assert.equal(value.ok, true);
  assert.equal(value.message, cliRes.stdout.trim(), "control answers the CLI's own pause sentence");
});

test("docs-cli-paseo: the row's resume sentence is the sentence `tumwater resume` prints", async () => {
  const cliRepo = await initializedRepo();
  const ctlRepo = await initializedRepo();
  await cli(cliRepo, "pause");
  await cli(
    tmpdir("paseo-doc-ctlpre-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    ctlRepo,
    "--action",
    "pause",
  );
  const cliRes = await cli(cliRepo, "resume");
  assert.equal(cliRes.code, 0);
  const ctlRes = await cli(
    tmpdir("paseo-doc-ctlresume-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    ctlRepo,
    "--action",
    "resume",
  );
  assert.equal(ctlRes.code, 0);
  const value = answer(ctlRes.stdout);
  assert.equal(value.ok, true);
  assert.equal(value.message, cliRes.stdout.trim(), "control answers the CLI's own resume sentence");
});

test("docs-cli-paseo: the row's wake sentence is the sentence `tumwater wake` prints", async () => {
  const cliRepo = await initializedRepo();
  const ctlRepo = await initializedRepo();
  const cliRes = await cli(cliRepo, "wake");
  assert.equal(cliRes.code, 0);
  const ctlRes = await cli(
    tmpdir("paseo-doc-ctlwake-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    ctlRepo,
    "--action",
    "wake",
  );
  assert.equal(ctlRes.code, 0);
  const value = answer(ctlRes.stdout);
  assert.equal(value.ok, true);
  assert.equal(value.message, cliRes.stdout.trim(), "control answers the CLI's own wake sentence");
});

test("docs-cli-paseo: the row's stop refusal is the CLI's own not-running sentence at `ok: false`", async () => {
  assert.match(
    answerRow(),
    /an action the checkout refuses — stop with no team running, answer on a missing question — answers `ok: false` with its sentence\./,
    "the row must name the two refusals and their answer shape",
  );
  const root = await initializedRepo();
  const cliRes = await cli(root, "stop");
  assert.equal(cliRes.code, 1);
  assert.match(cliRes.stderr, new RegExp(`tumwater: ${NO_HARNESS_ERROR.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  const ctlRes = await cli(
    tmpdir("paseo-doc-ctlstop-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "stop",
  );
  assert.equal(ctlRes.code, 0);
  const value = answer(ctlRes.stdout);
  assert.equal(value.ok, false);
  assert.equal(value.message, NO_HARNESS_ERROR, "the refusal is the CLI's sentence as data");
});

test("docs-cli-paseo: the row's answer refusal is the CLI's own missing-question sentence at `ok: false`", async () => {
  const root = await initializedRepo();
  const cliRes = await cli(root, "questions", "answer", "1", "Ship it");
  assert.equal(cliRes.code, 1);
  const sentence = "no question at position 1 (0 open)";
  assert.match(cliRes.stderr, new RegExp(`tumwater: ${sentence.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  const ctlRes = await cli(
    tmpdir("paseo-doc-ctlansno-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "answer",
    "--question",
    "1",
    "--decision",
    "Ship it",
  );
  assert.equal(ctlRes.code, 0);
  const value = answer(ctlRes.stdout);
  assert.equal(value.ok, false);
  assert.equal(value.message, sentence, "the refusal is the shared answer-refusal sentence");
});

test("docs-cli-paseo: the row's --expect-title claim: a moved position answers ok: false with the shared moved sentence, a match answers", async () => {
  assert.match(
    answerRow(),
    /`--expect-title <title>` is the answer action's seen-title guard, answering only while position `<n>` still holds that title, a moved list answering `ok: false` with the shared moved sentence and writing nothing/,
    "the row must claim the answer action's seen-title guard",
  );
  const question = (root: string): void => {
    writeBacklogFile(root, "QUESTIONS.md", [
      { heading: "## Open", body: "### Ship X? (asked by plan 2026-12-13)\n\nPick one.\n\n### Ship Y? (asked by plan 2026-12-14)\n\nPick two." },
      { heading: "## Answered" },
    ]);
  };
  const root = await initializedRepo();
  question(root);
  const before = fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8");
  const mismatch = await cli(
    tmpdir("paseo-doc-ctlantitle-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "answer",
    "--question",
    "1",
    "--decision",
    "Ship it",
    "--expect-title",
    "Ship Y? (asked by plan 2026-12-14)",
  );
  assert.equal(mismatch.code, 0);
  const bad = answer(mismatch.stdout);
  assert.equal(bad.ok, false);
  assert.equal(
    bad.message,
    'question 1 is now "Ship X? (asked by plan 2026-12-13)" — the list changed while you edited; nothing changed',
    "the refusal is the shared moved sentence",
  );
  assert.equal(fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8"), before, "QUESTIONS.md untouched");
  const match = await cli(
    tmpdir("paseo-doc-ctlantitle2-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "answer",
    "--question",
    "1",
    "--decision",
    "Ship it",
    "--expect-title",
    "Ship X? (asked by plan 2026-12-13)",
  );
  assert.equal(match.code, 0);
  const good = answer(match.stdout);
  assert.equal(good.ok, true);
  assert.ok((good.message as string).startsWith("answered question 1: Ship X? (asked by plan 2026-12-13)"));
});

test("docs-cli-paseo: the row's answer claim: control answers the CLI's sentences joined, commits QUESTIONS.md and wakes the asker", async () => {
  assert.match(
    answerRow(),
    /answering the nth open question \(which commits QUESTIONS\.md and wakes the asker\) — over the checkout at `--cwd`, answering one `\{ contract, ok, message \}` JSON value with the sentence each CLI command prints/,
    "the row must claim the answer action's writes and its sentence shape",
  );
  const question = (root: string): void => {
    writeBacklogFile(root, "QUESTIONS.md", [
      { heading: "## Open", body: "### Ship X? (asked by plan 2026-12-13)\n\nPick one." },
      { heading: "## Answered" },
    ]);
  };
  const cliRepo = await initializedRepo();
  const ctlRepo = await initializedRepo();
  question(cliRepo);
  question(ctlRepo);
  const cliRes = await cli(cliRepo, "questions", "answer", "1", "Ship it");
  assert.equal(cliRes.code, 0);
  const cliLines = cliRes.stdout.split("\n").filter((l) => l.trim() !== "");
  assert.ok(cliLines.length >= 1, "the CLI answers the question");
  const ctlRes = await cli(
    tmpdir("paseo-doc-ctlang-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    ctlRepo,
    "--action",
    "answer",
    "--question",
    "1",
    "--decision",
    "Ship it",
  );
  assert.equal(ctlRes.code, 0);
  const value = answer(ctlRes.stdout);
  assert.equal(value.ok, true);
  assert.equal(
    value.message,
    cliLines.join(" — "),
    "the control message is the CLI's answered sentence plus its wake sentence, joined",
  );
  const md = fs.readFileSync(path.join(ctlRepo, "QUESTIONS.md"), "utf8");
  const answered = md.split("## Answered")[1] ?? "";
  assert.match(answered, /Ship X\?/, "the question moved to ## Answered");
  const log = execFileSync("git", ["log", "--format=%s", "-1"], { cwd: ctlRepo, encoding: "utf8" });
  assert.match(log, /Answer question: Ship X\?/, "QUESTIONS.md is committed the way the CLI commits it");
});

test("docs-cli-paseo: the row's control error claim: usage and contract problems exit 2 with the error document", async () => {
  assert.match(
    answerRow(),
    /A contract or flag problem \(a missing or unknown `--action`, `answer` without its `--question`\/`--decision` pair\) prints the usage\/contract error document and exits 2/,
    "the row must name the control error cases and the exit code",
  );
  const root = await initializedRepo();
  const missingAction = await cli(
    tmpdir("paseo-doc-ctlnoact-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
  );
  assert.equal(missingAction.code, 2);
  assert.equal(answer(missingAction.stdout).error, "usage");
  const unknownAction = await cli(
    tmpdir("paseo-doc-ctlbadact-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "destroy",
  );
  assert.equal(unknownAction.code, 2);
  const unknownValue = answer(unknownAction.stdout);
  assert.equal(unknownValue.error, "usage");
  assert.match(unknownValue.message as string, /unknown --action: destroy/);
  const unpaired = await cli(
    tmpdir("paseo-doc-ctlunpair-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "answer",
    "--question",
    "1",
  );
  assert.equal(unpaired.code, 2);
  assert.match(answer(unpaired.stdout).message as string, /answer needs --decision <text>/);
  const noContract = await cli(tmpdir("paseo-doc-ctlnoct-"), "paseo", "control", "--cwd", root, "--action", "pause");
  assert.equal(noContract.code, 2);
  assert.equal(answer(noContract.stdout).error, "contract");
  // The usage document's shape is the emitter's: contract plus the `usage` error shape.
  assert.match(readSource(CLI_PASEO_TS), /error: "usage", message/);
});

test("docs-cli-paseo: the row's worktree-created claim: the plugin's `worktree.create.after` hook runs the copy command", () => {
  assert.match(
    answerRow(),
    /is the plugin's `worktree\.create\.after` hook/,
    "the row must name the hook it serves",
  );
  const plugin = readSource(PLUGIN_WORKTREE_TS);
  assert.match(plugin, /addHook\("worktree\.create\.after"/, "the plugin registers the hook");
  assert.match(
    plugin,
    /tumwater paseo worktree-created/,
    "the hook runs the command the row documents",
  );
});

test("docs-cli-paseo: the row's copy claim: a gitignored worktree config gets the source's copy, byte-identical", async () => {
  assert.match(
    answerRow(),
    /it copies `tumwater\.json` from the source checkout into the new worktree when the source has one, the worktree none, and git ignores it there — `\{ contract, copied: \["tumwater\.json"\] \}`/,
    "the row must claim the copy condition and its answer",
  );
  const base = tmpdir("paseo-doc-wt-copy-");
  git(base, "init", "-b", "main");
  fs.writeFileSync(path.join(base, ".gitignore"), "tumwater.json\n");
  fs.writeFileSync(path.join(base, "seed.txt"), "seed\n");
  git(base, "add", ".");
  git(base, "commit", "-m", "seed");
  const config = '{"team": {"name": "copied"}}\n';
  fs.writeFileSync(path.join(base, "tumwater.json"), config);
  const wt = path.join(tmpdir("paseo-doc-wt-copy-wt-"), "wt");
  git(base, "worktree", "add", wt, "-b", "copy-test");
  const res = await cli(
    tmpdir("paseo-doc-wt-run-"),
    "paseo",
    "worktree-created",
    "--contract",
    "1",
    "--source",
    base,
    "--worktree",
    wt,
  );
  assert.equal(res.code, 0);
  const value = answer(res.stdout);
  assert.equal(value.contract, 1);
  assert.deepEqual(value.copied, ["tumwater.json"]);
  assert.equal(
    fs.readFileSync(path.join(wt, "tumwater.json"), "utf8"),
    config,
    "the copy is byte-identical to the source config",
  );
});

test("docs-cli-paseo: the row's three reasons: `no-config`, `exists` and `tracked`, and an existing worktree config is never overwritten", async () => {
  assert.match(
    answerRow(),
    /or `\{ contract, copied: \[\], reason \}` with `no-config`, `exists` or `tracked` when it leaves the worktree alone; it never overwrites\./,
    "the row must name the three reasons and the never-overwrite rule",
  );
  // no-config: the source checkout has no tumwater.json.
  const bare = makeRepo();
  const bareWt = path.join(tmpdir("paseo-doc-wt-nc-wt-"), "wt");
  git(bare, "worktree", "add", bareWt, "-b", "nc-test");
  const noConfig = await cli(
    tmpdir("paseo-doc-wt-nc-"),
    "paseo",
    "worktree-created",
    "--contract",
    "1",
    "--source",
    bare,
    "--worktree",
    bareWt,
  );
  assert.equal(noConfig.code, 0);
  assert.deepEqual(answer(noConfig.stdout), { contract: 1, copied: [], reason: "no-config" });
  // exists: the worktree already holds a config — left byte-identical.
  const base = tmpdir("paseo-doc-wt-ex-");
  git(base, "init", "-b", "main");
  fs.writeFileSync(path.join(base, ".gitignore"), "tumwater.json\n");
  fs.writeFileSync(path.join(base, "seed.txt"), "seed\n");
  git(base, "add", ".");
  git(base, "commit", "-m", "seed");
  fs.writeFileSync(path.join(base, "tumwater.json"), '{"team": {"name": "source"}}\n');
  const wt = path.join(tmpdir("paseo-doc-wt-ex-wt-"), "wt");
  git(base, "worktree", "add", wt, "-b", "exists-test");
  const standing = '{"team": {"name": "standing"}}\n';
  fs.writeFileSync(path.join(wt, "tumwater.json"), standing);
  const exists = await cli(
    tmpdir("paseo-doc-wt-ex-run-"),
    "paseo",
    "worktree-created",
    "--contract",
    "1",
    "--source",
    base,
    "--worktree",
    wt,
  );
  assert.equal(exists.code, 0);
  assert.deepEqual(answer(exists.stdout), { contract: 1, copied: [], reason: "exists" });
  assert.equal(
    fs.readFileSync(path.join(wt, "tumwater.json"), "utf8"),
    standing,
    "the existing worktree config is never overwritten",
  );
  // tracked: git does not ignore the path in the worktree.
  const tracked = makeRepo();
  const trackedWt = path.join(tmpdir("paseo-doc-wt-tr-wt-"), "wt");
  git(tracked, "worktree", "add", trackedWt, "-b", "tracked-test");
  fs.writeFileSync(path.join(tracked, "tumwater.json"), "{}\n");
  const trackedRes = await cli(
    tmpdir("paseo-doc-wt-tr-"),
    "paseo",
    "worktree-created",
    "--contract",
    "1",
    "--source",
    tracked,
    "--worktree",
    trackedWt,
  );
  assert.equal(trackedRes.code, 0);
  assert.deepEqual(answer(trackedRes.stdout), { contract: 1, copied: [], reason: "tracked" });
});

test("docs-cli-paseo: the row's search shape claim: at most 10 hits across the checkouts, each item's seven fields", async () => {
  assert.match(
    answerRow(),
    /answers the plugin's search question as one JSON value — `\{ contract, items \}`, at most 10 hits across the given checkouts, each `\{ id, identifier, title, subtitle, url, text, resourceType \}`/,
    "the row must claim the answer shape, the cap and the item fields",
  );
  assert.equal(PASEO_SEARCH_MAX_ITEMS, 10, "the row's 10-hit cap is the emitter's constant");
  const first = capCheckout("zquery", 6);
  const second = capCheckout("zquery", 6);
  const res = await cli(
    tmpdir("paseo-doc-search-cap-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "zquery",
    "--cwd",
    first,
    "--cwd",
    second,
  );
  assert.equal(res.code, 0);
  const value = answer(res.stdout);
  assert.equal(value.contract, 1);
  const items = value.items as Record<string, unknown>[];
  assert.equal(items.length, PASEO_SEARCH_MAX_ITEMS, "12 matches answer the 10-item cap");
  assert.deepEqual(Object.keys(items[0]!), [
    "id",
    "identifier",
    "title",
    "subtitle",
    "url",
    "text",
    "resourceType",
  ]);
});

test("docs-cli-paseo: the row's run-match claim: a run matches by `<role> <run>` or by words in its summary", async () => {
  assert.match(
    answerRow(),
    /runs match by `<role> <run>` or words in their summary/,
    "the row must claim the run's two match routes",
  );
  const root = matchCheckout();
  const byRef = await cli(
    tmpdir("paseo-doc-search-ref-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "bugfix 812",
    "--cwd",
    root,
  );
  assert.equal(byRef.code, 0);
  const byRefItems = answer(byRef.stdout).items as Record<string, unknown>[];
  assert.equal(byRefItems.length, 1);
  assert.equal(byRefItems[0]!.identifier, "bugfix 812");
  assert.equal(byRefItems[0]!.resourceType, "run");
  // The summary word: the run's model cell names the model, a word the identifier never holds.
  const bySummary = await cli(
    tmpdir("paseo-doc-search-sum-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "sonnet",
    "--cwd",
    root,
  );
  assert.equal(bySummary.code, 0);
  const bySummaryItems = answer(bySummary.stdout).items as Record<string, unknown>[];
  const runs = bySummaryItems.filter((item) => item.resourceType === "run");
  assert.equal(runs.length, 1);
  assert.equal(runs[0]!.identifier, "bugfix 812");
});

test("docs-cli-paseo: the row's entry-match claim: Planned, Open and Open match by entry number or heading and body words", async () => {
  assert.match(
    answerRow(),
    /PLANS\.md's `## Planned`, BUGS\.md's `## Open` and QUESTIONS\.md's `## Open` by entry number or words in heading or body/,
    "the row must name the three searched sections and the two match routes",
  );
  // By number: the token names a position no heading or body word carries.
  const numbered = numberCheckout();
  const byNumber = await cli(
    tmpdir("paseo-doc-search-num-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "2",
    "--cwd",
    numbered,
  );
  assert.equal(byNumber.code, 0);
  const numberedItems = answer(byNumber.stdout).items as Record<string, unknown>[];
  assert.equal(numberedItems.length, 1, "only the entry at position 2 matches the bare number");
  assert.equal(numberedItems[0]!.identifier, "plan 2");
  // By heading and body words, across the three sections.
  const root = matchCheckout();
  const byWord = await cli(
    tmpdir("paseo-doc-search-word-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "widget",
    "--cwd",
    root,
  );
  assert.equal(byWord.code, 0);
  const wordItems = answer(byWord.stdout).items as Record<string, unknown>[];
  assert.deepEqual(
    wordItems.map((item) => item.resourceType).sort(),
    ["bug", "plan"],
    "the heading word finds the planned entry and the open bug",
  );
  const byBody = await cli(
    tmpdir("paseo-doc-search-body-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "deterministic",
    "--cwd",
    root,
  );
  assert.equal(byBody.code, 0);
  const bodyItems = answer(byBody.stdout).items as Record<string, unknown>[];
  assert.equal(bodyItems.length, 1);
  assert.equal(bodyItems[0]!.resourceType, "plan");
  assert.equal(bodyItems[0]!.identifier, "plan 1");
  // A question matches by a body word too.
  const byQuestion = await cli(
    tmpdir("paseo-doc-search-quest-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "theme",
    "--cwd",
    root,
  );
  assert.equal(byQuestion.code, 0);
  const questionItems = (answer(byQuestion.stdout).items as Record<string, unknown>[]).filter(
    (item) => item.resourceType === "question",
  );
  assert.equal(questionItems.length, 1);
  assert.equal(questionItems[0]!.identifier, "question 1");
});

test("docs-cli-paseo: the row's cut claim: `text` is cut at 64 KiB with the truncation note", async () => {
  assert.match(
    answerRow(),
    /with `text` cut at 64 KiB and a truncation note/,
    "the row must claim the byte cap and the note",
  );
  assert.equal(PASEO_SEARCH_MAX_TEXT_BYTES, 64 * 1024, "the row's 64 KiB is the emitter's constant");
  assert.equal(PASEO_SEARCH_TRUNCATION_NOTE, "\n\n[truncated at 64 KiB]");
  // The cut rule itself: over the cap, cut at a character boundary with the note inside it.
  const cut = clampText("x".repeat(PASEO_SEARCH_MAX_TEXT_BYTES + 5_000));
  assert.equal(Buffer.byteLength(cut, "utf8"), PASEO_SEARCH_MAX_TEXT_BYTES);
  assert.ok(cut.endsWith(PASEO_SEARCH_TRUNCATION_NOTE));
  // End to end: a transcript past the cap comes back cut, through the CLI's own search.
  const root = tmpdir("paseo-doc-search-cut-");
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.writeFileSync(path.join(root, "tumwater.json"), "{}\n");
  writeEvents(root, [{ ts: 1000, source: "perf", type: "run_start", run: 7 }]);
  writeLogLines(piLogPath(root, "perf"), [
    kindMarker("author"),
    userLine("Make it fast.", 1500),
    ...Array.from({ length: 200 }, (_, n) =>
      assistantBlocks([
        { type: "text", text: Array.from({ length: 6 }, (_, k) => `${"measured win ".repeat(20)} ${n}-${k}`).join("\n") },
      ]),
    ),
  ]);
  const res = await cli(
    tmpdir("paseo-doc-search-cut-run-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "perf 7",
    "--cwd",
    root,
  );
  assert.equal(res.code, 0);
  const items = answer(res.stdout).items as Record<string, unknown>[];
  assert.equal(items.length, 1);
  const text = items[0]!.text as string;
  assert.ok(Buffer.byteLength(text, "utf8") <= PASEO_SEARCH_MAX_TEXT_BYTES);
  assert.ok(text.endsWith(PASEO_SEARCH_TRUNCATION_NOTE));
});

test("docs-cli-paseo: the row's no-config `--cwd` claim: it contributes no items and is not an error", async () => {
  assert.match(
    answerRow(),
    /and a `--cwd` with no `tumwater\.json` contributes no items and is not an error/,
    "the row must claim the config-less checkout's silence",
  );
  const configured = matchCheckout();
  const bare = makeRepo();
  const res = await cli(
    tmpdir("paseo-doc-search-bare-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "widget",
    "--cwd",
    configured,
    "--cwd",
    bare,
  );
  assert.equal(res.code, 0, "a config-less checkout is not an error");
  const items = answer(res.stdout).items as Record<string, unknown>[];
  assert.ok(items.length >= 1, "the configured checkout still answers its match");
  const toplevels = new Set(
    items.map((item) => (item.id as string).split("#")[0]),
  );
  assert.equal(toplevels.size, 1, "every item comes from the configured checkout");
  assert.ok(![...toplevels][0]?.includes(bare), "the config-less checkout contributes nothing");
});

// ---------------------------------------------------------------------------
// "Watch a checkout for Paseo" — watch, test-notify.
// ---------------------------------------------------------------------------

test("docs-cli-paseo: the row's notify-line claim: one JSON line per notify-worthy event with five fields", async () => {
  assert.match(
    watchRow(),
    /follows the checkout's events log and prints one JSON line per line: `\{ kind: "notify", type, title, body, key \}` for each notify-worthy event/,
    "the row must claim the watch's line shape",
  );
  const root = await initializedRepo();
  const watch = startWatch(root);
  try {
    appendRawEvent(root, 1_700_000_000_000, "merge_failed");
    await waitFor(() => watch.notifyLines().length === 1, "the notify line");
    const line = watch.notifyLines()[0]!;
    assert.deepEqual(Object.keys(line), ["kind", "type", "title", "body", "key"]);
    assert.equal(line.kind, "notify");
    assert.equal(line.type, "merge_failed");
    assert.equal(typeof line.title, "string");
    assert.equal(typeof line.body, "string");
    assert.equal(typeof line.key, "string");
  } finally {
    assert.equal(await watch.end(), 0);
  }
});

test("docs-cli-paseo: the row's allowlist claim: the notify hook's allowlist plus `paseo_notify_test`", async () => {
  assert.match(
    watchRow(),
    /\(the notify hook's allowlist plus `paseo_notify_test`\)/,
    "the row must name the watcher's allowlist",
  );
  for (const type of NOTIFY_EVENT_TYPES) {
    assert.equal(isPaseoNotifyWorthy(type), true, `${type} is on the hook's allowlist`);
  }
  assert.equal(isPaseoNotifyWorthy(PASEO_NOTIFY_TEST_EVENT_TYPE), true, "the test event joins the watcher's list");
  assert.equal(PASEO_NOTIFY_TEST_EVENT_TYPE, "paseo_notify_test");
  assert.equal(isPaseoNotifyWorthy("warning"), false, "an unlisted event is not notify-worthy");
});

test("docs-cli-paseo: the row's gap claim: a burst prints one line now and one held line at gap end carrying the newest event and the count", async () => {
  assert.match(
    watchRow(),
    /paged through the hook's own per-type gap — a burst prints one line now and one held line at gap end carrying the newest event and the count/,
    "the row must claim the burst paging",
  );
  const root = await initializedRepo();
  let clock = 1_000_000;
  const { schedule, scheduled } = capturingSchedule();
  const watch = startWatch(root, undefined, { minGapMs: NOTIFY_MIN_GAP_MS, now: () => clock, schedule });
  try {
    const first = clock;
    appendRawEvent(root, clock, "merge_failed");
    await waitFor(() => watch.notifyLines().length === 1, "the page now");
    assert.equal(scheduled.length, 0, "the first event of a gap pages without a held flush");
    clock += 1;
    appendRawEvent(root, clock, "merge_failed");
    await waitFor(() => scheduled.length === 1, "the held flush registration");
    const newest = clock;
    clock += 1;
    appendRawEvent(root, clock, "merge_failed");
    await sleep(50); // the follow reads the third event before the gap ends
    clock += NOTIFY_MIN_GAP_MS;
    scheduled[0]?.fn();
    await waitFor(() => watch.notifyLines().length === 2, "the held page");
    const [now, held] = watch.notifyLines() as [Record<string, unknown>, Record<string, unknown>];
    assert.ok((now!.key as string).endsWith(`:${first}`), "the first page carries the first event");
    assert.ok(
      (held!.key as string).endsWith(`:${newest + 1}`),
      "the held page carries the newest event's stamp in its key",
    );
    assert.ok(
      (held!.body as string).endsWith(
        "(and 1 more merge_failed event(s) in the same minute; `tumwater logs` lists them)",
      ),
      "the held page carries the count of the events held with it",
    );
  } finally {
    assert.equal(await watch.end(), 0);
  }
});

test("docs-cli-paseo: the row's 'exactly as the notify hook pages it' claim: both routes share the gap gate and gap", () => {
  const watchSource = readSource(PASEO_WATCH_TS);
  assert.match(
    watchSource,
    /createNotifyGapGate\(\{[\s\S]*?minGapMs: options\.minGapMs \?\? NOTIFY_MIN_GAP_MS/,
    "the watch pages through the notifier's own gate at the notifier's own gap",
  );
  const notifySource = readSource(EVENT_NOTIFY_TS);
  assert.match(notifySource, /minGapMs: number = NOTIFY_MIN_GAP_MS/, "the hook's notifier defaults to the same gap");
  assert.match(
    notifySource,
    /const gate = createNotifyGapGate\(/,
    "the hook's notifier pages through the same gate",
  );
  assert.match(
    notifySource,
    /NOTIFY_EVENT_TYPES\.includes\(event\.type/,
    "the hook's allowlist is the watcher's allowlist",
  );
});

test("docs-cli-paseo: the row's cursor claim: `{ kind: \"cursor\", ts }` at most once a minute, naming the newest event's stamp", async () => {
  assert.match(
    watchRow(),
    /plus `\{ kind: "cursor", ts \}` at most once a minute naming the newest event's stamp/,
    "the row must claim the cursor line's cadence and stamp",
  );
  assert.equal(PASEO_WATCH_CURSOR_GAP_MS, 60_000, "once a minute is the emitter's constant");
  const root = await initializedRepo();
  let clock = 1_000_000;
  const watch = startWatch(root, undefined, { now: () => clock });
  try {
    appendRawEvent(root, clock, "merge_failed");
    await waitFor(() => watch.lines.some((l) => l.kind === "cursor"), "the first cursor");
    const cursors = () => watch.lines.filter((l) => l.kind === "cursor");
    assert.equal(cursors()[0]!.ts, clock, "the cursor names the newest event's stamp");
    clock += PASEO_WATCH_CURSOR_GAP_MS - 1;
    appendRawEvent(root, clock, "budget_paused");
    await waitFor(() => watch.notifyLines().length === 2, "the second page");
    assert.equal(cursors().length, 1, "inside the cursor gap no second cursor prints");
    clock += 1;
    appendRawEvent(root, clock, "merge_failed");
    await waitFor(() => cursors().length === 2, "the next cursor");
    assert.equal(cursors()[1]!.ts, clock, "the second cursor names the new newest stamp");
  } finally {
    assert.equal(await watch.end(), 0);
  }
});

test("docs-cli-paseo: the row's `--since` claim: replay of newer events, 20 notify lines at most, then `{ kind: \"summary\", held }`", async () => {
  assert.match(
    watchRow(),
    /`--since <iso>` replays first the events newer than the stamp \(at most 24 h back\), 20 notify lines at most, then `\{ kind: "summary", held \}` naming the matches the cap left\./,
    "the row must claim the replay window, the cap and the summary",
  );
  assert.equal(PASEO_WATCH_REPLAY_MAX_LINES, 20, "the row's 20-line cap is the emitter's constant");
  const root = await initializedRepo();
  const stamp = 1_700_000_000_000;
  const sinceMs = stamp - 3_600_000;
  for (let n = 0; n < 25; n++) appendRawEvent(root, stamp - 3_000 - n, "merge_failed");
  appendRawEvent(root, sinceMs - 1_000, "merge_failed"); // older than the stamp: never replayed
  const watch = startWatch(root, sinceMs, { now: () => stamp });
  try {
    assert.equal(await watch.end(), 0);
    const notify = watch.notifyLines();
    assert.equal(notify.length, PASEO_WATCH_REPLAY_MAX_LINES, "the replay prints 20 notify lines");
    const last = watch.lines[watch.lines.length - 1] as Record<string, unknown>;
    assert.deepEqual(last, { kind: "summary", held: 5 }, "25 matches: 20 printed, 5 held");
    const keys = notify.map((l) => l.key as string);
    assert.ok(
      !keys.some((k) => k.endsWith(`:${sinceMs - 1_000}`)),
      "an event older than the stamp is not replayed",
    );
  } finally {
    await watch.done;
  }
});

test("docs-cli-paseo: the row's 24-hour window claim: a replay reaches back at most 24 h", async () => {
  assert.match(
    watchRow(),
    /at most 24 h back/,
    "the row must claim the replay window",
  );
  assert.equal(PASEO_WATCH_REPLAY_MAX_MS, 24 * 60 * 60 * 1000, "the row's 24 h is the emitter's constant");
  const root = await initializedRepo();
  const stamp = 1_700_000_000_000;
  const sinceMs = stamp - 30 * 60 * 60 * 1000; // a cursor 30 h back
  appendRawEvent(root, stamp - 25 * 60 * 60 * 1000, "merge_failed"); // newer than the stamp, older than the window
  const watch = startWatch(root, sinceMs, { now: () => stamp });
  try {
    assert.equal(await watch.end(), 0);
    assert.equal(watch.notifyLines().length, 0, "the 25-hour-old event sits outside the 24-hour window");
    assert.equal(watch.lines.some((l) => l.kind === "summary"), false, "nothing held, so no summary");
  } finally {
    await watch.done;
  }
});

test("docs-cli-paseo: the row's endings claim: exit 0 when stdin closes, and a SIGTERM'd watch exits 0", async () => {
  assert.match(
    watchRow(),
    /It ends with exit 0 when stdin closes, on SIGTERM, or when the checkout's `tumwater\.json` goes away/,
    "the row must name the three endings",
  );
  const closedRoot = await initializedRepo();
  const closed = await spawnWatch(closedRoot);
  try {
    closed.child.stdin?.end();
    assert.equal(await exitCode(closed.child), 0, "closing stdin ends the watch with exit 0");
  } finally {
    closed.kill();
  }
  // The SIGTERM ending: the ending releases stdin's handle (the BUGS.md 2026-12-13 fix), so
  // the process exits 0 at once — the exit precedes any stdin close and any later append,
  // which is why this case waits on the exit itself, not the old close-stdin-then-exit shape.
  // The 2026-12-16 recurrence's retry lives in sigtermEnding: a stray signal death re-rolls
  // once instead of failing the endings claim on a child the product never saw signal.
  const signaledRoot = await initializedRepo();
  assert.equal(await sigtermEnding(signaledRoot), 0, "the SIGTERM'd watch exits 0");
});

test("docs-cli-paseo: the SIGTERM ending retries a stray signal death once (the 2026-12-16 recurrence)", async () => {
  // The recurrence: one full-suite run's SIGTERM arm resolved null via the close path — the
  // watch child died by a signal before the test's own SIGTERM could land (a pattern killer
  // elsewhere on the shared host is the known cause; an external SIGTERM would still exit 0
  // through the armed handler). This test injects the stray kill deterministically — SIGKILL
  // the first child and await its close, so the arm's own SIGTERM is a no-op on the dead
  // child — and pins that the retry still verifies the ending. Without the retry the injected
  // kill fails the arm; with it the second watch exits 0.
  const root = await initializedRepo();
  let strayed = false;
  const code = await sigtermEnding(root, async (child) => {
    if (strayed) return;
    strayed = true;
    child.kill("SIGKILL");
    await exitOutcome(child, 10_000); // the stray kill lands before the arm's own signal
  });
  assert.equal(code, 0, "the retried SIGTERM'd watch exits 0");
});

test("docs-cli-paseo: the row's removal ending: the checkout's `tumwater.json` going away ends the watch with exit 0", async () => {
  const root = await initializedRepo();
  const watch = startWatch(root);
  try {
    fs.rmSync(path.join(root, "tumwater.json"));
    assert.equal(await watch.done, 0, "the removal ends the watch with exit 0");
  } finally {
    watch.stdin.end();
    await watch.done;
  }
});

test("docs-cli-paseo: the row's no-git ending: a directory with no git answers `ok: false` and exits 0", async () => {
  assert.match(
    watchRow(),
    /a directory with no git answers `ok: false` and exits 0/,
    "the row must claim the no-git answer",
  );
  const plain = tmpdir("paseo-doc-watch-nogit-");
  const res = await cli(plain, "paseo", "watch", "--contract", "1", "--cwd", plain);
  assert.equal(res.code, 0);
  const value = answer(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(value.ok, false);
  assert.equal(value.message, `${plain} is not a git checkout`);
});

test("docs-cli-paseo: the row's watch error claim: a contract or flag problem prints the error document and exits 2", async () => {
  assert.match(
    watchRow(),
    /a contract or flag problem the usage\/contract error document and exit 2/,
    "the row must claim the watch's error arm",
  );
  const root = await initializedRepo();
  const noContract = await cli(tmpdir("paseo-doc-watch-nc-"), "paseo", "watch", "--cwd", root);
  assert.equal(noContract.code, 2);
  assert.equal(answer(noContract.stdout).error, "contract");
  const badSince = await cli(
    tmpdir("paseo-doc-watch-bs-"),
    "paseo",
    "watch",
    "--contract",
    "1",
    "--cwd",
    root,
    "--since",
    "not-an-iso",
  );
  assert.equal(badSince.code, 2);
  const usage = answer(badSince.stdout);
  assert.equal(usage.error, "usage");
  assert.match(usage.message as string, /--since needs an ISO timestamp/);
});

test("docs-cli-paseo: the row's test-notify claim: the event lands in the log, a running watch prints it, and the answer is `{ contract, ok: true, ts }`", async () => {
  assert.match(
    watchRow(),
    /appends one `paseo_notify_test` event to the log — a running watch on that checkout must print a notify line for it — and answers `\{ contract, ok: true, ts \}`/,
    "the row must claim the append, the running watch's line and the answer shape",
  );
  const root = await initializedRepo();
  const spawned = await spawnWatch(root);
  try {
    const res = await cli(tmpdir("paseo-doc-tn-"), "paseo", "test-notify", "--contract", "1", "--cwd", root);
    assert.equal(res.code, 0);
    const value = answer(res.stdout);
    assert.deepEqual(Object.keys(value), ["contract", "ok", "ts"]);
    assert.equal(value.contract, 1);
    assert.equal(value.ok, true);
    assert.equal(typeof value.ts, "number");
    // The event is in the log, stamped by the command's own answer.
    const logged = fs
      .readFileSync(eventsLogPath(root), "utf8")
      .split("\n")
      .filter((l) => l.trim() !== "")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    const testEvents = logged.filter((e) => e.type === PASEO_NOTIFY_TEST_EVENT_TYPE);
    assert.equal(testEvents.length, 1, "exactly one test event was appended");
    assert.equal(testEvents[0]!.ts, value.ts);
    assert.equal(testEvents[0]!.source, TUMWATER_SOURCE);
    // The running watch prints a notify line for it.
    await waitFor(
      () => spawned.out().includes(`"type":"${PASEO_NOTIFY_TEST_EVENT_TYPE}"`),
      "the watch's notify line",
    );
    const raw = spawned.out().split("\n").find((l) => l.includes(PASEO_NOTIFY_TEST_EVENT_TYPE));
    const line = JSON.parse(raw ?? "") as Record<string, unknown>;
    assert.deepEqual(Object.keys(line), ["kind", "type", "title", "body", "key"]);
    assert.equal(line.kind, "notify");
    assert.match(line.title as string, /notify test/);
  } finally {
    spawned.child.stdin?.end();
    spawned.kill();
  }
});

// ---------------------------------------------------------------------------
// "Point other agents at the team" — context, tool.
// ---------------------------------------------------------------------------

test("docs-cli-paseo: the row's context claim: the system prompt names the merge branch, the team's branches and state directory, `tumwater land` and the tools", async () => {
  assert.match(
    pointRow(),
    /is the Paseo plugin's system-prompt answer: `\{ contract, systemPrompt \}` — the few sentences naming the team's merge branch, the team's own branches \(`tumwater\/\*`\) and state directory \(`\.tumwater\/`\), `tumwater land`, and the plugin's tools/,
    "the row must claim the context text's named subjects",
  );
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-doc-context-"),
    "paseo",
    "context",
    "--contract",
    "1",
    "--cwd",
    root,
    "--provider",
    "claude",
  );
  assert.equal(res.code, 0);
  const value = answer(res.stdout);
  assert.equal(value.contract, 1);
  const prompt = value.systemPrompt as string;
  assert.equal(typeof prompt, "string");
  assert.match(prompt, /merges its work into main\./, "the merge branch is named");
  assert.match(prompt, /tumwater\/\*/, "the team's own branches are named");
  assert.match(prompt, /\.tumwater\//, "the state directory is named");
  assert.match(prompt, /tumwater land/, "the landing command is named");
  for (const tool of PASEO_AGENT_TOOLS) {
    assert.ok(prompt.includes(tool), `the prompt names the ${tool} tool`);
  }
  // The pure builder answers the same sentences for the fixture's branch.
  assert.equal(buildContextText("main"), prompt);
});

test("docs-cli-paseo: the row's context null claim: provider `tumwater`, a no-git directory and a config-less checkout each answer `systemPrompt: null`", async () => {
  assert.match(
    pointRow(),
    /or `systemPrompt: null` for provider `tumwater`, a directory with no git, or a checkout with no `tumwater\.json`\./,
    "the row must claim the three null answers",
  );
  const root = await initializedRepo();
  const ownProvider = await cli(
    tmpdir("paseo-doc-ctx-own-"),
    "paseo",
    "context",
    "--contract",
    "1",
    "--cwd",
    root,
    "--provider",
    "tumwater",
  );
  assert.equal(ownProvider.code, 0);
  assert.equal(answer(ownProvider.stdout).systemPrompt, null);
  const plain = tmpdir("paseo-doc-ctx-nogit-");
  const noGit = await cli(
    plain,
    "paseo",
    "context",
    "--contract",
    "1",
    "--cwd",
    plain,
    "--provider",
    "claude",
  );
  assert.equal(noGit.code, 0);
  assert.equal(answer(noGit.stdout).systemPrompt, null);
  const bare = makeRepo();
  const noConfig = await cli(
    tmpdir("paseo-doc-ctx-bare-"),
    "paseo",
    "context",
    "--contract",
    "1",
    "--cwd",
    bare,
    "--provider",
    "claude",
  );
  assert.equal(noConfig.code, 0);
  assert.equal(answer(noConfig.stdout).systemPrompt, null);
});

test("docs-cli-paseo: the row's tool claim: the four tools answer `{ contract, text, isError }`, the read-only pair reads the team", async () => {
  assert.match(
    pointRow(),
    /runs one of the four tools the plugin adds to another provider's agent — `tumwater_status`, `tumwater_questions` \(both read-only\)/,
    "the row must name the tools and the read-only pair",
  );
  assert.deepEqual(PASEO_AGENT_TOOLS, [
    "tumwater_status",
    "tumwater_questions",
    "tumwater_file_bug",
    "tumwater_file_plan",
  ]);
  const root = await initializedRepo();
  writeBacklogFile(root, "QUESTIONS.md", [
    { heading: "## Open", body: "### Which theme should ship? (asked by the director role 2026-12-13)\n\nPick one." },
    { heading: "## Answered" },
  ]);
  const status = await cli(
    tmpdir("paseo-doc-tool-status-"),
    "paseo",
    "tool",
    "tumwater_status",
    "--contract",
    "1",
    "--cwd",
    root,
  );
  assert.equal(status.code, 0);
  const statusValue = answer(status.stdout);
  assert.deepEqual(Object.keys(statusValue), ["contract", "text", "isError"]);
  assert.equal(statusValue.isError, false);
  assert.match(statusValue.text as string, /Team state:/);
  const questions = await cli(
    tmpdir("paseo-doc-tool-questions-"),
    "paseo",
    "tool",
    "tumwater_questions",
    "--contract",
    "1",
    "--cwd",
    root,
  );
  assert.equal(questions.code, 0);
  const questionsValue = answer(questions.stdout);
  assert.equal(questionsValue.isError, false);
  assert.match(questionsValue.text as string, /^1\. Which theme should ship\?/);
});

test("docs-cli-paseo: the row's filing claim: `tumwater_file_bug` and `tumwater_file_plan` file exactly as `tumwater bug` and `tumwater plan` file", async () => {
  assert.match(
    pointRow(),
    /`tumwater_file_bug` \(`--input \{"symptom", "details\?"\}`\), `tumwater_file_plan` \(`--input \{"title", "body\?"\}`, filed exactly as `tumwater bug`\/`tumwater plan` file\)/,
    "the row must claim the two file tools' inputs and their filing parity",
  );
  const cliRepo = await initializedRepo();
  const toolRepo = await initializedRepo();
  const bugCli = await cli(cliRepo, "bug", "Widget flickers on hover");
  assert.equal(bugCli.code, 0);
  const bugTool = await cli(
    tmpdir("paseo-doc-tool-bug-"),
    "paseo",
    "tool",
    "tumwater_file_bug",
    "--contract",
    "1",
    "--cwd",
    toolRepo,
    "--input",
    '{"symptom": "Widget flickers on hover"}',
  );
  assert.equal(bugTool.code, 0);
  const bugValue = answer(bugTool.stdout);
  assert.equal(bugValue.isError, false);
  assert.equal(
    fs.readFileSync(path.join(toolRepo, "BUGS.md"), "utf8"),
    fs.readFileSync(path.join(cliRepo, "BUGS.md"), "utf8"),
    "the tool files the bug exactly as `tumwater bug` files it",
  );
  const planCli = await cli(cliRepo, "plan", "Widget refresh");
  assert.equal(planCli.code, 0);
  const planTool = await cli(
    tmpdir("paseo-doc-tool-plan-"),
    "paseo",
    "tool",
    "tumwater_file_plan",
    "--contract",
    "1",
    "--cwd",
    toolRepo,
    "--input",
    '{"title": "Widget refresh"}',
  );
  assert.equal(planTool.code, 0);
  const planValue = answer(planTool.stdout);
  assert.equal(planValue.isError, false);
  assert.equal(
    fs.readFileSync(path.join(toolRepo, "PLANS.md"), "utf8"),
    fs.readFileSync(path.join(cliRepo, "PLANS.md"), "utf8"),
    "the tool files the plan exactly as `tumwater plan` files it",
  );
});

test("docs-cli-paseo: the row's tool error claim: invalid input JSON, a no-git checkout and a refused entry each answer `isError: true` with their sentence", async () => {
  assert.match(
    pointRow(),
    /answering `\{ contract, text, isError \}`: the tool's text, or the sentence naming the problem with `isError: true` \(invalid input JSON, no git checkout, a refused entry\)/,
    "the row must claim the answer shape and the three error cases",
  );
  const root = await initializedRepo();
  const badJson = await cli(
    tmpdir("paseo-doc-tool-badjson-"),
    "paseo",
    "tool",
    "tumwater_file_bug",
    "--contract",
    "1",
    "--cwd",
    root,
    "--input",
    "{not json",
  );
  assert.equal(badJson.code, 0);
  const badJsonValue = answer(badJson.stdout);
  assert.equal(badJsonValue.isError, true);
  assert.match(badJsonValue.text as string, /^--input is not valid JSON/);
  const plain = tmpdir("paseo-doc-tool-nogit-");
  const noGit = await cli(plain, "paseo", "tool", "tumwater_status", "--contract", "1", "--cwd", plain);
  assert.equal(noGit.code, 0);
  const noGitValue = answer(noGit.stdout);
  assert.equal(noGitValue.isError, true);
  assert.equal(noGitValue.text, `${plain} is not a git checkout`);
  const refused = await cli(
    tmpdir("paseo-doc-tool-refused-"),
    "paseo",
    "tool",
    "tumwater_file_bug",
    "--contract",
    "1",
    "--cwd",
    root,
    "--input",
    '{"symptom": "Widget flickers", "details": 5}',
  );
  assert.equal(refused.code, 0);
  const refusedValue = answer(refused.stdout);
  assert.equal(refusedValue.isError, true);
  assert.equal(refusedValue.text, "body must be a string", "the refused entry names the problem");
});
