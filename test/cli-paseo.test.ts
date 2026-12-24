/** test/cli-paseo.test.ts — the CLI surface of `tumwater paseo status`, `… control`,
 * `… search`, `… watch`, `… context` and `… tool`: stdout is exactly one JSON value, the
 * handshake with no `--cwd`, one row per `--cwd` in order, and exit code 2 with the contract
 * error document for a missing
 * or unsupported `--contract`. The `paseo` command is not in the harness's in-process
 * allowlist, so these spawn the built CLI like every other spawn-path test. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cli, spawnCli, exitCode } from "./helpers/cli-harness.js";
import { tmpdir, initializedRepo, makeRepo } from "./fixtures/repo-fixtures.js";
import { defaultConfig } from "../src/config/config.js";
import { abortRequestPath, configPath, orchestratorStatePath, pausedPath, STATE_DIR } from "../src/paths.js";
import { PASEO_AGENT_TOOLS } from "../src/paseo/paseo-tools.js";

/** Seed a live team for a control action: orchestrator info naming this very process (the
 * CLI child's liveness check reads it) and a config whose enabled runners are exactly qa
 * and plan — abort's N is then 2, seeded, not derived. */
function seedLiveTeam(root: string): void {
  fs.mkdirSync(path.join(root, STATE_DIR, "state"), { recursive: true });
  fs.writeFileSync(
    orchestratorStatePath(root),
    JSON.stringify({ pid: process.pid, startedAt: Date.now(), roles: ["qa", "plan"] }),
  );
  const cfg = defaultConfig();
  for (const id of Object.keys(cfg.roles)) cfg.roles[id]!.enabled = false;
  cfg.roles["qa"] = { enabled: true };
  cfg.roles["plan"] = { enabled: true };
  fs.writeFileSync(configPath(root), JSON.stringify(cfg));
}

test("status answers exactly one JSON value: the handshake with no --cwd", async () => {
  const res = await cli(tmpdir("paseo-handshake-"), "paseo", "status", "--contract", "1");
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(typeof value.tumwaterVersion, "string");
  assert.deepEqual(value.checkouts, []);
});

test("several --cwd give one row each in order", async () => {
  const repos = [await initializedRepo(), await initializedRepo()];
  const res = await cli(
    tmpdir("paseo-cwds-"),
    "paseo",
    "status",
    "--contract",
    "1",
    "--cwd",
    repos[0]!,
    "--cwd",
    repos[1]!,
  );
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.checkouts.length, 2);
  assert.equal(fs.realpathSync(value.checkouts[0].toplevel), fs.realpathSync(repos[0]!));
  assert.equal(fs.realpathSync(value.checkouts[1].toplevel), fs.realpathSync(repos[1]!));
});

test("a directory with no git answers state none", async () => {
  // A plain temp dir has no git toplevel: `none`. A git checkout without tumwater.json
  // answers `uninitialized` (paseo-status.test.ts pins that).
  const plain = tmpdir("paseo-none-cli-");
  const res = await cli(plain, "paseo", "status", "--contract", "1", "--cwd", plain);
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.checkouts[0].state, "none");
});

test("--contract 2 exits 2 with the contract error document", async () => {
  const res = await cli(tmpdir("paseo-bad-"), "paseo", "status", "--contract", "2");
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "contract");
  assert.equal(value.asked, 2);
  assert.deepEqual(value.supported, [1]);
  assert.equal(typeof value.tumwaterVersion, "string");
});

test("a missing --contract exits 2 with asked null", async () => {
  const res = await cli(tmpdir("paseo-missing-"), "paseo", "status");
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "contract");
  assert.equal(value.asked, null);
  assert.deepEqual(value.supported, [1]);
});

test("a non-decimal --contract (0x1, 1e0, padded) exits 2 with asked null, never coerced to 1", async () => {
  for (const raw of ["0x1", "1e0", " 1", "+1"]) {
    const res = await cli(tmpdir("paseo-raw-"), "paseo", "status", "--contract", raw);
    assert.equal(res.code, 2, `--contract ${JSON.stringify(raw)} should exit 2`);
    const value = JSON.parse(res.stdout);
    assert.equal(value.error, "contract", `--contract ${JSON.stringify(raw)}`);
    assert.equal(value.asked, null, `--contract ${JSON.stringify(raw)} names no integer`);
  }
});

test("control prints exactly one JSON value and writes the paused marker", async () => {
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-control-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "pause",
  );
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(value.ok, true);
  assert.equal(typeof value.message, "string");
  assert.ok(fs.existsSync(pausedPath(root)));
});

test("control --action abort over a live team prints requestAbortAll's sentence and drops each marker", async () => {
  const root = await initializedRepo();
  seedLiveTeam(root);
  const res = await cli(
    tmpdir("paseo-ctl-abort-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "abort",
  );
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.deepEqual(Object.keys(value).sort(), ["contract", "message", "ok"]);
  assert.equal(value.ok, true);
  assert.equal(value.message, "abort requested for 2 roles — the running team applies each within ~2s");
  assert.ok(fs.existsSync(abortRequestPath(root, "qa")), "qa's abort marker stands");
  assert.ok(fs.existsSync(abortRequestPath(root, "plan")), "plan's abort marker stands");
});

test("a missing or bad --action exits 2 with the usage error document", async () => {
  const root = await initializedRepo();
  const missing = await cli(tmpdir("paseo-ctl-noaction-"), "paseo", "control", "--contract", "1", "--cwd", root);
  assert.equal(missing.code, 2);
  const missingValue = JSON.parse(missing.stdout);
  assert.equal(missingValue.contract, 1);
  assert.equal(missingValue.error, "usage");
  assert.equal(typeof missingValue.message, "string");
  const bad = await cli(
    tmpdir("paseo-ctl-badaction-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "destroy",
  );
  assert.equal(bad.code, 2);
  assert.equal(JSON.parse(bad.stdout).error, "usage");
  // The usage message names the full action list — abort rides with the rest.
  assert.equal(
    JSON.parse(bad.stdout).message,
    "unknown --action: destroy — try one of pause, resume, wake, stop, abort, answer",
  );
});

test("control --contract 2 exits 2 with the contract error document", async () => {
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-ctl-contract-"),
    "paseo",
    "control",
    "--contract",
    "2",
    "--cwd",
    root,
    "--action",
    "pause",
  );
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "contract");
  assert.equal(value.asked, 2);
  assert.deepEqual(value.supported, [1]);
});

test("answer without its --question/--decision pair exits 2 with a usage error", async () => {
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-ctl-answer-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "answer",
  );
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).error, "usage");
});

// The contract-error arms below are the plugin's parser surface: the command's own docs say
// nothing here exits through fail() — the plugin shows the JSON `message` as is — so each
// refusal's exact message is the contract.

test("an unknown subcommand exits 2 with the usage error naming it", async () => {
  const res = await cli(tmpdir("paseo-bogus-"), "paseo", "bogus", "--contract", "1");
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "usage");
  assert.equal(value.message, "unknown subcommand: bogus — try `tumwater paseo status`");
});

test("a bare `paseo` exits 2 with (none) as the subcommand", async () => {
  const res = await cli(tmpdir("paseo-none-sub-"), "paseo");
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "usage");
  assert.equal(value.message, "unknown subcommand: (none) — try `tumwater paseo status`");
});

test("a control action in a directory with no git answers ok: false, not a git checkout", async () => {
  // status answers state `none` there (pinned above); a control action has no marker home.
  const plain = tmpdir("paseo-ctl-nogit-");
  const res = await cli(plain, "paseo", "control", "--contract", "1", "--cwd", plain, "--action", "pause");
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(value.ok, false);
  assert.equal(value.message, `${plain} is not a git checkout`);
});

test("a second --cwd on control exits 2 with the exactly-one usage error", async () => {
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-ctl-twocwd-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--cwd",
    root,
    "--action",
    "pause",
  );
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "control takes exactly one --cwd");
});

// The shared parsePaseoFlags rejects a repeated non-repeatable flag for every subcommand;
// before it existed, a repeated flag's last value silently won. These pin the rejection.
test("a repeated --contract on status exits 2 with the exactly-one usage error", async () => {
  // The second value is an unsupported contract: the duplicate error must win, proving the
  // parser rejects the repetition rather than parsing to the last value.
  const res = await cli(tmpdir("paseo-twomct-"), "paseo", "status", "--contract", "1", "--contract", "2");
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "status takes exactly one --contract");
});

test("a repeated --action on control exits 2 with the exactly-one usage error", async () => {
  const res = await cli(
    tmpdir("paseo-ctl-twoact-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    tmpdir("paseo-ctl-twoact-cwd-"),
    "--action",
    "pause",
    "--action",
    "resume",
  );
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "control takes exactly one --action");
});

test("a repeated --question on control exits 2 with the at-most-one usage error", async () => {
  const res = await cli(
    tmpdir("paseo-ctl-twoq-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    tmpdir("paseo-ctl-twoq-cwd-"),
    "--action",
    "pause",
    "--question",
    "1",
    "--question",
    "2",
  );
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "control takes at most one --question");
});

test("a repeated --query on search exits 2 with the exactly-one usage error", async () => {
  const res = await cli(
    tmpdir("paseo-search-twoq-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "x",
    "--query",
    "y",
  );
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "search takes exactly one --query");
});

test("a search with an empty --query exits 2 with the needs-query usage error", async () => {
  // The flag parser takes "" as a value (it is neither missing nor a -- flag), so the guard in
  // parseSearchArgs is the only thing refusing a query with no text in it.
  const res = await cli(
    tmpdir("paseo-search-emptyq-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "",
  );
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "usage");
  assert.equal(value.message, "search needs --query <text>");
});

test("a successful search answers the contract document with its items", async () => {
  // The plugin's search route reads this document: exactly one JSON value on stdout, the
  // contract echoed, and the items array — empty here because no --cwd names a checkout.
  const res = await cli(
    tmpdir("paseo-search-ok-"),
    "paseo",
    "search",
    "--contract",
    "1",
    "--query",
    "widget",
  );
  assert.equal(res.code, 0);
  const lines = res.stdout.trim().split("\n");
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0] as string), { contract: 1, items: [] });
});

test("a control action with no --cwd exits 2 with the needs-cwd usage error", async () => {
  const res = await cli(
    tmpdir("paseo-ctl-nocwd-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--action",
    "pause",
  );
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "control needs --cwd <dir>");
});

test("--question/--expect-title outside --action answer exits 2 with the only-apply usage error", async () => {
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-ctl-q-notanswer-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "pause",
    "--question",
    "1",
  );
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "--question, --decision and --expect-title only apply to --action answer");
  // The guard flag joins the pair in the same refusal: outside answer it names all three.
  const title = await cli(
    tmpdir("paseo-ctl-t-notanswer-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "pause",
    "--expect-title",
    "Ship X?",
  );
  assert.equal(title.code, 2);
  assert.equal(JSON.parse(title.stdout).message, "--question, --decision and --expect-title only apply to --action answer");
  // The refusal is the parser's else arm for every non-answer action, abort included.
  const aborted = await cli(
    tmpdir("paseo-ctl-abortq-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "abort",
    "--question",
    "1",
  );
  assert.equal(aborted.code, 2);
  assert.equal(
    JSON.parse(aborted.stdout).message,
    "--question, --decision and --expect-title only apply to --action answer",
  );
});

test("control answer refuses a flag-shaped --expect-title value with the usage error", async () => {
  // A title is a structural heading, not prose like --decision, so it does not opt into the
  // leading-dash rule: a `--`-token in the value position refuses instead of being swallowed
  // as a title that then answers the misleading moved sentence.
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-ctl-flagtitle-"),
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
    "ship it",
    "--expect-title",
    "--json",
  );
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "--expect-title needs a value");
});

test("a flag missing its value on status exits 2 naming the flag", async () => {
  const res = await cli(tmpdir("paseo-novalue-"), "paseo", "status", "--contract");
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(value.error, "usage");
  assert.equal(value.message, "--contract needs a value");
});

test("a value that starts with -- on status counts as missing, not as the value", async () => {
  const res = await cli(tmpdir("paseo-dashvalue-"), "paseo", "status", "--contract", "--cwd");
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "--contract needs a value");
});

test("an unknown argument on status exits 2 naming it", async () => {
  const res = await cli(tmpdir("paseo-bogusarg-"), "paseo", "status", "--contract", "1", "--bogus");
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "usage");
  assert.equal(value.message, "unknown argument: --bogus");
});

test("answer with --question but no --decision exits 2 with the needs-decision usage error", async () => {
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-ctl-nodecision-"),
    "paseo",
    "control",
    "--contract",
    "1",
    "--cwd",
    root,
    "--action",
    "answer",
    "--question",
    "3",
  );
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "answer needs --decision <text>");
});

test("an unknown argument on worktree-created exits 2 naming it", async () => {
  const res = await cli(
    tmpdir("paseo-wtc-bogus-"),
    "paseo",
    "worktree-created",
    "--contract",
    "1",
    "--bogus",
    "x",
  );
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "unknown argument: --bogus");
});

test("an unknown argument on watch exits 2 naming it", async () => {
  const res = await cli(tmpdir("paseo-watch-bogus-"), "paseo", "watch", "--contract", "1", "--bogus", "x");
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "unknown argument: --bogus");
});

test("a watch in a directory with no git answers the not-a-checkout sentence", async () => {
  // The usage parse succeeds, then watchAnswer answers before any following starts: no child
  // process, no hang — the answer arrives and the command returns.
  const plain = tmpdir("paseo-watch-nogit-");
  const res = await cli(plain, "paseo", "watch", "--contract", "1", "--cwd", plain);
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(value.ok, false);
  assert.equal(value.message, `${plain} is not a git checkout`);
});

test("a watch on a git checkout follows it and exits 0 with no output when stdin closes", async () => {
  // The CLI's git path into runPaseoWatch: the watch prints nothing of its own without events
  // (no replay without --since, no not-a-checkout sentence), and closing stdin — how the plugin's
  // spawnProcess kills it — ends the watch with exit 0.
  const root = await initializedRepo();
  const spawned = spawnCli(root, ["paseo", "watch", "--contract", "1", "--cwd", root]);
  try {
    spawned.child.stdin?.end();
    const code = await exitCode(spawned.child, 60_000);
    assert.equal(code, 0);
    assert.equal(spawned.out(), "");
  } finally {
    spawned.kill();
  }
});

test("an unknown argument on test-notify exits 2 naming it", async () => {
  const res = await cli(tmpdir("paseo-tn-bogus-"), "paseo", "test-notify", "--contract", "1", "--bogus", "x");
  assert.equal(res.code, 2);
  assert.equal(JSON.parse(res.stdout).message, "unknown argument: --bogus");
});

test("test-notify in a directory with no git answers the not-a-checkout sentence", async () => {
  const plain = tmpdir("paseo-tn-nogit-");
  const res = await cli(plain, "paseo", "test-notify", "--contract", "1", "--cwd", plain);
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(value.ok, false);
  assert.equal(value.message, `${plain} is not a git checkout`);
});

test("answer with a non-positive --question exits 2 naming the value", async () => {
  const root = await initializedRepo();
  for (const question of ["0", "abc"]) {
    const res = await cli(
      tmpdir("paseo-ctl-q-bad-"),
      "paseo",
      "control",
      "--contract",
      "1",
      "--cwd",
      root,
      "--action",
      "answer",
      "--question",
      question,
      "--decision",
      "ship it",
    );
    assert.equal(res.code, 2);
    assert.equal(
      JSON.parse(res.stdout).message,
      `--question needs a positive question number (got "${question}")`,
    );
  }
});

test("context answers the provider's systemPrompt: the merge branch, tumwater land and the tools", async () => {
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-ctx-"),
    "paseo",
    "context",
    "--contract",
    "1",
    "--cwd",
    root,
    "--provider",
    "claude-code",
  );
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  const text = value.systemPrompt as string;
  // buildContextText's first line, pinned structurally: the branch it names is the checkout's
  // and the second line guards that same branch.
  const first = /^A tumwater team works in this repository and merges its work into (.+)\.$/.exec(
    text.split("\n")[0] as string,
  );
  assert.ok(first !== null, `first line should name the merge branch: ${text}`);
  // The fixture repos are `git init -b main` (repo-fixtures' gitInit), so the checkout's branch
  // — and the branch the prompt must name — is `main`, not whatever the first line happens to
  // say about itself.
  assert.equal(first[1], "main", `first line should name the checkout's branch: ${text}`);
  assert.ok(
    text.includes(`never commit to them or merge into ${first![1]} directly`),
    `second line should guard the named branch: ${text}`,
  );
  assert.ok(text.includes("tumwater land"), `prompt should name tumwater land: ${text}`);
  for (const tool of PASEO_AGENT_TOOLS)
    assert.ok(text.includes(tool), `prompt should name ${tool}: ${text}`);
});

test("context with the team's own provider answers a null systemPrompt", async () => {
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-ctx-own-"),
    "paseo",
    "context",
    "--contract",
    "1",
    "--cwd",
    root,
    "--provider",
    "tumwater",
  );
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(value.systemPrompt, null);
});

test("context on a checkout without tumwater.json answers a null systemPrompt", async () => {
  const plain = makeRepo();
  const res = await cli(
    tmpdir("paseo-ctx-uninit-"),
    "paseo",
    "context",
    "--contract",
    "1",
    "--cwd",
    plain,
    "--provider",
    "claude-code",
  );
  assert.equal(res.code, 0);
  assert.equal(JSON.parse(res.stdout).systemPrompt, null);
});

test("context with no --cwd exits 2 with the needs-cwd usage error", async () => {
  const res = await cli(
    tmpdir("paseo-ctx-nocwd-"),
    "paseo",
    "context",
    "--contract",
    "1",
    "--provider",
    "claude-code",
  );
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "usage");
  assert.equal(value.message, "context needs --cwd <dir>");
});

test("context with no --provider exits 2 with the needs-provider usage error", async () => {
  const res = await cli(tmpdir("paseo-ctx-noprov-"), "paseo", "context", "--contract", "1", "--cwd", tmpdir());
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "usage");
  assert.equal(value.message, "context needs --provider <id>");
});

test("tool with an unknown name exits 2 naming the four tools", async () => {
  const res = await cli(tmpdir("paseo-tool-unknown-"), "paseo", "tool", "tumwater_nope", "--contract", "1");
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "usage");
  assert.equal(value.message, `unknown tool: tumwater_nope — try one of ${PASEO_AGENT_TOOLS.join(", ")}`);
});

test("tool tumwater_questions answers the none line on an initialized repo", async () => {
  // initProject seeds QUESTIONS.md with an empty ## Open, so the contract's "there are none"
  // line is the expected answer.
  const root = await initializedRepo();
  const res = await cli(
    tmpdir("paseo-tool-q-"),
    "paseo",
    "tool",
    "tumwater_questions",
    "--contract",
    "1",
    "--cwd",
    root,
  );
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.contract, 1);
  assert.equal(value.text, "No open questions.");
  assert.equal(value.isError, false);
});

test("tool with --input that is not valid JSON answers isError with the parse sentence", async () => {
  const res = await cli(
    tmpdir("paseo-tool-badjson-"),
    "paseo",
    "tool",
    "tumwater_file_bug",
    "--contract",
    "1",
    "--cwd",
    tmpdir(),
    "--input",
    "{not json",
  );
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.match(value.text as string, /^--input is not valid JSON: /);
  assert.equal(value.isError, true);
});

test("tool in a directory with no git answers the not-a-checkout sentence with isError", async () => {
  const plain = tmpdir("paseo-tool-nogit-");
  const res = await cli(plain, "paseo", "tool", "tumwater_questions", "--contract", "1", "--cwd", plain);
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.text, `${plain} is not a git checkout`);
  assert.equal(value.isError, true);
});

test("tool tumwater_file_bug with valid JSON but no symptom answers the field sentence", async () => {
  // The --input parses and reaches runPaseoTool's own field check, so no entry is filed.
  const root = makeRepo();
  const res = await cli(
    tmpdir("paseo-tool-nosymptom-"),
    "paseo",
    "tool",
    "tumwater_file_bug",
    "--contract",
    "1",
    "--cwd",
    root,
    "--input",
    "{}",
  );
  assert.equal(res.code, 0);
  const value = JSON.parse(res.stdout);
  assert.equal(value.text, 'tumwater_file_bug needs a string "symptom" field');
  assert.equal(value.isError, true);
});

test("tool with no --cwd exits 2 with the needs-cwd usage error", async () => {
  const res = await cli(tmpdir("paseo-tool-nocwd-"), "paseo", "tool", "tumwater_questions", "--contract", "1");
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "usage");
  assert.equal(value.message, "tool needs --cwd <dir>");
});
