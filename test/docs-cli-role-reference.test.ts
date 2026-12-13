// Pins docs/cli.md's "Check state" table row's `tumwater role <id>` full-reference claims to
// the code that emits them, so a drifted display line, key route, refusal or ack shape breaks a
// named case instead of silently stale-ing the doc. Part 4/4 of the Check-state row pin — the
// siblings take the row's status/brief, logs/backlog and reviews/quarantine segments in their
// own files.
// Measured 2026-12-13 against: cmdRole and its write helpers (writeRoleConfigKey,
// writeNotes/writeLessons/writeInstructions/writeQuietHours/writeDailyCap/writeMinRunInterval/
// writeInstances/writeModelField/writeEnableDisable, retireLesson) in src/cli/cli-role-command.ts,
// the display builders in src/roles/role-render.ts (the entry's src/ui/role-render.ts anchor's
// successor) and the collector in src/roles/role-view.ts with its helpers role-view-history.ts
// (historyOf), role-view-notes.ts (notesAndWindowsOf), role-view-ledgers.ts (observerLedgers),
// role-view-preview.ts (previewRun) and role-view-config.ts, the ledger writers recordFlow in
// src/observer/qa-coverage.ts, recordFiled in src/observer/feedback-filings.ts and recordParity
// in src/observer/ci-parity.ts, the inbox writers enqueueRolePrompt/inboxSize/queuedFiles in
// src/inbox/inbox.ts, the notes writers saveRoleNote/writeRoleLessons and the cap constants in
// src/roles/role-notes-write.ts, the key validators in src/config/config-validation-roles.ts,
// config-selector-checks.ts and config-schema.ts (BACKEND_IDS, THINKING_LEVELS, MODEL_TIERS),
// the text formatters formatTimestamp/humanAgo/formatAge in src/text/datetime.ts, shortCiId in
// src/text/format.ts, mainSha in test/fixtures/repo-fixtures.ts, and the dashboard drawer's
// editing twins in src/ui/gui/gui-client-drawer.ts, gui-client-drawer-config.ts,
// src/gui/gui-config-commands.ts and src/gui/gui-operator-commands.ts.
// Agreements: test/docs-cli-role.test.ts pins the separate `| Watch one role |` row's summary
// claims — the eight standing-text/lessons/instructions/enabled-state write forms against the
// SPEC constants, their acknowledgement shape, the cap lines, the Spend line, the recent-runs
// usage segment, the follow refusals and the drawer's live counts. Where the Check state row's
// role segment restates one of those contracts, the case below reads both rows and asserts the
// Check state sentence agrees with the pinned contract instead of duplicating the fixture work.
// Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";
import { cliDocRowText } from "./helpers/doc-claims.js";
import { readJson } from "./helpers/json-read.js";
import { makeRepo, mainSha } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";
import { cmdRole } from "../src/cli/cli-role-command.js";
import { runInCliIo, type CliIo } from "../src/terminal.js";
import { rolePayload } from "../src/roles/role-view.js";
import { renderRoleMarkdown } from "../src/roles/role-render.js";
import { saveRoleNote, writeRoleLessons, ROLE_NOTES_MAX_BYTES, ROLE_LESSONS_MAX_COUNT, ROLE_LESSONS_MAX_BYTES } from "../src/roles/role-notes-write.js";
import { recordFlow } from "../src/observer/qa-coverage.js";
import { recordFiled } from "../src/observer/feedback-filings.js";
import { recordParity } from "../src/observer/ci-parity.js";
import { enqueueRolePrompt, inboxSize, queuedFiles } from "../src/inbox/inbox.js";
import { roleNotesPath, roleLessonsPath, configPath } from "../src/paths.js";
import { formatTimestamp, humanAgo, formatAge } from "../src/text/datetime.js";
import { shortCiId } from "../src/text/format.js";
import { BACKEND_IDS, THINKING_LEVELS, MODEL_TIERS } from "../src/config/config-schema.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const NO_MODELS = "/nonexistent/tumwater-test-models.json";
const DAY = 86_400_000;
const NOW = 1_765_689_600_000;

/** The "Check state" table row with its whitespace collapsed. */
function rowText(): string {
  return cliDocRowText("Check state");
}

/** The "Watch one role" table row with its whitespace collapsed — the sibling row this file's
 * agreement cases read against. */
function watchRowText(): string {
  return cliDocRowText("Watch one role");
}

/** The Check state row's `tumwater role <id>` full-reference segment: from its marker to the
 * row's end (the role reference is the row's last segment). A moved marker fails every case
 * that reads the segment by name. */
function roleSegment(): string {
  const row = rowText();
  const marker = "`tumwater role <id>` (one role's instructions";
  const at = row.indexOf(marker);
  assert.ok(at >= 0, "the Check state row no longer carries the `tumwater role <id>` reference");
  return row.slice(at);
}

/** The recent-runs usage clause, from "recent runs (each bullet" to "named no model)" — the
 * sentence both rows share (the Watch row introduces it as "its notes, recent runs (…)" and the
 * Check row as "… state, its recent runs (…)"; the clause itself is identical). The agreement
 * case asserts the two are byte-identical. */
function usageClause(row: string): string {
  const m = /recent runs \(each bullet .*?named no model\)/.exec(row);
  assert.ok(m, "the row no longer describes its recent-runs usage segment");
  return m[0]!;
}

/** The config file's shape this file reads: the three per-role sections and the role entries
 * the write flags touch. */
interface CfgFile {
  roles?: Record<string, {
    enabled?: boolean;
    instances?: number;
    minRunIntervalSeconds?: number;
    instructions?: string;
    provider?: string;
    model?: string;
    thinking?: string;
    backend?: string;
  }>;
  quietHoursPerRole?: Record<string, string>;
  maxDailyCostUsdPerRole?: Record<string, number>;
}

/** A fresh project repo for one case. */
async function freshRepo(name: string): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, name);
  return repo;
}

/** Drive cmdRole inside a runInCliIo capture: the stdout text, the exit code and the stderr
 * line a refusal printed (fail() writes `tumwater: <message>` to the sink and throws CliExit
 * in scope). */
async function roleRun(repo: string, args: string[]): Promise<{ out: string; code: number; err: string }> {
  let out = "";
  let err = "";
  let code = 0;
  const io: CliIo = { cwd: repo, out: (text) => void (out += text), err: (text) => void (err += text) };
  try {
    await runInCliIo(io, () => cmdRole(repo, args));
  } catch (e) {
    code = (e as { code?: number }).code ?? 1;
  }
  return { out, code, err };
}

/** Drive cmdRole and parse the one JSON document it printed. */
async function roleJson(repo: string, args: string[]): Promise<Record<string, unknown>> {
  const { out, code } = await roleRun(repo, args);
  assert.equal(code, 0, `role ${args.join(" ")} did not write cleanly: ${out}`);
  return JSON.parse(out) as Record<string, unknown>;
}

/** Drive cmdRole and return the refusal's exit code plus stderr line. */
async function roleRefusal(repo: string, args: string[]): Promise<{ code: number; err: string }> {
  const { code, err } = await roleRun(repo, args);
  assert.equal(code, 1, `role ${args.join(" ")} unexpectedly succeeded`);
  return { code, err };
}

/** The repo's tumwater.json as this file reads it. */
function cfg(repo: string): CfgFile {
  return readJson<CfgFile>(path.join(repo, "tumwater.json"));
}

/** The raw tumwater.json bytes — the no-write rule's proof: a refused or no-op write leaves
 * them identical. */
function cfgBytes(repo: string): string {
  return fs.readFileSync(configPath(repo), "utf8");
}

// --- the display: identity, model, interval, Images line and state ---

test("the Check state row's role reference: resolved model, interval, the Images line and enabled/paused state", async () => {
  const repo = await freshRepo("role reference identity");
  const p = rolePayload(repo, "feature", NO_MODELS, new Date(NOW));
  const md = renderRoleMarkdown(p, NOW);
  assert.ok(md.includes(`- Model: `), "the role view no longer names the resolved model");
  assert.ok(md.includes(`(${p.modelTier} tier)`), "the Model line no longer names the tier");
  assert.ok(md.includes(`- Min run interval: ${p.minRunIntervalSeconds}s`), "the interval line drifted");
  assert.equal(
    `- State: ${p.enabled ? "enabled" : "disabled"}, ${p.paused ? "paused" : "not paused"}`,
    md.split("\n").find((line) => line.startsWith("- State:"))!,
    "the State line no longer carries the enabled/paused state",
  );
  // The Images line's four forms, each derived from the payload's own fields.
  assert.ok(renderRoleMarkdown({ ...p, imageInput: true }, NOW).includes("- Images: yes"));
  assert.ok(
    renderRoleMarkdown({ ...p, imageInput: false, imageReroute: "claude" }, NOW).includes(
      "- Images: no — reruns on claude",
    ),
  );
  assert.ok(renderRoleMarkdown({ ...p, imageInput: false, imageReroute: null }, NOW).includes("- Images: no\n"));
  assert.ok(renderRoleMarkdown({ ...p, imageInput: null }, NOW).includes("- Images: unknown"));
  const row = roleSegment();
  assert.match(row, /resolved model and interval/);
  assert.match(row, /whether its model reads images and where a blind read reroutes \(its `Images:` line\)/);
  assert.match(row, /enabled\/paused state/);
});

// --- the display: notes (save age, bytes against the 4 KB cap) ---

test("the Check state row's role reference: the notes display names the save age and the note's bytes against the 4 KB cap", async () => {
  const repo = await freshRepo("role reference notes");
  const note = "remembered ✓ the fold";
  saveRoleNote(roleNotesPath(repo, "feature"), note);
  const savedAt = fs.statSync(roleNotesPath(repo, "feature")).mtimeMs;
  const now = savedAt + 120_000;
  const p = rolePayload(repo, "feature", NO_MODELS, new Date(now));
  const md = renderRoleMarkdown(p, now);
  const bytes = Buffer.byteLength(note, "utf8");
  assert.ok(bytes > note.length, "the fixture note must carry a multi-byte character");
  assert.ok(
    md.includes(`_Note: ${bytes} of ${ROLE_NOTES_MAX_BYTES} bytes._`),
    "the note's byte usage against the cap no longer renders",
  );
  assert.equal(ROLE_NOTES_MAX_BYTES / 1024, 4, "the row's 4 KB cap is no longer 4096 bytes");
  assert.ok(
    md.includes(
      `_Last saved ${formatTimestamp(savedAt)} (${humanAgo(savedAt, now)}) — a snapshot of the past; ` +
        "verify its claims against the code._",
    ),
    "the note's save-age line no longer renders",
  );
  const row = roleSegment();
  assert.match(row, /naming when they were last saved/);
  assert.match(row, /reporting the note's byte usage against the 4 KB cap/);
});

// --- the display: lessons (per-lesson byte sizes, store count and bytes) ---

test("the Check state row's role reference: the lessons display names each lesson's byte size and the store's count and bytes", async () => {
  const repo = await freshRepo("role reference lessons");
  const lessons = [
    { id: "L1", date: "2026-12-01", text: "first lesson" },
    { id: "L2", date: "2026-12-02", text: "✓ unicode lesson" },
  ];
  const store = roleLessonsPath(repo, "feature");
  writeRoleLessons(store, 3, lessons);
  const p = rolePayload(repo, "feature", NO_MODELS, new Date(NOW));
  const md = renderRoleMarkdown(p, NOW);
  for (const l of lessons) {
    assert.ok(
      md.includes(`- ${l.id} (${l.date}): ${l.text} (${Buffer.byteLength(l.text, "utf8")} bytes)`),
      `the lesson line for ${l.id} no longer names its own text size in UTF-8 bytes`,
    );
  }
  // The store's figures: the lesson count and the rendered file's own byte length — the same
  // figures run-prompt.ts and notes-cli.ts report, both of which measure the store through
  // roleLessonUsage over the same parsed lessons.
  const fileBytes = Buffer.byteLength(fs.readFileSync(store, "utf8"), "utf8");
  assert.ok(
    md.includes(
      `_Lessons store: ${lessons.length} of ${ROLE_LESSONS_MAX_COUNT} lessons, ${fileBytes} of ` +
        `${ROLE_LESSONS_MAX_BYTES} bytes._`,
    ),
    "the lessons store's count/byte usage line drifted",
  );
  assert.equal(ROLE_LESSONS_MAX_COUNT, 12);
  assert.equal(ROLE_LESSONS_MAX_BYTES, 2048);
  const row = roleSegment();
  assert.match(row, /each lesson line naming its own text size in UTF-8 bytes/);
  assert.match(row, /beside the store's count and byte usage/);
  assert.match(row, /the same figures the run prompt and `tumwater-notes lesson list` report/);
});

// --- the display: the three role ledgers ---

test("the Check state row's role reference: the qa role's view carries its flow-coverage ledger, each exercised flow with its age and result", async () => {
  const repo = await freshRepo("role reference qa ledger");
  recordFlow(repo, "init", "passed", undefined, NOW - 2 * 3_600_000);
  recordFlow(repo, "doctor", "bug", "doctor crashes on torn repos", NOW - 3 * DAY);
  const p = rolePayload(repo, "qa", NO_MODELS, new Date(NOW));
  const md = renderRoleMarkdown(p, NOW);
  assert.ok(md.includes("## Flow coverage"), "the qa view no longer carries the coverage block");
  assert.ok(md.includes(`- init: ${formatAge(2 * 3_600_000)} ago, passed`), "the passed flow's age/result line drifted");
  assert.ok(
    md.includes(`- doctor: ${formatAge(3 * DAY)} ago, bug filed (BUGS.md: "doctor crashes on torn repos")`),
    "the filed-bug flow's line drifted",
  );
  assert.ok(md.includes("- status: never exercised"), "a never-exercised flow no longer renders");
  const other = renderRoleMarkdown(rolePayload(repo, "feature", NO_MODELS, new Date(NOW)), NOW);
  assert.ok(!other.includes("## Flow coverage"), "a non-qa role's view grew the flow-coverage ledger");
  const row = roleSegment();
  assert.match(row, /for the `qa` role, its flow-coverage ledger/);
  assert.match(row, /each flow it exercises with its last exercise age and result/);
});

test("the Check state row's role reference: the feedback role's view carries its filing ledger, each issue with its number, title and age", async () => {
  const repo = await freshRepo("role reference feedback ledger");
  recordFiled(repo, 42, "status hangs on torn repos", NOW - DAY);
  recordFiled(repo, 41, "older filing", NOW - 2 * DAY);
  const p = rolePayload(repo, "feedback", NO_MODELS, new Date(NOW));
  const md = renderRoleMarkdown(p, NOW);
  assert.ok(md.includes("## Filings"), "the feedback view no longer carries the filings block");
  assert.ok(
    md.includes(`- #42 status hangs on torn repos — ${formatAge(DAY)} ago`),
    "the newer filing's number/title/age line drifted",
  );
  assert.ok(md.includes(`- #41 older filing — ${formatAge(2 * DAY)} ago`), "the older filing's line drifted");
  const other = renderRoleMarkdown(rolePayload(repo, "feature", NO_MODELS, new Date(NOW)), NOW);
  assert.ok(!other.includes("## Filings"), "a non-feedback role's view grew the filing ledger");
  const row = roleSegment();
  assert.match(row, /for the `feedback` role, its filing ledger/);
  assert.match(row, /each issue it filed with its number, title and age/);
});

test("the Check state row's role reference: the ci role's view carries its parity ledger — state, covered tip and last-run age", async () => {
  const repo = await freshRepo("role reference ci ledger");
  fs.writeFileSync(path.join(repo, "package-lock.json"), '{"lockfileVersion":3}\n');
  const sha = mainSha(repo);
  const render = (p: ReturnType<typeof rolePayload>): string => renderRoleMarkdown(p, NOW);
  recordParity(repo, sha, "passed", NOW - 2 * DAY);
  const current = render(rolePayload(repo, "ci", NO_MODELS, new Date(NOW)));
  assert.ok(
    current.includes(
      `- current — covered ${shortCiId(sha)} (${formatAge(2 * DAY)} ago) — the last green run covers this tip`,
    ),
    "the current parity line drifted",
  );
  recordParity(repo, "f".repeat(40), "passed", NOW - DAY);
  const stale = render(rolePayload(repo, "ci", NO_MODELS, new Date(NOW)));
  assert.ok(
    stale.includes(`- stale — covered ${shortCiId("f".repeat(40))} (${formatAge(DAY)} ago) — main has moved since`),
    "the stale parity line drifted",
  );
  recordParity(repo, sha, "failed", NOW - 3_600_000);
  const failed = render(rolePayload(repo, "ci", NO_MODELS, new Date(NOW)));
  assert.ok(
    failed.includes(
      `- failed — covered ${shortCiId(sha)} (${formatAge(3_600_000)} ago) — the last full-suite run failed`,
    ),
    "the failed parity line drifted",
  );
  const other = renderRoleMarkdown(rolePayload(repo, "feature", NO_MODELS, new Date(NOW)), NOW);
  assert.ok(!other.includes("## CI parity"), "a non-ci role's view grew the parity ledger");
  const row = roleSegment();
  assert.match(row, /for the `ci` role, its parity ledger/);
  assert.match(row, /the state, the covered tip and the last run's age/);
});

// --- the display: the next-run assembled-prompt preview ---

test("the Check state row's role reference: the next-run prompt preview shows the oldest inbox message without consuming it", async () => {
  const repo = await freshRepo("role reference preview");
  enqueueRolePrompt(repo, "feature", "the oldest message");
  enqueueRolePrompt(repo, "feature", "the newer message");
  const { out, code } = await roleRun(repo, ["feature"]);
  assert.equal(code, 0);
  assert.ok(out.includes("## Next run's prompt"), "the role view no longer carries the preview block");
  assert.ok(out.includes("the oldest message"), "the preview no longer shows the oldest inbox message");
  assert.ok(!out.includes("the newer message"), "the preview embedded more than the oldest message");
  assert.ok(
    out.includes(
      "_(the next run's prompt embeds the oldest inbox message — one is taken per run; 1 more waits)_",
    ),
    "the queue-count suffix line drifted",
  );
  // The read consumed nothing: the inbox still holds both messages.
  assert.equal(inboxSize(repo, "feature"), 2, "the preview consumed a queued message");
  assert.equal(queuedFiles(repo, "feature").length, 2, "the preview removed a queue file");
  const row = roleSegment();
  assert.match(row, /its next run's assembled prompt, which shows the oldest inbox message without consuming it/);
  assert.match(row, /one is dequeued per run/);
});

// --- the writes: quiet hours ---

test("the Check state row's role reference: --quiet-hours writes quietHoursPerRole.<base> for base and instance ids, with the already/not set rules", async () => {
  const repo = await freshRepo("role reference quiet hours");
  const key = "quietHoursPerRole.feature";
  const set = await roleJson(repo, ["feature", "--quiet-hours", "23:00-07:00", "--json"]);
  assert.deepEqual(set, {
    command: "role", action: "set", role: "feature", key, status: "set", value: "23:00-07:00",
  });
  assert.equal(cfg(repo).quietHoursPerRole?.["feature"], "23:00-07:00");
  // An instance id writes its base role's key, under the base role.
  const instance = await roleJson(repo, ["feature-2", "--quiet-hours", "22:00-06:00", "--json"]);
  assert.equal(instance["role"], "feature");
  assert.equal(instance["key"], key);
  assert.equal(instance["status"], "set");
  assert.equal(cfg(repo).quietHoursPerRole?.["feature"], "22:00-06:00");
  // A value the key already resolves to is reported as already, and the file is not written.
  const bytes = cfgBytes(repo);
  const again = await roleJson(repo, ["feature-2", "--quiet-hours", "22:00-06:00", "--json"]);
  assert.equal(again["status"], "unchanged");
  assert.equal(cfgBytes(repo), bytes, "an already-resolved write touched the file");
  const already = await roleRun(repo, ["feature", "--quiet-hours", "22:00-06:00"]);
  assert.match(already.out, /feature: quiet hours is already 22:00-06:00, so tumwater\.json was not written/);
  // A clear of a stored key reports cleared with its oldValue.
  const cleared = await roleJson(repo, ["feature", "--clear-quiet-hours", "--json"]);
  assert.deepEqual(cleared, {
    command: "role", action: "clear", role: "feature", key, status: "cleared", oldValue: "22:00-06:00",
  });
  assert.equal(cfg(repo).quietHoursPerRole?.["feature"], undefined);
  // A clear of an unset key reports not set, carries no oldValue, and writes nothing.
  const bytesAfter = cfgBytes(repo);
  const notSet = await roleJson(repo, ["feature", "--clear-quiet-hours", "--json"]);
  assert.deepEqual(notSet, { command: "role", action: "clear", role: "feature", key, status: "not_set" });
  assert.equal(cfgBytes(repo), bytesAfter, "a not_set clear touched the file");
  // An empty typed window clears, like the clear twin.
  const emptyClear = await roleJson(repo, ["feature", "--quiet-hours", "", "--json"]);
  assert.equal(emptyClear["status"], "not_set", "an empty window on an unset key is not a clear of a stored one");
  const row = roleSegment();
  assert.match(row, /--quiet-hours <window>` sets the role's own daily local-time quiet-hours window/);
  assert.match(row, /e\.g\. "23:00-07:00", empty clears it/);
  assert.match(row, /written to `quietHoursPerRole\.<id>` for the base id — an instance id writes its base role's key/);
  assert.match(row, /--clear-quiet-hours` clears it/);
  assert.match(
    row,
    /a value the key already resolves to is reported as `already` and a clear of an unset key as `not set`, and neither writes the file/,
  );
});

// --- the writes: daily cap ---

test("the Check state row's role reference: --cap writes maxDailyCostUsdPerRole.<base>, 0 disables, with the already/not set rules", async () => {
  const repo = await freshRepo("role reference cap");
  const key = "maxDailyCostUsdPerRole.feature";
  const set = await roleJson(repo, ["feature", "--cap", "25", "--json"]);
  assert.deepEqual(set, { command: "role", action: "set", role: "feature", key, status: "set", value: 25 });
  assert.equal(cfg(repo).maxDailyCostUsdPerRole?.["feature"], 25);
  // An instance id writes its base role's key; 0 is accepted — it disables the cap.
  const zero = await roleJson(repo, ["bugfix-2", "--cap", "0", "--json"]);
  assert.deepEqual(zero, {
    command: "role", action: "set", role: "bugfix", key: "maxDailyCostUsdPerRole.bugfix", status: "set", value: 0,
  });
  assert.equal(cfg(repo).maxDailyCostUsdPerRole?.["bugfix"], 0);
  const bytes = cfgBytes(repo);
  const again = await roleJson(repo, ["bugfix-2", "--cap", "0", "--json"]);
  assert.equal(again["status"], "unchanged");
  assert.equal(cfgBytes(repo), bytes, "an already-resolved cap write touched the file");
  const cleared = await roleJson(repo, ["feature", "--clear-cap", "--json"]);
  assert.deepEqual(cleared, {
    command: "role", action: "clear", role: "feature", key, status: "cleared", oldValue: 25,
  });
  assert.equal(cfg(repo).maxDailyCostUsdPerRole?.["feature"], undefined);
  const notSet = await roleJson(repo, ["feature", "--clear-cap", "--json"]);
  assert.deepEqual(notSet, { command: "role", action: "clear", role: "feature", key, status: "not_set" });
  const row = roleSegment();
  assert.match(row, /--cap <usd>` sets the role's daily cap \(written to `maxDailyCostUsdPerRole\.<base>`, `0` disables it\)/);
  assert.match(row, /--clear-cap` removes it/);
});

// --- the writes: min run interval ---

test("the Check state row's role reference: --min-run-interval writes roles.<base>.minRunIntervalSeconds, 0 back-to-back, clearing falls back", async () => {
  const repo = await freshRepo("role reference interval");
  const key = "roles.feature.minRunIntervalSeconds";
  const set = await roleJson(repo, ["feature", "--min-run-interval", "300", "--json"]);
  assert.deepEqual(set, { command: "role", action: "set", role: "feature", key, status: "set", value: 300 });
  assert.equal(cfg(repo).roles?.["feature"]?.minRunIntervalSeconds, 300);
  // An instance id writes its base role's key; 0 is accepted — it allows back-to-back runs.
  const zero = await roleJson(repo, ["feature-2", "--min-run-interval", "0", "--json"]);
  assert.equal(zero["role"], "feature");
  assert.equal(zero["key"], key);
  assert.equal(zero["status"], "set");
  assert.equal(cfg(repo).roles?.["feature"]?.minRunIntervalSeconds, 0);
  const bytes = cfgBytes(repo);
  const again = await roleJson(repo, ["feature", "--min-run-interval", "0", "--json"]);
  assert.equal(again["status"], "unchanged");
  assert.equal(cfgBytes(repo), bytes, "an already-resolved interval write touched the file");
  const cleared = await roleJson(repo, ["feature", "--clear-min-run-interval", "--json"]);
  assert.deepEqual(cleared, {
    command: "role", action: "clear", role: "feature", key, status: "cleared", oldValue: 0,
  });
  // Clearing removes the key — the role falls back to the team-wide interval.
  assert.equal(cfg(repo).roles?.["feature"]?.minRunIntervalSeconds, undefined);
  const notSet = await roleJson(repo, ["feature", "--clear-min-run-interval", "--json"]);
  assert.deepEqual(notSet, { command: "role", action: "clear", role: "feature", key, status: "not_set" });
  const row = roleSegment();
  assert.match(row, /--min-run-interval <seconds>` sets `roles\.<base>\.minRunIntervalSeconds`/);
  assert.match(row, /`0` allows back-to-back runs; clearing falls back to the team-wide interval/);
  assert.match(row, /--clear-min-run-interval` removes it — an instance id writes its base role's key/);
});

// --- the writes: instances ---

test("the Check state row's role reference: --instances writes roles.<base>.instances, an integer 1–8, only feature and bugfix may split", async () => {
  const repo = await freshRepo("role reference instances");
  const key = "roles.feature.instances";
  const set = await roleJson(repo, ["feature", "--instances", "4", "--json"]);
  assert.deepEqual(set, { command: "role", action: "set", role: "feature", key, status: "set", value: 4 });
  assert.equal(cfg(repo).roles?.["feature"]?.instances, 4);
  // bugfix splits too; an instance id writes its base role's key.
  const bugfix = await roleJson(repo, ["bugfix", "--instances", "2", "--json"]);
  assert.equal(bugfix["key"], "roles.bugfix.instances");
  assert.equal(cfg(repo).roles?.["bugfix"]?.instances, 2);
  const instance = await roleJson(repo, ["feature-2", "--instances", "5", "--json"]);
  assert.equal(instance["role"], "feature");
  assert.equal(instance["key"], key);
  assert.equal(cfg(repo).roles?.["feature"]?.instances, 5);
  // Only feature and bugfix may split: every other role is refused.
  const qa = await roleRefusal(repo, ["qa", "--instances", "2"]);
  assert.match(qa.err, /roles\.qa\.instances is only valid for feature and bugfix/);
  // The 1–8 range: 0, 9, a fraction and a non-number are each refused with the rule's wording.
  for (const bad of ["0", "9", "1.5", "abc"]) {
    const refusal = await roleRefusal(repo, ["feature", "--instances", bad]);
    assert.match(refusal.err, /roles\.feature\.instances must be an integer from 1 to 8/, `--instances ${bad} accepted`);
  }
  const cleared = await roleJson(repo, ["feature", "--clear-instances", "--json"]);
  assert.deepEqual(cleared, {
    command: "role", action: "clear", role: "feature", key, status: "cleared", oldValue: 5,
  });
  assert.equal(cfg(repo).roles?.["feature"]?.instances, undefined);
  const row = roleSegment();
  assert.match(row, /--instances <n>` sets how many parallel runners the role may have \(an integer from 1 to 8; only `feature` and `bugfix` may split\)/);
  assert.match(row, /--clear-instances` removes it, written to `roles\.<base>\.instances` for the base role/);
});

// --- the writes: the model-override fields ---

test("the Check state row's role reference: the model-override writes route to roles.<base> fields, honour the tier names and refuse a backend that cannot pair", async () => {
  const repo = await freshRepo("role reference model overrides");
  const provider = await roleJson(repo, ["feature", "--provider", "acme", "--json"]);
  assert.deepEqual(provider, {
    command: "role", action: "set", role: "feature", key: "roles.feature.provider", status: "set", value: "acme",
  });
  assert.equal(cfg(repo).roles?.["feature"]?.provider, "acme");
  // The model takes a model id or a tier name like `strong`.
  const model = await roleJson(repo, ["feature", "--model", "acme/m1", "--json"]);
  assert.equal(model["key"], "roles.feature.model");
  assert.equal(cfg(repo).roles?.["feature"]?.model, "acme/m1");
  const tier = await roleJson(repo, ["feature", "--model", "strong", "--json"]);
  assert.equal(tier["status"], "set");
  assert.equal(cfg(repo).roles?.["feature"]?.model, "strong");
  assert.ok(MODEL_TIERS.includes("strong"), "the row's example tier name is no longer a tier");
  // The thinking level rides the shared level set; a bogus level is refused.
  const thinking = await roleJson(repo, ["feature", "--thinking", "high", "--json"]);
  assert.equal(thinking["key"], "roles.feature.thinking");
  assert.equal(cfg(repo).roles?.["feature"]?.thinking, "high");
  const badThinking = await roleRefusal(repo, ["feature", "--thinking", "bogus"]);
  assert.match(badThinking.err, /roles\.feature\.thinking/);
  // The backend id is passed through as written; an unknown id is refused naming all four.
  const backend = await roleJson(repo, ["feature", "--backend", "pi", "--json"]);
  assert.equal(backend["key"], "roles.feature.backend");
  assert.equal(cfg(repo).roles?.["feature"]?.backend, "pi");
  const badBackend = await roleRefusal(repo, ["feature", "--backend", "zhang"]);
  for (const id of BACKEND_IDS) assert.ok(badBackend.err.includes(id), `the refusal no longer names ${id}`);
  // A backend whose id cannot pair with the role's model is refused, and nothing is written.
  await roleJson(repo, ["feature", "--model", "acme/m1", "--json"]);
  const bytes = cfgBytes(repo);
  const pair = await roleRefusal(repo, ["feature", "--backend", "claude"]);
  assert.match(pair.err, /claude takes its own model ids/);
  assert.equal(cfg(repo).roles?.["feature"]?.backend, "pi", "the refused backend write changed the file");
  assert.equal(cfgBytes(repo), bytes);
  // An instance id writes its base role's keys; the clearing twins remove them.
  const instance = await roleJson(repo, ["feature-2", "--provider", "huggingface", "--json"]);
  assert.equal(instance["role"], "feature");
  assert.equal(instance["key"], "roles.feature.provider");
  assert.equal(cfg(repo).roles?.["feature"]?.provider, "huggingface");
  const cleared = await roleJson(repo, ["feature", "--clear-provider", "--json"]);
  assert.deepEqual(cleared, {
    command: "role", action: "clear", role: "feature", key: "roles.feature.provider",
    status: "cleared", oldValue: "huggingface",
  });
  const notSet = await roleJson(repo, ["feature", "--clear-thinking", "--json"]);
  // thinking is still set from above; clearing it is a cleared write with its oldValue.
  assert.equal(notSet["status"], "cleared");
  assert.equal(notSet["oldValue"], "high");
  assert.equal(cfg(repo).roles?.["feature"]?.thinking, undefined);
  const row = roleSegment();
  assert.match(row, /`--model <id>` \(a model id or a tier name like `strong`\)/);
  assert.match(row, /`--thinking <level>` \(off\|minimal\|low\|medium\|high\|xhigh\|max\)/);
  assert.match(row, /`--backend <id>` \(pi\|claude\|opencode\|codex/);
  assert.match(row, /with the id passed through as written/);
  assert.match(row, /written to `roles\.<base>\.provider`\/`\.model`\/`\.thinking`\/`\.backend`/);
  assert.match(row, /a backend whose id cannot pair with the role's model is refused/);
  assert.match(
    row,
    /each with a clearing twin \(`--clear-provider`, `--clear-model`, `--clear-thinking`, `--clear-backend`\)/,
  );
  // The row's two enumerations agree with the code's own sets, in the code's order.
  assert.deepEqual(BACKEND_IDS, ["pi", "claude", "opencode", "codex"]);
  assert.deepEqual([...THINKING_LEVELS], ["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
});

// --- the writes: enable/disable ---

test("the Check state row's role reference: --enable/--disable write roles.<base>.enabled, refuse disabling the director, and report an already state without writing", async () => {
  const repo = await freshRepo("role reference enable");
  const key = "roles.feature.enabled";
  // initProject seeds the built-in roles enabled, so the first enable is the no-op.
  const already = await roleJson(repo, ["feature", "--enable", "--json"]);
  assert.deepEqual(already, {
    command: "role", action: "set", role: "feature", key, status: "unchanged", value: true,
  });
  const bytes = cfgBytes(repo);
  const alreadyProse = await roleRun(repo, ["feature", "--enable"]);
  assert.match(alreadyProse.out, /feature: already enabled/);
  assert.equal(cfgBytes(repo), bytes, "an already-enabled role's write touched the file");
  // An instance id writes its base role's key — while the base role is still enabled, so the
  // instance id is known (runnerIds skips disabled roles' instance ids).
  const instance = await roleJson(repo, ["feature-2", "--disable", "--json"]);
  assert.equal(instance["role"], "feature");
  assert.equal(instance["key"], key);
  assert.deepEqual(instance, {
    command: "role", action: "set", role: "feature", key, status: "set", value: false,
  });
  assert.equal(cfg(repo).roles?.["feature"]?.enabled, false);
  // A role already in the asked-for state reports itself and the file is not written.
  const disabledProse = await roleRun(repo, ["feature", "--disable"]);
  assert.match(disabledProse.out, /feature: already disabled/);
  const bytesAfter = cfgBytes(repo);
  const again = await roleJson(repo, ["feature", "--disable", "--json"]);
  assert.equal(again["status"], "unchanged");
  assert.equal(cfgBytes(repo), bytesAfter, "an already-disabled role's write touched the file");
  // The director cannot be disabled.
  const director = await roleRefusal(repo, ["director", "--disable"]);
  assert.match(director.err, /the director cannot be disabled/);
  const row = roleSegment();
  assert.match(row, /--enable`\/`--disable` set `roles\.<base>\.enabled`/);
  assert.match(row, /an instance id writes its base role's key; the director cannot be disabled/);
  assert.match(
    row,
    /a role already in the asked-for state is reported as `already enabled`\/`already disabled` and the file is not written/,
  );
});

// --- the writes: notes, instructions and the lessons rules the row states uniquely ---

test("the Check state row's role reference: the instructions write names the 4 KB cap and the base-id key, and --clear-lessons leaves the note untouched", async () => {
  const repo = await freshRepo("role reference instructions lessons");
  // The instructions file flag writes roles.<base>.instructions; the row's 4 KB cap is the
  // schema's 4096-char cap the write path enforces (ack shape pinned by docs-cli-role.test.ts).
  const instFile = path.join(repo, "standing.md");
  fs.writeFileSync(instFile, "use src/team.ts\n");
  const set = await roleJson(repo, ["feature", "--instructions-file", instFile, "--json"]);
  assert.equal(set["key"], "roles.feature.instructions");
  assert.equal(set["status"], "set");
  assert.equal(cfg(repo).roles?.["feature"]?.instructions, "use src/team.ts\n");
  const instance = await roleJson(repo, ["feature-2", "--instructions-file", instFile, "--json"]);
  assert.equal(instance["role"], "feature");
  assert.equal(instance["key"], "roles.feature.instructions");
  // --clear-lessons empties the store and leaves the note untouched.
  const note = "a note that must survive";
  saveRoleNote(roleNotesPath(repo, "feature"), note);
  writeRoleLessons(roleLessonsPath(repo, "feature"), 2, [{ id: "L1", date: "2026-12-01", text: "doomed" }]);
  const cleared = await roleJson(repo, ["feature", "--clear-lessons", "--json"]);
  assert.deepEqual(cleared, { command: "role", action: "clear", role: "feature", key: "lessons", status: "cleared" });
  assert.equal(fs.readFileSync(roleNotesPath(repo, "feature"), "utf8"), note, "--clear-lessons touched the note");
  const store = fs.readFileSync(roleLessonsPath(repo, "feature"), "utf8");
  assert.ok(!store.includes("doomed"), "the lessons store survived the clear");
  // The director has no lessons, like its note.
  const directorLessons = await roleRefusal(repo, ["director", "--clear-lessons"]);
  assert.match(directorLessons.err, /the director has no lessons/);
  const directorNotes = await roleRefusal(repo, ["director", "--clear-notes"]);
  assert.match(directorNotes.err, /the director has no notes/);
  const row = roleSegment();
  assert.match(
    row,
    /--instructions-file <path>` \(`-` for stdin\) replaces it, written to `roles\.<id>\.instructions` \(4 KB cap\) for the role's base id — an instance id like `feature-2` writes `roles\.feature\.instructions`/,
  );
  assert.match(
    row,
    /--clear-lessons` empties the role's lessons store .*it leaves the note untouched, and the director has no lessons, like its note/,
  );
});

// --- the --json acknowledgement shape for the holds and the model overrides ---

test("the Check state row's role reference: the holds and model-override --json acknowledge the row's set/clear templates", async () => {
  const repo = await freshRepo("role reference ack shape");
  // The four holds and the four model overrides each print the row's two templates: a set is
  // { command, action:"set", role, key, status (set or unchanged), value }, a clear is
  // { command, action:"clear", role, key, status (cleared or not_set; oldValue only when
  // cleared) }. Drive one write of each kind and check the object's shape against the row.
  const quiet = await roleJson(repo, ["feature", "--quiet-hours", "23:00-07:00", "--json"]);
  const cap = await roleJson(repo, ["feature", "--cap", "25", "--json"]);
  const interval = await roleJson(repo, ["feature", "--min-run-interval", "300", "--json"]);
  const instances = await roleJson(repo, ["feature", "--instances", "4", "--json"]);
  const model = await roleJson(repo, ["feature", "--model", "strong", "--json"]);
  for (const ack of [quiet, cap, interval, instances, model]) {
    assert.deepEqual(Object.keys(ack).sort(), ["action", "command", "key", "role", "status", "value"]);
    assert.equal(ack["command"], "role");
    assert.equal(ack["action"], "set");
    assert.ok(ack["status"] === "set" || ack["status"] === "unchanged");
    assert.equal(ack["role"], "feature");
  }
  const clearedQuiet = await roleJson(repo, ["feature", "--clear-quiet-hours", "--json"]);
  assert.deepEqual(Object.keys(clearedQuiet).sort(), ["action", "command", "key", "oldValue", "role", "status"]);
  assert.equal(clearedQuiet["action"], "clear");
  assert.equal(clearedQuiet["status"], "cleared");
  assert.ok("oldValue" in clearedQuiet, "a cleared write carries no oldValue");
  const clearedModel = await roleJson(repo, ["feature", "--clear-model", "--json"]);
  assert.equal(clearedModel["status"], "cleared");
  assert.equal(clearedModel["oldValue"], "strong");
  const unset = await roleJson(repo, ["qa", "--clear-cap", "--json"]);
  assert.deepEqual(Object.keys(unset).sort(), ["action", "command", "key", "role", "status"]);
  assert.equal(unset["status"], "not_set");
  assert.ok(!("oldValue" in unset), "a not_set clear carries an oldValue");
  const row = roleSegment();
  assert.match(
    row,
    /a set is `\{ command:"role", action:"set", role, key, status \(set or unchanged\), value \}`/,
  );
  assert.match(
    row,
    /a clear is `\{ command:"role", action:"clear", role, key, status \(cleared or not_set; oldValue only when cleared\) \}`/,
  );
  assert.match(row, /the four holds \(`--quiet-hours`, `--cap`, `--min-run-interval` and their clears, and `--instances`\/`--clear-instances`\)/);
  assert.match(row, /the model-override writes \(`--provider`, `--model`, `--thinking`, `--backend` and their clears\) each take `--json`/);
});

// --- the dashboard role drawer's editing twins ---

test("the Check state row's role reference: the dashboard role drawer's editing twins write the same keys and cores as the CLI flags", () => {
  const configCommands = fileUnder(ROOT, "src/gui/gui-config-commands.ts");
  const operatorCommands = fileUnder(ROOT, "src/gui/gui-operator-commands.ts");
  const drawer = fileUnder(ROOT, "src/ui/gui/gui-client-drawer.ts");
  const row = roleSegment();
  // Each drawer editor writes the same dotted key the CLI flag writes, under the base role.
  assert.match(configCommands, /setConfigKey\(root, "maxDailyCostUsdPerRole\." \+ baseRole/);
  assert.ok(row.includes("sets the role's daily cap, writing `maxDailyCostUsdPerRole.<role>`"));
  assert.ok(configCommands.includes("`roles.${base}.minRunIntervalSeconds`"));
  assert.ok(row.includes("sets the role's min run interval, writing `roles.<base>.minRunIntervalSeconds`"));
  assert.ok(configCommands.includes("`roles.${base}.instances`"));
  assert.ok(row.includes("sets the role's instance count, writing `roles.<base>.instances`"));
  assert.ok(configCommands.includes("`roles.${base}.instructions`"));
  assert.ok(row.includes("edits or clears the standing instructions, writing `roles.<base>.instructions`"));
  assert.ok(configCommands.includes("`quietHoursPerRole.${base}`"));
  assert.ok(row.includes("sets or clears the role's own quiet-hours window, writing `quietHoursPerRole.<base>`"));
  assert.match(configCommands, /setRoleModelFields\(root, base, fields\)/);
  assert.match(configCommands, /for \(const key of \["provider", "model", "thinking", "backend"\] as const\)/);
  assert.ok(row.includes("sets the role's model overrides, writing `roles.<base>.provider`/`.model`/`.thinking`/`.backend`"));
  assert.ok(configCommands.includes("`roles.${base}.enabled`"));
  // The notes editor shows the draft's byte size against the 4 KB cap as you type, and the
  // notes/lessons actions ride the same saveRoleNote/clearRoleLessons cores the flags use.
  assert.match(
    drawer,
    /noteUsageText = \(text\) => "Note: " \+ new TextEncoder\(\)\.encode\(String\(text\)\)\.length \+ " of " \+ ROLE_NOTES_MAX_BYTES \+ " bytes"/,
  );
  assert.match(drawer, /ev\.target\.id === "noteedittext"[\s\S]{0,200}noteUsageText\(ev\.target\.value\)/);
  assert.match(operatorCommands, /saveRoleNote\(roleNotesPath\(root, role\), text\)/);
  assert.match(operatorCommands, /clearRoleLessons\(roleLessonsPath\(root, role\)\)/);
  assert.ok(drawer.includes("data-act='lesson-clear'"), "the drawer's Lessons section lost its clear action");
  assert.ok(row.includes("its notes editor shows the draft's byte size against the 4 KB cap as you type"));
  assert.ok(row.includes("clears the role's lessons from its Lessons section"));
});

// --- agreements with the `| Watch one role |` row (pinned by test/docs-cli-role.test.ts) ---

test("the Check state row's role segment agrees with the Watch one role row on the recent-runs usage segment", () => {
  const check = usageClause(rowText());
  const watch = usageClause(watchRowText());
  assert.equal(check, watch, "the two rows' recent-runs usage clauses drifted apart");
  assert.ok(check.includes("` · $0.42 est.`"), "the shared clause no longer names the subscription suffix");
});

test("the Check state row's role segment agrees with the Watch one role row on the acknowledgement field vocabulary and status list", () => {
  const watch = watchRowText();
  const row = roleSegment();
  // The Watch row's template and status list, the contract docs-cli-role.test.ts drives.
  assert.match(watch, /\{ command:"role", action, role, key, status, value\|oldValue \}/);
  const statusList = /`status` ([a-z_/]+),/.exec(watch);
  assert.ok(statusList, "the Watch row no longer lists its acknowledgement statuses");
  const watchStatuses = statusList![1]!.split("/");
  // The Check row's hold/model-override templates use exactly that vocabulary: every field
  // name appears in its ack clause, and every status it prints is one the Watch row lists.
  const ackClause = /each take `--json`, which prints one acknowledgement object[\s\S]*?without parsing the prose/.exec(row);
  assert.ok(ackClause, "the Check row no longer describes its acknowledgement objects");
  for (const field of ["command", "action", "role", "key", "status", "value", "oldValue"])
    assert.ok(ackClause![0]!.includes(field), `the Check row's ack clause dropped ${field}`);
  for (const status of ["set", "unchanged", "cleared", "not_set"])
    assert.ok(watchStatuses.includes(status), `the Watch row's status list dropped ${status}`);
  // The Check row's own status parentheticals agree with the Watch list.
  assert.match(row, /status \(set or unchanged\)/);
  assert.match(row, /status \(cleared or not_set/);
});

test("the Check state row's role segment agrees with the Watch one role row on the base-id key rule", () => {
  const row = roleSegment();
  assert.match(row, /`role` the base role for a config-backed write \(the role id for a note\)/);
  assert.match(watchRowText(), /`role` the id written — the base id for an instance's config-backed write/);
  // Both rows state the same rule: a config-backed write reports the base role, a note the id.
});

test("the Check state row's role segment carries the full reference the Watch one role row points at", () => {
  const row = roleSegment();
  assert.match(
    watchRowText(),
    /the hold and model-override writes take `--json` the same way, documented with the full `tumwater role` reference under `Check state`/,
  );
  // The pointer lands: the Check row names every deferred flag — the four holds and the four
  // model overrides, each with its clearing twin — and the ack shape they take.
  for (const flag of [
    "--quiet-hours", "--clear-quiet-hours", "--cap", "--clear-cap",
    "--min-run-interval", "--clear-min-run-interval", "--instances", "--clear-instances",
    "--provider", "--clear-provider", "--model", "--clear-model",
    "--thinking", "--clear-thinking", "--backend", "--clear-backend",
  ])
    assert.ok(row.includes(flag), `the Check row's reference dropped ${flag}`);
  assert.match(row, /the four holds/);
});

test("the Check state row's role segment agrees with the Watch one role row that the drawer edits the notes the same way", () => {
  const row = roleSegment();
  assert.match(row, /the dashboard's role drawer edits or clears the notes the same way/);
  // "The same way" is the CLI notes write forms the Watch row pins: clear, or replace from a
  // file (`-` for stdin). Both rows must still name them.
  assert.match(row, /--clear-notes` clears that role's notes and `--notes-file <path>` \(`-` for stdin\) replaces them/);
  assert.match(watchRowText(), /--clear-notes`\/`--notes-file <path>`/);
});
