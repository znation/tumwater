// Pins docs/backends.md's "## Codex (`backend: "codex"`)" section's machine-checkable claims to
// the code that implements them, so the operator guide cannot quote a dead fact: the bin/args/
// configDir rules with the TUMWATER_CODEX_BIN one-run override, the per-team home default and the
// doctor `codex home` row, the subscription-only billing refusal and the API-key scrub, the
// `Codex 5h`/`Codex 7d` window display, the resume and retention-prune rules, the no
// `codex/<id>`-spelling contract, and the disabled sandbox/sub-agents/tool surface. The section's
// two guard paragraphs are pinned by test/docs-backends-codex-guards.test.ts, its tier-default
// sentence by test/docs-model-defaults.test.ts, and the budget-badge fragment by
// test/docs-budget-badge.test.ts (whose comment states it does not pin this section's
// `Codex 5h · 37% …` fragment); those are not re-pinned here. The behavior itself is tested in
// the codex-*, doctor-checks, session-ledger-prune and role-view test files; this file only pins
// the doc against the cited code. Nothing here reads the network or spawns a real agent: the
// doctor probe and the retention pass run fake `codex` scripts under a temp PATH.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { oneLine } from "./helpers/oracles.js";
import { backendsSection } from "./helpers/backends-doc.js";
import { setEnv } from "./helpers/env.js";
import { readCapture } from "./helpers/read-capture.js";
import { tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { readyRepo } from "./fixtures/doctor-fixtures.js";
import { writeScript } from "./fakes/fake-commands.js";
import { record } from "./fakes/session-record.js";
import { codexBackend } from "../src/agent/codex/codex-backend.js";
import {
  codexArgs,
  HARNESS_CODEX_FLAGS,
  HARNESS_CODEX_CONFIG_KEYS,
  isHarnessCodexConfigKey,
} from "../src/agent/codex/codex-args.js";
import { codexHome, codexHomeDir } from "../src/agent/codex/codex-catalog.js";
import { codexEnv } from "../src/agent/codex/codex-env.js";
import { codexApiKeyRefusalMessage } from "../src/agent/codex/codex-account.js";
import { findRollout, THREAD_ID_RE } from "../src/agent/codex/codex-rollout.js";
import { resolveBinForBackend } from "../src/agent/backend-bin.js";
import { reservedPassthroughFlag } from "../src/agent/backend-traits.js";
import { validateConfig } from "../src/config/config-validation.js";
import { parseModelSelector, routeModel } from "../src/config/config-model-selector.js";
import { recordSession, pruneCodexSessions } from "../src/agent/session-ledger.js";
import { checkCodexAuth, checkCodexHome } from "../src/doctor/doctor-codex-checks.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { windowLabel, writeAccount, type SubscriptionWindowBlock } from "../src/agent/subscription-account.js";
import { budgetBadge } from "../src/ui/badges.js";
import { rolePayload } from "../src/roles/role-view.js";
import { renderRoleMarkdown } from "../src/roles/role-render.js";
import { readmeTemplate } from "../src/brief/brief.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The "## Codex (`backend: "codex"`)" section of docs/backends.md flattened to one line by the
 * shared loader, so the section's line wraps never interfere with a claim's wording. Read once:
 * every case in this file pins the same slice. */
const SECTION = backendsSection(
  fs.readFileSync(path.join(ROOT, "docs/backends.md"), "utf8"),
  "## Codex (",
);

/** A model id the docs section itself uses as its bare-id example (codex's strong default). */
const BARE_ID = "gpt-6.2-sol";

/** A valid thread UUID for the resume fixtures (THREAD_ID_RE's shape). */
const THREAD_ID = "01a15c9d-6762-7931-814e-a3e6e64c1b51";

/** Write one rollout file under `home`'s sessions tree that names session `id`, the way a real
 * codex run's home looks to `findRollout` (any `rollout-…-<id>.jsonl` under sessions/). */
function writeThreadRollout(home: string, id: string): string {
  const rollout = path.join(home, "sessions", "2026", "09", "30", `rollout-2026-09-30T00-00-00-000-${id}.jsonl`);
  fs.mkdirSync(path.dirname(rollout), { recursive: true });
  fs.writeFileSync(rollout, "{}\n");
  return rollout;
}

test("docs-backends-codex: the bin/args claims — the one-run env override, passthrough argv, load-error refusals", () => {
  assert.match(
    SECTION,
    /`backends\.codex\.bin` overrides the binary \(`TUMWATER_CODEX_BIN` overrides it for one run\)/,
    "docs/backends.md must claim the bin override with its one-run env var",
  );
  assert.match(
    SECTION,
    /`backends\.codex\.args` appends extra argv after tumwater's own flags/,
    "docs/backends.md must claim the passthrough-argv rule",
  );
  assert.match(
    SECTION,
    /a flag tumwater sets itself is a load error rather than a silent override/,
    "docs/backends.md must claim the reserved-flag refusal",
  );

  // The adapter reads the env var the doc names, and resolveBinForBackend honors config over the
  // PATH default and the env over both.
  assert.equal(codexBackend.binEnv, "TUMWATER_CODEX_BIN", "codexBackend must read the env var the doc names");
  const configured = { backends: { codex: { bin: "/configured/codex" } } };
  const restore = setEnv("TUMWATER_CODEX_BIN", undefined);
  try {
    assert.deepEqual(resolveBinForBackend(configured, codexBackend), {
      bin: "/configured/codex",
      source: "config",
    });
    setEnv("TUMWATER_CODEX_BIN", "/from/env");
    assert.deepEqual(resolveBinForBackend(configured, codexBackend), { bin: "/from/env", source: "env" });
    setEnv("TUMWATER_CODEX_BIN", undefined);
    assert.deepEqual(resolveBinForBackend({}, codexBackend), { bin: "codex", source: "default" });
  } finally {
    restore();
  }

  // The reserved set: the no-sandbox flag the doc quotes is one tumwater sets itself, so a
  // passthrough repeating it is refused — at the load and in the builder — while a free flag
  // appends after every flag tumwater sets.
  assert.ok(
    HARNESS_CODEX_FLAGS.has("--dangerously-bypass-approvals-and-sandbox"),
    "the doc's no-sandbox flag must be a reserved harness flag",
  );
  assert.equal(reservedPassthroughFlag("codex", "--sandbox"), "it is managed by tumwater");
  assert.equal(reservedPassthroughFlag("codex", "--zzz-custom"), undefined);
  assert.throws(
    () => validateConfig({ backends: { codex: { args: ["--sandbox"] } } }),
    /backends\.codex\.args\[0\] "--sandbox" duplicates a flag tumwater sets — it is managed by tumwater/,
    "a reserved backends.codex.args entry must be a load error, not a silent override",
  );
  assert.throws(
    () => codexArgs({ model: BARE_ID, prompt: "do it", args: ["--sandbox"] }),
    /passthrough arg "--sandbox" repeats a flag tumwater sets/,
    "the argv builder must refuse a passthrough that repeats a harness flag",
  );

  // The `-c` config-key screen: a key tumwater sets on every run (or the write guard's `hooks.*`)
  // is refused at the load in both spellings, while any other key is the operator's own.
  assert.ok(HARNESS_CODEX_CONFIG_KEYS.has("agents.enabled"), "the sub-agent key must be a harness config key");
  assert.ok(isHarnessCodexConfigKey("hooks.PreToolUse"), "the write guard's hook keys are reserved too");
  assert.ok(!isHarnessCodexConfigKey("my_own_setting"), "an operator's own key must not be reserved");
  assert.throws(
    () => validateConfig({ backends: { codex: { args: ["-c", "agents.enabled=true"] } } }),
    /backends\.codex\.args\[0\] "-c" passes the config key agents\.enabled, which tumwater manages/,
  );
  assert.throws(
    () => validateConfig({ backends: { codex: { args: ["-cmodel_reasoning_effort=none"] } } }),
    /passes the config key model_reasoning_effort/,
  );

  // A free flag appends after every flag tumwater sets itself, before the closing stdin `-`.
  const { args, stdin } = codexArgs({ model: BARE_ID, prompt: "do it", args: ["--zzz-custom"] });
  assert.equal(stdin, "do it", "the prompt is stdin, never an argv element");
  assert.ok(args.indexOf("--zzz-custom") > args.indexOf("-m"), "the passthrough rides after the model flag");
  assert.equal(args[args.length - 1], "-", "the run's argv closes with the stdin marker");
  assert.equal(args[args.length - 2], "--zzz-custom");
});

test("docs-backends-codex: the configDir claims — CODEX_HOME for every process, the per-team home default", () => {
  assert.match(
    SECTION,
    /it becomes `CODEX_HOME` for every codex process tumwater spawns/,
    "docs/backends.md must claim configDir becomes CODEX_HOME for every codex process",
  );
  assert.match(
    SECTION,
    /Unset `configDir` defaults to a per-team home under the run's root \(`<root>\/\.tumwater\/codex-home`\)/,
    "docs/backends.md must claim the per-team home default and its path",
  );
  assert.match(
    SECTION,
    /only a config that names `~\/\.codex` \(or a caller with no team root at hand\) still reaches it/,
    "docs/backends.md must claim what still reaches the operator's own home",
  );

  // The per-team home: one home per root, shared by every worktree of that root.
  assert.equal(codexHomeDir("/team/root"), path.join("/team/root", ".tumwater", "codex-home"));
  assert.equal(codexHome({}, "/team/root"), codexHomeDir("/team/root"));
  assert.equal(codexHome({}, "/team/root"), codexHome({}, "/team/root"), "one root, one home");

  // A configured dir is the operator's own, tilde-expanded — and only naming ~/.codex (or having
  // no team root at hand) still reaches the operator's home.
  assert.equal(codexHome({ configDir: "~/.codex-tumwater" }, "/team/root"), path.join(os.homedir(), ".codex-tumwater"));
  assert.equal(codexHome({ configDir: "~/.codex" }, "/team/root"), path.join(os.homedir(), ".codex"));
  assert.equal(codexHome({}, undefined), path.join(os.homedir(), ".codex"));

  // The resolved home becomes CODEX_HOME for the run's processes; with no home resolved, none is
  // set (every caller resolves one, so a run never inherits the operator's home).
  const env = codexEnv({ PATH: "/usr/bin" }, { home: "/team/root/.tumwater/codex-home" });
  assert.equal(env.CODEX_HOME, "/team/root/.tumwater/codex-home");
  assert.ok(!("CODEX_HOME" in codexEnv({ PATH: "/usr/bin" })), "no resolved home sets no CODEX_HOME");
});

test("docs-backends-codex: the doctor codex home row — warns on ~/.codex, reports the team home otherwise", async () => {
  assert.match(
    SECTION,
    /Doctor's `codex home` row warns when the resolved home is the user's own `~\/\.codex`, and otherwise reports the team home — including `\(unset backends\.codex\.configDir defaults to the team home\)`\./,
    "docs/backends.md must claim the doctor row's two outcomes",
  );
  assert.ok(DOCTOR_CHECK_NAMES.includes("codex home"), "the doc names a real doctor row");

  const root = readyRepo();
  // Unset configDir: ok, reporting the per-team home and that it is the default.
  writeConfig(root, { backend: "codex", model: BARE_ID });
  const unset = (await checkCodexHome(root))!;
  assert.equal(unset.level, "ok");
  assert.equal(
    unset.detail,
    `team codex home: ${codexHomeDir(root)} (unset backends.codex.configDir defaults to the team home)`,
  );

  // A configured team home: ok, naming the resolved home with no default parenthetical.
  const team = tmpdir("docs-backends-codex-home-");
  fs.mkdirSync(team, { recursive: true });
  writeConfig(root, { backend: "codex", model: BARE_ID, backends: { codex: { configDir: team } } });
  const set = (await checkCodexHome(root))!;
  assert.equal(set.level, "ok");
  assert.equal(set.detail, `team codex home: ${team}`);

  // The operator's own home: warn, naming what is shared and the fix.
  writeConfig(root, { backend: "codex", model: BARE_ID, backends: { codex: { configDir: "~/.codex" } } });
  const shared = (await checkCodexHome(root))!;
  assert.equal(shared.level, "warn");
  assert.match(shared.detail, /user's own ~\/\.codex/);
  assert.match(shared.detail, /shared, not isolated/);
  assert.match(shared.detail, /set backends\.codex\.configDir/);
});

test("docs-backends-codex: the billing claims — API-key refusal, the codex login status probe, the key scrub", async () => {
  assert.match(
    SECTION,
    /doctor and the startup gate fail a codex job when `codex login status` reports an API key/,
    "docs/backends.md must claim the doctor and startup gate's API-key refusal",
  );
  assert.match(
    SECTION,
    /`OPENAI_API_KEY` \/ `CODEX_API_KEY` are scrubbed from runs/,
    "docs/backends.md must claim the two API keys are scrubbed",
  );

  // The doctor row: a fake codex that reports an API key fails the row with the shared refusal
  // wording, and the probe it ran is `codex login status` under the run's home.
  const root = readyRepo();
  const home = tmpdir("docs-backends-codex-login-");
  fs.mkdirSync(home, { recursive: true });
  writeConfig(root, { backend: "codex", model: BARE_ID, backends: { codex: { configDir: home } } });
  const bin = tmpdir("docs-backends-codex-bin-");
  const capture = path.join(bin, "calls.log");
  writeScript(
    path.join(bin, "codex"),
    `printf '%s\\n' "$*" >> ${capture}\nprintf 'Logged in using an API key\\n'`,
  );
  const outcome = (await checkCodexAuth(root, bin))!;
  assert.equal(outcome.level, "fail", "an API-key codex login must fail the doctor row");
  assert.equal(outcome.detail, codexApiKeyRefusalMessage(home), "the row must refuse with the shared message");
  assert.match(codexApiKeyRefusalMessage(home), /ChatGPT subscription only/);
  assert.match(readCapture(capture), /login status\n/, "the doctor's probe must be `codex login status`");

  // The startup gate refuses with the same shared wording (the gate's own behavior is pinned by
  // test/startup-gates.test.ts): its source builds the gate problem from codexApiKeyRefusalMessage.
  const gate = oneLine(fs.readFileSync(path.join(ROOT, "src/gates/startup-gates.ts"), "utf8"));
  assert.match(
    gate,
    /codexAccount\?\.billing === "api"\) \{ return \{ problem: codexApiKeyRefusalMessage\("<home>"\), \}; \}/,
    "the startup gate must refuse an API-key codex account with the shared refusal message",
  );

  // The scrub: both API keys an operator might carry are removed from a run's environment, and
  // the rest of the environment survives.
  const env = codexEnv({
    PATH: "/usr/bin",
    OPENAI_API_KEY: "sk-openai-test",
    CODEX_API_KEY: "codex-key-test",
    KEEP_ME: "1",
  });
  assert.ok(!("OPENAI_API_KEY" in env), "OPENAI_API_KEY must be scrubbed from codex runs");
  assert.ok(!("CODEX_API_KEY" in env), "CODEX_API_KEY must be scrubbed from codex runs");
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(env.KEEP_ME, "1");
});

test("docs-backends-codex: the window claims — the badge's Codex 5h fragment and the card's Codex 7d line", () => {
  assert.match(
    SECTION,
    /the badge and the dashboard's spend card show the windows \(`Codex 5h · 37% · resets in 2h 10m`, then `Codex 7d · …` on the card\), not the spend/,
    "docs/backends.md must claim the badge and spend-card window display",
  );

  // The window spellings the two surfaces share: `five_hour` → `5h`, `seven_day` → `7d`.
  assert.equal(windowLabel("five_hour"), "5h");
  assert.equal(windowLabel("seven_day"), "7d");

  // The badge's fragment, worked out by hand from the doc's own example: label `Codex`
  // (backendDisplayName), `5h` (windowLabel of five_hour), `37` (utilizationPct of 0.37) + `%`,
  // then `resets in 2h 10m` (130 minutes). On an all-free team the window stands IN PLACE of the
  // spend — no `budget:` text.
  const clock = 1_730_000_000_000;
  const resetsAt = clock + (2 * 60 + 10) * 60_000;
  const block: SubscriptionWindowBlock = {
    backend: "codex",
    label: "Codex",
    windows: [{ type: "five_hour", status: "allowed", utilization: 0.37, resetsAt, observedAt: 0 }],
    primary: { type: "five_hour", status: "allowed", utilization: 0.37, resetsAt, observedAt: 0 },
  };
  const free = { spentUsd: 0, capUsd: 50, capHitAt: null, free: true, fallback: null };
  const badge = budgetBadge(free, undefined, [block], true, clock);
  assert.equal(badge, " · Codex 5h · 37% · resets in 2h 10m", "the badge's window fragment");
  assert.ok(!badge.includes("budget:"), "a subscription team's badge shows the window, not the spend");

  // The card's line: a codex subscription role view names the backend's own window — `Codex 7d` —
  // on its billing line, not claude's bare window type. (The GUI sidebar's spend card keeps its
  // own inline window-label copy in the client bundle; test/gui-client.test.ts pins that card's
  // `Codex 7d · …` line.)
  const dir = tmpdir("docs-backends-codex-role-");
  fs.writeFileSync(path.join(dir, "README.md"), readmeTemplate("proj", "Build a tiny thing.\n"));
  writeConfig(dir, { backend: "codex" });
  const now = Date.now();
  writeAccount(dir, "codex", {
    billing: "subscription",
    observedAt: now,
    windows: { seven_day: { status: "allowed", utilization: 0.31, observedAt: now } },
  });
  const p = rolePayload(dir, "feature", "/nonexistent/tumwater-test-models.json");
  assert.equal(p.billing, "subscription");
  assert.equal(p.billingBackend, "codex");
  assert.equal(p.billingWindow, "seven_day");
  assert.match(renderRoleMarkdown(p), /- Billing: subscription \(Codex 7d window\)/m);
});

test("docs-backends-codex: the session claims — exec resume, the not-resumable rule, delete --force pruning", async () => {
  assert.match(
    SECTION,
    /A suspended run resumes on the same session \(`codex exec resume <session id>`\)/,
    "docs/backends.md must claim the suspended-run resume",
  );
  assert.match(
    SECTION,
    /A continue takes the newest resumable ledger record of this run's kind on this cwd and runs `codex exec resume <id>`/,
    "docs/backends.md must claim the continue rule",
  );
  assert.match(
    SECTION,
    /a missing rollout in the session's home means "not resumable", and the existing handoff path takes over/,
    "docs/backends.md must claim the missing-rollout rule",
  );
  assert.match(
    SECTION,
    /Session retention \(`sessionRetentionDays`\) also prunes the ledger's expired Codex sessions with `codex delete --force <id>`/,
    "docs/backends.md must claim the retention pruning command",
  );

  // The argv shape: a fresh run leads with `exec` and the harness flags; a resumed run's argv
  // leads with `exec resume <id>`.
  const fresh = codexArgs({ model: BARE_ID, prompt: "do it" });
  assert.deepEqual(fresh.args.slice(0, 2), ["exec", "--json"]);
  assert.ok(!fresh.args.includes("resume"), "a fresh run must not carry a resume");
  const resumed = codexArgs({ model: BARE_ID, resumeId: THREAD_ID, prompt: "do it" });
  assert.deepEqual(resumed.args.slice(0, 3), ["exec", "resume", THREAD_ID]);

  // The continue rule, through the backend's `resumable` hook: the newest record of this run's
  // kind on this cwd, a thread UUID, and a rollout under the run's home — anything else is fresh.
  const root = tmpdir("docs-backends-codex-resume-");
  fs.mkdirSync(path.join(root, ".tumwater"), { recursive: true });
  const home = path.join(root, "codex-home");
  fs.writeFileSync(path.join(root, "tumwater.json"), JSON.stringify({ backends: { codex: { configDir: home } } }));
  const sessionDir = path.join(root, ".tumwater", "sessions", "t");
  fs.mkdirSync(sessionDir, { recursive: true });
  recordSession(sessionDir, record({ agent: "codex", id: THREAD_ID, kind: "author", name: "t", cwd: root, at: 1 }));

  // The id is a thread UUID, the rollout is missing: not resumable, the handoff path takes over.
  assert.ok(THREAD_ID_RE.test(THREAD_ID), "the fixture id must be a thread UUID");
  assert.ok(!THREAD_ID_RE.test("my-session-name"), "a session name is not a thread id");
  assert.equal(findRollout(home, THREAD_ID), null, "no rollout yet under the home");
  assert.equal(codexBackend.resumable!(sessionDir, { kind: "author", agent: "codex", cwd: root }), false);

  // The rollout lands: resumable on this cwd and this kind.
  writeThreadRollout(home, THREAD_ID);
  assert.notEqual(findRollout(home, THREAD_ID), null);
  assert.equal(codexBackend.resumable!(sessionDir, { kind: "author", agent: "codex", cwd: root }), true);

  // Another cwd's continue does not take this record.
  assert.equal(codexBackend.resumable!(sessionDir, { kind: "author", agent: "codex", cwd: "/somewhere/else" }), false);

  // The newest-of-kind rule: a newer record of another kind leaves the author record in charge.
  recordSession(sessionDir, record({ agent: "codex", id: "02a15c9d-6762-7931-814e-a3e6e64c1b52", kind: "gate", name: "t", cwd: root, at: 2 }));
  assert.equal(codexBackend.resumable!(sessionDir, { kind: "author", agent: "codex", cwd: root }), true);
  assert.equal(codexBackend.resumable!(sessionDir, { kind: "gate", agent: "codex", cwd: root }), false, "the gate record's rollout is missing");

  // A newer record whose id is not a thread UUID is not resumable either.
  recordSession(sessionDir, record({ agent: "codex", id: "my-session-name", kind: "author", name: "t", cwd: root, at: 3 }));
  assert.equal(codexBackend.resumable!(sessionDir, { kind: "author", agent: "codex", cwd: root }), false);

  // Retention pruning: one `codex delete --force <id>` per expired codex session, the fake CLI
  // recording what it was asked to delete.
  const sessionsRoot = tmpdir("docs-backends-codex-prune-");
  const featureDir = path.join(sessionsRoot, "feature");
  fs.mkdirSync(featureDir);
  const expiredId = "c7b3e2a1-0000-4000-8000-000000000001";
  recordSession(featureDir, record({ agent: "codex", id: expiredId, at: Date.now() - 30 * 24 * 3600 * 1000 }));
  const pruneHome = path.join(sessionsRoot, "codex-home");
  writeThreadRollout(pruneHome, expiredId);
  const bin = tmpdir("docs-backends-codex-delete-bin-");
  const capture = path.join(bin, "deletes.log");
  writeScript(path.join(bin, "codex"), `printf '%s\\n' "$*" >> ${capture}`);
  const deleted = await pruneCodexSessions(sessionsRoot, 7, {
    bin: path.join(bin, "codex"),
    env: { CODEX_HOME: pruneHome },
  });
  assert.equal(deleted, 1, "the expired session is deleted once");
  assert.match(readCapture(capture), new RegExp(`delete --force ${expiredId}\\n`));
});

test("docs-backends-codex: the no codex/<id> spelling — the bare model id is the contract", () => {
  assert.match(
    SECTION,
    /There is no `codex\/<id>` spelling — write the bare model id \(`gpt-6\.2-sol`\)/,
    "docs/backends.md must claim the bare model id is the contract",
  );
  assert.match(
    SECTION,
    /a whole `codex\/<id>` parses to a `codex` provider that codex, like pi, drops, leaving the model half/,
    "docs/backends.md must claim what a whole codex/<id> parses to",
  );

  // A whole `codex/<id>` parses to provider `codex` plus the bare model ...
  assert.deepEqual(parseModelSelector(`codex/${BARE_ID}`), { provider: "codex", model: BARE_ID });
  // ... and codex — like pi — drops the provider, leaving the model half.
  assert.deepEqual(routeModel("codex", BARE_ID, "codex", "default"), { agent: "codex", model: BARE_ID });
  assert.deepEqual(routeModel("codex", BARE_ID, "pi", "default"), { agent: "pi", model: BARE_ID });
  // The bare id is the contract: it parses with no provider key at all.
  assert.deepEqual(parseModelSelector(BARE_ID), { model: BARE_ID });
});

test("docs-backends-codex: the disabled surface — the bypass flag, agents off, the doc's tool list matches codexArgs", () => {
  // The doc's no-sandbox flag is wrapped across lines in the file, so the collapsed section
  // carries it with a space inside the code span; match it leniently.
  assert.match(
    SECTION,
    /Codex runs with no sandbox: `--dangerously-bypass-approvals-and-\s*sandbox`/,
    "docs/backends.md must claim the no-sandbox flag",
  );
  assert.match(
    SECTION,
    /Sub-agents are off \(`agents\.enabled=false`\)/,
    "docs/backends.md must claim sub-agents are off",
  );

  const { args } = codexArgs({ model: BARE_ID, prompt: "do it" });
  assert.ok(
    args.includes("--dangerously-bypass-approvals-and-sandbox"),
    "codexArgs must carry the no-sandbox flag the doc quotes",
  );
  assert.ok(
    args.some((token, i) => token === "-c" && args[i + 1] === "agents.enabled=false"),
    "codexArgs must turn sub-agents off with -c agents.enabled=false",
  );

  // The doc's tool list and codexArgs's disabled set, both ways: every tool the doc names is
  // disabled in the argv, and every tool the argv disables is named in the doc. The prose-to-argv
  // mapping is the pin: a flag added or dropped on either side fails the case that names it.
  const docItems = (/every tool tumwater does not need — ([^—]+) — is disabled/.exec(SECTION)?.[1] ?? "")
    .split(", ")
    .map((item) => item.trim());
  assert.ok(docItems.length > 0, "docs/backends.md must enumerate the disabled tools");
  const docItemToTokens: Record<string, string[]> = {
    plugins: ["plugins"],
    apps: ["apps"],
    goals: ["goals"],
    "image generation": ["image_generation"],
    "browser and computer use": ["browser_use", "computer_use"],
    "tool suggestions": ["tool_suggest"],
    "skill search": ["skill_search"],
    "web search": ["web_search"],
  };
  const tokenToDocItem: Record<string, string> = {};
  for (const [item, tokens] of Object.entries(docItemToTokens)) {
    for (const token of tokens) tokenToDocItem[token] = item;
  }
  // What codexArgs actually disables: the `--disable <tool>` values plus the `web_search` config
  // key it sets to "disabled".
  const disabled = new Set<string>();
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === "--disable" && args[i + 1] !== undefined) disabled.add(args[i + 1]!);
    if (token === "-c" && args[i + 1]?.startsWith("web_search=")) disabled.add("web_search");
  }
  for (const item of docItems) {
    const tokens = docItemToTokens[item];
    assert.ok(tokens !== undefined, `docs/backends.md names tool "${item}", which this test has no argv mapping for`);
    for (const token of tokens) {
      assert.ok(disabled.has(token), `docs/backends.md says ${item} is disabled, but codexArgs does not disable ${token}`);
    }
  }
  for (const token of disabled) {
    const item = tokenToDocItem[token];
    assert.ok(item !== undefined, `codexArgs disables ${token}, which docs/backends.md's tool list does not name — add it`);
    assert.ok(docItems.includes(item), `codexArgs disables ${token} (${item}), which docs/backends.md's list no longer names`);
  }
});
