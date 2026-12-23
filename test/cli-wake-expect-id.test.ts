// Pins the --expect-id guard of `tumwater wake --cancel <n>` — the seen-identity family's last
// position-keyed destructive write: an optional `--expect-id <wakeId>` carrying the wake's
// marker-file stem (the `wakeId` `wake --list --json` shows per row — listWakes in
// src/operator/operator-intent.ts over pendingScheduledWakes's stem-carrying rows), compared in
// cancelScheduledWakeAt (src/operator/operator-requests.ts) under the pending read the writer
// already makes, so a cancel whose position now holds another scheduled wake refuses with the
// family's shared list-changed sentence — listChangedSentence("wake", n, <the wake's own
// `in <duration> — <roles>` fragment>) — removing and rewriting no marker file and printing no
// JSON under --json. Each arm rides the command: a mismatch refuses with the exact sentence and
// writes nothing; a match proceeds as today (confirmation line, ack payload, marker removed);
// absent behaves as today; a position past the (scoped) list keeps the miss wording; the flag on
// any other wake form refuses with the usage sentence. Rig: the wake section's own — requestWake
// over tmpdir() and the marker files read back from scheduledWakeDir for the behavior arms
// (cmdWake in-process, the way cli-operator-commands.test.ts's wake ack tests measure), with the
// cli() child harness for the argument-gate and end-to-end arms — the gate runs in
// runMarkerCommand before the body, which the in-process calls skip.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cmdWake } from "../src/cli/cli-operator-commands.js";
import { requestWake } from "../src/operator/operator-intent.js";
import { initProject } from "../src/init/init.js";
import { scheduledWakeDir, wakeRequestPath } from "../src/paths.js";
import { readJson } from "./helpers/json-read.js";
import { attemptAsync, expectOkAsync } from "./helpers/exit-capture.js";
import { cli } from "./helpers/cli-harness.js";
import { makeRepo, tmpdir } from "./fixtures/repo-fixtures.js";

/** The family's shared refusal sentence as the contract spells it — the position, the wake now
 * at the position by its own row fragment, and the no-write outcome — so each arm's expected
 * stderr is derived from the contract, never from the emitter's own output. */
function movedSentence(n: number, fragment: string): string {
  return `wake ${n} is now ${fragment} — the list changed since you read it; nothing changed`;
}

/** The scheduled wakes as (stem, marker) pairs in the list's own order — by notBeforeMs then at,
 * the rule readScheduledWakes shares — so a row's wakeId can be checked against the stem of the
 * file it came from whatever the names' random suffixes do. */
function wakeFiles(root: string): { stem: string; at: number; roles: string[]; notBeforeMs: number }[] {
  const dir = scheduledWakeDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .map((n) => ({
      stem: n.slice(0, -".json".length),
      ...readJson<{ at: number; roles: string[]; notBeforeMs: number }>(path.join(dir, n)),
    }))
    .sort((a, b) => a.notBeforeMs - b.notBeforeMs || a.at - b.at);
}

test("wake --list --json rows carry the wakeId beside position, roles and atMs, each equal to its marker file's stem", async () => {
  const root = tmpdir();
  requestWake(root, ["qa"], 45 * 60_000);
  requestWake(root, ["feature", "qa"], 2 * 3_600_000);
  const { stdout } = await expectOkAsync(() => cmdWake(root, ["--list", "--json"]));
  const rows = JSON.parse(stdout) as Record<string, unknown>[];
  assert.equal(rows.length, 2);
  assert.deepEqual(Object.keys(rows[0]!), ["position", "wakeId", "roles", "atMs"]);
  const files = wakeFiles(root);
  files.forEach((f, i) => {
    assert.equal(rows[i]!["position"], i + 1);
    assert.equal(rows[i]!["wakeId"], f.stem, "the row's wakeId is its marker file's stem");
    assert.deepEqual(rows[i]!["roles"], f.roles);
    assert.equal(rows[i]!["atMs"], f.notBeforeMs);
  });
});

test("the prose wake --list keeps its numbered fragments with the row's wakeId", async () => {
  const root = tmpdir();
  requestWake(root, ["qa"], 45 * 60_000);
  requestWake(root, ["clean"], 3 * 3_600_000);
  const { stdout } = await expectOkAsync(() => cmdWake(root, ["--list"]));
  assert.equal(stdout, "1. in 45m — qa\n2. in 3h — clean\n");
});

test("wake --cancel <n> --expect-id <the id --list --json shows> cancels that wake exactly as today", async () => {
  const root = tmpdir();
  requestWake(root, ["qa"], 45 * 60_000);
  requestWake(root, ["feature", "qa"], 2 * 3_600_000);
  requestWake(root, ["clean"], 3 * 3_600_000);
  const seen = wakeFiles(root)[1]!;
  const before = wakeFiles(root);
  const { stdout } = await expectOkAsync(() => cmdWake(root, ["--cancel", "2", "--expect-id", seen.stem]));
  assert.equal(stdout, "cancelled scheduled wake 2 (in 2h — feature, qa)\n");
  assert.deepEqual(
    wakeFiles(root).map((f) => f.stem),
    [before[0]!.stem, before[2]!.stem],
    "the guarded cancel removed the seen wake and nothing else",
  );
  assert.ok(!fs.existsSync(wakeRequestPath(root)), "a guarded cancel writes no immediate wake");
  // The --json acknowledgement is the same object the flag-free cancel prints.
  const root2 = tmpdir();
  requestWake(root2, ["clean"], 2 * 3_600_000);
  const marker = wakeFiles(root2)[0]!;
  const acked = await expectOkAsync(() => cmdWake(root2, ["--cancel", "1", "--json", "--expect-id", marker.stem]));
  assert.deepEqual(JSON.parse(acked.stdout), {
    command: "wake",
    status: "cancelled",
    position: 1,
    wakeRoles: ["clean"],
    atMs: marker.notBeforeMs,
    pending: 0,
  });
});

test("a stale --expect-id refuses with the shared sentence, removes and rewrites nothing, and prints no JSON", async () => {
  const root = tmpdir();
  requestWake(root, ["qa"], 45 * 60_000);
  requestWake(root, ["feature", "qa"], 2 * 3_600_000);
  requestWake(root, ["clean"], 3 * 3_600_000);
  const before = wakeFiles(root);
  const contents = before.map((f) => readJson<Record<string, unknown>>(path.join(scheduledWakeDir(root), `${f.stem}.json`)));
  // The list shifts the way the inbox does: the position-1 wake comes due and the poll consumes
  // it, sliding the seen wake to position 1 and the clean wake into position 2.
  await expectOkAsync(() => cmdWake(root, ["--cancel", "1"]));
  const shifted = wakeFiles(root);
  assert.deepEqual(shifted.map((f) => f.stem), [before[1]!.stem, before[2]!.stem]);
  const out = await attemptAsync(() => cmdWake(root, ["--cancel", "2", "--expect-id", before[1]!.stem]));
  if (!out.exited) assert.fail("the mismatch must refuse");
  assert.equal(out.code, 1);
  assert.equal(out.stderr, `tumwater: ${movedSentence(2, "in 3h — clean")}\n`);
  assert.equal(out.stdout, "", "the refusal prints no prose");
  const after = wakeFiles(root);
  assert.deepEqual(after.map((f) => f.stem), shifted.map((f) => f.stem), "the shift left its two wakes");
  after.forEach((f, i) => {
    assert.deepEqual(readJson(path.join(scheduledWakeDir(root), `${f.stem}.json`)), contents[i + 1], "the marker's contents are untouched");
  });
  // The --json arm refuses the same way: the sentence on stderr, no JSON on stdout.
  const jsonOut = await attemptAsync(() => cmdWake(root, ["--cancel", "2", "--expect-id", before[1]!.stem, "--json"]));
  if (!jsonOut.exited) assert.fail("the --json mismatch must refuse");
  assert.equal(jsonOut.code, 1);
  assert.equal(jsonOut.stderr, `tumwater: ${movedSentence(2, "in 3h — clean")}\n`);
  assert.equal(jsonOut.stdout, "", "a refusal prints no JSON under --json");
  assert.deepEqual(wakeFiles(root).map((f) => f.stem), shifted.map((f) => f.stem), "the --json refusal removed nothing either");
});

test("the guard checks the identity within the --role scope", async () => {
  const root = tmpdir();
  requestWake(root, ["clean"], 45 * 60_000);
  requestWake(root, ["feature", "qa"], 3_600_000);
  requestWake(root, ["qa"], 2 * 3_600_000);
  // The qa-scoped list is [feature,qa (in 1h), qa (in 2h)]: position 2 is the qa-only wake.
  const scoped = wakeFiles(root).filter((f) => f.roles.includes("qa"));
  assert.deepEqual(scoped.map((f) => f.roles), [["feature", "qa"], ["qa"]]);
  const { stdout } = await expectOkAsync(() => cmdWake(root, ["--cancel", "2", "--role", "qa", "--expect-id", scoped[1]!.stem]));
  assert.equal(stdout, "cancelled scheduled wake 2 (in 2h — qa)\n");
  assert.ok(!wakeFiles(root).map((f) => f.stem).includes(scoped[1]!.stem), "the scoped cancel removed the seen wake");
  // The stale arm: the id of the wake at scoped position 1, spent on position 2.
  const root2 = tmpdir();
  requestWake(root2, ["clean"], 45 * 60_000);
  requestWake(root2, ["feature", "qa"], 3_600_000);
  requestWake(root2, ["qa"], 2 * 3_600_000);
  const stale = wakeFiles(root2).find((f) => f.roles.includes("qa"))!;
  const out = await attemptAsync(() => cmdWake(root2, ["--cancel", "2", "--role", "qa", "--expect-id", stale.stem]));
  if (!out.exited) assert.fail("the scoped mismatch must refuse");
  assert.equal(out.code, 1);
  assert.equal(out.stderr, `tumwater: ${movedSentence(2, "in 2h — qa")}\n`);
  assert.equal(wakeFiles(root2).length, 3, "the scoped refusal removed nothing");
});

test("a position past the (scoped) list keeps the not_found wording with the flag", async () => {
  const root = tmpdir();
  requestWake(root, ["qa"], 45 * 60_000);
  const { stdout } = await expectOkAsync(() => cmdWake(root, ["--cancel", "3", "--expect-id", wakeFiles(root)[0]!.stem]));
  assert.equal(stdout, "no scheduled wake at position 3 (1 scheduled wake pending)\n");
  const scoped = await expectOkAsync(() => cmdWake(root, ["--cancel", "2", "--role", "qa", "--expect-id", "anything"]));
  assert.equal(scoped.stdout, "no scheduled wake at position 2 for qa (1 scheduled wake pending)\n");
  assert.equal(wakeFiles(root).length, 1, "a miss removes nothing");
});

test("--expect-id on a bare --cancel, --in, --list or the immediate form refuses with the usage sentence and changes nothing", async () => {
  const root = tmpdir();
  requestWake(root, ["qa"], 45 * 60_000);
  const before = wakeFiles(root);
  for (const args of [
    ["--cancel", "--expect-id", "x"],
    ["--in", "45m", "--expect-id", "x"],
    ["--list", "--expect-id", "x"],
    ["--expect-id", "x"],
  ]) {
    const out = await attemptAsync(() => cmdWake(root, args));
    if (!out.exited) assert.fail(`${args.join(" ")} must refuse`);
    assert.equal(out.code, 1);
    assert.equal(out.stderr, "tumwater: --expect-id only applies to wake --cancel <n>\n");
    assert.equal(out.stdout, "", `${args.join(" ")} prints nothing`);
  }
  assert.deepEqual(wakeFiles(root), before, "the refusals changed no marker");
  assert.ok(!fs.existsSync(wakeRequestPath(root)), "the immediate refusal wrote no wake");
});

test("the argument gate owns the flag's value shape: missing, empty and flag-looking values name the flag", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli wake expect-id gate");
  requestWake(repo, ["qa"], 2 * 3_600_000);
  const cases: Array<[string[], string]> = [
    [["wake", "--cancel", "1", "--expect-id"], "tumwater: wake --expect-id needs a value\n"],
    [["wake", "--cancel", "1", "--expect-id", ""], "tumwater: wake --expect-id needs a value\n"],
    [["wake", "--cancel", "1", "--expect-id", "--json"], 'tumwater: --expect-id needs a value (the next token "--json" is a flag, not a value)\n'],
    [["wake", "--cancel", "1", "--expect-id", "a", "--expect-id", "b"], "tumwater: --expect-id may only be given once\n"],
  ];
  for (const [args, stderr] of cases) {
    const r = await cli(repo, ...args);
    assert.equal(r.code, 1, `${args.join(" ")} must fail`);
    assert.equal(r.stderr, stderr);
  }
  assert.equal(wakeFiles(repo).length, 1, "no gate refusal touched the wake");
});

test("the guard rides the spawned CLI end to end: a stale id refuses, the seen id cancels", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli wake expect-id end to end");
  requestWake(repo, ["qa"], 2 * 3_600_000);
  const stem = wakeFiles(repo)[0]!.stem;
  const stale = await cli(repo, "wake", "--cancel", "1", "--expect-id", "not-the-wake");
  assert.equal(stale.code, 1);
  assert.equal(stale.stderr, `tumwater: ${movedSentence(1, "in 2h — qa")}\n`);
  assert.equal(stale.stdout, "");
  const staleJson = await cli(repo, "wake", "--cancel", "1", "--expect-id", "not-the-wake", "--json");
  assert.equal(staleJson.code, 1);
  assert.equal(staleJson.stderr, `tumwater: ${movedSentence(1, "in 2h — qa")}\n`);
  assert.equal(staleJson.stdout, "", "the spawned refusal prints no JSON");
  assert.equal(wakeFiles(repo).length, 1, "the refusals removed nothing");
  const hit = await cli(repo, "wake", "--cancel", "1", "--expect-id", stem);
  assert.equal(hit.code, 0);
  assert.equal(hit.stdout, "cancelled scheduled wake 1 (in 2h — qa)\n");
  assert.deepEqual(wakeFiles(repo), []);
});
