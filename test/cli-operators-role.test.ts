// The `tumwater role` slice of the operator commands (see cli-operators.test.ts for the split):
// the read-only view, the notes and instructions writes, and the refusals every role write
// shares. The other role writes live in cli-operators-role-holds.test.ts,
// cli-operators-role-roster.test.ts and cli-operators-role-model.test.ts.

import test from "node:test";
import { readJson } from "./helpers/json-read.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { helpTopic } from "../src/cli/cli-help.js";
import { initProject } from "../src/init/init.js";
import { roleLessonsPath, roleNotesPath } from "../src/paths.js";
import { oneLine } from "./helpers/oracles.js";
import { readRoleLessons, writeRoleLessons } from "../src/roles/role-notes-write.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { queuedRolePromptCount } from "../src/inbox/inbox.js";
import { cli, CLI } from "./helpers/cli-harness.js";
import { spawnSync } from "node:child_process";
import type { TeamConfigFile } from "./fixtures/config-fixtures.js";

// --- role <id>: one role's standing prompt and resolved settings (read-only) ---
// Like backlog, the command gates on nothing: its collector degrades to empty answers on a
// missing read, so it works with the team stopped. The queue-survival assertion here is the
// end-to-end half of the preview seam's contract (test/role-view.test.ts and
// test/run-prompt.test.ts pin the unit halves): an inspection must never consume a queued
// prompt.

test("role prints one role's standing prompt, and a queued prompt survives inspection", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role inspection");

  let r = await cli(repo, "role", "feature");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /# tumwater role: feature/);
  assert.match(r.stdout, /Implement the SINGLE most valuable planned feature in PLANS\.md/); // the find text, verbatim
  assert.match(r.stdout, /## Next run's prompt/);

  // A queued per-role prompt appears inside the previewed next prompt AND survives — two
  // inspections in a row both show it, and the queue file count is unchanged.
  r = await cli(repo, "prompt", "--role", "feature", "check the scheduler first");
  assert.equal(r.code, 0);
  r = await cli(repo, "role", "feature");
  assert.match(r.stdout, /check the scheduler first/);
  r = await cli(repo, "role", "feature");
  assert.match(r.stdout, /check the scheduler first/);
  assert.equal(queuedRolePromptCount(repo, "feature"), 1);

  // --json prints the collector's own payload as one JSON document, not a re-parse of the
  // render — the same shape the Markdown branch consumed.
  r = await cli(repo, "role", "feature", "--json");
  assert.equal(r.code, 0);
  const payload = JSON.parse(r.stdout) as { id: string; nextPrompt: string; title: string };
  assert.equal(payload.id, "feature");
  assert.equal(payload.title, "feature implementer");
  assert.match(payload.nextPrompt, /check the scheduler first/);
});

test("role --retire-lesson drops one lesson by id and never reuses it", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role retire lesson");
  const store = roleLessonsPath(repo, "feature");
  const seed = () =>
    writeRoleLessons(store, 3, [
      { id: "L1", date: "2026-11-20", text: "first" },
      { id: "L2", date: "2026-11-21", text: "second" },
    ]);
  seed();

  let r = await cli(repo, "role", "feature", "--retire-lesson", "L1");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: L1 retired/);
  const after = readRoleLessons(store);
  assert.deepEqual(after.lessons.map((l) => l.id), ["L2"]);
  assert.equal(after.nextId, 3, "the retired id's counter slot is kept, so a later add never takes L1");

  // The --role spelling every role-targeting command shares reaches the same write.
  r = await cli(repo, "role", "--role", "feature", "--retire-lesson", "L2");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: L2 retired/);
  assert.deepEqual(readRoleLessons(store).lessons, []);

  seed();
  r = await cli(repo, "role", "feature", "--retire-lesson", "L2", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "retire",
    role: "feature",
    key: "lessons",
    status: "retired",
    value: "L2",
  });
  assert.deepEqual(readRoleLessons(store).lessons.map((l) => l.id), ["L1"]);

  // Each refusal exits 1 and leaves the store's bytes untouched.
  seed();
  const bytes = fs.readFileSync(store, "utf8");
  r = await cli(repo, "role", "feature", "--retire-lesson", "L9");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /L9/);
  assert.match(r.stderr, /tumwater role feature/);
  for (const bad of ["1", "l1", "L0"]) {
    r = await cli(repo, "role", "feature", "--retire-lesson", bad);
    assert.equal(r.code, 1, `${bad} is refused`);
    assert.match(r.stderr, /L<n>/);
  }
  r = await cli(repo, "role", "feature", "--retire-lesson", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--retire-lesson needs a value/);
  r = await cli(repo, "role", "director", "--retire-lesson", "L1");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /the director has no lessons/);
  r = await cli(repo, "role", "feature", "--retire-lesson", "L1", "--clear-lessons");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /not both/);
  r = await cli(repo, "role", "feature", "--retire-lesson", "L1", "--clear-notes");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /cannot share one invocation/);
  r = await cli(repo, "role", "feature", "--retire-lesson", "L1", "-f");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /repaints the role read-only/);
  assert.equal(fs.readFileSync(store, "utf8"), bytes);
});

// A trailing valued flag fails at the shared gate: valueClaim's fallback wording for a
// spec without a missingValue of its own, before the body's own guard can fire.
test("role --retire-lesson with no value refuses with the gate's needs-a-value wording", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role retire trailing");
  const r = await cli(repo, "role", "feature", "--retire-lesson");
  assert.equal(r.code, 1);
  assert.equal(r.stderr.trim(), "tumwater: --retire-lesson needs a value");
});

// The retire write's one remaining failure path: the store reads fine and the held check
// passes, but the lessons directory is read-only, so the lock's temp dir cannot be created
// inside it. acquireStep names a non-retryable errno and fails now (waiting to the deadline
// would replace the real cause with a timeout), and retireLesson's catch surfaces it as one
// clean CLI failure — the write-failures file's oracle on the lessons-store side: exit 1, no
// acknowledgement, the named lock failure on stderr, no stack trace, store byte-identical.
test("role --retire-lesson against a read-only lessons store exits 1 naming the lock failure, store untouched", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role retire unwritable store");
  const store = roleLessonsPath(repo, "feature");
  const dir = path.dirname(store);
  writeRoleLessons(store, 3, [
    { id: "L1", date: "2026-11-20", text: "first" },
    { id: "L2", date: "2026-11-21", text: "second" },
  ]);
  const before = fs.readFileSync(store, "utf8");
  fs.chmodSync(dir, 0o555); // the store reads; the lock's mkdir inside the dir cannot
  try {
    const r = await cli(repo, "role", "feature", "--retire-lesson", "L1");
    assert.equal(r.code, 1, "the write failure exits 1, not 0 and not a stack trace");
    assert.equal(r.stdout, "", "no acknowledgement prints before the failure");
    assert.match(r.stderr, /cannot acquire lock/, "stderr names the lock the write could not take");
    assert.ok(
      r.stderr.includes(path.join(dir, "feature.md.lock")),
      `the message names this store's lock path, got: ${r.stderr}`,
    );
    assert.match(r.stderr, /EACCES: permission denied/, "the read-only dir's errno rides through");
    assert.doesNotMatch(r.stderr, /holds no lesson/, "the held check passed — the store holds L1");
    assert.doesNotMatch(r.stderr, /^\s+at\s/m, "one clean failure line, no stack frames");
    assert.equal(fs.readFileSync(store, "utf8"), before, "the store is left byte-identical");
    assert.deepEqual(readRoleLessons(store).lessons.map((l) => l.id), ["L1", "L2"]);
  } finally {
    fs.chmodSync(dir, 0o755); // restore so the harness cleanup can remove the repo
  }
});

test("role --clear-notes and --notes-file write the role's notes", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role notes");
  const notes = roleNotesPath(repo, "feature");
  const file = path.join(repo, "n.md");
  fs.writeFileSync(file, "use team.ts");

  let r = await cli(repo, "role", "feature", "--notes-file", file);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: notes saved/);
  assert.equal(fs.readFileSync(notes, "utf8"), "use team.ts");
  r = await cli(repo, "role", "feature");
  assert.match(r.stdout, /use team\.ts/);

  fs.writeFileSync(notes, "old");
  r = await cli(repo, "role", "--notes-file", file, "feature");
  assert.equal(r.code, 0);
  assert.equal(fs.readFileSync(notes, "utf8"), "use team.ts");

  const big = path.join(repo, "big.md");
  fs.writeFileSync(big, "x".repeat(4097));
  r = await cli(repo, "role", "feature", "--notes-file", big);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /shorten it to at most 4096 bytes/);
  assert.equal(fs.readFileSync(notes, "utf8"), "use team.ts");

  // --json on a notes set prints the role write acknowledgement with the note text as value,
  // in place of the prose confirmation: the whole stdout is one object.
  r = await cli(repo, "role", "feature", "--notes-file", file, "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "set",
    role: "feature",
    key: "notes",
    status: "set",
    value: "use team.ts",
  });
  assert.equal(fs.readFileSync(notes, "utf8"), "use team.ts");

  // The 4 KB cap still fires with --json: exit 1, the stderr wording, empty stdout, and the
  // old note left in place.
  r = await cli(repo, "role", "feature", "--notes-file", big, "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /shorten it to at most 4096 bytes/);
  assert.equal(r.stdout, "");
  assert.equal(fs.readFileSync(notes, "utf8"), "use team.ts");

  // The prose clear path is unchanged.
  r = await cli(repo, "role", "feature", "--clear-notes");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: notes cleared/);
  assert.equal(fs.readFileSync(notes, "utf8"), "");

  // A notes clear with --json prints the clear acknowledgement (no value) instead.
  fs.writeFileSync(notes, "old");
  r = await cli(repo, "role", "feature", "--clear-notes", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "clear",
    role: "feature",
    key: "notes",
    status: "cleared",
  });
  assert.equal(fs.readFileSync(notes, "utf8"), "");

  // The read form's --json still prints the collector's pretty document, so a cleared note
  // reads back as null.
  r = await cli(repo, "role", "feature", "--json");
  assert.equal((JSON.parse(r.stdout) as { notes: string | null }).notes, null);

  for (const [args, msg] of [
    [["feature", "--clear-notes", "--notes-file", "x"], /not both/],
    [["feature", "--clear-notes", "--notes-file", "x", "--json"], /not both/],
    [["director", "--clear-notes", "--json"], /director has no notes/],
    [["bogus", "--clear-notes"], /unknown role: bogus/],
    [["bogus", "--clear-notes", "--json"], /unknown role: bogus/],
  ] as const) {
    r = await cli(repo, "role", ...args);
    assert.equal(r.code, 1, args.join(" "));
    assert.match(r.stderr, msg);
    assert.equal(r.stdout, "", `${args.join(" ")} prints nothing to stdout`);
  }
});

test("role --clear-instructions and --instructions-file write the role's instructions", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role instructions");
  const config = () => readJson<TeamConfigFile>(path.join(repo, "tumwater.json"));

  // Literal storage: a file whose whole content is `123` must stay the string "123" (the
  // JSON.stringify wrapper beats setConfigKey's JSON-parse fallback, which would re-type it).
  const file = path.join(repo, "inst.md");
  fs.writeFileSync(file, "123");
  let r = await cli(repo, "role", "feature", "--instructions-file", file);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: instructions saved \(3 chars\)/);
  assert.equal(config().roles.feature.instructions, "123");

  // The rendered view and --json carry the override.
  r = await cli(repo, "role", "feature", "--json");
  assert.equal(JSON.parse(r.stdout).instructions, "123");
  r = await cli(repo, "role", "feature");
  assert.match(r.stdout, /## Instructions override/);

  // `--instructions-file -` reads the text from stdin.
  const stdin = spawnSync(process.execPath, [CLI, "role", "feature", "--instructions-file", "-"], {
    cwd: repo, timeout: 20_000, input: "use src/team.ts\n", encoding: "utf8",
  });
  assert.equal(stdin.status, 0, stdin.stderr);
  assert.equal(config().roles.feature.instructions, "use src/team.ts\n");

  // Over the 4096-char cap the config validator refuses and leaves the file unchanged.
  const big = path.join(repo, "big.md");
  fs.writeFileSync(big, "x".repeat(4097));
  r = await cli(repo, "role", "feature", "--instructions-file", big);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /at most 4096/);
  assert.equal(config().roles.feature.instructions, "use src/team.ts\n");

  // An instance id targets its base role: feature-2 writes roles.feature.instructions.
  // (feature-2 is a known id only once the base role has instances configured.)
  const configured = readJson<TeamConfigFile>(path.join(repo, "tumwater.json"));
  configured.roles = { ...configured.roles, feature: { ...configured.roles.feature, instances: 2 } };
  fs.writeFileSync(path.join(repo, "tumwater.json"), JSON.stringify(configured, null, 2));
  const base = path.join(repo, "base.md");
  fs.writeFileSync(base, "for base");
  r = await cli(repo, "role", "feature-2", "--instructions-file", base);
  assert.equal(r.code, 0);
  assert.equal(config().roles.feature.instructions, "for base");

  // An instance id with --json reports the base role and its base key in the acknowledgement
  // (not the instance id): re-writing "for base" is an unchanged no-op, but the object names
  // feature and roles.feature.instructions.
  r = await cli(repo, "role", "feature-2", "--instructions-file", base, "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "set",
    role: "feature",
    key: "roles.feature.instructions",
    status: "unchanged",
    value: "for base",
  });
  assert.equal(config().roles.feature.instructions, "for base");

  // --json on a set that changes the value prints the set acknowledgement with the stored
  // value as value (here the instance write left "for base", so a new value is a set). A
  // numeric-looking file stays the string "123", the JSON.stringify wrapper beating
  // setConfigKey's JSON-parse fallback.
  const jfile = path.join(repo, "jinst.md");
  fs.writeFileSync(jfile, "123");
  r = await cli(repo, "role", "feature", "--instructions-file", jfile, "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "set",
    role: "feature",
    key: "roles.feature.instructions",
    status: "set",
    value: "123",
  });
  assert.equal(config().roles.feature.instructions, "123");

  // The 4096-char cap still fires with --json: exit 1, the stderr wording, empty stdout, and
  // the stored value unchanged.
  r = await cli(repo, "role", "feature", "--instructions-file", big, "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /at most 4096/);
  assert.equal(r.stdout, "");
  assert.equal(config().roles.feature.instructions, "123");

  // Clearing removes the key (undefined, not an empty string).
  r = await cli(repo, "role", "feature", "--clear-instructions");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: instructions cleared/);
  assert.equal(config().roles.feature.instructions, undefined);

  // A clear with --json prints the clear acknowledgement naming the removed value as
  // oldValue; a second --json clear (no key left) reports not_set with no oldValue.
  const setBack = readJson<TeamConfigFile>(path.join(repo, "tumwater.json"));
  setBack.roles = { ...setBack.roles, feature: { ...setBack.roles.feature, instructions: "for base" } };
  fs.writeFileSync(path.join(repo, "tumwater.json"), JSON.stringify(setBack, null, 2));
  r = await cli(repo, "role", "feature", "--clear-instructions", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "clear",
    role: "feature",
    key: "roles.feature.instructions",
    status: "cleared",
    oldValue: "for base",
  });
  assert.equal(config().roles.feature.instructions, undefined);
  const beforeNotSet = fs.readFileSync(path.join(repo, "tumwater.json"), "utf8");
  r = await cli(repo, "role", "feature", "--clear-instructions", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "clear",
    role: "feature",
    key: "roles.feature.instructions",
    status: "not_set",
  });
  assert.equal(fs.readFileSync(path.join(repo, "tumwater.json"), "utf8"), beforeNotSet, "not_set leaves the file byte-identical");

  // The read form's --json still prints the collector's pretty document, so a cleared
  // override reads back as null.
  r = await cli(repo, "role", "feature", "--json");
  assert.equal(JSON.parse(r.stdout).instructions, null);

  // Refusals.
  for (const [args, msg] of [
    [["feature", "--clear-instructions", "--instructions-file", "x"], /not both/],
    [["feature", "--clear-instructions", "--instructions-file", "x", "--json"], /not both/],
    [["feature", "--clear-notes", "--instructions-file", "x"], /notes and instructions writes/],
    [["bogus", "--clear-instructions"], /unknown role: bogus/],
    [["bogus", "--clear-instructions", "--json"], /unknown role: bogus/],
  ] as const) {
    r = await cli(repo, "role", ...args);
    assert.equal(r.code, 1, args.join(" "));
    assert.match(r.stderr, msg);
    assert.equal(r.stdout, "", `${args.join(" ")} prints nothing to stdout`);
  }

  // The director is allowed for instructions (its override reaches its own runs), unlike
  // the notes branch's director refusal; it never held a key, so a --json clear is not_set.
  r = await cli(repo, "role", "director", "--clear-instructions");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /director: instructions cleared/);
  r = await cli(repo, "role", "director", "--clear-instructions", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "clear",
    role: "director",
    key: "roles.director.instructions",
    status: "not_set",
  });
});

// The role stanza's nine --json brace lists are the ack contract a script reads — the main
// stanza says the acks exist "so a script can hold or release a role without parsing the
// prose" — and the family is behavior-pinned by whole-object deepEquals in three test files,
// so a payload change fails those. This check ties each list to the ack object its stanza
// names, the way the init check in test/help.test.ts ties the init list to initJson's keys:
// a field added to an ack without the help's list growing fails here instead of shipping
// silent. The sayJson emitters in src/cli/cli-role-command.ts are module-private, so every
// payload is measured through a cli() run on one fixture repo, in the help's stanza order.

/** One brace list's keys in help order: the (...) annotation groups are stripped — an
 * annotation naming `oldValue` is reported so the caller can extend the keys the way the
 * cleared ack does — the remainder splits on commas, and each token keeps its leading
 * identifier, so `command:"role"` and `key:"roles.<base>.enabled"` yield their key names. */
function helpListKeys(list: string): { keys: string[]; namesOldValue: boolean } {
  const namesOldValue = /\([^()]*oldValue[^()]*\)/.test(list);
  const bare = list.replace(/[{}]/g, "").replace(/\([^()]*\)/g, "");
  const keys = bare
    .split(",")
    .map((token) => token.trim().split(":")[0]!.trim())
    .filter((key) => key.length > 0);
  return { keys, namesOldValue };
}

test("role help's nine --json brace lists deepEqual the measured ack objects' keys", async () => {
  const topic = helpTopic("role");
  assert.ok(topic, "the role help topic is missing");
  const lists = oneLine(topic).match(/\{[^{}]*\}/g) ?? [];
  assert.ok(
    lists.length === 9,
    `role help's ack brace lists drifted in count: expected nine, got ${lists.length}`,
  );

  // The nine lists in stanza order: the main stanza's set and clear shapes, the --clear-notes,
  // --clear-lessons, --retire-lesson, --notes-file, --clear-instructions and --instructions-file
  // stanzas' lists, and the --enable/--disable stanza's set list.
  // The count assert above guarantees the nine slots, so the tuple cast is safe.
  const [mainSet, mainClear, notesClear, lessonsClear, retire, notesSet, instClear, instSet, enableSet] =
    lists as [string, string, string, string, string, string, string, string, string];

  const repo = makeRepo();
  await initProject(repo, "cli role ack keys");
  const ack = async (...args: string[]): Promise<Record<string, unknown>> => {
    const r = await cli(repo, "role", "feature", ...args);
    assert.equal(r.code, 0, `role feature ${args.join(" ")} refused: ${r.stderr}`);
    return JSON.parse(r.stdout) as Record<string, unknown>;
  };

  // not_set: the hold pair's unset arm on the untouched repo (no cap key to clear).
  const notSet = await ack("--clear-cap", "--json");
  // The hold pair's set arm, then its immediate clear — the cleared ack adds oldValue.
  const setAck = await ack("--quiet-hours", "23:00-07:00", "--json");
  const clearedAck = await ack("--clear-quiet-hours", "--json");
  // The notes pair: the set carries the note text as value; the clear is always five keys.
  const notesFile = path.join(repo, "notes.md");
  fs.writeFileSync(notesFile, "use team.ts");
  const notesSetAck = await ack("--notes-file", notesFile, "--json");
  const notesCleared = await ack("--clear-notes", "--json");
  // The lessons pair: retire names the dropped lesson as value; clear empties the store.
  const store = roleLessonsPath(repo, "feature");
  writeRoleLessons(store, 3, [{ id: "L1", date: "2026-11-20", text: "first" }]);
  const retired = await ack("--retire-lesson", "L1", "--json");
  const lessonsCleared = await ack("--clear-lessons", "--json");
  // The instructions pair: a clear before any set is not_set; after a set it is cleared
  // with oldValue.
  const instNotSet = await ack("--clear-instructions", "--json");
  const instFile = path.join(repo, "inst.md");
  fs.writeFileSync(instFile, "keep me");
  const instSetAck = await ack("--instructions-file", instFile, "--json");
  const instCleared = await ack("--clear-instructions", "--json");
  // The enable/disable list: the already-enabled role answers unchanged, the same six keys.
  const enableAck = await ack("--enable", "--json");

  const drift = (list: string, ackName: string, helpKeys: string[], ackKeys: string[]): string =>
    `role help's brace list ${list} drifted from the ${ackName} ack's keys — ` +
    `help says [${helpKeys.join(", ")}], ack returns [${ackKeys.join(", ")}]`;

  const check = (list: string, ackName: string, ackObj: Record<string, unknown>): void => {
    const { keys } = helpListKeys(list);
    assert.deepEqual(keys, Object.keys(ackObj), drift(list, ackName, keys, Object.keys(ackObj)));
  };

  // The four set lists deepEqual the set ack's six keys.
  check(mainSet, "set", setAck);
  check(notesSet, "notes set", notesSetAck);
  check(instSet, "instructions set", instSetAck);
  check(enableSet, "enable", enableAck);
  // The retire list deepEqual the retire ack's six keys.
  check(retire, "retire", retired);
  // The --clear-notes and --clear-lessons lists deepEqual their five-key acks.
  check(notesClear, "notes clear", notesCleared);
  check(lessonsClear, "lessons clear", lessonsCleared);
  // The two annotated clear lists deepEqual the base five against the not_set ack, and the
  // base five plus oldValue against the cleared ack — the extension is driven by the list's
  // own annotation, so an annotation that drops oldValue fails the cleared comparison.
  for (const [list, notSetAck, cleared] of [
    [mainClear, notSet, clearedAck],
    [instClear, instNotSet, instCleared],
  ] as const) {
    const { keys, namesOldValue } = helpListKeys(list);
    assert.deepEqual(keys, Object.keys(notSetAck), drift(list, "not_set", keys, Object.keys(notSetAck)));
    const clearedKeys = namesOldValue ? [...keys, "oldValue"] : keys;
    assert.deepEqual(
      clearedKeys,
      Object.keys(cleared),
      drift(list, "cleared", clearedKeys, Object.keys(cleared)),
    );
  }
});

test("role writes report a broken tumwater.json instead of crashing on it", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role broken config");

  // A tumwater.json that cannot be parsed makes every config-core write fail. The role write
  // branches' `if (!result.ok) fail(result.error)` path must surface the parse error — the same
  // wording `config set` gives — and leave the (already broken) file untouched rather than
  // crash or half-write. requireKnownRole falls back to defaultConfig on a failed load, so the
  // id still resolves and the write reaches the config core.
  const broken = "{ broken";
  fs.writeFileSync(path.join(repo, "tumwater.json"), broken);
  const instFile = path.join(repo, "inst.md");
  fs.writeFileSync(instFile, "keep me");
  // The model-triple branches resolve the role against a built-in default config on a failed
  // load (`loadConfigSafe(root).config ?? defaultConfig()`), so a valid id still resolves and
  // the write reaches the config core, whose parse failure is what the operator is owed — the
  // same `?? defaultConfig` fallback the cap and instances branches take, covered here so a
  // broken file cannot crash these three branches either.
  for (const args of [
    ["feature", "--cap", "5"], // the shared six-hold set path (writeRoleConfigKey)
    ["feature", "--clear-cap"], // the shared six-hold unset path
    ["feature", "--enable"], // the enable/disable write
    ["feature", "--instructions-file", instFile], // the instructions set path
    ["feature", "--clear-instructions"], // the instructions unset path (its own `!result.ok` fail)
    // The model triple branches fall back to defaultConfig on a failed load (their own
    // `?? defaultConfig()` arm, not the shared six-hold path), so they must hit that
    // fallback before the config core reports the parse error.
    ["feature", "--provider", "openai"], // provider branch's defaultConfig fallback
    ["feature", "--model", "gpt-5"], // model branch's defaultConfig fallback
    ["feature", "--thinking", "high"], // thinking branch's defaultConfig fallback
  ]) {
    const r = await cli(repo, "role", ...args);
    assert.equal(r.code, 1, args.join(" "));
    assert.match(r.stderr, /tumwater\.json is not valid JSON/, args.join(" "));
    assert.equal(fs.readFileSync(path.join(repo, "tumwater.json"), "utf8"), broken, "file untouched");
  }
});

test("a valued role write flag followed by another flag refuses with its own needs-a-value wording", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role flag-as-value");

  // `--model` immediately followed by another flag means the model value is missing, so the
  // refusal names --model and the flag token instead of a downstream, unrelated message.
  let r = await cli(repo, "role", "feature", "--model", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--model needs a value \(the next token "--json" is a flag, not a value\)/);
  r = await cli(repo, "role", "feature", "--model", "--provider", "y");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--model needs a value \(the next token "--provider" is a flag, not a value\)/);
  r = await cli(repo, "role", "feature", "--thinking", "--cap", "5");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--thinking needs a value \(the next token "--cap" is a flag, not a value\)/);

  // A genuinely valued triple still works, and a genuinely shared (both-valued) one still
  // reports the share refusal, not the missing-value one.
  r = await cli(repo, "role", "feature", "--provider", "openai");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: provider set to openai/);
  // The file-shaped flags refuse a slipped flag in their value slot with the same shared
  // wording instead of reading the flag token as a path that fails deep with a misleading
  // "cannot read prompt file": the guard the model writes get above covers them too.
  r = await cli(repo, "role", "feature", "--notes-file", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--notes-file needs a value \(the next token "--json" is a flag, not a value\)/);
  r = await cli(repo, "role", "feature", "--instructions-file", "--quiet-hours");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--instructions-file needs a value \(the next token "--quiet-hours" is a flag, not a value\)/);
});

test("role's six remaining valued write flags each refuse a flag-shaped value with their own full wording", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role flag loop membership");

  // cmdRole's rejectFlagLookingValue loop is hand-maintained data: a valued write flag missing
  // from the list takes the next `--` token as its value and fails downstream with a
  // misleading message. The test above pins --model, --thinking, --notes-file and
  // --instructions-file, and the retire test pins --retire-lesson; these six are the rest of
  // the loop, so together the eleven pins cover its membership — dropping any flag from the
  // loop reddens one of them. Each refusal is pinned in full (flag name, quoted next token),
  // per site, so a lifted flag or a lost quoting clause cannot pass a looser match.
  for (const flag of ["--provider", "--backend", "--cap", "--min-run-interval", "--instances", "--quiet-hours"]) {
    const r = await cli(repo, "role", "feature", flag, "--json");
    assert.equal(r.code, 1, `${flag} refuses a flag-shaped value`);
    assert.equal(
      r.stderr.trim(),
      `tumwater: ${flag} needs a value (the next token "--json" is a flag, not a value)`,
    );
  }
});

test("role --notes-file and --instructions-file refuse an empty value by name, leaving prior state untouched", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role empty file values");

  // The gate above refuses a missing value or a `--`-token value; an empty-string token is
  // neither (it is not trailing and does not start with `--`), so the write helper's own
  // `|| fail` guard is what refuses it — naming the flag, instead of reading "" as a path
  // that fails deep with a misleading "cannot read prompt file". The refusal lands before any
  // write, so a prior note and instruction survive it.
  const notesFile = path.join(repo, "n.md");
  fs.writeFileSync(notesFile, "use team.ts");
  let r = await cli(repo, "role", "feature", "--notes-file", notesFile);
  assert.equal(r.code, 0);
  const notes = roleNotesPath(repo, "feature");
  r = await cli(repo, "role", "feature", "--notes-file", "");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--notes-file needs a path/);
  assert.equal(fs.readFileSync(notes, "utf8"), "use team.ts");

  const config = () => readJson<TeamConfigFile>(path.join(repo, "tumwater.json"));
  const instFile = path.join(repo, "inst.md");
  fs.writeFileSync(instFile, "keep me");
  r = await cli(repo, "role", "feature", "--instructions-file", instFile);
  assert.equal(r.code, 0);
  r = await cli(repo, "role", "feature", "--instructions-file", "");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--instructions-file needs a path/);
  assert.equal(config().roles.feature.instructions, "keep me");
});

test("role validates its arguments like every other command", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role validation");

  // No id at all.
  let r = await cli(repo, "role");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /tumwater role needs a role id/);

  // Unknown role: the shared unknownRoleMessage wording, exit 1.
  r = await cli(repo, "role", "bogus");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /unknown role: bogus \(valid ids: feature, bugfix/);

  // Unknown flags and stray positionals are rejected like every other command.
  r = await cli(repo, "role", "--rol", "feature");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /unknown argument: --rol/);
  r = await cli(repo, "role", "feature", "extra");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /unknown argument: extra/);

  // Both spellings at once is a mistake, not a silent pick of one.
  r = await cli(repo, "role", "feature", "--role", "qa");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /give the role id once/);

  // The --role spelling every other role-targeting command shares works too.
  r = await cli(repo, "role", "--role", "qa");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /# tumwater role: qa/);
});

test("role takes the same id in both spellings as a repetition, not the conflict the refusal names", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role both spellings");
  const r = await cli(repo, "role", "feature", "--role", "feature");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /# tumwater role: feature/);
});

test("role --clear-lessons empties the store, keeps its next-id counter, and refuses the director", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli role clear lessons");
  const store = roleLessonsPath(repo, "feature");
  writeRoleLessons(store, 3, [
    { id: "L1", date: "2026-11-20", text: "first" },
    { id: "L2", date: "2026-11-21", text: "second" },
  ]);

  // Prose clear: the confirmation line, an empty store, and the next-id counter kept.
  let r = await cli(repo, "role", "feature", "--clear-lessons");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: lessons cleared/);
  const after = readRoleLessons(store);
  assert.deepEqual(after.lessons, []);
  assert.equal(after.nextId, 3, "clear keeps the counter, like retire does, so a later add never reuses an id");

  // The --role spelling reaches the same write, and --json prints the clear acknowledgement
  // (no value: lessons carry no key, and a clear names neither a value nor an old value).
  writeRoleLessons(store, 3, [{ id: "L1", date: "2026-11-20", text: "first" }]);
  r = await cli(repo, "role", "--role", "feature", "--clear-lessons", "--json");
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    command: "role",
    action: "clear",
    role: "feature",
    key: "lessons",
    status: "cleared",
  });
  assert.deepEqual(readRoleLessons(store).lessons, []);

  // The director has no lessons store: the refusal fires before any write or read.
  r = await cli(repo, "role", "director", "--clear-lessons");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /the director has no lessons/);
  r = await cli(repo, "role", "director", "--clear-lessons", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /the director has no lessons/);
  assert.equal(r.stdout, "", "the refusal prints nothing to stdout");

  // Clearing an absent store writes the empty store (the contract: the file exists afterwards).
  const emptyRepo = makeRepo();
  await initProject(emptyRepo, "cli role clear lessons empty");
  const emptyStore = roleLessonsPath(emptyRepo, "feature");
  r = await cli(emptyRepo, "role", "feature", "--clear-lessons");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /feature: lessons cleared/);
  // readRoleLessons also answers { nextId: 1, lessons: [] } for a missing file, so it cannot
  // tell a written store from an absent one: read the bytes to hold the contract.
  assert.equal(fs.readFileSync(emptyStore, "utf8"), "<!-- next: L1 -->\n");
  assert.deepEqual(readRoleLessons(emptyStore), { nextId: 1, lessons: [] });
});

test("role --clear-lessons and --retire-lesson refuses a malformed store instead of succeeding", async () => {
  // A store whose marker line is missing is malformed: readRoleLessons throws, and both
  // lessons writes must exit 1 naming the parse error — not print a success line, and not
  // silently clear the store from a mistaken read.
  const repo = makeRepo();
  await initProject(repo, "cli role lessons malformed");
  const store = roleLessonsPath(repo, "feature");
  fs.mkdirSync(path.dirname(store), { recursive: true });
  fs.writeFileSync(store, "no marker line\n- L1 (2026-11-20): orphaned lesson\n");

  let r = await cli(repo, "role", "feature", "--clear-lessons");
  assert.equal(r.code, 1, "clear refuses a malformed store");
  assert.match(r.stderr, /next-id marker/);
  assert.equal(fs.readFileSync(store, "utf8"), "no marker line\n- L1 (2026-11-20): orphaned lesson\n", "the clear leaves the store untouched");

  r = await cli(repo, "role", "feature", "--clear-lessons", "--json");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /next-id marker/);
  assert.equal(r.stdout, "", "--json on the refusal prints nothing");

  r = await cli(repo, "role", "feature", "--retire-lesson", "L1");
  assert.equal(r.code, 1, "retire refuses a malformed store");
  assert.match(r.stderr, /next-id marker/);
  assert.equal(fs.readFileSync(store, "utf8"), "no marker line\n- L1 (2026-11-20): orphaned lesson\n", "the retire leaves the store untouched");

  // A lessons file whose next-id is not past its highest id is also malformed.
  fs.writeFileSync(store, "<!-- next: L1 -->\n- L2 (2026-11-21): orphaned lesson\n");
  r = await cli(repo, "role", "feature", "--retire-lesson", "L2");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /not past its highest id/);
});
