/** The qa rotation's menu completeness gate: every command token the CLI dispatches belongs on
 * one side or the other — menued in `QA_FLOWS` (src/observer/qa-coverage.ts, the fixed menu the
 * qa prompt's coverage block renders from, so a name outside it can never be suggested,
 * exercised, or recorded) or excluded here with a recorded reason. The two December widenings
 * were hand-maintained enumerations and `tumwater quarantine` — a read-only list read that
 * needs no repo — slipped through both; this scan ties the command table to the menu so the
 * next missed surface fails here instead of leaving the rotation's universe silently short.
 * Flag-shaped aliases (`--version`, `-v`, `--help`, `-h`) stay out of both sides: help.test.ts
 * pins their discoverability and they alias menued commands. The scan also reads the test tree
 * so every covering test a recorded reason cites still exists — a reason pointing at a
 * renamed-or-deleted test is a recorded lie — and that read is what ranks it as a scanner, so
 * it joins POLICY_SCANS in test/affected-tests.ts and the pin's scans list in
 * test/affected-tests.test.ts (INV-DB1). Test-side only, node built-ins, no new dependency. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { reportPolicyOffenders } from "../src/build/policy-offenders.js";
import { DISPATCHED_COMMAND_TOKENS } from "../src/cli.js";
import { QA_FLOWS } from "../src/observer/qa-coverage.js";
import { repoRoot } from "./helpers/repo-root.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));

/** The tokens excluded from the menu, each with its recorded reason. A token joins the menu
 * when qa can exercise it as a flow; it lands here when it is a writer, an interactive session,
 * or a team-operation control the rotation cannot meaningfully run. Quoted keys: `tick` and
 * `land` are the CLI's user-facing tokens, not code names — the retired-name scan reads bare
 * property keys as identifiers (src/cli.ts quotes "land" for the same reason). */
const EXCLUDED: Readonly<Record<string, string>> = {
  start: "alias of the menu's `run` flow — COMMAND_HANDLERS routes both tokens to startCaseRow",
  "tick": "the hidden retired-name alias of history's trail form — test/help.test.ts pins the alias map",
  acp: "an interactive ACP JSON-RPC session, not a CLI flow — test/acp-command.test.ts and smoke:paseo cover it",
  paseo: "a subcommand surface needing --contract — test/cli-paseo.test.ts and smoke:paseo cover it",
  notify: "runs the configured notify hook — a diagnostic that spawns the operator's hook, not a read-only surface",
  archive: "moves finished entries and commits — a writer",
  bug: "a backlog writer — the operator's steering path; qa's charter files bugs by editing BUGS.md",
  plan: "a backlog writer — the operator's steering path; the plan role writes plans",
  wake: "a team-operation control — a marker or action on a running team, meaningless on a scratch checkout",
  abort: "a team-operation control — a marker or action on a running team, meaningless on a scratch checkout",
  pause: "a team-operation control — a marker or action on a running team, meaningless on a scratch checkout",
  resume: "a team-operation control — a marker or action on a running team, meaningless on a scratch checkout",
  stop: "a team-operation control — a marker or action on a running team, meaningless on a scratch checkout",
  restart: "a team-operation control — a marker or action on a running team, meaningless on a scratch checkout",
  reclaim: "a team-operation control — a marker or action on a running team, meaningless on a scratch checkout",
  retire: "a team-operation control needing merged history or role state",
  revert: "a team-operation control needing merged history or role state",
  "land": "a team-operation control needing merged history or role state",
};

/** The non-flag dispatched tokens — the word tokens a typed command can carry. The flag-shaped
 * aliases are the split test/help.test.ts's flagTokens already draws, kept off both sides. */
const nonFlagTokens = (): string[] => DISPATCHED_COMMAND_TOKENS.filter((token) => !token.startsWith("-"));

const POLICY_TITLE = "every dispatched command token is menued or excluded with a recorded reason";

const POLICY_FIX =
  "add the named token to QA_FLOWS in src/observer/qa-coverage.ts, or to the EXCLUDED map " +
  "in test/qa-menu-completeness.test.ts with a recorded reason — a dispatched token belongs to " +
  "one side or the other, never neither";

test(POLICY_TITLE, () => {
  const menu = new Set(QA_FLOWS);
  const hits = nonFlagTokens()
    .filter((token) => !menu.has(token) && !Object.hasOwn(EXCLUDED, token))
    .map((token) => `${token} — in neither QA_FLOWS nor the exclusion map`);
  reportPolicyOffenders(POLICY_TITLE, hits, POLICY_FIX);
  assert.deepEqual(
    hits,
    [],
    `dispatched tokens classified nowhere (menu them or exclude with a reason):\n${hits.join("\n")}`,
  );
});

const STALE_TITLE = "the exclusion map holds no stale key and no key the menu now menus";

const STALE_FIX =
  "drop the stale key from the EXCLUDED map — a key whose token is no longer dispatched, or " +
  "which QA_FLOWS menus now, records an exclusion that no longer holds";

test(STALE_TITLE, () => {
  const live = new Set(nonFlagTokens());
  const menu = new Set(QA_FLOWS);
  const hits: string[] = [];
  for (const key of Object.keys(EXCLUDED)) {
    if (!live.has(key)) hits.push(`${key} — not a dispatched token anymore`);
    else if (menu.has(key)) hits.push(`${key} — QA_FLOWS menus it now`);
  }
  reportPolicyOffenders(STALE_TITLE, hits, STALE_FIX);
  assert.deepEqual(hits, [], `stale exclusion keys (drop them):\n${hits.join("\n")}`);
});

const MENU_TITLE = "every menu name is a live dispatch token or the run (real) variant";

const MENU_FIX =
  "drop the dead name from QA_FLOWS in src/observer/qa-coverage.ts, or land the command it " +
  "names — a menu name the dispatcher does not route is a flow qa can never exercise";

test(MENU_TITLE, () => {
  const live = new Set(nonFlagTokens());
  const hits = QA_FLOWS.filter((flow) => !live.has(flow) && flow !== "run (real)")
    .map((flow) => `${flow} — not a dispatched token`);
  reportPolicyOffenders(MENU_TITLE, hits, MENU_FIX);
  assert.deepEqual(hits, [], `menu names the dispatcher does not route:\n${hits.join("\n")}`);
});

const CITED_TITLE = "every covering test a recorded exclusion reason cites exists";

const CITED_FIX =
  "correct the reason in the EXCLUDED map — a reason citing a test file the tree does not hold " +
  "justifies an exclusion with coverage that is not there";

test(CITED_TITLE, () => {
  const root = repoRoot(TEST_DIR);
  const listed = new Set(fs.readdirSync(path.join(root, "test")));
  const cited = new Set<string>();
  for (const reason of Object.values(EXCLUDED)) {
    for (const match of reason.matchAll(/\btest\/([\w.-]+\.test\.ts)\b/g)) {
      if (match[1] !== undefined) cited.add(match[1]);
    }
  }
  const hits = [...cited]
    .filter((file) => !listed.has(file))
    .map((file) => `test/${file} — cited by a recorded reason but missing from test/`);
  reportPolicyOffenders(CITED_TITLE, hits, CITED_FIX);
  assert.deepEqual(hits, [], `recorded reasons citing missing tests:\n${hits.join("\n")}`);
});
