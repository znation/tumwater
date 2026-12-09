import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { defaultConfig, slotCount } from "../src/config/config.js";
import { validateConfig } from "../src/config/config-validation.js";
import { planBacklogTarget, CLAIM_IDLE_MAX_MS } from "../src/scheduling/claims.js";
import { DEFAULT_INSTANCES, runnerIds, instancePauseKey } from "../src/roles/runner-ids.js";
import { roleLabel } from "../src/roles/role-labels.js";
import { runEventMessage } from "../src/events/event-format-run.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { PIN_STALE_MS } from "../src/doctor/doctor-contention-checks.js";
import { DAY_MS, HOUR_MS } from "../src/text/datetime.js";
import type { HarnessEvent } from "../src/events/events.js";
import type { TumwaterConfig } from "../src/config/config-schema.js";

/** docs/how-it-works.md's Scheduling prose claims — the guard that keeps the operator
 * guide's description of instances, workspaces and the plan backlog target from drifting
 * from the scheduler. Each test extracts the quoted claim from the prose with a named
 * regex (over whitespace-flattened text, so a rewrap does not fail the case) and compares
 * it against the imported code's answer, never by recomputing an expected value from the
 * code under test. A failure names the doc phrase it pinned, so the stale sentence points
 * at itself. */

const DOC = fileURLToPath(new URL("../../docs/how-it-works.md", import.meta.url));
const docText = fs.readFileSync(DOC, "utf8").replace(/\s+/g, " ");
const ADMIT = fileURLToPath(new URL("../../src/scheduling/admit.ts", import.meta.url));

/** Find one quoted claim in the prose; the failure names the phrase so a moved sentence
 * fails pointing at itself. */
function quoted(label: string, re: RegExp): RegExpMatchArray {
  const match = docText.match(re);
  assert.ok(match, `${label}: the doc does not say this here — the sentence moved`);
  return match;
}

/** The default config with `roles.feature.instances` set, for the code-side comparisons. */
function withFeatureInstances(instances: number): TumwaterConfig {
  const config = defaultConfig();
  return { ...config, roles: { ...config.roles, feature: { enabled: true, ...config.roles.feature, instances } } };
}

test("the workspace pool's default quotes the maxConcurrent + 1 the code computes", () => {
  const match = quoted(
    "docs/how-it-works.md: default `maxConcurrent` + 1",
    /default `maxConcurrent` \+ (\d+)\)/,
  );
  const offset = Number(match[1]);
  assert.equal(slotCount({ maxConcurrent: 6 }) - 6, offset,
    "slotCount's default offset: code says a different default than the doc's formula");
  assert.equal(slotCount(defaultConfig()), defaultConfig().maxConcurrent + offset);
  assert.equal(slotCount({ maxConcurrent: 6, worktreeSlots: 4 }), 4,
    "an explicit worktreeSlots must win over the formula");
});

test("the plan target quotes instances(feature) + 1, 4 at the default", () => {
  const match = quoted(
    "docs/how-it-works.md: `instances(feature) + 1` eligible plans ahead (4 at the default)",
    /`instances\(feature\) \+ 1` eligible plans ahead \((\d+) at the default\)/,
  );
  assert.equal(planBacklogTarget(defaultConfig()), Number(match[1]),
    "planBacklogTarget at the default: code answers a different number than the doc quotes");
  assert.equal(planBacklogTarget(withFeatureInstances(1)), 2,
    "an instances: 1 team keeps two plans ahead");
});

test("the instance range (1-8) and default 3 match DEFAULT_INSTANCES and the config gate", () => {
  const match = quoted(
    "docs/how-it-works.md: (1-8, default 3; set 1 for a single runner)",
    /\(1\u2013(\d+), default (\d+); set 1 for a single runner\)/,
  );
  const high = Number(match[1]);
  assert.equal(DEFAULT_INSTANCES, Number(match[2]),
    "DEFAULT_INSTANCES: code says a different default than the doc quotes");

  /** Does a config naming this many feature instances pass the validation gate? */
  function instancesLoad(n: number): boolean {
    const raw = {
      ...defaultConfig(),
      roles: { ...defaultConfig().roles, feature: { enabled: true, instances: n } },
    };
    try {
      validateConfig(raw);
      return true;
    } catch {
      return false;
    }
  }
  assert.equal(instancesLoad(high), true, `instances: ${high} must load (the doc's range high)`);
  assert.equal(instancesLoad(high + 1), false, `instances: ${high + 1} must be refused`);
  assert.equal(instancesLoad(1), true, "instances: 1 must load");
  assert.equal(instancesLoad(0), false, "instances: 0 must be refused");
});

test("above 1 instance tumwater keeps twice as many runner ids", () => {
  quoted(
    "docs/how-it-works.md: above 1 tumwater keeps up to twice as many runners",
    /above 1 tumwater keeps up to twice as many runners/,
  );
  const featureIds = runnerIds(defaultConfig()).filter(
    (id) => id === "feature" || id.startsWith("feature-"),
  );
  assert.deepEqual(featureIds, [
    "feature", "feature-2", "feature-3", "feature-4", "feature-5", "feature-6",
  ], "the default config's feature runner ids");
  assert.deepEqual(
    runnerIds(withFeatureInstances(1)).filter(
      (id) => id === "feature" || id.startsWith("feature-"),
    ),
    ["feature"],
    "instances: 1 keeps only the bare id",
  );
});

test("the display label and the instance-1 pause key match the code", () => {
  const label = quoted(
    "docs/how-it-works.md: (shown as `feature #2`)",
    /\(shown as `([a-z]+ #\d+)`\)/,
  )[1];
  assert.equal(roleLabel("feature-2"), label,
    "roleLabel of feature-2: code labels it differently than the doc quotes");

  const pauseKey = quoted(
    "docs/how-it-works.md: instance 1's pause shows as `feature-1`",
    /instance 1's pause shows as `([a-z]+-\d+)`/,
  )[1];
  assert.equal(instancePauseKey(defaultConfig(), "feature"), pauseKey,
    "instancePauseKey at the default: code keys the pause differently than the doc quotes");
  assert.equal(instancePauseKey(withFeatureInstances(1), "feature"), "feature",
    "instances: 1 keeps the bare id as its pause key");
});

test("the claim-idle release quotes 24 h and CLAIM_IDLE_MAX_MS", () => {
  const hours = Number(
    quoted(
      "docs/how-it-works.md: or it sits idle past 24 h",
      /or it sits idle past (\d+) h/,
    )[1],
  );
  assert.equal(CLAIM_IDLE_MAX_MS / HOUR_MS, hours,
    "CLAIM_IDLE_MAX_MS: code says a different idle horizon than the doc quotes");
  assert.equal(CLAIM_IDLE_MAX_MS, DAY_MS, "the release horizon is one day");
  assert.match(docText, /has sat idle past `CLAIM_IDLE_MAX_MS`/,
    "the doctor clause must name the constant the code exports");
});

test("the wake and settle texts match the code", () => {
  const match = quoted(
    "docs/how-it-works.md: wakes as `woke (leftover)`",
    /wakes as `woke \(([a-z]+)\)`/,
  );
  assert.equal(
    runEventMessage({ type: "wake", reason: match[1] } as unknown as HarnessEvent),
    `woke (${match[1]})`,
    "runEventMessage on a wake event: code formats it differently than the doc quotes",
  );

  quoted(
    "docs/how-it-works.md: settles a skipped instance as `no free entry`",
    /settles a skipped instance as `no free entry`/,
  );
  const admit = fs.readFileSync(ADMIT, "utf8");
  assert.ok(admit.includes('"no free entry"'),
    "the settle literal the doc quotes is gone from src/scheduling/admit.ts");
});

test("the doctor row names the doc quotes exist, and the stale-pin clause is a day", () => {
  quoted(
    "docs/how-it-works.md: `tumwater doctor`'s \"workspaces\" row",
    /doctor`'s "workspaces" row sums the last 24 h/,
  );
  quoted(
    "docs/how-it-works.md: `tumwater doctor`'s `parallel instances` check",
    /doctor`'s `parallel instances` check warns/,
  );
  assert.ok(DOCTOR_CHECK_NAMES.includes("workspaces"),
    "DOCTOR_CHECK_NAMES lost the \"workspaces\" row the doc quotes");
  assert.ok(DOCTOR_CHECK_NAMES.includes("parallel instances"),
    "DOCTOR_CHECK_NAMES lost the \"parallel instances\" row the doc quotes");

  quoted(
    "docs/how-it-works.md: pinned longer than a day by a run that never resumed",
    /pinned longer than a day by a run that never resumed is the doctor's `workspaces` row/,
  );
  assert.equal(PIN_STALE_MS, DAY_MS,
    "the doctor's stale-pin clause: code says a different horizon than the doc's \"a day\"");
});
