/** Pins paseo-plugin/OVERVIEW.md — the listing the Paseo registry shows every user — to the
 * code that emits each of its machine-checkable claims, so a changed tool list, control verb,
 * Paseo floor, badge label, page-worthy event kind or update-check command breaks a named case
 * instead of silently stale-ing the registry listing. Emitters measured: PASEO_AGENT_TOOLS in
 * src/paseo/paseo-tools.ts; PASEO_CONTROL_ACTIONS in src/paseo/paseo-control.ts; the manifest's
 * requirements.paseo in paseo-plugin/paseo-plugin.json; buildStatusRow's badges over fixture
 * PaseoStatusFacts (the stateBadge/badgesFor labels) in src/paseo/paseo-status.ts;
 * NOTIFY_EVENT_TYPES in src/events/event-notify.ts with PASEO_NOTIFY_TEST_EVENT_TYPE and
 * isPaseoNotifyWorthy in src/paseo/paseo-notify-line.ts; and checkTumwaterForUpdate's argv in
 * paseo-plugin/shared/provider-update.ts behind the installation members in
 * paseo-plugin/server/provider.ts. Standalone — no sibling series. test/paseo-plugin.test.ts
 * pins the manifest floor, the contract schemas, the registered tool names and the control
 * actions against the code but never reads OVERVIEW.md's own claims; this file pins the doc
 * side and the doc-to-emitter link, and re-pins none of those checks. Every expected value
 * derives from the fixture's own facts or the emitter's exported list — never from the
 * emitter's rendered output. Tests only; no behavior change. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { collapsedDocText, quotedClaim } from "./helpers/doc-claims.js";
import { PASEO_AGENT_TOOLS } from "../src/paseo/paseo-tools.js";
import { PASEO_CONTROL_ACTIONS } from "../src/paseo/paseo-control.js";
import { buildStatusRow } from "../src/paseo/paseo-status.js";
import { statusFacts } from "./helpers/paseo-status-facts.js";
import { TUMWATER_FLOOR } from "../paseo-plugin/shared/contract.js";
import { NOTIFY_EVENT_TYPES } from "../src/events/event-notify.js";
import {
  PASEO_NOTIFY_TEST_EVENT_TYPE,
  isPaseoNotifyWorthy,
} from "../src/paseo/paseo-notify-line.js";
import {
  checkTumwaterForUpdate,
  type TumwaterVersionRunner,
} from "../paseo-plugin/shared/provider-update.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const PLUGIN = path.join(ROOT, "paseo-plugin");
const OVERVIEW = collapsedDocText(`${PLUGIN}/OVERVIEW.md`);

/** The number words the doc's count claims can spell; the index is the emitter's list length,
 * so a tool list that grows or shrinks fails the doc's count word by name. */
const NUMBER_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
];

// --- the registry listing's tool pair ---

test("the listing's tools are PASEO_AGENT_TOOLS, in order, with their descriptions", () => {
  const claim = quotedClaim(
    OVERVIEW,
    "the four-tools sentence",
    /gives it (\w+) tools: ([^.]+)\./u,
  );
  const countWord = claim[1] ?? "";
  assert.equal(countWord, NUMBER_WORDS[PASEO_AGENT_TOOLS.length]);
  const items = (claim[2] ?? "").split(",").map((item) => item.trim());
  assert.equal(items.length, PASEO_AGENT_TOOLS.length);
  for (const [index, name] of PASEO_AGENT_TOOLS.entries()) {
    const item = items[index] ?? "";
    // The name's tokens after the tumwater_ family prefix, each carried by the doc's matching
    // description in order: a renamed tool's token is missing, a dropped or added description
    // fails the count, and a reordered list fails the token order.
    let from = 0;
    for (const token of name.split("_").slice(1)) {
      const at = item.indexOf(token, from);
      assert.ok(
        at >= 0,
        `the doc's tool ${index + 1} "${item}" does not carry ${name}'s "${token}" in order`,
      );
      from = at + token.length;
    }
  }
});

// --- the dashboard panel's verbs and the Answer button ---

test("the panel's verbs plus the Answer button equal PASEO_CONTROL_ACTIONS", () => {
  const panel = quotedClaim(
    OVERVIEW,
    "the panel sentence",
    /Adds a panel to the dashboard that ([^;]+);/u,
  );
  const verbs = (panel[1] ?? "")
    .replace(/ the team$/u, "")
    .split(/,\s*|\s+and\s+/u)
    .map((word) => word.trim().toLowerCase());
  const answer = quotedClaim(OVERVIEW, "the Answer-button sentence", /carries an (\w+) button/u);
  const words = [...verbs, (answer[1] ?? "").toLowerCase()];
  // Both ways: every action is the stem of exactly one doc word (a renamed or added action the
  // doc does not carry fails), and every doc word stems from an action (a verb the emitter
  // does not run fails).
  for (const action of PASEO_CONTROL_ACTIONS) {
    const carriers = words.filter((word) => word.startsWith(action));
    assert.equal(
      carriers.length,
      1,
      `the doc carries ${carriers.length} words for the control action "${action}"`,
    );
  }
  for (const word of words) {
    const actions = PASEO_CONTROL_ACTIONS.filter((action) => word.startsWith(action));
    assert.ok(
      actions.length > 0,
      `the doc's panel word "${word}" names no PASEO_CONTROL_ACTIONS action`,
    );
  }
  assert.equal(words.length, PASEO_CONTROL_ACTIONS.length);
});

// --- the Paseo floor ---

test("the doc's Paseo floor equals the manifest's requirements.paseo", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(PLUGIN, "paseo-plugin.json"), "utf8"),
  ) as { requirements: { paseo: string } };
  const requirement = /^>=(\d+\.\d+\.\d+)$/u.exec(manifest.requirements.paseo);
  assert.ok(
    requirement !== null,
    `the manifest's requirements.paseo "${manifest.requirements.paseo}" is not a ">=x.y.z" floor`,
  );
  const claim = quotedClaim(OVERVIEW, "the floor sentence", /Paseo (\S+) or later/u);
  assert.equal(claim[1], requirement[1]);
});

// --- the tumwater floor ---

test("OVERVIEW.md and README.md name the tumwater floor the plugin's contract needs", () => {
  const overview = quotedClaim(OVERVIEW, "the tumwater floor sentence", /Tumwater (\S+) or later/u);
  assert.equal(overview[1], TUMWATER_FLOOR);
  const readme = quotedClaim(collapsedDocText(`${PLUGIN}/README.md`), "the README's tumwater floor", /tumwater (\d\S*) or later/u);
  assert.equal(readme[1], TUMWATER_FLOOR);
  // The floor is a release that exists: never above the version main carries.
  const main = (JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as { version: string }).version;
  const parts = (v: string): number[] => v.split(".").map(Number);
  const [floor, current] = [parts(TUMWATER_FLOOR), parts(main)];
  const cmp = floor.map((n, i) => n - (current[i] ?? 0)).find((d) => d !== 0) ?? 0;
  assert.ok(cmp <= 0, `the floor ${TUMWATER_FLOOR} is above main's version ${main}`);
});

// --- the workspace-row state words ---

test("the workspace-row sentence names exactly the badge labels buildStatusRow emits", () => {
  const running = buildStatusRow(statusFacts({ state: "running" }));
  const paused = buildStatusRow(statusFacts({ paused: true }));
  const down = buildStatusRow(statusFacts({ state: "down" }));
  const asking = buildStatusRow(statusFacts({ state: "running", questions: 3 }));
  // The questions badge's label carries the fixture's own count; the doc writes the count as
  // the placeholder N, so the expected doc phrase derives from the emitted label.
  const questionLabel = asking.badges
    .map((badge) => badge.label)
    .find((label) => label.endsWith("open questions"));
  assert.ok(
    questionLabel !== undefined,
    "the open-questions fixture emits no open-questions badge",
  );
  const expected = [
    ...new Set([
      ...running.badges.map((badge) => badge.label),
      ...paused.badges.map((badge) => badge.label),
      ...down.badges.map((badge) => badge.label),
      questionLabel.replace(/\d+/u, "N"),
    ]),
  ].sort();
  const list = quotedClaim(
    OVERVIEW,
    "the workspace-row sentence",
    /workspace row — (.+?) — and/u,
  )[1] ?? "";
  const words = list
    .split(/,\s+or\s+|,\s*|\s+or\s+/u)
    .map((word) => word.replaceAll("`", "").trim())
    .sort();
  assert.deepEqual(words, expected);
});

// --- the notification-trigger list ---

/** Each page-worthy event kind's family in the doc's trigger sentence: the phrase the sentence
 * must carry for that kind to be covered. The keys must equal the emitter's allowlist plus the
 * notify-test type, both ways. */
const NOTIFY_FAMILIES: Record<string, string> = {
  budget_warning: "budget limit",
  role_cap_warning: "budget limit",
  budget_paused: "budget limit",
  budget_fallback: "budget limit",
  role_streak_paused: "pauses a role",
  role_cap_paused: "pauses a role",
  disk_low: "runs low on disk",
  rate_limit_hold: "a provider hold opens",
  main_red_hold: "main is red",
  remote_ci_failed: "remote CI fails",
  merge_failed: "a merge fails",
  review_dropped: "a review is dropped",
  restart_blocked: "an update is blocked",
  question_posted: "posts a question",
  entry_refused: "a refusal merges",
  github_issues_unavailable: "the issues mirror goes dark",
  supervisor_exit: "goes down",
  [PASEO_NOTIFY_TEST_EVENT_TYPE]: "a notify test",
};

test("the notification-trigger sentence covers every notify-worthy kind's family", () => {
  assert.deepEqual(
    Object.keys(NOTIFY_FAMILIES).sort(),
    [...NOTIFY_EVENT_TYPES, PASEO_NOTIFY_TEST_EVENT_TYPE].sort(),
  );
  const sentence = quotedClaim(
    OVERVIEW,
    "the notification sentence",
    /Sends a notification when(.+?); Paseo can mute/u,
  )[1] ?? "";
  for (const [kind, family] of Object.entries(NOTIFY_FAMILIES)) {
    assert.ok(isPaseoNotifyWorthy(kind), `${kind} is no longer notify-worthy on the Paseo route`);
    assert.ok(
      sentence.includes(family),
      `the trigger sentence no longer covers ${kind} — its family "${family}" is gone`,
    );
  }
});

// --- the update check ---

test("the update-check claim equals the argv checkTumwaterForUpdate runs, with no update member", async () => {
  const calls: Array<{ command: string; args: string[] }> = [];
  const runner: TumwaterVersionRunner = {
    async run(command, args) {
      calls.push({ command, args });
      return { stdout: JSON.stringify("999.0.0") };
    },
  };
  const check = await checkTumwaterForUpdate(runner, "1.0.0");
  assert.equal(check.status, "available");
  assert.equal(calls.length, 1);
  const call = calls[0] ?? { command: "", args: [] };
  const claim = quotedClaim(
    OVERVIEW,
    "the update-check sentence",
    /Asks npm for the newest published (\w+) version with `([^`]+)`/u,
  );
  // The doc's package name is the argv's package, and its backticked command is the argv's
  // command plus its first argument: a changed argv the doc does not carry fails both.
  assert.equal(claim[1], call.args[1]);
  assert.equal(claim[2], `${call.command} ${call.args[0]}`);
  // The doc's "never installs or updates software itself" claim matches the provider's member
  // set: the installation section answers with inspect and checkForUpdates and wires no update
  // member (server/provider.ts touches the SDK, so the suite reads it as text, the way
  // test/paseo-plugin.test.ts reads the manifest).
  const never = quotedClaim(
    OVERVIEW,
    "the never-installs sentence",
    /The plugin never ([a-z ]+) itself/u,
  )[1] ?? "";
  assert.match(never, /installs/u);
  assert.match(never, /updates/u);
  const provider = fs.readFileSync(path.join(PLUGIN, "server", "provider.ts"), "utf8");
  assert.match(provider, /inspect:/u);
  assert.match(provider, /checkForUpdates:/u);
  assert.doesNotMatch(
    provider,
    /(^|\n)\s*(?:async\s+)?update\s*[:(]/u,
    "server/provider.ts grew an update member — the plugin installs or updates software",
  );
});
