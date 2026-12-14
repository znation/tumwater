// Pins docs/cli.md's "Watch one role" row's machine-checkable claims to the code that emits
// them, so the row cannot drift into a stale scripting contract: the eight standing-text,
// lessons, instructions and enabled-state write forms against cli-role-command.ts's SPEC
// constants, their `{ command:"role", action, role, key, status, value|oldValue }`
// acknowledgement (driven through cmdRole inside a runInCliIo capture), the
// `instructions: N of 4096 chars` / `task: N of 4096 chars` cap lines and the Spend line's
// `prompt tokens (…% cached · …% pre-edit)` shape against role-render.ts's builders, the
// recent-runs usage segment against role-view-history.ts's fold and event-format-fragments's
// runUsageText, the `-f/--follow` refusals against cmdRole's follow path, and the dashboard
// drawer's live counts against gui-client-drawer-config.ts's template (which splices the same
// config-schema constants role-render.ts reads). Measured 2026-12-13; the row's write-forms
// sentence was corrected in place where it measured as drifted (the count scoped to the four
// families it lists, `lessons` added to the key rules, `retired` added to the status list,
// the retire action named, and the hold/model-override writes pointed at the full role
// reference under `Check state`). test/cli-doc.test.ts's command/flag/cap scan and
// test/docs-cli-scripting.test.ts's Scripting-section pin are not re-pinned here. Tests
// only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { cliDocRowText } from "./helpers/doc-claims.js";
import { readJson } from "./helpers/json-read.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import type { TeamConfigFile } from "./fixtures/config-fixtures.js";
import { initProject } from "../src/init/init.js";
import { cmdRole } from "../src/cli/cli-role-command.js";
import { runInCliIo, type CliIo } from "../src/terminal.js";
import { rolePayload } from "../src/roles/role-view.js";
import { renderRoleMarkdown } from "../src/roles/role-render.js";
import { historyOf } from "../src/roles/role-view-history.js";
import { runUsageText } from "../src/events/event-format-fragments.js";
import { logEvent } from "../src/events/events.js";
import { roleLessonsPath } from "../src/paths.js";
import { writeRoleLessons } from "../src/roles/role-notes-write.js";
import { ROLE_INSTRUCTIONS_MAX_CHARS, CUSTOM_TASK_MAX_CHARS } from "../src/config/config-schema.js";
import { compactTokens, wholePercent, usd } from "../src/text/format.js";
import { formatTimestamp } from "../src/text/datetime.js";
import { shortSpanPhrase } from "../src/text/phrases.js";
import type { RoleViewPayload } from "../src/roles/role-view-types.js";
import type { HarnessEvent } from "../src/events/events.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const NO_MODELS = "/nonexistent/tumwater-test-models.json";

/** The "Watch one role" table row's text, whitespace-collapsed. */
function roleRowText(): string {
  return cliDocRowText("Watch one role");
}

/** cli-role-command.ts's write-flag SPEC constants at source level: each
 * `const X_SPEC = { names: ["--flag"] ... }` paired with the `role`'s <kind> flags` comment
 * above it, so a renamed flag, a new write form or a moved constant shows up as a changed
 * flag→kind map instead of drifting the doc. */
function specFlagsByKind(source: string): Map<string, string> {
  const map = new Map<string, string>();
  let kind = "";
  for (const line of source.split("\n")) {
    const comment = /`role`'s (.+?) flags/.exec(line);
    if (comment) {
      kind = comment[1]!;
      continue;
    }
    const spec = /const (\w+_SPEC) = \{ names: \["(--[a-z0-9-]+)"\]/.exec(line);
    if (spec !== null && kind !== "") map.set(spec[2]!, kind);
  }
  return map;
}

/** The row's write-form flag list: the backticked flags between "write forms —" and
 * " — each take `[--json]`", value placeholders stripped. */
function rowWriteForms(row: string): string[] {
  const clause = /write forms — ([^—]*) — each take/.exec(row);
  assert.ok(clause, "the row no longer describes its write forms");
  const flags = [...clause![1]!.matchAll(/`(--[a-z0-9-]+)[^`]*`/g)].map((m) => m[1]!);
  assert.ok(flags.length > 0, "the row's write-form clause lists no flags");
  return flags;
}

/** The row's count word before the write-form list ("the eight … write forms"). */
function rowWriteFormCountWord(row: string): string {
  const m = /the (\w+) notes, lessons, instructions and enabled-state write forms/.exec(row);
  assert.ok(m, "the row no longer scopes its write forms to the notes, lessons, instructions and enabled-state families");
  return m![1]!;
}

const WORD_NUMBERS: Record<string, number> = {
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

/** A repo with the standard init, for the driven-ack and render cases. */
async function freshRepo(name: string): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, name);
  return repo;
}

/** Drive cmdRole inside a runInCliIo capture and return the one JSON document it printed. */
async function roleJson(repo: string, args: string[]): Promise<Record<string, unknown>> {
  let out = "";
  const io: CliIo = { cwd: repo, out: (text) => void (out += text), err: () => {} };
  await runInCliIo(io, () => cmdRole(repo, args));
  return JSON.parse(out) as Record<string, unknown>;
}

/** Drive cmdRole inside a capture and return the exit code plus the stderr line a refusal
 * printed (fail() writes `tumwater: <message>` to the sink and throws CliExit in scope). */
async function roleRefusal(repo: string, args: string[]): Promise<{ code: number; err: string }> {
  let err = "";
  const io: CliIo = { cwd: repo, out: () => {}, err: (text) => void (err += text) };
  let code = 0;
  try {
    await runInCliIo(io, () => cmdRole(repo, args));
  } catch (e) {
    code = (e as { code?: number }).code ?? 1;
  }
  return { code, err };
}

// --- the row's write-form set against the code's SPEC constants ---

test("docs-cli-role: the row's write forms are exactly the code's notes, lessons, instructions and enabled-state specs", () => {
  const source = fs.readFileSync(`${ROOT}/src/cli/cli-role-command.ts`, "utf8");
  const specs = specFlagsByKind(source);
  assert.ok(specs.size >= 8, `cli-role-command.ts exposes only ${specs.size} write-flag specs`);
  const row = roleRowText();
  const rowForms = rowWriteForms(row).sort();
  // The four families the row scopes itself to, each named by its SPEC group's comment kind.
  const families: Array<[string, string]> = [
    ["notes", "notes-write"],
    ["lessons", "lessons-write"],
    ["instructions", "instructions-override"],
    ["enabled-state", "enabled-state write"],
  ];
  const familyFlags = new Set<string>();
  for (const [, kind] of families) {
    const flags = [...specs].filter(([, k]) => k === kind).map(([flag]) => flag);
    assert.ok(flags.length > 0, `cli-role-command.ts has no SPEC constants under the \`${kind}\` comment`);
    for (const flag of flags) familyFlags.add(flag);
  }
  assert.deepEqual(
    rowForms,
    [...familyFlags].sort(),
    "docs/cli.md's Watch-one-role write-form list drifted from cli-role-command.ts's " +
      `notes/lessons/instructions/enabled-state specs — doc says [${rowForms.join(", ")}], ` +
      `code says [${[...familyFlags].sort().join(", ")}]`,
  );
  const word = rowWriteFormCountWord(row);
  assert.ok(
    word in WORD_NUMBERS && WORD_NUMBERS[word] === rowForms.length,
    `the row's count word "${word}" does not match its ${rowForms.length} listed write forms`,
  );
  // Every other spec is a hold or model-override write: the row scopes its eight to the
  // standing/enabled-state families and points the rest at the full role reference.
  const otherKinds = new Set(
    [...specs]
      .filter(([flag]) => !familyFlags.has(flag))
      .map(([, kind]) => kind),
  );
  assert.deepEqual(
    [...otherKinds].sort(),
    ["daily-cap write", "instances write", "min-run-interval write", "model-triple write", "quiet-hours write"],
    `cli-role-command.ts grew a write form outside the hold/model-override kinds [${[...otherKinds].join(", ")}] — the row's scoping no longer covers the command's write surface`,
  );
  assert.match(
    row,
    /the hold and model-override writes take `--json` the same way/,
    "the row no longer says the hold and model-override writes take --json the same way",
  );
});

// --- the eight write forms' --json acknowledgements, driven through cmdRole ---

test("docs-cli-role: the eight write forms' acknowledgements match the row's field, key, status and oldValue rules", async () => {
  const repo = await freshRepo("docs-cli-role acks");
  // feature-2 is a known id once the base role has instances configured; its config-backed
  // writes report the BASE id and the base key (the row's `role` rule).
  const configured = readJson<TeamConfigFile>(path.join(repo, "tumwater.json"));
  configured.roles = { ...configured.roles, feature: { ...configured.roles.feature, instances: 2 } };
  fs.writeFileSync(path.join(repo, "tumwater.json"), JSON.stringify(configured, null, 2));

  const acks: Record<string, unknown>[] = [];
  const clearNotes = await roleJson(repo, ["feature", "--clear-notes", "--json"]);
  acks.push(clearNotes);
  assert.deepEqual(clearNotes, { command: "role", action: "clear", role: "feature", key: "notes", status: "cleared" });

  const noteFile = path.join(repo, "note.md");
  fs.writeFileSync(noteFile, "remembered this");
  const setNotes = await roleJson(repo, ["feature", "--notes-file", noteFile, "--json"]);
  acks.push(setNotes);
  assert.deepEqual(setNotes, { command: "role", action: "set", role: "feature", key: "notes", status: "set", value: "remembered this" });

  const store = roleLessonsPath(repo, "feature");
  writeRoleLessons(store, 2, [{ id: "L1", date: "2026-12-13", text: "first" }]);
  const clearLessons = await roleJson(repo, ["feature", "--clear-lessons", "--json"]);
  acks.push(clearLessons);
  assert.deepEqual(clearLessons, { command: "role", action: "clear", role: "feature", key: "lessons", status: "cleared" });

  writeRoleLessons(store, 2, [{ id: "L1", date: "2026-12-13", text: "first" }]);
  const retire = await roleJson(repo, ["feature", "--retire-lesson", "L1", "--json"]);
  acks.push(retire);
  assert.deepEqual(retire, { command: "role", action: "retire", role: "feature", key: "lessons", status: "retired", value: "L1" });

  const clearInstFresh = await roleJson(repo, ["feature", "--clear-instructions", "--json"]);
  acks.push(clearInstFresh);
  assert.deepEqual(clearInstFresh, { command: "role", action: "clear", role: "feature", key: "roles.feature.instructions", status: "not_set" });

  const instFile = path.join(repo, "standing.md");
  fs.writeFileSync(instFile, "use src/team.ts\n");
  const setInst = await roleJson(repo, ["feature", "--instructions-file", instFile, "--json"]);
  acks.push(setInst);
  assert.deepEqual(setInst, { command: "role", action: "set", role: "feature", key: "roles.feature.instructions", status: "set", value: "use src/team.ts\n" });
  const sameInst = await roleJson(repo, ["feature", "--instructions-file", instFile, "--json"]);
  acks.push(sameInst);
  assert.equal(sameInst["status"], "unchanged", "a no-op set reports unchanged");
  const clearInst = await roleJson(repo, ["feature", "--clear-instructions", "--json"]);
  acks.push(clearInst);
  assert.deepEqual(clearInst, { command: "role", action: "clear", role: "feature", key: "roles.feature.instructions", status: "cleared", oldValue: "use src/team.ts\n" });

  // initProject seeds the built-in roles enabled, so disable is the writing first move —
  // and a disabled role's instance ids are unknown (runnerIds skips disabled roles), so the
  // enable acks ride the base id while the disable ack pins the instance's base-key rule.
  const disable = await roleJson(repo, ["feature-2", "--disable", "--json"]);
  acks.push(disable);
  assert.deepEqual(disable, { command: "role", action: "set", role: "feature", key: "roles.feature.enabled", status: "set", value: false });
  const enable = await roleJson(repo, ["feature", "--enable", "--json"]);
  acks.push(enable);
  assert.deepEqual(enable, { command: "role", action: "set", role: "feature", key: "roles.feature.enabled", status: "set", value: true });
  const enableAgain = await roleJson(repo, ["feature", "--enable", "--json"]);
  acks.push(enableAgain);
  assert.equal(enableAgain["status"], "unchanged", "an already-enabled role reports unchanged");

  // The row's template and rules, against the driven objects.
  const row = roleRowText();
  assert.match(row, /\{ command:"role", action, role, key, status, value\|oldValue \}/);
  const templateFields = new Set(["command", "action", "role", "key", "status", "value", "oldValue"]);
  const observedStatuses = new Set<string>();
  for (const ack of acks) {
    const fields = Object.keys(ack);
    for (const field of fields)
      assert.ok(templateFields.has(field), `an acknowledgement carries ${field}, outside the row's template`);
    for (const required of ["command", "action", "role", "key", "status"])
      assert.ok(fields.includes(required), `an acknowledgement lacks ${required}`);
    observedStatuses.add(String(ack["status"]));
    assert.equal(ack["command"], "role");
    // oldValue only when a config-backed clear removed a stored value; notes/lessons clears
    // never carry one, and not_set carries none.
    if (ack["oldValue"] !== undefined) {
      assert.equal(ack["action"], "clear");
      assert.equal(ack["status"], "cleared");
      assert.notEqual(ack["key"], "notes");
      assert.notEqual(ack["key"], "lessons");
    }
    if (ack["action"] === "clear" && ack["status"] === "not_set")
      assert.equal(ack["oldValue"], undefined, "a not_set clear carries no oldValue");
  }
  const statusList = /`status` ([a-z_/]+),/.exec(row);
  assert.ok(statusList, "the row no longer lists its acknowledgement statuses");
  assert.deepEqual(
    [...observedStatuses].sort(),
    statusList![1]!.split("/").sort(),
    `the row's status list [${statusList![1]}] drifted from the statuses the code prints [${[...observedStatuses].sort().join(", ")}]`,
  );
  // The row's key rules name every key the eight forms write.
  for (const key of ["`notes`", "`lessons`", "`roles.<base>.instructions`", "`roles.<base>.enabled`"])
    assert.ok(row.includes(key), `the row's key rules no longer name ${key}`);
  assert.match(row, /the role id for a note or a lessons write/);
  assert.match(row, /`--retire-lesson` printing `action:"retire"` with the lesson id as `value`/);
  assert.match(row, /a notes or lessons clear never carries one/);
});

// --- the cap lines: instructions: N of 4096 chars and task: N of 4096 chars ---

test("docs-cli-role: the Instructions override and Find text blocks name their caps against config-schema", async () => {
  const repo = await freshRepo("docs-cli-role caps");
  const p = rolePayload(repo, "feature", NO_MODELS);
  assert.equal(ROLE_INSTRUCTIONS_MAX_CHARS, 4096);
  assert.equal(CUSTOM_TASK_MAX_CHARS, 4096);
  const row = roleRowText();
  const instClaim = /`instructions: N of (\d+) chars`/.exec(row);
  const taskClaim = /`task: N of (\d+) chars`/.exec(row);
  assert.ok(instClaim, "the row no longer names the instructions cap line");
  assert.ok(taskClaim, "the row no longer names the task cap line");
  assert.equal(Number(instClaim![1]), ROLE_INSTRUCTIONS_MAX_CHARS);
  assert.equal(Number(taskClaim![1]), CUSTOM_TASK_MAX_CHARS);

  const md = renderRoleMarkdown({ ...p, instructions: "abc" });
  assert.ok(
    md.includes(`instructions: ${"abc".length} of ${ROLE_INSTRUCTIONS_MAX_CHARS} chars`),
    "the Instructions override block no longer names the length against the cap",
  );
  assert.ok(md.includes("## Instructions override"));

  // The task line is a custom role's: a built-in role keeps the placeholder pair.
  const custom = renderRoleMarkdown({ ...p, custom: true, find: "xyz" });
  assert.ok(custom.includes(`task: ${"xyz".length} of ${CUSTOM_TASK_MAX_CHARS} chars`));
  assert.ok(custom.includes("## Find text"));
  const builtin = renderRoleMarkdown({ ...p, find: "xyz" });
  assert.ok(!builtin.includes("task:"), "a built-in role's view grew a task cap line");
  assert.match(row, /for a custom role, the `## Find text` block names/);
});

// --- the Spend line: summed prompt total, clamped cache-then-pre-edit shares ---

test("docs-cli-role: the Spend line names the prompt total with its clamped shares before the notional suffix", async () => {
  const repo = await freshRepo("docs-cli-role spend");
  const p = rolePayload(repo, "feature", NO_MODELS);
  const usage: NonNullable<RoleViewPayload["usage"]> = {
    tokens: 1234,
    costUsd: 1.5,
    notionalCostUsd: 0.42,
    promptTokens: 80000,
    cacheReadTokens: 40000,
    preEditPromptTokens: 20000,
  };
  const md = renderRoleMarkdown({ ...p, usage });
  const promptClause = `${compactTokens(usage.promptTokens)} prompt tokens (${wholePercent(usage.cacheReadTokens, usage.promptTokens)}% cached · ${wholePercent(usage.preEditPromptTokens, usage.promptTokens)}% pre-edit)`;
  assert.equal(promptClause, "80.0k prompt tokens (50% cached · 25% pre-edit)");
  const row = roleRowText();
  const example = /`([^`]+ prompt tokens \([^`]+% cached · [^`]+% pre-edit\))`/.exec(row);
  assert.ok(example, "the row no longer shows the Spend line's prompt-token example");
  assert.ok(md.includes(promptClause), "the Spend line no longer renders the row's example shape");
  assert.ok(md.includes(example![1]!), "the Spend line's example fragment drifted from the render");
  // After the output-token cell, before the notional suffix (the row's placement claim).
  const spend = md.split("\n").find((line) => line.startsWith("- Spend:"))!;
  assert.ok(spend.startsWith(`- Spend: ${usd(usage.costUsd)} · ${compactTokens(usage.tokens)} tokens · `));
  assert.ok(spend.endsWith(` · ${usd(usage.notionalCostUsd)} notional`));
  assert.ok(spend.indexOf(promptClause) > spend.indexOf(`${compactTokens(usage.tokens)} tokens`));
  assert.ok(spend.indexOf(promptClause) < spend.indexOf("notional"));
  // The shares clamp to the prompt total: a share reading above it renders as 100%.
  const clamped = renderRoleMarkdown({
    ...p,
    usage: { ...usage, cacheReadTokens: 90000, preEditPromptTokens: 99999 },
  });
  assert.ok(clamped.includes("(100% cached · 100% pre-edit)"), "the Spend shares no longer clamp to the prompt total");
});

// --- the recent-runs usage segment: runUsageText's shape and historyOf's omissions ---

test("docs-cli-role: the recent-runs usage segment carries output, prompt shares and cost with the est. suffix", () => {
  const event = {
    type: "run_end",
    source: "feature",
    ts: 1_765_689_600_000,
    result: "merged",
    tokens: 12000,
    costUsd: 1.5,
    notionalCostUsd: 0.42,
    promptTokens: 80000,
    cacheReadTokens: 40000,
    preEditPromptTokens: 20000,
  } as unknown as HarnessEvent;
  const segment = runUsageText(event);
  assert.equal(
    segment,
    [
      `${compactTokens(12000)} tok`,
      `${compactTokens(80000)} prompt tok (${wholePercent(40000, 80000)}% cached · ${wholePercent(20000, 80000)}% pre-edit)`,
      `${usd(1.5)} · ${usd(0.42)} est.`,
    ].join(" · "),
  );
  assert.ok(segment.includes(`${usd(0.42)} est.`), "the segment no longer carries the est. suffix");
  assert.ok(segment.indexOf(usd(1.5)) < segment.indexOf(`${usd(0.42)} est.`), "the est. suffix no longer follows the real cost");
  // A run with no usage renders no segment at all (the row: left out of the bullet).
  const bare = { type: "run_end", source: "feature", ts: 1_765_689_600_000, result: "merged" } as unknown as HarnessEvent;
  assert.equal(runUsageText(bare), "");
  const row = roleRowText();
  assert.match(row, /appended as ` · \$0\.42 est\.` after any real cost/);
  assert.match(row, /a run with no usage is left out of the segment/);
});

test("docs-cli-role: historyOf sums the window's usage and omits a missing model or usage", async () => {
  const repo = await freshRepo("docs-cli-role history");
  const ts = 1_765_689_600_000;
  logEvent(repo, {
    source: "feature",
    type: "run_start",
    run: "1",
    model: "acme/m1",
    ts,
  });
  logEvent(repo, {
    source: "feature",
    type: "run_end",
    run: "1",
    ts: ts + 65_000,
    result: "merged",
    durationMs: 65_000,
    summary: "did a thing",
    tokens: 12000,
    costUsd: 1.5,
    notionalCostUsd: 0.42,
    promptTokens: 80000,
    cacheReadTokens: 40000,
    preEditPromptTokens: 20000,
  });
  // A second run whose start the log never saw (rotation cut it) and that reported no usage.
  logEvent(repo, { source: "feature", type: "run_end", run: "2", ts: ts + 130_000, result: "none" });
  const { recentOutcomes, usage } = historyOf(repo, "feature");
  assert.equal(recentOutcomes.length, 2);
  const [newest, older] = recentOutcomes;
  assert.equal(newest!.result, "none");
  assert.equal(newest!.model, undefined, "a run whose start is outside the read window carries no model");
  assert.equal(newest!.usage, undefined, "a run with no usage is left out of the segment");
  assert.equal(older!.result, "merged");
  assert.equal(older!.model, "acme/m1");
  assert.equal(
    older!.usage,
    `${compactTokens(12000)} tok · ${compactTokens(80000)} prompt tok (${wholePercent(40000, 80000)}% cached · ${wholePercent(20000, 80000)}% pre-edit) · ${usd(1.5)} · ${usd(0.42)} est.`,
  );
  assert.deepEqual(usage, {
    tokens: 12000,
    costUsd: 1.5,
    notionalCostUsd: 0.42,
    promptTokens: 80000,
    cacheReadTokens: 40000,
    preEditPromptTokens: 20000,
  });
  const row = roleRowText();
  assert.match(row, /the model selector is omitted when the run's start is outside the read window or named no model/);
});

test("docs-cli-role: historyOf drops a run_end whose ts carries no usable instant from both the outcome list and the usage fold", async () => {
  const repo = await freshRepo("docs-cli-role corrupt stamp");
  const ts = 1_765_689_600_000;
  logEvent(repo, {
    source: "feature",
    type: "run_end",
    run: "1",
    ts,
    result: "merged",
    tokens: 100,
    costUsd: 1,
  });
  // A hand-edited stamp: finite, so a finiteness-only floor keeps the row, but past Date's
  // ±8.64e15 ms range, so `new Date(ts)` is Invalid Date. The fold's documented rule — the
  // usable-instant rule eventTs holds for every event stamp — drops it: no outcome slot, and
  // its usage never folds into the role's spend ("a torn run never silently spends").
  logEvent(repo, {
    source: "feature",
    type: "run_end",
    run: "2",
    ts: 1e16,
    result: "changed",
    tokens: 999,
    costUsd: 9,
  });
  const { recentOutcomes, usage } = historyOf(repo, "feature");
  assert.equal(recentOutcomes.length, 1, "the corrupt-stamp run_end took an outcome slot");
  assert.equal(recentOutcomes[0]!.result, "merged");
  assert.deepEqual(usage, {
    tokens: 100,
    costUsd: 1,
    notionalCostUsd: 0,
    promptTokens: 0,
    cacheReadTokens: 0,
    preEditPromptTokens: 0,
  });
});

test("docs-cli-role: the recent-runs bullet carries time, result, model, duration, usage and summary in order", async () => {
  const repo = await freshRepo("docs-cli-role bullets");
  const p = rolePayload(repo, "feature", NO_MODELS);
  const ts = 1_765_689_600_000;
  const usage = `${compactTokens(12000)} tok · ${compactTokens(80000)} prompt tok (50% cached · 25% pre-edit) · ${usd(1.5)} · ${usd(0.42)} est.`;
  const md = renderRoleMarkdown({
    ...p,
    recentOutcomes: [{ ts, result: "merged", durationMs: 65_000, summary: "did a thing", usage, model: "acme/m1" }],
  });
  const bullet = md.split("\n").find((line) => line.includes("did a thing"))!;
  const expected =
    `- ${formatTimestamp(ts)} · merged · acme/m1 · ${shortSpanPhrase(65_000)} · ${usage} — did a thing`;
  assert.equal(bullet, expected);
  // The usage segment sits between the duration and the summary (the row's claim).
  assert.ok(bullet.indexOf(shortSpanPhrase(65_000)) < bullet.indexOf(usage));
  assert.ok(bullet.indexOf(usage) < bullet.indexOf("— did a thing"));
  const row = roleRowText();
  assert.match(row, /each bullet carrying the run's time, result, model selector, duration and usage segment/);
  assert.match(row, /between the duration and the summary/);
});

// --- the -f/--follow refusals ---

test("docs-cli-role: -f/--follow refuses --json and every write flag", async () => {
  const repo = await freshRepo("docs-cli-role follow");
  const jsonRefusal = await roleRefusal(repo, ["feature", "-f", "--json"]);
  assert.equal(jsonRefusal.code, 1);
  assert.match(jsonRefusal.err, /role --json prints one document; -f\/--follow repaints a live view — drop one of them/);
  // Every write-flag SPEC the command accepts is refused with the follow, read-only, wording.
  const source = fs.readFileSync(`${ROOT}/src/cli/cli-role-command.ts`, "utf8");
  const specs = specFlagsByKind(source);
  const valued = new Set(
    [...source.matchAll(/const \w+_SPEC = \{ names: \["(--[a-z0-9-]+)"\], value: true/g)].map((m) => m[1]!),
  );
  assert.ok(specs.size > 0);
  for (const flag of specs.keys()) {
    const args = ["feature", "-f", flag];
    if (valued.has(flag)) args.push("1");
    const refusal = await roleRefusal(repo, args);
    assert.equal(refusal.code, 1, `-f/--follow accepted ${flag}`);
    assert.match(
      refusal.err,
      /-f\/--follow repaints the role read-only; [a-z-]+ writes — drop one of them/,
      `-f/--follow refused ${flag} with the wrong wording`,
    );
  }
  const row = roleRowText();
  assert.match(row, /refuses `--json` and every write flag because the live form is read-only/);
});

// --- the dashboard drawer's live counts (source-level: the client template splices the
// same config-schema constants role-render.ts reads) ---

test("docs-cli-role: the dashboard drawer shows the same cap counts and updates the instructions count as you type", () => {
  const config = fs.readFileSync(`${ROOT}/src/ui/gui/gui-client-drawer-config.ts`, "utf8");
  assert.match(config, /import \{ CUSTOM_TASK_MAX_CHARS, ROLE_INSTRUCTIONS_MAX_CHARS \} from "\.\.\/\.\.\/config\/config-schema\.js"/);
  assert.ok(
    config.includes("const INSTRUCTIONS_MAX = ${ROLE_INSTRUCTIONS_MAX_CHARS};"),
    "the drawer's instructions cap no longer splices ROLE_INSTRUCTIONS_MAX_CHARS",
  );
  assert.ok(
    config.includes("const TASK_MAX = ${CUSTOM_TASK_MAX_CHARS};"),
    "the drawer's task cap no longer splices CUSTOM_TASK_MAX_CHARS",
  );
  assert.ok(
    config.includes('function instructionsUsageText(text) { return text.length + " of " + INSTRUCTIONS_MAX + " chars"; }'),
    "the drawer's instructions count no longer measures the draft against the cap",
  );
  assert.ok(
    config.includes('function taskUsageText(text) { return "task: " + text.length + " of " + TASK_MAX + " chars"; }'),
    "the drawer's task count no longer matches role-render.ts's task line",
  );
  assert.ok(
    config.includes("id='find-usage'>\" + taskUsageText(view.find)"),
    "the Find text row no longer carries the task count",
  );
  const drawer = fs.readFileSync(`${ROOT}/src/ui/gui/gui-client-drawer.ts`, "utf8");
  assert.match(
    drawer,
    /ev\.target\.id === "instructionsedittext"[\s\S]{0,200}instructionsUsageText\(ev\.target\.value\)/,
    "the instructions editor no longer updates its count as you type",
  );
  const row = roleRowText();
  assert.match(row, /the dashboard role drawer's instructions editor shows the same count and updates it as you type/);
  assert.match(row, /the dashboard's Find text row shows the same count/);
});
