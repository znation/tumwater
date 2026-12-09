// Pins docs/backends.md's "## Claude Code" section's machine-checkable claims to the code
// that implements them, so the operator guide cannot quote a dead fact: the bin/args/configDir
// rules and their TUMWATER_CLAUDE_BIN/CLAUDE_CONFIG_DIR env overrides, the model-id namespace
// refusals, the `claude default` label, and the doctor `funes` and `ANTHROPIC_API_KEY` rows.
// The tier-default sentence, the tool-guard paragraph and the per-run-cap and stalled-tool
// paragraphs are pinned by other files and are not re-pinned here. The behavior itself is
// tested in test/claude-env.test.ts, test/claude-args.test.ts, test/doctor-checks.test.ts,
// test/doctor-model-checks.test.ts and test/config-selector-checks.test.ts; this file only
// pins the doc against the cited code. Nothing here reads the network or spawns a process:
// the ANTHROPIC_API_KEY cases run under a fake PATH with no `claude` in it, so the auth probe
// can only fail to start.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { backendsSection } from "./helpers/backends-doc.js";
import { claudeBackend, claudeConfigDir } from "../src/agent/claude/claude-backend.js";
import { resolveBinForBackend, backendBinSourceLabelFor } from "../src/agent/backend-bin.js";
import { claudeArgs } from "../src/agent/claude/claude-args.js";
import { reservedPassthroughFlag, backendDefaultLabel } from "../src/agent/backend-traits.js";
import { claudeEnv } from "../src/agent/claude/claude-env.js";
import { claudeAuthUsesSubscription } from "../src/agent/claude/claude-account.js";
import { validateConfig } from "../src/config/config-validation.js";
import { checkRetiredSelector } from "../src/config/config-selector-checks.js";
import { loadConfig } from "../src/config/config.js";
import { checkFunes } from "../src/doctor/doctor-checks.js";
import { checkAnthroApiKey } from "../src/doctor/doctor-claude-checks.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { readyRepo, fakeBins } from "./fixtures/doctor-fixtures.js";
import { setEnv } from "./helpers/env.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The "## Claude Code" section of docs/backends.md flattened to one line by the shared
 * loader, so the section's line wraps never interfere with a claim's wording. */
function claudeSection(): string {
  return backendsSection(fs.readFileSync(path.join(ROOT, "docs/backends.md"), "utf8"), "## Claude Code");
}

/** A claudeArgs input the doc's passthrough claim can ride on: one fresh session's argv. */
function claudeArgInput(args?: string[]) {
  return {
    cwd: tmpdir(),
    model: "claude-sonnet-5-5",
    sessionId: "11111111-1111-4111-8111-111111111111",
    prompt: "do it",
    ...(args === undefined ? {} : { args }),
  };
}

test("docs-backends-claude: the bin claim — TUMWATER_CLAUDE_BIN overrides the configured bin, the config the PATH default", () => {
  const text = claudeSection();
  assert.match(
    text,
    /`backends\.claude\.bin` overrides the binary \(`TUMWATER_CLAUDE_BIN` overrides it for one run\)/,
    "docs/backends.md must claim the bin override with its one-run env var",
  );
  assert.equal(claudeBackend.binEnv, "TUMWATER_CLAUDE_BIN", "claudeBackend must read the env var the doc names");

  const configured = { backends: { claude: { bin: "/configured/claude" } } };
  const restore = setEnv("TUMWATER_CLAUDE_BIN", undefined);
  try {
    // No env: the configured bin wins over the PATH default.
    assert.deepEqual(resolveBinForBackend(configured, claudeBackend), {
      bin: "/configured/claude",
      source: "config",
    });
    // The env var overrides the config for one run.
    setEnv("TUMWATER_CLAUDE_BIN", "/from/env");
    assert.deepEqual(resolveBinForBackend(configured, claudeBackend), { bin: "/from/env", source: "env" });
    // Neither source: the PATH default binary name.
    setEnv("TUMWATER_CLAUDE_BIN", undefined);
    assert.deepEqual(resolveBinForBackend({}, claudeBackend), { bin: "claude", source: "default" });
  } finally {
    restore();
  }

  // The source labels name claude's own var and key, not pi's.
  assert.equal(backendBinSourceLabelFor("claude", "env"), "TUMWATER_CLAUDE_BIN");
  assert.equal(backendBinSourceLabelFor("claude", "config"), "backends.claude.bin in tumwater.json");
  assert.equal(backendBinSourceLabelFor("claude", "default"), "the PATH default");
});

test("docs-backends-claude: the args claims — free argv appends last, a reserved flag is a load error", () => {
  const text = claudeSection();
  assert.match(
    text,
    /`backends\.claude\.args` appends extra argv after tumwater's own flags/,
    "docs/backends.md must claim the passthrough-argv rule",
  );
  assert.match(
    text,
    /a flag tumwater sets itself is a load error rather than a silent override/,
    "docs/backends.md must claim the reserved-flag refusal",
  );

  // A reserved flag has a reason; a free flag has none.
  assert.equal(reservedPassthroughFlag("claude", "--model"), "it is managed by tumwater");
  assert.equal(reservedPassthroughFlag("claude", "--zzz-custom"), undefined);

  // The reserved flag fails the load, naming the offending arg and the fix.
  assert.throws(
    () => validateConfig({ backends: { claude: { args: ["--model", "--zzz-custom"] } } }),
    /backends\.claude\.args\[0\] "--model" duplicates a flag tumwater sets — it is managed by tumwater/,
    "a reserved backends.claude.args entry must be a load error, not a silent override",
  );

  // A free flag appends after every flag tumwater sets itself.
  const { args } = claudeArgs(claudeArgInput(["--zzz-custom"]));
  assert.equal(args.at(-1), "--zzz-custom", "passthrough argv must land after tumwater's own flags");
  assert.ok(
    args.indexOf("--zzz-custom") > args.indexOf("-p"),
    "the passthrough flag must follow claudeArgs's own -p",
  );
  // The runtime rejects a reserved flag too, so neither layer overrides silently.
  assert.throws(() => claudeArgs(claudeArgInput(["--model=other"])), /--model/);
});

test("docs-backends-claude: the configDir claims — configured wins over inherited, ~ expands, relative is refused", () => {
  const text = claudeSection();
  assert.match(
    text,
    /The configured dir wins over an inherited `CLAUDE_CONFIG_DIR`, never the other way\./,
    "docs/backends.md must claim the configDir precedence",
  );
  assert.match(
    text,
    /A leading `~` expands, and the value must be an absolute path after expansion/,
    "docs/backends.md must claim the expansion and absolute-path rules",
  );
  assert.match(
    text,
    /unset, behavior is exactly today's \(`\$CLAUDE_CONFIG_DIR` else `~\/\.claude`\)/,
    "docs/backends.md must claim the unset fallback chain",
  );

  // Precedence: configured over inherited over the home default; a leading ~ expands.
  assert.equal(claudeConfigDir({ CLAUDE_CONFIG_DIR: "/inherited" }, "/home", "/configured"), "/configured");
  assert.equal(claudeConfigDir({ CLAUDE_CONFIG_DIR: "/inherited" }, "/home"), "/inherited");
  assert.equal(claudeConfigDir({}, "/home"), "/home/.claude");
  assert.equal(claudeConfigDir({}, "/home", "~/claude-team"), "/home/claude-team");

  // The expanded dir becomes CLAUDE_CONFIG_DIR for every claude process; unset leaves the
  // inherited one untouched.
  assert.equal(
    claudeEnv({}, { quietTimeoutSeconds: 0, configDir: "/team/claude" }).CLAUDE_CONFIG_DIR,
    "/team/claude",
  );
  assert.equal(
    claudeEnv({ CLAUDE_CONFIG_DIR: "/keep" }, { quietTimeoutSeconds: 0 }).CLAUDE_CONFIG_DIR,
    "/keep",
  );

  // Validation refuses a configDir that is not absolute after expansion.
  assert.throws(
    () => validateConfig({ backends: { claude: { configDir: "team/claude" } } }),
    /backends\.claude\.configDir must be an absolute path after ~ expansion/,
    "a relative configDir must be a load error",
  );
  assert.doesNotThrow(
    () => validateConfig({ backends: { claude: { configDir: "~/claude-team" } } }),
    "a leading ~ is absolute after expansion and must load",
  );
});

test("docs-backends-claude: the namespace refusals — backend-naming model ids fail the load, each naming the edit", () => {
  const text = claudeSection();
  assert.match(
    text,
    /A model id never names a backend: `claude\/<id>`, `opencode\/<id>` \(under pi\) and a bare `claude-…` id under pi fail the load, each message naming the edit/,
    "docs/backends.md must claim the three refused spellings",
  );
  assert.match(
    text,
    /write `backend: "claude"` beside `model: "claude-opus-5-5"`/,
    "docs/backends.md must name the edit for the claude/<id> spelling",
  );

  // Each spelling refuses with the fix the doc names (checkRetiredSelector's messages).
  const slashUnderPi: string[] = [];
  checkRetiredSelector("model", "claude/claude-opus-5-5", "pi", slashUnderPi);
  assert.equal(slashUnderPi.length, 1);
  assert.match(slashUnderPi[0] ?? "", /write backend: "claude" beside model: "claude-opus-5-5"/);

  const opencodeUnderPi: string[] = [];
  checkRetiredSelector("model", "opencode/some-model", "pi", opencodeUnderPi);
  assert.equal(opencodeUnderPi.length, 1);
  assert.match(opencodeUnderPi[0] ?? "", /write backend: "opencode" beside model: "some-model"/);

  const bareUnderPi: string[] = [];
  checkRetiredSelector("model", "claude-opus-5-5", "pi", bareUnderPi);
  assert.equal(bareUnderPi.length, 1);
  assert.match(bareUnderPi[0] ?? "", /add backend: "claude" beside it, or write "anthropic\/claude-opus-5-5" to keep it on pi/);

  // An opencode seam's own `opencode/<id>` is a legitimate id and stays.
  const opencodeOwn: string[] = [];
  checkRetiredSelector("model", "opencode/some-model", "opencode", opencodeOwn);
  assert.deepEqual(opencodeOwn, []);

  // The refusals reach the load itself: validateConfig throws with the same messages.
  assert.throws(() => validateConfig({ model: "claude/claude-opus-5-5" }), /names the backend "claude" in its model id/);
  assert.throws(() => validateConfig({ model: "opencode/some-model" }), /names the backend "opencode" in its model id/);
  assert.throws(() => validateConfig({ model: "claude-opus-5-5" }), /add backend: "claude" beside it/);
});

test("docs-backends-claude: the no-model label — backendDefaultLabel(\"claude\") is `claude default`", () => {
  const text = claudeSection();
  assert.match(
    text,
    /a job with no model at all reads `claude default`/,
    "docs/backends.md must claim the no-model label",
  );
  assert.equal(backendDefaultLabel("claude"), "claude default");
  // The contrast the label family keeps: pi, an absent backend and an unknown id read pi's.
  assert.equal(backendDefaultLabel(undefined), "pi default");
});

test("docs-backends-claude: the doctor funes row — warns without a config dir while the hook is installed", () => {
  const text = claudeSection();
  assert.match(
    text,
    /`tumwater doctor`'s `funes` row warns when a Claude Code team runs without one while that hook is installed\./,
    "docs/backends.md must claim the funes row's warning",
  );
  assert.ok(DOCTOR_CHECK_NAMES.includes("funes"), "the doc names a real doctor row");

  // A home with funes's Claude Code hook installed and a fake funes on PATH.
  const home = tmpdir("docs-backends-claude-funes-home-");
  fs.mkdirSync(path.join(home, ".funes", "integrations", "claude-plugin"), { recursive: true });
  const funesBin = fakeBins("funes");
  const root = readyRepo();

  // A Claude Code team with no backends.claude.configDir: the warning names the key.
  writeConfig(root, { backend: "claude" });
  const warn = checkFunes(loadConfig(root), funesBin, home);
  assert.equal(warn?.level, "warn");
  assert.match(warn?.detail ?? "", /set backends\.claude\.configDir/);

  // With a team config dir the row is ok — the hook can no longer index team runs.
  writeConfig(root, { backend: "claude", backends: { claude: { configDir: "/team/claude" } } });
  const ok = checkFunes(loadConfig(root), funesBin, home);
  assert.equal(ok?.level, "ok");

  // No funes on PATH: the row is omitted entirely.
  assert.equal(checkFunes(loadConfig(root), "", home), null);
});

test("docs-backends-claude: the ANTHROPIC_API_KEY row — warns on key set + claude routing + claude.ai login", async () => {
  const text = claudeSection();
  assert.match(
    text,
    /`tumwater doctor` warns when the key is set, a model job routes to claude, and `claude auth status` reports a claude\.ai login/,
    "docs/backends.md must claim the ANTHROPIC_API_KEY row's three conditions",
  );

  const root = readyRepo();
  // Condition 1: no key set — the row is silent, whatever the seams.
  writeConfig(root, { backend: "claude" });
  assert.deepEqual(await checkAnthroApiKey(root, {}, tmpdir("docs-backends-claude-key-bin-")), {
    level: "ok",
    detail: "no ANTHROPIC_API_KEY set",
  });

  // Condition 2: no claude routing — the key cannot move a job, so the row stays silent.
  writeConfig(root, { model: "local/free-model" });
  assert.deepEqual(await checkAnthroApiKey(root, { ANTHROPIC_API_KEY: "sk-ant-test" }, tmpdir()), {
    level: "ok",
    detail: "no model jobs run on claude",
  });

  // Conditions 1 and 2 together open the probe. The fake PATH holds no `claude`, so the
  // probe can only fail to start — no process runs — and the row warns it could not check.
  writeConfig(root, { backend: "claude" });
  const restoreBin = setEnv("TUMWATER_CLAUDE_BIN", undefined);
  try {
    const unreadable = await checkAnthroApiKey(
      root,
      { ANTHROPIC_API_KEY: "sk-ant-test" },
      tmpdir("docs-backends-claude-key-empty-"),
    );
    assert.equal(unreadable.level, "warn");
    assert.match(unreadable.detail, /could not check — `claude auth status` did not run/);
  } finally {
    restoreBin();
  }

  // Condition 3: the claude.ai login reading the probe would report — the predicate that
  // turns "logged in" into "a subscription to lose" is claude.ai or a subscription type.
  assert.equal(claudeAuthUsesSubscription({ loggedIn: true, authMethod: "claude.ai" }), true);
  assert.equal(
    claudeAuthUsesSubscription({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "team" }),
    true,
  );
  assert.equal(claudeAuthUsesSubscription({ loggedIn: true, authMethod: "ANTHROPIC_API_KEY" }), false);
});
