// Pins docs/glossary.md's "## Older names" section's machine-checkable tables — the Commands
// hidden aliases, the Config keys renames and their doctor/validation claims, the Role ids
// legacy map and the Event log legacy names — to the exported code that keeps the old names
// working. A table row that drifts from the code fails its case naming the doc row and the code
// value. The aliases' behavior is tested in test/cli-doc.test.ts, test/config-aliases.test.ts,
// test/legacy-role-ids.test.ts and test/event-legacy.test.ts; this file only pins the doc.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { HIDDEN_COMMAND_ALIASES } from "../src/cli/cli-help.js";
import { HISTORY_RESULT_FLAG_NAMES, parseHistoryResultClass } from "../src/history/history-data.js";
import { canonicalConfigKey, normalizeConfigKeys } from "../src/config/config-aliases.js";
import { checkKnownKeys } from "../src/config/config-field-checks.js";
import { TOP_LEVEL_KEYS } from "../src/config/config-schema.js";
import { resolvedBackendConfig } from "../src/config/config-views.js";
import { LEGACY_ROLE_IDS, canonicalRoleId } from "../src/roles/legacy-role-ids.js";
import { canonicalEventType, normalizeLegacyEvent } from "../src/events/event-legacy.js";
import { TUMWATER_SOURCE } from "../src/events/events.js";
import { checkConfigKeyNames } from "../src/doctor/doctor-checks.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const GLOSSARY = fs.readFileSync(path.join(ROOT, "docs/glossary.md"), "utf8");

interface OlderNameRow {
  old: string;
  current: string;
  accepted: string;
}

/** One `### ` sub-table of the "## Older names" section as its three-cell rows, failing by name
 * when the table is gone or holds no rows. */
function olderNames(table: string): OlderNameRow[] {
  const lines = GLOSSARY.split("\n");
  const start = lines.findIndex((l) => l.trim() === `### ${table}`);
  assert.ok(start >= 0, `docs/glossary.md must have a '### ${table}' table under '## Older names'`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if ((lines[i] ?? "").startsWith("#")) {
      end = i;
      break;
    }
  }
  const rows: OlderNameRow[] = [];
  for (const line of lines.slice(start + 1, end)) {
    const m = /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|$/.exec(line);
    if (m && m[1] !== "Older name" && !(m[1] ?? "").startsWith("---"))
      rows.push({ old: m[1] as string, current: m[2] as string, accepted: m[3] as string });
  }
  assert.ok(rows.length > 0, `docs/glossary.md's '### ${table}' table must have rows`);
  return rows;
}

/** The row whose Older name cell carries `marker`, failing by name when it is gone. */
function namedRow(rows: OlderNameRow[], table: string, marker: string): OlderNameRow {
  const found = rows.find((r) => r.old.includes(marker));
  assert.ok(
    found !== undefined,
    `docs/glossary.md's '${table}' table must have a row whose Older name carries ${JSON.stringify(marker)}`,
  );
  return found as OlderNameRow;
}

/** The backticked fragments of a cell, in order. */
function codeSpans(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1] as string);
}

/** The first backticked fragment of a cell. */
function firstSpan(text: string): string {
  const span = codeSpans(text)[0];
  assert.ok(span !== undefined, `the cell ${JSON.stringify(text)} must backtick a name`);
  return span as string;
}

/** One legacy event line normalized to today's names. */
function normalized(ev: Record<string, unknown>): Record<string, unknown> {
  return normalizeLegacyEvent(ev);
}

/** A src file's text, failing by name when the file is gone. */
function source(rel: string): string {
  const p = path.join(ROOT, rel);
  assert.ok(fs.existsSync(p), `the repo must contain ${rel}`);
  return fs.readFileSync(p, "utf8");
}

test("docs-glossary Older names: the Commands table's hidden aliases equal HIDDEN_COMMAND_ALIASES", () => {
  const rows = olderNames("Commands");
  assert.equal(rows.length, 3, "docs/glossary.md's Commands table must hold the three alias rows");
  const fromCommand = (cell: string): string => {
    const m = /`tumwater (\S+)/.exec(cell);
    assert.ok(m !== null, `the cell ${JSON.stringify(cell)} must start with \`tumwater <command>\``);
    return (m as RegExpExecArray)[1] as string;
  };
  const runAliasRow = namedRow(rows, "Commands", "`tumwater run");
  const historyAliasRow = namedRow(rows, "Commands", "`tumwater tick");
  const resultFlagRow = namedRow(rows, "Commands", "--result changes");
  for (const r of [runAliasRow, historyAliasRow, resultFlagRow])
    assert.ok(
      r.accepted.includes("yes, as a hidden alias"),
      `docs/glossary.md's Commands row ${JSON.stringify(r.old)} must say "yes, as a hidden alias"`,
    );
  // The two command renames equal HIDDEN_COMMAND_ALIASES, both directions.
  const docAliases: Record<string, string> = {
    [fromCommand(runAliasRow.old)]: fromCommand(runAliasRow.current),
    [fromCommand(historyAliasRow.old)]: fromCommand(historyAliasRow.current),
  };
  assert.deepEqual(
    docAliases,
    { ...HIDDEN_COMMAND_ALIASES },
    `docs/glossary.md's Commands hidden-alias rows must equal HIDDEN_COMMAND_ALIASES — ` +
      `the code says ${JSON.stringify(HIDDEN_COMMAND_ALIASES)}, the doc says ${JSON.stringify(docAliases)}`,
  );
  // The flag row: `--result changes` reads `--result merged`, both spellings one class.
  assert.ok(
    resultFlagRow.current.includes(HISTORY_RESULT_FLAG_NAMES.changes),
    `docs/glossary.md's '--result changes' row must name HISTORY_RESULT_FLAG_NAMES.changes ` +
      `(${JSON.stringify(HISTORY_RESULT_FLAG_NAMES.changes)}) as the current spelling`,
  );
  const changes = parseHistoryResultClass("changes");
  assert.equal(changes, "changes", `parseHistoryResultClass must read "changes" as the changes class`);
  assert.equal(
    parseHistoryResultClass(HISTORY_RESULT_FLAG_NAMES.changes),
    changes,
    `parseHistoryResultClass must map both ${JSON.stringify("changes")} and ` +
      `${JSON.stringify(HISTORY_RESULT_FLAG_NAMES.changes)} to the same class`,
  );
});

test("docs-glossary Older names: the Config keys table's renames equal canonicalConfigKey", () => {
  const rows = olderNames("Config keys");
  const expectedOldKeys = [
    "customLoops",
    "minTickIntervalSeconds",
    "tickTimeoutSeconds",
    "landBatchMax",
    "maintenancePerWorkLanding",
    "agent",
    "agents",
    "agentBin",
  ];
  assert.equal(
    rows.length,
    expectedOldKeys.length,
    `docs/glossary.md's Config keys table must hold the ${expectedOldKeys.length} rows`,
  );
  for (const oldKey of expectedOldKeys) {
    const r = namedRow(rows, "Config keys", `\`${oldKey}\``);
    const current = firstSpan(r.current);
    const mapped = canonicalConfigKey(oldKey);
    if (mapped === oldKey) {
      // Not a tracked rename: checkConfigKeyNames warns only over the rename table, so the row
      // must not claim doctor names it.
      assert.ok(
        !r.accepted.includes("tumwater doctor"),
        `docs/glossary.md's Config keys '${oldKey}' row claims "tumwater doctor names the rename", ` +
          `but ${JSON.stringify(oldKey)} is not a tracked rename (canonicalConfigKey returns it ` +
          `unchanged) and checkConfigKeyNames warns only over CONFIG_KEY_RENAMES`,
      );
    } else {
      assert.equal(
        mapped,
        current,
        `docs/glossary.md's Config keys '${oldKey}' row must name the key canonicalConfigKey ` +
          `maps to — the code says ${JSON.stringify(mapped)}, the doc row says ${JSON.stringify(current)}`,
      );
      assert.ok(
        r.accepted.includes("tumwater doctor"),
        `docs/glossary.md's Config keys '${oldKey}' row is a tracked rename, so checkConfigKeyNames ` +
          `warns over it and its cell must claim doctor names the rename`,
      );
      // The old name really loads: normalizeConfigKeys moves the value to the current name.
      const moved = normalizeConfigKeys({ [oldKey]: "sentinel" });
      const rawObj = moved.raw as Record<string, unknown>;
      assert.ok(!Object.hasOwn(rawObj, oldKey), `normalizeConfigKeys must drop the old key '${oldKey}'`);
      assert.equal(
        rawObj[current],
        "sentinel",
        `normalizeConfigKeys must read '${oldKey}' as '${current}'`,
      );
      assert.ok(
        moved.renamed.includes(`${oldKey} → ${current}`),
        `normalizeConfigKeys must report the rename '${oldKey} → ${current}', got ${JSON.stringify(moved.renamed)}`,
      );
    }
  }
  // The minTickIntervalSeconds row also covers the roles.<id> scope.
  const intervalRow = namedRow(rows, "Config keys", "`minTickIntervalSeconds`");
  assert.ok(
    intervalRow.old.includes("roles.<id>"),
    `docs/glossary.md's minTickIntervalSeconds row must say it covers the roles.<id> scope too`,
  );
  assert.equal(
    canonicalConfigKey("roles.qa.minTickIntervalSeconds"),
    "roles.qa.minRunIntervalSeconds",
    `canonicalConfigKey must map roles.<id>.minTickIntervalSeconds into the role scope`,
  );
  const roleMoved = normalizeConfigKeys({ roles: { qa: { minTickIntervalSeconds: 5 } } }); // retired-name-ok: legacy config key read from old files
  const roles = (roleMoved.raw as Record<string, unknown>).roles as Record<string, unknown>;
  assert.equal(
    (roles.qa as Record<string, unknown>).minRunIntervalSeconds,
    5,
    `normalizeConfigKeys must read roles.qa's minTickIntervalSeconds as minRunIntervalSeconds`,
  );
});

test("docs-glossary Older names: the Config keys `agent` row matches checkKnownKeys's retired-key suffix", () => {
  const rows = olderNames("Config keys");
  const agentRow = namedRow(rows, "Config keys", "`agent`");
  assert.ok(agentRow.accepted.startsWith("no"), `docs/glossary.md's agent row must claim "no"`);
  assert.ok(agentRow.current.includes("backend"), `docs/glossary.md's agent row must name backend`);
  assert.ok(
    !TOP_LEVEL_KEYS.includes("agent"),
    `TOP_LEVEL_KEYS must not list "agent" — the row promises the key fails the load`,
  );
  const problems: string[] = [];
  checkKnownKeys({ agent: "pi" }, TOP_LEVEL_KEYS, "tumwater.json", problems);
  assert.equal(problems.length, 1, `checkKnownKeys must report the agent key once, got ${JSON.stringify(problems)}`);
  assert.ok(
    problems[0]?.includes('"agent" is retired, write "backend"'),
    `checkKnownKeys must carry the retired-agent suffix the doc row promises, got ${JSON.stringify(problems[0])}`,
  );
});

test("docs-glossary Older names: checkConfigKeyNames warns over a tracked rename, not agentBin/piArgs", () => {
  const dir = tmpdir("docs-glossary-older-names-");
  try {
    fs.writeFileSync(path.join(dir, "tumwater.json"), JSON.stringify({ customLoops: [] }));
    const renamed = checkConfigKeyNames(dir);
    assert.equal(
      renamed.level,
      "warn",
      `checkConfigKeyNames must warn over a file spelling a tracked rename by its old name, got ${JSON.stringify(renamed)}`,
    );
    assert.ok(
      renamed.detail.includes("customLoops → customRoles"),
      `checkConfigKeyNames's warning must name the rename, got ${JSON.stringify(renamed.detail)}`,
    );
    fs.writeFileSync(path.join(dir, "tumwater.json"), JSON.stringify({ agentBin: "pi", piArgs: [] }));
    const legacy = checkConfigKeyNames(dir);
    assert.equal(
      legacy.level,
      "ok",
      `checkConfigKeyNames must not warn over agentBin/piArgs — no doctor check names that rename, got ${JSON.stringify(legacy)}`,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("docs-glossary Older names: the both-set refusal sentence matches normalizeConfigKeys's problems", () => {
  const sentences = GLOSSARY.split("\n").filter((l) => l.trim().startsWith("A config file that sets both"));
  assert.equal(
    sentences.length,
    1,
    `docs/glossary.md must carry the both-names refusal sentence exactly once, found ${sentences.length}`,
  );
  const pairs: readonly (readonly [string, string])[] = [
    ["customLoops", "customRoles"],
    ["landBatchMax", "mergeBatchMax"],
    ["agents", "backends"],
  ];
  for (const [oldKey, currentKey] of pairs) {
    const both = normalizeConfigKeys({ [oldKey]: 1, [currentKey]: 2 });
    assert.equal(
      both.problems.length,
      1,
      `normalizeConfigKeys must refuse a file setting both ${oldKey} and ${currentKey}, got ${JSON.stringify(both.problems)}`,
    );
    assert.ok(
      both.problems[0]?.includes(oldKey) && both.problems[0]?.includes(currentKey),
      `the both-set problem must name both spellings, got ${JSON.stringify(both.problems[0])}`,
    );
  }
});

test("docs-glossary Older names: the agentBin/piArgs row describes the read-as path, not doctor", () => {
  const rows = olderNames("Config keys");
  const r = namedRow(rows, "Config keys", "`agentBin`");
  assert.ok(
    !r.accepted.includes("tumwater doctor"),
    `docs/glossary.md's agentBin/piArgs row must not claim doctor names the rename — no doctor ` +
      `check names it (checkConfigKeyNames warns only over the rename table)`,
  );
  assert.ok(
    r.accepted.includes("read as the pi backend's bin/args"),
    `docs/glossary.md's agentBin/piArgs row must say the old names load as the pi backend's bin/args`,
  );
  assert.ok(
    r.accepted.includes("refused"),
    `docs/glossary.md's agentBin/piArgs row must say a file setting both spellings is refused`,
  );
  // The code behind the cell: resolvedBackendConfig reads the old names as the pi backend's
  // bin/args when the new form leaves a field absent.
  const pi = resolvedBackendConfig({ agentBin: "/opt/pi", piArgs: ["--verbose"] }, "pi");
  assert.equal(pi.bin, "/opt/pi", `resolvedBackendConfig must read agentBin as the pi backend's bin`);
  assert.deepEqual(pi.args, ["--verbose"], `resolvedBackendConfig must read piArgs as the pi backend's args`);
  // ...and a file setting both spellings is refused, naming the current spelling.
  const agents = source("src/config/config-validation-agents.ts");
  assert.ok(
    agents.includes("agentBin and backends.pi.bin set the same value — keep one (backends.pi.bin is the current spelling"),
    `src/config/config-validation-agents.ts must refuse agentBin beside backends.pi.bin naming the current spelling`,
  );
  assert.ok(
    agents.includes("piArgs and backends.pi.args set the same value — keep one (backends.pi.args is the current spelling"),
    `src/config/config-validation-agents.ts must refuse piArgs beside backends.pi.args naming the current spelling`,
  );
});

test("docs-glossary Older names: the Role ids table equals LEGACY_ROLE_IDS", () => {
  const rows = olderNames("Role ids and titles");
  assert.equal(rows.length, 4, "docs/glossary.md's Role ids table must hold the four rows");
  for (const oldId of ["dry", "telemetry", "steward", "readme"]) {
    const r = namedRow(rows, "Role ids and titles", `\`${oldId}\``);
    const current = firstSpan(r.current);
    if (r.accepted.includes("id unchanged")) {
      assert.ok(
        !Object.hasOwn(LEGACY_ROLE_IDS, oldId),
        `docs/glossary.md's '${oldId}' row says the id is unchanged, but LEGACY_ROLE_IDS maps it to ${JSON.stringify(LEGACY_ROLE_IDS[oldId])}`,
      );
      assert.equal(canonicalRoleId(oldId), oldId, `canonicalRoleId must return '${oldId}' unchanged`);
    } else {
      assert.equal(
        LEGACY_ROLE_IDS[oldId],
        current,
        `docs/glossary.md's '${oldId}' row must equal LEGACY_ROLE_IDS — the code says ${JSON.stringify(LEGACY_ROLE_IDS[oldId])}, the doc row says ${JSON.stringify(current)}`,
      );
      assert.equal(
        canonicalRoleId(oldId),
        current,
        `canonicalRoleId must map the old id '${oldId}' to ${JSON.stringify(current)}, it returns ${JSON.stringify(canonicalRoleId(oldId))}`,
      );
    }
  }
  // Every legacy id has a row: the table cannot fall behind the map.
  for (const oldId of Object.keys(LEGACY_ROLE_IDS)) {
    assert.ok(
      rows.some((r) => firstSpan(r.old) === oldId),
      `LEGACY_ROLE_IDS.${oldId} must have a docs/glossary.md Role ids row`,
    );
  }
});

test("docs-glossary Older names: the Event log table's event-name rows equal canonicalEventType", () => {
  const rows = olderNames("Event log");
  assert.equal(rows.length, 10, "docs/glossary.md's Event log table must hold the ten legacy rows");
  // The three rows whose Older name cells list event type names: every listed old name maps.
  const nameRows = rows.filter((r) => {
    const spans = codeSpans(r.old);
    return spans.length > 0 && spans.every((s) => canonicalEventType(s) !== s);
  });
  assert.equal(
    nameRows.length,
    3,
    `docs/glossary.md's Event log table must have the three event-name rows (the tick_*, land_* ` +
      `and fleet_* rows), found ${nameRows.length}`,
  );
  for (const r of nameRows) {
    const olds = codeSpans(r.old);
    const currents = codeSpans(r.current);
    assert.equal(
      currents.length,
      olds.length,
      `docs/glossary.md's row ${JSON.stringify(r.old)} must list one current name per old name`,
    );
    olds.forEach((oldName, i) => {
      assert.equal(
        canonicalEventType(oldName),
        currents[i],
        `docs/glossary.md's Event log row naming ${JSON.stringify(oldName)} must equal ` +
          `canonicalEventType — the code says ${JSON.stringify(canonicalEventType(oldName))}, the doc row says ${JSON.stringify(currents[i])}`,
      );
    });
  }
});

test("docs-glossary Older names: the Event log table's field rows hold under normalizeLegacyEvent", () => {
  const rows = olderNames("Event log");
  const READ = "yes, old lines are read as new ones";

  // field `loop` → field `source`: a runner id rides through, "harness" becomes TUMWATER_SOURCE.
  const sourceRow = namedRow(rows, "Event log", "field `loop`");
  assert.equal(sourceRow.accepted, READ, `docs/glossary.md's loop-field row must promise old lines read as new`);
  assert.ok(
    sourceRow.current.includes(`"${TUMWATER_SOURCE}"`),
    `docs/glossary.md's loop-field row must quote "${TUMWATER_SOURCE}" as the new "harness" value`,
  );
  const harnessLine = normalized({ type: "run_end", loop: "harness" }); // retired-name-ok: legacy field read from old logs
  assert.equal(harnessLine.source, TUMWATER_SOURCE, `normalizeLegacyEvent must read loop "harness" as "${TUMWATER_SOURCE}"`);
  const runnerLine = normalized({ type: "run_end", loop: "qa" }); // retired-name-ok: legacy field read from old logs
  assert.equal(runnerLine.source, "qa", `normalizeLegacyEvent must carry a runner id's loop through to source`);
  assert.ok(!("loop" in runnerLine), `normalizeLegacyEvent must drop the old loop field`);

  // payload field `tick` → payload field `run`.
  namedRow(rows, "Event log", "payload field `tick`");
  const payloadLine = normalized({ type: "run_end", tick: 3 }); // retired-name-ok: legacy field read from old logs
  assert.equal(payloadLine.run, 3, `normalizeLegacyEvent must move the payload tick field to run`);
  assert.ok(!("tick" in payloadLine), `normalizeLegacyEvent must drop the old run-number field`);

  // build_check.scope and conflict_handback.reason "landing" → "merge".
  namedRow(rows, "Event log", '`build_check.scope: "landing"`');
  assert.equal(
    normalized({ type: "build_check", scope: "landing" }).scope,
    "merge",
    `normalizeLegacyEvent must read build_check.scope "landing" as "merge"`,
  );
  assert.equal(
    normalized({ type: "conflict_handback", reason: "landing" }).reason,
    "merge",
    `normalizeLegacyEvent must read conflict_handback.reason "landing" as "merge"`,
  );

  // slot_wait.purpose "tick"/"vet" → "run"/"verify".
  namedRow(rows, "Event log", '`slot_wait.purpose: "tick"`');
  assert.equal(
    normalized({ type: "slot_wait", purpose: "tick" }).purpose,
    "run",
    `normalizeLegacyEvent must read slot_wait.purpose "tick" as "run"`,
  );
  assert.equal(
    normalized({ type: "slot_wait", purpose: "vet" }).purpose,
    "verify",
    `normalizeLegacyEvent must read slot_wait.purpose "vet" as "verify"`,
  );

  // The restart event's drain fields became finish fields.
  namedRow(rows, "Event log", "`drainedMs`");
  const restartLine = normalized({ type: "restart", drainedMs: 1, abortedTicks: 2, drainWindowMs: 3 }); // retired-name-ok: legacy fields read from old logs
  assert.equal(restartLine.finishedMs, 1, `normalizeLegacyEvent must move drainedMs to finishedMs`);
  assert.equal(restartLine.abortedRuns, 2, `normalizeLegacyEvent must move abortedTicks to abortedRuns`);
  assert.equal(restartLine.finishWindowMs, 3, `normalizeLegacyEvent must move drainWindowMs to finishWindowMs`);

  // A staged `claim` line's payload source moves to origin — the move rides inside the loop
  // check, so the fixture carries the old field too.
  namedRow(rows, "Event log", "`claim` payload");
  const claimLine = normalized({ type: "claim", loop: "feature-1", source: "staged" }); // retired-name-ok: legacy fields read from old logs
  assert.equal(claimLine.origin, "staged", `normalizeLegacyEvent must move a staged claim's source to origin`);
  assert.equal(claimLine.source, "feature-1", `normalizeLegacyEvent must carry the claim's writer id to source`);
  assert.ok(!("loop" in claimLine), `normalizeLegacyEvent must drop the old loop field on the claim line`);
});

test("docs-glossary Older names: the TUMWATER_EVENT_LOOP row's 'no' matches event-notify.ts", () => {
  const rows = olderNames("Event log");
  const r = namedRow(rows, "Event log", "`TUMWATER_EVENT_LOOP`");
  assert.equal(r.accepted, "no", `docs/glossary.md's TUMWATER_EVENT_LOOP row must say the old name is not accepted`);
  assert.equal(
    firstSpan(r.current),
    "TUMWATER_EVENT_SOURCE",
    `docs/glossary.md's TUMWATER_EVENT_LOOP row must name TUMWATER_EVENT_SOURCE as the current name`,
  );
  assert.ok(
    source("src/events/event-notify.ts").includes("TUMWATER_EVENT_SOURCE"),
    `src/events/event-notify.ts must set TUMWATER_EVENT_SOURCE`,
  );
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)],
    );
  const hits = walk(path.join(ROOT, "src")).filter((f) => fs.readFileSync(f, "utf8").includes("TUMWATER_EVENT_LOOP"));
  assert.deepEqual(
    hits,
    [],
    `docs/glossary.md's TUMWATER_EVENT_LOOP row says no src file keeps the old name, but these name it: ${hits.join(", ")}`,
  );
});
