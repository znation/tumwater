// Pins docs/cli.md's "Speak the team to Paseo" table row's machine-checkable claims to the code
// that emits them, so a renamed feed level, a changed burst cap or window, a changed send-to
// default or live-follow rule, a removed stdout guard, a changed stdin-exit rule or a drifted
// wire protocol breaks a test instead of drifting the doc. Measured 2026-12-13 against:
// `PROTOCOL_VERSION` and the uninitialized-checkout message in src/acp/acp-server-handlers.ts,
// the line protocol of src/acp/acp-rpc.ts, src/cli.ts's acp dispatch (`rejectUnknownArgs("acp",
// args, [])` and its no-ready-repo-gate note), the acp stanza of src/cli/cli-help-text.ts's
// `HELP`, `repoDefaultBranch` in src/acp/acp-session-open.ts (the commonGitDir resolution),
// `helpText` and `availableCommandNames` in src/acp/acp-commands.ts, `isFeedLevel` /
// `stateChangeText` / `watchCardsForEvent` / `startActivityFeed` / `FEED_BURST_MAX` /
// `FEED_BURST_WINDOW_MS` in src/acp/acp-feed.ts, `feedConfigOptions` / `sendToConfigOptions` /
// `sendToRoleIds` / `SEND_TO_OPTION_ID` in src/acp/acp-config-options.ts, and
// `installStdoutGuard` and `cmdAcp` in src/acp/acp-command.ts. The fourteen test/acp-*.test.ts
// files pin the server's behavior through test/helpers/acp-client.ts; this file pins the doc
// side of the same contract. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { HELP } from "../src/cli/cli-help-text.js";
import { startRpcServer } from "../src/acp/acp-rpc.js";
import { PROTOCOL_VERSION } from "../src/acp/acp-server-handlers.js";
import {
  FEED_BURST_MAX,
  FEED_BURST_WINDOW_MS,
  isFeedLevel,
  stateChangeText,
  startActivityFeed,
  watchCardsForEvent,
} from "../src/acp/acp-feed.js";
import {
  SEND_TO_OPTION_ID,
  feedConfigOptions,
  sendToConfigOptions,
  sendToRoleIds,
} from "../src/acp/acp-config-options.js";
import { availableCommandNames, helpText, type TeamControlDeps } from "../src/acp/acp-commands.js";
import { repoDefaultBranch } from "../src/acp/acp-session-open.js";
import { installStdoutGuard } from "../src/acp/acp-command.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { eventsLogPath } from "../src/paths.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DOC_PATH = `${ROOT}/docs/cli.md`;
const CLI_TS = `${ROOT}/src/cli.ts`;
const HANDLERS_TS = `${ROOT}/src/acp/acp-server-handlers.ts`;
const COMMAND_TS = `${ROOT}/src/acp/acp-command.ts`;
const FEED_TS = `${ROOT}/src/acp/acp-feed.ts`;

/** The row: the one table line of the "Watch, check, steer, control, audit" table that opens
 * with this entry's name, whitespace-collapsed so a claim matches one regex. */
function acpRow(): string {
  const row = fs
    .readFileSync(DOC_PATH, "utf8")
    .split("\n")
    .find((line) => line.startsWith("| Speak the team to Paseo |"));
  assert.ok(row, "docs/cli.md no longer has a `| Speak the team to Paseo |` table row");
  return row.replace(/\s+/g, " ");
}

function readSource(file: string): string {
  return fs.readFileSync(file, "utf8");
}

/** The help twin's acp stanza: from the `tumwater acp` usage line to the next command,
 * whitespace-collapsed so a claim that wraps across the usage lines matches one regex. */
function helpAcpStanza(): string {
  const start = HELP.indexOf("tumwater acp");
  assert.notEqual(start, -1, "the help text no longer carries a `tumwater acp` usage line");
  const end = HELP.indexOf("tumwater paseo", start);
  assert.notEqual(end, -1, "the help's acp stanza never ends before `tumwater paseo`");
  return HELP.slice(start, end).replace(/\s+/g, " ");
}

async function waitFor(predicate: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 3000;
  while (!predicate() && Date.now() <= deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.ok(predicate(), `timed out waiting for ${label}`);
}

/** The complete lines written to the chunks so far (a response is written in one write call,
 * so a line that landed is complete). */
function completeLines(chunks: string[]): string[] {
  return chunks.join("").split("\n").filter((line) => line.trim() !== "");
}

/** A clone-with-origin fixture: an origin repo on `main`, a clone of it, and a linked worktree
 * off the clone — the shape repoDefaultBranch's commonGitDir resolution serves. */
function worktreeFixture(): { main: string; wt: string } {
  const base = tmpdir("acp-doc-worktree-");
  const git = (cwd: string, ...args: string[]): void => {
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", ...args], { cwd });
  };
  const origin = path.join(base, "origin");
  fs.mkdirSync(origin);
  git(origin, "init", "-b", "main");
  fs.writeFileSync(path.join(origin, "seed.txt"), "seed\n");
  git(origin, "add", ".");
  git(origin, "commit", "-m", "seed");
  const main = path.join(base, "main");
  git(base, "clone", origin, main);
  const wt = path.join(base, "wt");
  git(main, "worktree", "add", wt, "-b", "feature");
  return { main, wt };
}

/** A TeamControlDeps stub carrying only readLiveness — availableCommandNames and helpText read
 * no other dep (the docs-paseo.test.ts precedent). */
function stubDeps(state: "down" | "running"): TeamControlDeps {
  return { readLiveness: () => ({ state }) } as unknown as TeamControlDeps;
}

/** A feed event literal: the index signature carries the event-specific fields. */
function event(fields: Record<string, unknown>): Record<string, unknown> {
  return { ts: 1_700_000_000_000, source: "feature", ...fields };
}

test("docs-cli-acp: the row's ACP v1 claim matches the version initialize answers", () => {
  assert.match(
    acpRow(),
    /speaks the Agent Client Protocol \(ACP v1\) on stdin\/stdout — one JSON-RPC message per line/,
    "the row must claim ACP v1 on stdin/stdout, one JSON-RPC message per line",
  );
  assert.equal(PROTOCOL_VERSION, 1, "the agent answers ACP protocol version 1");
  assert.match(
    readSource(HANDLERS_TS),
    /protocolVersion: PROTOCOL_VERSION/,
    "the initialize handler must answer with the protocol-version constant",
  );
});

test("docs-cli-acp: the row's one-JSON-RPC-message-per-line claim holds on the wire", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const chunks: string[] = [];
  output.on("data", (chunk: Buffer) => { chunks.push(chunk.toString("utf8")); });
  const server = startRpcServer(input, output, {
    request: (method) => ({ echoed: method }),
    notify: () => undefined,
  });
  try {
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "session/new", params: {} })}\n`);
    await waitFor(() => completeLines(chunks).length >= 1, "the first response line");
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "session/prompt", params: {} })}\n`);
    await waitFor(() => completeLines(chunks).length >= 2, "the second response line");
    assert.deepEqual(
      completeLines(chunks).map((line) => JSON.parse(line)),
      [
        { jsonrpc: "2.0", id: 1, result: { echoed: "session/new" } },
        { jsonrpc: "2.0", id: 2, result: { echoed: "session/prompt" } },
      ],
      "every stdout line is exactly one JSON-RPC response to its request",
    );
  } finally {
    server.stop();
  }
});

test("docs-cli-acp: the row's no-flags and no-ready-repo claims match the dispatcher and the help twin", () => {
  assert.match(
    acpRow(),
    /Takes no flags and needs no ready repo/,
    "the row must claim the command takes no flags and needs no ready repo",
  );
  const cli = readSource(CLI_TS);
  assert.match(
    cli,
    /rejectUnknownArgs\("acp", args, \[\]\);/,
    "the dispatcher must accept no flags for acp",
  );
  assert.match(cli, /No ready-repo gate/, "the dispatcher must carry the no-ready-repo-gate note");
  assert.match(
    helpAcpStanza(),
    /Takes no flags and needs no ready repo/,
    "the help twin's acp stanza must claim no flags and no ready repo",
  );
});

test("docs-cli-acp: the row's any-checkout claim holds — a linked worktree reads the default branch as readily as the main checkout", () => {
  assert.match(
    acpRow(),
    /It opens any checkout \(a linked worktree just as readily as the main checkout\)/,
    "the row must claim any checkout opens, a worktree as readily as the main checkout",
  );
  const { main, wt } = worktreeFixture();
  assert.equal(repoDefaultBranch(main), "main", "the clone reads origin/HEAD's branch");
  assert.equal(
    repoDefaultBranch(wt),
    "main",
    "the linked worktree must resolve the same default branch through commonGitDir",
  );
  assert.equal(
    repoDefaultBranch(tmpdir("acp-doc-nogit-")),
    null,
    "a directory without git answers no default branch rather than refusing the checkout",
  );
});

test("docs-cli-acp: the row's uninitialized claim matches the session's not-initialized message", () => {
  assert.match(
    acpRow(),
    /an uninitialized one too, saying the checkout is not initialized and pointing at the session's `\/init` command/,
    "the row must claim the not-initialized message points at the session's /init command",
  );
  const handlers = readSource(HANDLERS_TS);
  assert.match(
    handlers,
    /The checkout is not initialized/,
    "the first message of an uninitialized session must say the checkout is not initialized",
  );
  assert.match(
    handlers,
    /`\/init <brief>`, `\/init --adopt` or `\/init --copy` to set it up\./,
    "the not-initialized message must offer the session's /init forms",
  );
});

test("docs-cli-acp: the row's /help claim matches the session's command offering", () => {
  assert.match(
    acpRow(),
    /inside a session, `\/help` lists what works/,
    "the row must claim /help lists what works inside a session",
  );
  const uninit = availableCommandNames({ root: "/fixture", initialized: false }, stubDeps("running"));
  assert.deepEqual(uninit, ["help", "init", "status"], "an uninitialized session offers only help/init/status");
  const help = helpText({ root: "/fixture", initialized: false }, stubDeps("running"));
  assert.ok(help.startsWith("Commands:"), "the /help listing opens with `Commands:`");
  for (const name of uninit) {
    assert.match(help, new RegExp(`  /${name}.* — `), `the /help listing shows /${name} with its shape`);
  }
  const initialized = availableCommandNames({ root: "/fixture", initialized: true }, stubDeps("down"));
  assert.ok(!initialized.includes("init"), "an initialized session no longer offers /init");
  assert.ok(initialized.includes("help"), "an initialized session still offers /help");
});

test("docs-cli-acp: the row's three feed levels are the code's levels, merges the default", () => {
  const row = acpRow();
  assert.match(
    row,
    /team state changes and budget\/question alerts at the `quiet` feed level, merges, problem runs and director runs at `merges` \(the default\), every run as its own card at `all`/,
    "the row must name the three feed levels with their meaning, merges the default",
  );
  for (const level of ["quiet", "merges", "all"]) {
    assert.ok(row.includes(`\`${level}\``), `the row must name the \`${level}\` feed level`);
    assert.ok(isFeedLevel(level), `the code must still offer the \`${level}\` feed level`);
  }
  assert.ok(!isFeedLevel("loud"), "a made-up level must not pass isFeedLevel");
  const feed = feedConfigOptions()[0]!;
  assert.equal(feed.id, "feed", "the option the row's switch names is the `feed` option");
  assert.deepEqual(
    feed.options.map((option) => option.value),
    ["quiet", "merges", "all"],
    "the feed option must offer the row's three levels",
  );
  assert.equal(feed.currentValue, "merges", "merges is the default the row claims");
});

test("docs-cli-acp: the row's level semantics match the feed's gating", () => {
  // The quiet level's events: team state changes, budget caps and new questions (the row's
  // "team state changes and budget/question alerts"); every other event is silent at quiet.
  for (const ev of [
    event({ type: "team_paused", reason: "maintenance" }),
    event({ type: "team_resumed" }),
    event({ type: "budget_paused" }),
    event({ type: "question_posted", question: "Should we rename?", position: 2 }),
  ]) {
    assert.notEqual(stateChangeText(ev as never), undefined, `quiet must show ${String(ev.type)}`);
  }
  assert.equal(stateChangeText(event({ type: "merged", commit: "abc123def" }) as never), undefined);
  // The merges level's cards: a merge, a problem run end and a director run end; a successful
  // non-director run stays quiet (the row's "merges, problem runs and director runs").
  const merge = watchCardsForEvent(event({ type: "merged", commit: "abc123def", summary: "fix bug" }) as never);
  assert.equal(merge.length, 1, "a merge is a card at the merges level");
  assert.equal(merge[0]!.kind, "tumwater-merge");
  const problem = watchCardsForEvent(event({ type: "run_end", run: 3, result: "error", error: "crash" }) as never);
  assert.equal(problem.length, 1, "a problem run end is a card at the merges level");
  assert.equal(problem[0]!.kind, "tumwater-run");
  const director = watchCardsForEvent(event({ source: "director", type: "run_end", run: 1, result: "merged" }) as never);
  assert.equal(director.length, 1, "a director run end is a card at the merges level");
  const clean = watchCardsForEvent(event({ type: "run_end", run: 7, result: "merged" }) as never);
  assert.equal(clean.length, 0, "a successful non-director run is quiet at the merges level");
  // The all level's meaning, as the option itself words it.
  const all = feedConfigOptions()[0]!.options.find((option) => option.value === "all");
  assert.ok(all !== undefined, "the feed option carries the all level");
  assert.equal(all.description, "every run as its own card");
  assert.match(acpRow(), /every run as its own card at `all`/, "the row must claim every run cards at all");
});

test("docs-cli-acp: the row's live-switch claim matches the set_config_option handler", () => {
  assert.match(
    acpRow(),
    /switched live through `session\/set_config_option` on the `feed` option/,
    "the row must claim the feed level switches live through session/set_config_option",
  );
  const handlers = readSource(HANDLERS_TS);
  assert.match(
    handlers,
    /case "session\/set_config_option":/,
    "the server must dispatch session/set_config_option",
  );
  assert.match(
    handlers,
    /if \(!isFeedLevel\(args\.value\)\)/,
    "the handler must check the requested level against the feed's levels",
  );
  assert.match(
    handlers,
    /session\.feed\.setLevel\(args\.value\);/,
    "the handler must apply the level to the session's feed",
  );
  assert.match(
    handlers,
    /session\.state\?\.setFeed\(args\.value\);/,
    "the handler must persist the level for a resumed session",
  );
});

test("docs-cli-acp: the row's send-to claim matches the option's default and the live role list", () => {
  const row = acpRow();
  assert.match(row, /a second `send to` option/, "the row must name the second option `send to`");
  assert.match(
    row,
    /picks whose queue a plain message follows — the director by default, or any role enabled in the checkout's `tumwater\.json`/,
    "the row must claim the director default and the enabled-role choices",
  );
  assert.equal(SEND_TO_OPTION_ID, "send_to", "the row's option is the send_to picker");
  const root = tmpdir("acp-doc-sendto-");
  fs.writeFileSync(
    path.join(root, "tumwater.json"),
    `${JSON.stringify({ roles: { feature: { enabled: true }, plan: { enabled: false } } })}\n`,
  );
  const roles = sendToRoleIds(root);
  assert.equal(roles[0], DIRECTOR_ROLE, "the director heads the picker");
  assert.ok(roles.includes("feature"), "an enabled role is offered");
  assert.ok(!roles.includes("plan"), "a disabled role is not offered");
  const option = sendToConfigOptions(DIRECTOR_ROLE, roles)[0]!;
  assert.equal(option.id, SEND_TO_OPTION_ID);
  assert.equal(option.currentValue, DIRECTOR_ROLE, "the default pick is the director");
  // The choices follow tumwater.json live: enabling `plan` offers it on the next read.
  fs.writeFileSync(
    path.join(root, "tumwater.json"),
    `${JSON.stringify({ roles: { feature: { enabled: true }, plan: { enabled: true } } })}\n`,
  );
  assert.ok(sendToRoleIds(root).includes("plan"), "the picker follows the checkout's tumwater.json live");
  const handlers = readSource(HANDLERS_TS);
  assert.match(
    handlers,
    /let role = session\.sendTo;/,
    "a plain message must follow the session's send-to pick",
  );
  assert.match(
    handlers,
    /sendTo: DIRECTOR_ROLE/,
    "a session's pick must default to the director",
  );
});

test("docs-cli-acp: the row's no-history-replay claim holds on the follow", async () => {
  assert.match(
    acpRow(),
    /the follow starts at the event log's end \(no history replay\)/,
    "the row must claim the follow starts at the log's end with no history replay",
  );
  const root = tmpdir("acp-doc-noreplay-");
  fs.mkdirSync(path.dirname(eventsLogPath(root)), { recursive: true });
  const eventsFile = eventsLogPath(root);
  const before = { ts: 1_700_000_000_001, source: "feature", type: "merged", commit: "aaa1112", summary: "before open" };
  fs.writeFileSync(eventsFile, `${JSON.stringify(before)}\n`);
  const updates: Record<string, unknown>[] = [];
  const feed = startActivityFeed({
    root,
    send: (update) => { updates.push(update); },
    readMode: () => "running",
    intervalMs: 5,
  });
  try {
    await new Promise((resolve) => setTimeout(resolve, 75));
    assert.equal(updates.length, 0, "the follow seeds at the log's end: the pre-open event is never replayed");
    const after = { ts: 1_700_000_000_002, source: "feature", type: "merged", commit: "bbb2233", summary: "after open" };
    fs.appendFileSync(eventsFile, `${JSON.stringify(after)}\n`);
    await waitFor(() => updates.length >= 1, "the post-open event");
    assert.equal(updates.length, 1, "only the post-open event shows");
    assert.equal(updates[0]!["sessionUpdate"], "tool_call");
    assert.equal(
      updates[0]!["toolCallId"],
      `merge:${String(after.commit)}@${String(after.ts)}`,
      "the delivered update names the fixture's own event",
    );
  } finally {
    feed.stop();
  }
});

test("docs-cli-acp: the row's burst numbers match the feed's constants and fold message", () => {
  const match = /folds a burst of more than (\d+) updates per (\d+) s into one "N more events — \/status" message/
    .exec(acpRow());
  assert.ok(
    match,
    "the row must claim the burst folds more than N updates per M seconds into one fold message",
  );
  assert.equal(
    Number(match![1]),
    FEED_BURST_MAX,
    `the row claims ${match![1]} updates per window but src/acp/acp-feed.ts caps at ${String(FEED_BURST_MAX)}`,
  );
  assert.equal(
    Number(match![2]) * 1000,
    FEED_BURST_WINDOW_MS,
    `the row claims a ${match![2]} s window but src/acp/acp-feed.ts uses ${String(FEED_BURST_WINDOW_MS)} ms`,
  );
  assert.match(
    readSource(FEED_TS),
    /emit\(agentMessageChunk\(`\$\{folded\} more events — \/status`\), false\);/,
    "the feed must fold the excess into the row's one message",
  );
});

test("docs-cli-acp: the frozen-clock burst folds the excess into the row's one message", async () => {
  const root = tmpdir("acp-doc-burst-");
  fs.mkdirSync(path.dirname(eventsLogPath(root)), { recursive: true });
  const eventsFile = eventsLogPath(root);
  fs.writeFileSync(eventsFile, "");
  const updates: Record<string, unknown>[] = [];
  const FROZEN = 1_700_000_000_000;
  const feed = startActivityFeed({
    root,
    send: (update) => { updates.push(update); },
    readMode: () => "running",
    intervalMs: 5,
    now: () => FROZEN,
  });
  try {
    await new Promise((resolve) => setTimeout(resolve, 50));
    // Five past the cap, one batch: the cap's worth of cards ride, the excess folds into one.
    const APPENDED = FEED_BURST_MAX + 5;
    const events = Array.from({ length: APPENDED }, (_, i) => ({
      ts: FROZEN + i + 1,
      source: "feature",
      type: "merged",
      commit: `sha${String(i).padStart(4, "0")}`,
      summary: `change ${String(i)}`,
    }));
    fs.appendFileSync(eventsFile, `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);
    await waitFor(() => updates.some((u) => u["sessionUpdate"] === "agent_message_chunk"), "the fold message");
    const cards = updates.filter((u) => u["sessionUpdate"] === "tool_call");
    assert.equal(cards.length, FEED_BURST_MAX, "at most the cap's worth of cards ride the burst");
    const folds = updates.filter((u) => u["sessionUpdate"] === "agent_message_chunk");
    assert.equal(folds.length, 1, "the excess folds into exactly one message");
    const content = folds[0]!["content"] as { type: string; text: string };
    assert.equal(
      content.text,
      `${String(APPENDED - FEED_BURST_MAX)} more events — /status`,
      "the fold message counts the fixture's own excess",
    );
  } finally {
    feed.stop();
  }
});

test("docs-cli-acp: the row's stdout-guard and stdin-exit claims match cmdAcp", async () => {
  assert.match(
    acpRow(),
    /stdout carries only JSON-RPC \(a stray write is redirected to stderr\), and closing stdin exits 0/,
    "the row must claim JSON-RPC-only stdout with strays to stderr, and stdin closing exits 0",
  );
  // The guard's behavior: with it up, a stray stdout write lands on stderr instead.
  const captured: string[] = [];
  const realErrWrite = process.stderr.write;
  const restore = installStdoutGuard();
  try {
    process.stderr.write = ((chunk: unknown): boolean => {
      captured.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    assert.equal(process.stdout.write("stray write\n"), true, "the guarded write reports success");
  } finally {
    process.stderr.write = realErrWrite;
    restore();
  }
  assert.deepEqual(captured, ["stray write\n"], "the stray write was redirected to stderr");
  // cmdAcp's wiring: the transport keeps the real writer, the guard goes up before the server,
  // and stdin's end or close ends the process at exit 0.
  const source = readSource(COMMAND_TS);
  assert.match(
    source,
    /const realWrite = process\.stdout\.write\.bind\(process\.stdout\);/,
    "the transport must keep the real stdout writer so only JSON-RPC reaches fd 1",
  );
  assert.ok(
    source.indexOf("installStdoutGuard()") < source.indexOf("runAcpServer("),
    "the guard must go up before the server starts",
  );
  assert.match(source, /process\.stdin\.once\("end", finish\);/, "stdin ending must end the process");
  assert.match(source, /process\.stdin\.once\("close", finish\);/, "stdin closing must end the process");
  assert.match(
    source,
    /const finish = \(\): void => \{\s*restore\(\);\s*process\.exit\(0\);\s*\};/,
    "closing stdin must exit 0 after restoring stdout",
  );
});
