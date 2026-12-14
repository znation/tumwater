// The `tumwater role` writes that hold a role back (see cli-operators.test.ts for the split):
// --quiet-hours, --cap and --min-run-interval, each set and cleared in tumwater.json, plus the
// exponent-spelling refusal the three numeric holds share (rejectExponentSpelling).

import test from "node:test";
import { readJson } from "./helpers/json-read.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { initProject } from "../src/init/init.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";
import type { TeamConfigFile } from "./fixtures/config-fixtures.js";

test("role --quiet-hours and --clear-quiet-hours write the role's quiet hours", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role quiet hours");
  const config = () => readJson<TeamConfigFile>(path.join(repo, "tumwater.json"));

  // `--quiet-hours <window>` writes quietHoursPerRole.feature through the config core.
  let r = await cli(repo, "role", "feature", "--quiet-hours", "23:00-07:00");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: quiet hours set to 23:00-07:00/);
  assert.equal(config().quietHoursPerRole.feature, "23:00-07:00");

  // The rendered view and --json carry the resolved window.
  r = await cli(repo, "role", "feature");
  assert.match(r.stdout, /- Quiet hours: 23:00-07:00/);
  r = await cli(repo, "role", "feature", "--json");
  assert.match(r.stdout, /"23:00-07:00"/);

  // An instance id targets its base role: feature-2 writes quietHoursPerRole.feature.
  const configured = readJson<TeamConfigFile>(path.join(repo, "tumwater.json"));
  configured.roles = { ...configured.roles, feature: { ...configured.roles.feature, instances: 2 } };
  fs.writeFileSync(path.join(repo, "tumwater.json"), JSON.stringify(configured, null, 2));
  r = await cli(repo, "role", "feature-2", "--quiet-hours", "22:00-06:00");
  assert.equal(r.code, 0);
  assert.equal(config().quietHoursPerRole.feature, "22:00-06:00");

  // A clear removes the key; `--quiet-hours ""` and a whitespace-only value clear it too
  // (empty means off, the config's own reading), and a clear writes nothing when unset.
  r = await cli(repo, "role", "feature", "--clear-quiet-hours");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: quiet hours cleared/);
  assert.equal(config().quietHoursPerRole, undefined);
  const bytesAfterClear = fs.readFileSync(path.join(repo, "tumwater.json"), "utf8");
  r = await cli(repo, "role", "feature", "--clear-quiet-hours");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: quiet hours is not set in tumwater.json, so nothing was cleared/);
  assert.equal(fs.readFileSync(path.join(repo, "tumwater.json"), "utf8"), bytesAfterClear, "clearing an unset key writes nothing");
  r = await cli(repo, "role", "feature", "--quiet-hours", "");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: quiet hours is not set in tumwater.json, so nothing was cleared/);
  assert.equal(config().quietHoursPerRole, undefined);
  r = await cli(repo, "role", "feature", "--quiet-hours", "   ");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: quiet hours is not set in tumwater.json, so nothing was cleared/);
  assert.equal(config().quietHoursPerRole, undefined);

  // A malformed window fails with checkQuietHours's message naming the key, leaving the
  // file unchanged; the director and an unknown id are refused.
  const before = fs.readFileSync(path.join(repo, "tumwater.json"), "utf8");
  for (const bad of ["nope", "23:00", "23:00-23:00"]) {
    r = await cli(repo, "role", "feature", "--quiet-hours", bad);
    assert.equal(r.code, 1, bad);
    assert.match(r.stderr, /quietHoursPerRole.feature/);
    assert.equal(fs.readFileSync(path.join(repo, "tumwater.json"), "utf8"), before, `file unchanged on ${bad}`);
  }
  r = await cli(repo, "role", "director", "--quiet-hours", "23:00-07:00");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /the director has no quiet hours/);
  r = await cli(repo, "role", "bogus", "--quiet-hours", "23:00-07:00");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /unknown role: bogus/);

  // Mutually exclusive or inapplicable flags are refused and write nothing.
  r = await cli(repo, "role", "feature", "--clear-quiet-hours", "--quiet-hours", "x");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /give --clear-quiet-hours or --quiet-hours, not both/);
  // A bad window fails checkQuietHours before any output, --json or not: exit 1, the key
  // named, and no JSON on stdout.
  r = await cli(repo, "role", "feature", "--quiet-hours", "x", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /quietHoursPerRole\.feature/);
  assert.equal(r.stdout, "");
  r = await cli(repo, "role", "feature", "--quiet-hours", "x", "--clear-notes");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /notes and quiet-hours writes cannot share one invocation/);
  r = await cli(repo, "role", "feature", "--quiet-hours", "x", "--instructions-file", "y");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /instructions and quiet-hours writes cannot share one invocation/);
  assert.equal(config().quietHoursPerRole, undefined, "no write from the refused invocations");
});

test("role --cap/--clear-cap and --min-run-interval/--clear-min-run-interval write the role's holds", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role cap and interval");
  const config = () => readJson<TeamConfigFile>(path.join(repo, "tumwater.json"));

  // `--cap <usd>` writes maxDailyCostUsdPerRole.feature through the config core.
  let r = await cli(repo, "role", "feature", "--cap", "5");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: daily cap set to 5/);
  assert.equal(config().maxDailyCostUsdPerRole.feature, 5);

  // A leading-dot decimal — the `.5` shorthand both cap editors admit — lands as the same
  // number the editors store, not the literal string JSON.parse would otherwise read.
  r = await cli(repo, "role", "feature", "--cap", ".5");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: daily cap set to \.5/);
  assert.equal(config().maxDailyCostUsdPerRole.feature, 0.5);

  // The leading-zero and leading-dot-with-leading-zero spellings the cap editors also admit
  // (`05`, `00.5`) land as the same numbers via Number(), not literal strings.
  r = await cli(repo, "role", "feature", "--cap", "05");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: daily cap set to 05/);
  assert.equal(config().maxDailyCostUsdPerRole.feature, 5);
  r = await cli(repo, "role", "feature", "--cap", "00.5");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: daily cap set to 00\.5/);
  assert.equal(config().maxDailyCostUsdPerRole.feature, 0.5);

  // `--min-run-interval <seconds>` writes roles.feature.minRunIntervalSeconds.
  r = await cli(repo, "role", "feature", "--min-run-interval", "300");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: min run interval set to 300s/);
  assert.equal(config().roles.feature.minRunIntervalSeconds, 300);

  // The same plain-decimal shorthand its editors admit (`05`) lands as the number, too.
  r = await cli(repo, "role", "feature", "--min-run-interval", "05");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: min run interval set to 05s/);
  assert.equal(config().roles.feature.minRunIntervalSeconds, 5);

  // An instance id targets its base role: feature-2 writes the .feature keys.
  const configured = readJson<TeamConfigFile>(path.join(repo, "tumwater.json"));
  configured.roles = { ...configured.roles, feature: { ...configured.roles.feature, instances: 2 } };
  fs.writeFileSync(path.join(repo, "tumwater.json"), JSON.stringify(configured, null, 2));
  r = await cli(repo, "role", "feature-2", "--cap", "5");
  assert.equal(r.code, 0);
  assert.equal(config().maxDailyCostUsdPerRole.feature, 5);
  r = await cli(repo, "role", "feature-2", "--min-run-interval", "300");
  assert.equal(r.code, 0);
  assert.equal(config().roles.feature.minRunIntervalSeconds, 300);

  // `0` is a real value (it disables the cap / allows back-to-back runs), so it sets, not clears.
  r = await cli(repo, "role", "feature", "--cap", "0");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: daily cap set to 0/);
  assert.equal(config().maxDailyCostUsdPerRole.feature, 0);
  r = await cli(repo, "role", "feature", "--min-run-interval", "0");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: min run interval set to 0s/);
  assert.equal(config().roles.feature.minRunIntervalSeconds, 0);

  // A clear removes the key; `--cap ""` and a whitespace-only value clear it too, and a
  // clear writes nothing when unset.
  r = await cli(repo, "role", "feature", "--clear-cap");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: daily cap cleared/);
  assert.equal(config().maxDailyCostUsdPerRole, undefined);
  const bytesAfterCapClear = fs.readFileSync(path.join(repo, "tumwater.json"), "utf8");
  r = await cli(repo, "role", "feature", "--clear-cap");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: daily cap is not set in tumwater.json, so nothing was cleared/);
  assert.equal(fs.readFileSync(path.join(repo, "tumwater.json"), "utf8"), bytesAfterCapClear, "clearing an unset key writes nothing");
  r = await cli(repo, "role", "feature", "--min-run-interval", "");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: min run interval cleared/);
  assert.equal(config().roles.feature.minRunIntervalSeconds, undefined);
  r = await cli(repo, "role", "feature", "--clear-min-run-interval");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: min run interval is not set in tumwater.json, so nothing was cleared/);
  assert.equal(config().roles.feature.minRunIntervalSeconds, undefined);

  // A malformed cap fails with checkDailyBudgetUsd's message naming the key, leaving the
  // file unchanged; a malformed interval fails with validateConfig's message.
  const before = fs.readFileSync(path.join(repo, "tumwater.json"), "utf8");
  for (const bad of ["-1", "abc"]) {
    r = await cli(repo, "role", "feature", "--cap", bad);
    assert.equal(r.code, 1, bad);
    assert.match(r.stderr, /maxDailyCostUsdPerRole.feature/);
    assert.equal(fs.readFileSync(path.join(repo, "tumwater.json"), "utf8"), before, `file unchanged on ${bad}`);
  }

  // An exponent spelling like "1e2" is itself a JSON number (100), so it would silently write 100
  // past plainDecimalToJson and checkDailyBudgetUsd alike — exactly the misread the GUI cap drawer
  // now refuses, so the CLI refuses it too, naming the key and leaving the file unchanged. Hex and
  // negative spellings stay on the write path's own refusal.
  for (const bad of ["1e2", "0.5e2"]) {
    r = await cli(repo, "role", "feature", "--cap", bad);
    assert.equal(r.code, 1, bad);
    assert.match(r.stderr, /maxDailyCostUsdPerRole.feature/);
    assert.equal(fs.readFileSync(path.join(repo, "tumwater.json"), "utf8"), before, `file unchanged on ${bad}`);
  }
  for (const bad of ["-1", "2147484", "abc"]) {
    r = await cli(repo, "role", "feature", "--min-run-interval", bad);
    assert.equal(r.code, 1, bad);
    assert.match(r.stderr, /roles\.feature\.minRunIntervalSeconds/);
    assert.equal(fs.readFileSync(path.join(repo, "tumwater.json"), "utf8"), before, `file unchanged on ${bad}`);
  }

  // An exponent spelling like "1e2" is itself a JSON number (100), so it would silently write 100
  // past plainDecimalToJson and validateConfig alike — exactly the misread the GUI interval drawer
  // now refuses, so the CLI refuses it too, naming the key and leaving the file unchanged. Hex and
  // negative spellings stay on the write path's own refusal.
  for (const bad of ["1e2", "0.5e2"]) {
    r = await cli(repo, "role", "feature", "--min-run-interval", bad);
    assert.equal(r.code, 1, bad);
    assert.match(r.stderr, /roles\.feature\.minRunIntervalSeconds/);
    assert.equal(fs.readFileSync(path.join(repo, "tumwater.json"), "utf8"), before, `file unchanged on ${bad}`);
  }

  // The director's cap is refused (it has none) but its min-run-interval is accepted.
  r = await cli(repo, "role", "director", "--cap", "5");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /the director has no daily cap/);
  r = await cli(repo, "role", "director", "--clear-cap");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /the director has no daily cap/);
  r = await cli(repo, "role", "director", "--min-run-interval", "60");
  assert.equal(r.code, 0);
  assert.equal(config().roles.director.minRunIntervalSeconds, 60);

  // An unknown id is refused for both, writing nothing.
  r = await cli(repo, "role", "bogus", "--cap", "5");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /unknown role: bogus/);
  r = await cli(repo, "role", "bogus", "--min-run-interval", "60");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /unknown role: bogus/);

  // Mutually exclusive or inapplicable flags are refused and write nothing.
  r = await cli(repo, "role", "feature", "--clear-cap", "--cap", "5");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /give --clear-cap or --cap, not both/);
  r = await cli(repo, "role", "feature", "--clear-min-run-interval", "--min-run-interval", "60");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /give --clear-min-run-interval or --min-run-interval, not both/);
  // An exponent cap and interval fail their shape checks before any output, --json or not:
  // exit 1, the key named, and no JSON on stdout.
  r = await cli(repo, "role", "feature", "--cap", "1e2", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /maxDailyCostUsdPerRole\.feature/);
  assert.equal(r.stdout, "");
  r = await cli(repo, "role", "feature", "--min-run-interval", "1e2", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /roles\.feature\.minRunIntervalSeconds/);
  assert.equal(r.stdout, "");
  r = await cli(repo, "role", "feature", "--cap", "5", "--min-run-interval", "60");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /cap and min-run-interval writes cannot share one invocation/);
  r = await cli(repo, "role", "feature", "--cap", "5", "--clear-notes");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /notes and cap writes cannot share one invocation/);
  const afterRefusals = fs.readFileSync(path.join(repo, "tumwater.json"), "utf8");
  assert.equal(JSON.parse(afterRefusals).maxDailyCostUsdPerRole, undefined, "no cap write from the refused invocations");
});

test("role --quiet-hours --json acknowledges the write as one JSON object", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role quiet hours json");
  const configPath = path.join(repo, "tumwater.json");
  const readBytes = () => fs.readFileSync(configPath, "utf8");

  // A set prints exactly the acknowledgement object, one document on stdout.
  let r = await cli(repo, "role", "feature", "--quiet-hours", "23:00-07:00", "--json");
  assert.equal(r.code, 0);
  assert.equal(r.stderr, "");
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "set",
    role: "feature",
    key: "quietHoursPerRole.feature",
    status: "set",
    value: "23:00-07:00",
  });
  const setBytes = readBytes();
  assert.equal(JSON.parse(setBytes).quietHoursPerRole.feature, "23:00-07:00", "the window is written");

  // A repeat is a no-op: status `unchanged`, the same value, and the file is byte-identical.
  r = await cli(repo, "role", "feature", "--quiet-hours", "23:00-07:00", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "set",
    role: "feature",
    key: "quietHoursPerRole.feature",
    status: "unchanged",
    value: "23:00-07:00",
  });
  assert.equal(readBytes(), setBytes, "a no-op set writes nothing");

  // A clear prints `cleared` with the removed window; the key is gone.
  r = await cli(repo, "role", "feature", "--clear-quiet-hours", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "clear",
    role: "feature",
    key: "quietHoursPerRole.feature",
    status: "cleared",
    oldValue: "23:00-07:00",
  });
  const clearedBytes = readBytes();
  assert.equal(JSON.parse(clearedBytes).quietHoursPerRole, undefined, "the window is removed");

  // A second clear is a no-op: `not_set`, no oldValue, and the file is byte-identical.
  r = await cli(repo, "role", "feature", "--clear-quiet-hours", "--json");
  assert.equal(r.code, 0);
  const again = JSON.parse(r.stdout) as { command: string; action: string; role: string; key: string; status: string; oldValue?: unknown };
  assert.equal(again.status, "not_set");
  assert.equal(again.oldValue, undefined, "not_set carries no oldValue");
  assert.equal(readBytes(), clearedBytes, "clearing an unset key writes nothing");
});

test("role --cap/--min-run-interval --json acknowledge the write as one JSON object", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role cap interval json");
  // A second instance makes `feature-2` a valid id for the base-role assertion below.
  await cli(repo, "role", "feature", "--instances", "2");
  const configPath = path.join(repo, "tumwater.json");
  const config = () => JSON.parse(fs.readFileSync(configPath, "utf8"));
  const readBytes = () => fs.readFileSync(configPath, "utf8");

  // --cap 25 writes maxDailyCostUsdPerRole.feature with a numeric value.
  let r = await cli(repo, "role", "feature", "--cap", "25", "--json");
  assert.equal(r.code, 0);
  assert.equal(r.stderr, "");
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "set",
    role: "feature",
    key: "maxDailyCostUsdPerRole.feature",
    status: "set",
    value: 25,
  });
  const capBytes = readBytes();
  assert.equal(config().maxDailyCostUsdPerRole.feature, 25, "the cap is written");

  // A repeat is a no-op: status `unchanged`, the same value, byte-identical file.
  r = await cli(repo, "role", "feature", "--cap", "25", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "set",
    role: "feature",
    key: "maxDailyCostUsdPerRole.feature",
    status: "unchanged",
    value: 25,
  });
  assert.equal(readBytes(), capBytes, "a no-op set writes nothing");

  // An instance id names the base role and the same base key.
  r = await cli(repo, "role", "feature-2", "--cap", "10", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "set",
    role: "feature",
    key: "maxDailyCostUsdPerRole.feature",
    status: "set",
    value: 10,
  });
  assert.equal(config().maxDailyCostUsdPerRole.feature, 10);

  // --cap 10 is already the value: `unchanged`, byte-identical.
  r = await cli(repo, "role", "feature", "--cap", "10", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "set",
    role: "feature",
    key: "maxDailyCostUsdPerRole.feature",
    status: "unchanged",
    value: 10,
  });

  // A clear prints `cleared` with the removed cap; the key is gone.
  r = await cli(repo, "role", "feature", "--clear-cap", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "clear",
    role: "feature",
    key: "maxDailyCostUsdPerRole.feature",
    status: "cleared",
    oldValue: 10,
  });
  const capClearedBytes = readBytes();
  assert.equal(config().maxDailyCostUsdPerRole, undefined, "the cap is removed");

  // A second clear is a no-op: `not_set`, no oldValue, byte-identical file.
  r = await cli(repo, "role", "feature", "--clear-cap", "--json");
  assert.equal(r.code, 0);
  const capAgain = JSON.parse(r.stdout) as { status: string; oldValue?: unknown };
  assert.equal(capAgain.status, "not_set");
  assert.equal(capAgain.oldValue, undefined, "not_set carries no oldValue");
  assert.equal(readBytes(), capClearedBytes, "clearing an unset key writes nothing");

  // --min-run-interval 300 writes roles.feature.minRunIntervalSeconds with a numeric value.
  r = await cli(repo, "role", "feature", "--min-run-interval", "300", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "set",
    role: "feature",
    key: "roles.feature.minRunIntervalSeconds",
    status: "set",
    value: 300,
  });
  const intervalBytes = readBytes();
  assert.equal(config().roles.feature.minRunIntervalSeconds, 300, "the interval is written");

  // A repeat is a no-op: `unchanged`, the same value, byte-identical file.
  r = await cli(repo, "role", "feature", "--min-run-interval", "300", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "set",
    role: "feature",
    key: "roles.feature.minRunIntervalSeconds",
    status: "unchanged",
    value: 300,
  });
  assert.equal(readBytes(), intervalBytes, "a no-op set writes nothing");

  // A clear prints `cleared` with the removed count; the key is gone.
  r = await cli(repo, "role", "feature", "--clear-min-run-interval", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "clear",
    role: "feature",
    key: "roles.feature.minRunIntervalSeconds",
    status: "cleared",
    oldValue: 300,
  });
  const intervalClearedBytes = readBytes();
  assert.equal(config().roles.feature.minRunIntervalSeconds, undefined, "the interval is removed");

  // A second clear is a no-op: `not_set`, no oldValue, byte-identical file.
  r = await cli(repo, "role", "feature", "--clear-min-run-interval", "--json");
  assert.equal(r.code, 0);
  const intervalAgain = JSON.parse(r.stdout) as { status: string; oldValue?: unknown };
  assert.equal(intervalAgain.status, "not_set");
  assert.equal(intervalAgain.oldValue, undefined, "not_set carries no oldValue");
  assert.equal(readBytes(), intervalClearedBytes, "clearing an unset key writes nothing");
});

test("the numeric role holds refuse an exponent spelling, naming the key and writing nothing", async () => {
  // The silent misread rejectExponentSpelling exists to stop: JSON.parse reads "1e2" as 100,
  // so `--cap 1e2` would store a $100 cap past both the plain-decimal rewrite and the write
  // path's numeric check. Each numeric hold (cap, min run interval, instances) refuses the
  // spelling before any write, and the message names the config key and the offending value —
  // the same phrasing `config set` and the GUI Settings rows carry (cli-config-commands.test.ts,
  // gui-client-settings.test.ts).
  const repo = makeRepo();
  await initProject(repo, "cli role exponent holds");
  const configPath = path.join(repo, "tumwater.json");
  const before = fs.readFileSync(configPath, "utf8");

  const refusals: Array<[string[], string]> = [
    [
      ["role", "feature", "--cap", "1e2"],
      'maxDailyCostUsdPerRole.feature must be a plain dollar amount like 25, 12.50, or .5 — no +/-, exponent, or hex notation (got "1e2")',
    ],
    [
      ["role", "feature", "--min-run-interval", "1e2"],
      'roles.feature.minRunIntervalSeconds must be a plain second count like 300, 0.5, or .5 — no +/-, exponent, or hex notation (got "1e2")',
    ],
    [
      ["role", "feature", "--instances", "2e1"],
      'roles.feature.instances must be a plain integer from 1 to 8 — no exponent notation (got "2e1")',
    ],
  ];
  for (const [args, message] of refusals) {
    const r = await cli(repo, ...args);
    assert.notEqual(r.code, 0, `${args.join(" ")} is refused`);
    assert.ok(
      r.stderr.includes(`tumwater: ${message}`),
      `${args.join(" ")} refuses with the key-naming message, got: ${r.stderr}`,
    );
  }
  assert.equal(fs.readFileSync(configPath, "utf8"), before, "a refusal writes nothing to tumwater.json");
});
