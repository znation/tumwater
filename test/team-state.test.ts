import test from "node:test";
import { readJson } from "./helpers/json-read.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isTeamPaused,
  PAUSE_REASON_MAX,
  pauseRole,
  pausedReason,
  pausedRoles,
  pausedRolesUntil,
  pausedUntil,
  scheduledWake,
  scheduledWakes,
  standingTeamPause,
  resumeRole,
  pauseTeam,
  resumeTeam,
} from "../src/team/team-state.js";
import { pausedPath, pausedRolesLockPath, pausedRolesPath, scheduledWakeDir } from "../src/paths.js";
import { requestWake } from "../src/operator/operator-intent.js";
import { backdate } from "./helpers/backdate.js";
import { spawnReadyChild } from "./helpers/child-process.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { ensureParentDir } from "../src/files/files.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";

test("isTeamPaused reads false with no .tumwater dir and no marker", () => {
  const root = tmpdir();
  assert.equal(isTeamPaused(root), false, "a missing .tumwater/ reads false, not throw");
  ensureParentDir(pausedPath(root));
  assert.equal(isTeamPaused(root), false, "no marker file reads false");
});

test("pauseTeam writes the marker once and is idempotent", () => {
  const root = tmpdir();
  assert.equal(pauseTeam(root), true, "first pause changes state");
  assert.equal(isTeamPaused(root), true);
  const raw = fs.readFileSync(pausedPath(root), "utf8");
  const marker = JSON.parse(raw) as { at: number };
  assert.equal(typeof marker.at, "number", "the marker carries { at: timestamp }");
  assert.ok(Number.isFinite(marker.at) && marker.at > 0);
  assert.equal(pauseTeam(root), false, "second pause is a no-op (already paused)");
  assert.equal(isTeamPaused(root), true);
});

test("standingTeamPause reads the marker once: null when absent, the marker while paused", () => {
  const root = tmpdir();
  assert.equal(standingTeamPause(root), null, "no marker is no standing pause");
  pauseTeam(root, undefined, "deploying");
  assert.equal(standingTeamPause(root)?.reason, "deploying");
  resumeTeam(root);
  assert.equal(standingTeamPause(root), null, "a lifted pause stands no more");
});

test("resumeTeam lifts an existing marker and reports no change when absent", () => {
  const root = tmpdir();
  assert.equal(resumeTeam(root), false, "resume without a pause is a no-op");
  assert.equal(pauseTeam(root), true);
  assert.equal(resumeTeam(root), true, "resume over a marker changes state");
  assert.equal(isTeamPaused(root), false);
  assert.equal(fs.existsSync(pausedPath(root)), false);
  assert.equal(resumeTeam(root), false, "a vanished marker still resumes as no-change, not throw");
});

// --- Per-role pause (`tumwater pause --role <id>` / `resume --role <id>`) ---

test("pausedRoles reads [] with no .tumwater dir and tolerates garbage", () => {
  const root = tmpdir();
  assert.equal(pausedRoles(root).join(), "", "a missing .tumwater/ reads as no paused roles, not throw");
  ensureParentDir(pausedRolesPath(root));
  assert.equal(pausedRoles(root).join(), "", "no marker file reads as no paused roles");

  const file = pausedRolesPath(root);
  fs.writeFileSync(file, "{not json"); // torn write
  assert.equal(pausedRoles(root).join(), "", "torn JSON reads as no paused roles, never throws");
  fs.writeFileSync(file, "null"); // not an object
  assert.equal(pausedRoles(root).join(), "", "a null body reads as no paused roles");
  fs.writeFileSync(file, JSON.stringify({ roles: "docs", at: 1 })); // roles is not an array
  assert.equal(pausedRoles(root).join(), "", "a non-array roles field reads as no paused roles");
  fs.writeFileSync(file, JSON.stringify({ roles: ["docs", 3, null, "dedupe"], at: 1 }));
  assert.deepEqual(pausedRoles(root), ["docs", "dedupe"], "non-string entries are dropped, not thrown on");
});

test("pauseRole and resumeRole maintain the marker set idempotently", () => {
  const root = tmpdir();
  assert.equal(resumeRole(root, "docs"), false, "resume without a pause is a no-op");
  assert.equal(pauseRole(root, "docs"), true, "first pause changes state");
  const marker = readJson(pausedRolesPath(root)) as {
    roles: string[];
    at: number;
  };
  assert.deepEqual(marker.roles, ["docs"], "the marker carries the role set");
  assert.ok(Number.isFinite(marker.at) && marker.at > 0, "the marker carries the pause timestamp");
  assert.equal(pauseRole(root, "docs"), false, "a second pause of the same role is a no-op");
  assert.equal(pauseRole(root, "dedupe"), true, "a second role joins the set");
  assert.deepEqual(pausedRoles(root), ["docs", "dedupe"]);

  assert.equal(resumeRole(root, "dedupe"), true, "resume of a paused role changes state");
  assert.deepEqual(pausedRoles(root), ["docs"], "only the resumed role leaves the set");
  assert.equal(resumeRole(root, "dedupe"), false, "a second resume is a no-op");
  assert.equal(resumeRole(root, "docs"), true);
  assert.equal(
    fs.existsSync(pausedRolesPath(root)),
    false,
    "the last removal deletes the marker outright",
  );
  // Custom-role ids are stored verbatim — the marker must survive config edits.
  assert.equal(pauseRole(root, "my-custom-role"), true);
  assert.deepEqual(pausedRoles(root), ["my-custom-role"]);
});

/** Spawn a child node process that writes its own `ready` file and then pauses one role once —
 * the way two real writers (the CLI and the GUI server) each run in their own process. Each
 * child writes its `ready` file immediately before calling `pauseRole`, so the test can wait on
 * every child's `ready` (a readiness handshake, no CPU spin) before the pauseRole calls land,
 * which is exactly the instant the race fires. Returns `{ exited, ready }`: `ready` resolves
 * once the child has written its file and is about to call pauseRole; `exited` resolves when
 * the child has exited (resolving on an exit, so a child that fails fast still surfaces the
 * missing role through the caller's assertion rather than hanging forever). */
function pauseOnceProcess(
  root: string,
  role: string,
  readyFile: string,
): { exited: Promise<void>; ready: Promise<void> } {
  const module = fileURLToPath(new URL("../src/team/team-state.js", import.meta.url));
  const script = `const fs = require("node:fs");
    import(${JSON.stringify(module)}).then((m) => {
      fs.writeFileSync(${JSON.stringify(readyFile)}, "1");
      return m.pauseRole(${JSON.stringify(root)}, ${JSON.stringify(role)});
    })`;
  const handle = spawnReadyChild(
    script,
    () => fs.existsSync(readyFile),
    `the ${role} pause process never reached pauseRole`,
  );
  const exited = (async () => {
    await handle.ready;
    await handle.exited;
  })();
  return { exited, ready: handle.ready };
}

test("a sibling pause or resume keeps the paused-roles marker's standing shared deadline", () => {
  // Regression: the fresh-add and remaining-set writes rebuilt the marker body from scratch
  // and carried no `until` unless the current call had one, so `pause --role bugfix` after
  // `pause --role qa --for 1h` silently converted qa's timed pause into a standing one (the
  // marker lost its deadline and never expired), and resuming the sibling did the same to the
  // survivor. The deadline is the marker's one shared field: only a fresh `--for` overwrites
  // it, and the last removal drops it with the marker itself.
  const root = tmpdir();
  const until = Date.now() + 3_600_000;
  assert.equal(pauseRole(root, "qa", until), true);
  assert.equal(pauseRole(root, "bugfix"), true, "a standing join changes state");
  assert.equal(
    (readJson(pausedRolesPath(root)) as { until: number }).until,
    until,
    "joining a role standing keeps the set's timed auto-resume",
  );
  assert.deepEqual(pausedRoles(root), ["qa", "bugfix"]);
  assert.equal(resumeRole(root, "bugfix"), true);
  assert.equal(
    (readJson(pausedRolesPath(root)) as { until: number }).until,
    until,
    "resuming a sibling keeps the survivor's timed auto-resume",
  );
  assert.deepEqual(pausedRoles(root), ["qa"]);
  // Last-write-wins stays: a `--for` on a later join overwrites the shared deadline.
  const sooner = Date.now() + 60_000;
  assert.equal(pauseRole(root, "dedupe", sooner), true);
  assert.equal((readJson(pausedRolesPath(root)) as { until: number }).until, sooner);
});

test("simultaneous cross-process pauseRole calls all survive in the marker", async () => {
  // Regression: the marker's whole-set overwrite was written unlocked, so concurrent
  // read-modify-write writers (CLI `pause --role` vs the dashboard's per-row toggle) raced and
  // the last writer's set silently dropped every other pause recorded since its read — the
  // operator believes those roles are stopped while they keep running. The marker is
  // pre-seeded with a large role set so every writer's read-serialize-write window spans
  // milliseconds: with the windows that wide, eight aligned writers lose pauses on the
  // unlocked build essentially every run, while the serialized build ends with exactly the
  // seeded roles plus all eight new ones.
  const root = tmpdir();
  const seeded = Array.from({ length: 2000 }, (_, i) => `base${i}`);
  ensureParentDir(pausedRolesPath(root));
  fs.writeFileSync(
    pausedRolesPath(root),
    JSON.stringify({ roles: seeded, at: 1 }),
  );
  const roles = Array.from({ length: 8 }, (_, i) => `r${i + 1}`);
  const readyFile = (role: string) => path.join(root, `pause-ready-${role}`);
  const children = roles.map((role) => pauseOnceProcess(root, role, readyFile(role)));
  // Release no writer until every child has written its ready file and is about to call
  // pauseRole — a readiness handshake that aligns the read-modify-write windows without the
  // CPU spin of the old start-file barrier (which starved writers on a loaded host).
  await Promise.all(children.map((c) => c.ready));
  await Promise.all(children.map((c) => c.exited));
  const expected = [...seeded, ...roles].sort();
  const actual = [...pausedRoles(root)].sort();
  assert.deepEqual(
    actual,
    expected,
    `every simultaneous pause survives (order is whichever writer landed first); ` +
      `missing ${expected.filter((r) => !actual.includes(r)).join(",") || "none"}`,
  );
});

test("a paused-roles lock held by another process is waited for, not stolen", async () => {
  const root = tmpdir();
  const lock = pausedRolesLockPath(root);
  // A live holder via the real protocol (withSyncLock in the compiled build), releasing after
  // 300ms — well inside pauseRole's 10s wait bound.
  const module = fileURLToPath(new URL("../src/concurrency/lock.js", import.meta.url));
  const holder = spawnReadyChild(
    `import(${JSON.stringify(module)}).then(({ withSyncLock }) => {
      const fs = require("node:fs"), path = require("node:path");
      fs.mkdirSync(path.dirname(${JSON.stringify(lock)}), { recursive: true });
      return withSyncLock(${JSON.stringify(lock)}, () =>
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300));
    });`,
    () => fs.existsSync(lock),
    "the holder child never took the lock",
    200,
  );
  try {
    await holder.ready;
    assert.equal(pauseRole(root, "docs"), true, "the caller waits out the live holder and proceeds");
    assert.deepEqual(pausedRoles(root), ["docs"]);
  } finally {
    await holder.exited;
  }
  assert.equal(fs.existsSync(lock), false, "the lock is released after the section");
});

test("a crashed pause writer's lock is stolen, not waited on forever", () => {
  // Two crash shapes the serializer must recover from on its own, or every later pause/resume
  // times out until a human deletes the lock by hand:
  // - a crash between mkdir and the pid write leaves an empty (or missing) pid file — stolen
  //   once past the no-pid grace, here simulated by backdating the dir six seconds;
  // - a crash after the pid write leaves a dead pid — stolen at once.
  const root = tmpdir();
  ensureParentDir(pausedRolesPath(root));
  const empty = pausedRolesLockPath(root);
  fs.mkdirSync(empty);
  fs.writeFileSync(path.join(empty, "pid"), "");
  backdate(empty, 6 * 1000);
  assert.equal(pauseRole(root, "docs"), true, "an empty-pid orphan past the grace is stolen");
  assert.deepEqual(pausedRoles(root), ["docs"]);
  assert.equal(fs.existsSync(empty), false, "the stolen orphan leaves no remnant after release");

  const dead = pausedRolesLockPath(root);
  fs.mkdirSync(dead);
  fs.writeFileSync(path.join(dead, "pid"), "999999999");
  assert.equal(pauseRole(root, "dedupe"), true, "a dead-pid lock is stolen at once");
  assert.deepEqual(pausedRoles(root), ["docs", "dedupe"]);
});

// --- timed pause (`tumwater pause [--role <id>] --for <duration>`, PLANS.md 2026-09-25) ---

test("pauseTeam with a deadline writes { at, until } and pausedUntil reads it back", () => {
  const root = tmpdir();
  const until = Date.now() + 30 * 60_000;
  assert.equal(pauseTeam(root, until), true, "a timed pause changes state like a plain one");
  const marker = readJson(pausedPath(root)) as {
    at: number;
    until: number;
  };
  assert.equal(marker.until, until, "the marker carries the ms-epoch deadline");
  assert.equal(isTeamPaused(root), true);
  assert.equal(pausedUntil(root), until, "the standing deadline is what the snapshot's pausedUntil exposes");
});

test("an expired team deadline reads as unpaused everywhere and a re-pause starts fresh", () => {
  const root = tmpdir();
  ensureParentDir(pausedPath(root));
  fs.writeFileSync(
    pausedPath(root),
    JSON.stringify({ at: Date.now() - 60_000, until: Date.now() - 30_000 }),
  );
  assert.equal(isTeamPaused(root), false, "a past deadline is not a pause");
  assert.equal(pausedUntil(root), undefined, "an expired deadline is absent, never exposed");
  assert.equal(pauseTeam(root), true, "a pause after expiry reports a fresh pause, not 'already paused'");
  const marker = readJson(pausedPath(root)) as {
    at: number;
    until?: number;
  };
  assert.equal(marker.until, undefined, "an indefinite re-pause writes the plain { at } marker");
  assert.equal(isTeamPaused(root), true);
});

test("a non-finite team deadline reads as an indefinite pause, never a bogus countdown", () => {
  const root = tmpdir();
  ensureParentDir(pausedPath(root));
  // A hand edit's overflow literal (`1e999`) parses to Infinity; JSON.stringify can never
  // write one, so only an edited marker carries it.
  fs.writeFileSync(pausedPath(root), `{"at":${Date.now()},"until":1e999}`);
  assert.equal(isTeamPaused(root), true, "a corrupt deadline must not resume the team");
  assert.equal(pausedUntil(root), undefined, "a non-finite deadline is no deadline for the badge");
});

test("a past-Date-range or negative team deadline reads as an indefinite pause", () => {
  const root = tmpdir();
  ensureParentDir(pausedPath(root));
  ensureParentDir(pausedRolesPath(root));
  // `1e16` is finite — one digit past Date's ±8.64e15 range, year 318870 — so a finiteness
  // check keeps it and the badge would count down to a date no clock can reach; dateStamp's
  // range test drops it exactly as the `1e999` above. A negative deadline is corrupt the same
  // way, and must not read as expired (which would resume the team).
  fs.writeFileSync(pausedPath(root), `{"at":${Date.now()},"until":1e16}`);
  assert.equal(isTeamPaused(root), true, "a past-range deadline must not resume the team");
  assert.equal(pausedUntil(root), undefined, "no countdown for a date no clock can reach");
  fs.writeFileSync(pausedPath(root), `{"at":${Date.now()},"until":-5}`);
  assert.equal(isTeamPaused(root), true, "a negative deadline is corrupt, not expired");
  assert.equal(pausedUntil(root), undefined, "a negative deadline is no deadline for the badge");
  // Date's exact max is a real instant and stays: the range test is inclusive at the edge.
  fs.writeFileSync(pausedPath(root), `{"at":${Date.now()},"until":8.64e15}`);
  assert.equal(pausedUntil(root), 8.64e15, "Date's exact max is kept, not dropped");
  // The paused-roles marker shares the read: the set stays paused on no deadline.
  fs.writeFileSync(
    pausedRolesPath(root),
    JSON.stringify({ roles: ["qa"], at: Date.now(), until: 1e16 }),
  );
  assert.deepEqual(pausedRoles(root), ["qa"], "the corrupted deadline leaves the set paused");
  assert.equal(pausedRolesUntil(root), undefined, "the corrupt shared deadline is no deadline");
});

// The operator pause's why (`tumwater pause --reason <text>`): the marker carries the
// trimmed, capped note, a fresh write replaces it (last write wins, like `until`), a
// reasonless write clears a stale one, and the idempotent no-op never touches it.
test("pauseTeam carries the operator reason: trimmed, capped, last-write-wins, cleared by a reasonless write", () => {
  const root = tmpdir();
  assert.equal(pauseTeam(root, undefined, "  deploying to prod  "), true);
  const marker = readJson(pausedPath(root)) as { at: number; reason?: string };
  assert.equal(marker.reason, "deploying to prod", "the reason is trimmed, quoted verbatim otherwise");
  assert.equal(pausedReason(root), "deploying to prod", "the standing reason is what pausedReason exposes");

  // The cap every writer shares: a longer note is stored truncated, not rejected. Only a
  // fresh pause or a --for overwrite applies a reason — the idempotent no-op returns false
  // and never touches the standing note (the same rule as the deadline).
  const long = "x".repeat(PAUSE_REASON_MAX + 50);
  const later = Date.now() + 30 * 60_000;
  assert.equal(pauseTeam(root, later, long), true, "a --for overwrite applies its own reason");
  assert.equal(pausedReason(root)?.length, PAUSE_REASON_MAX);
  assert.equal(pauseTeam(root), false, "a plain pause over a standing one stays the no-op");
  assert.equal(pausedReason(root)?.length, PAUSE_REASON_MAX, "a no-op keeps the standing reason");

  // The one-line fold every writer shares: a multi-line operator note collapses its
  // whitespace runs to single spaces, so the marker never carries the raw newline that
  // would break the status header's one-line badge (BUGS.md 2026-09-30).
  resumeTeam(root);
  assert.equal(pauseTeam(root, undefined, "deploying\nthe new build\ttonight"), true);
  assert.equal(pausedReason(root), "deploying the new build tonight", "the reason is one line");
  resumeTeam(root);
  assert.equal(pauseTeam(root, undefined, "   \n\t  "), true, "a whitespace-only note still pauses");
  assert.equal(pausedReason(root), undefined, "a whitespace-only note stores no reason key");

  // A write without a reason clears the stale one — the note belongs to THIS pause.
  assert.equal(pauseTeam(root, later + 1), true, "a reasonless --for overwrite clears the stale reason");
  const plain = readJson(pausedPath(root)) as { reason?: string };
  assert.equal(plain.reason, undefined, "no reason key survives a reasonless write");
  assert.equal(resumeTeam(root), true);
  assert.equal(pauseTeam(root, undefined, "first why"), true, "a fresh pause applies its own reason");
  assert.equal(pausedReason(root), "first why");
  resumeTeam(root);
  assert.equal(pauseTeam(root), true, "a fresh pause after a resume reports fresh");
  assert.equal(pausedReason(root), undefined, "a fresh reasonless pause clears the stale reason");
});

// The cap goes through text.ts's surrogate-safe truncate: a naive slice at PAUSE_REASON_MAX
// whose boundary lands between an astral character's two code units would store a lone high
// surrogate, which every pause surface renders as a replacement box. The cut also carries an
// ellipsis, so a truncated note reads as truncated rather than complete.
test("an over-cap pause reason never stores a lone surrogate", () => {
  const root = tmpdir();
  // The high surrogate sits exactly at index PAUSE_REASON_MAX - 1, so a slice(0, MAX)
  // keeps it and drops its low half.
  const reason = "x".repeat(PAUSE_REASON_MAX - 1) + "😀" + "tail";
  assert.equal(pauseTeam(root, undefined, reason), true);
  const stored = pausedReason(root) ?? "";
  assert.ok(stored.length <= PAUSE_REASON_MAX, "the cap holds");
  assert.ok(stored.endsWith("…"), "the cut is marked with an ellipsis");
  assert.ok(
    !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(stored),
    "no lone surrogate survives the cut",
  );
});

// The one-line shape is the read side's contract too: a marker left on disk by a build
// predating the write-side fold (or a hand edit) can still carry the raw newline, and every
// consumer — the status header's badge, the alerts title — reads it through standingMarker,
// so the fold and cap apply there rather than trusting whoever wrote the file. The marker
// is a hand-editable file, so the never-throws contract must hold for a wrong-shaped
// reason too: standingMarker sits on the scheduler's per-cycle isTeamPaused poll and
// status-data's once-per-poll snapshot, and a non-string reason (src/files/json-files.ts reads what
// is on disk as T unchecked) must read as no reason, not throw (BUGS.md 2026-09-30).
test("a standing marker's reason is folded, capped, and type-guarded on read, whoever wrote it", () => {
  const root = tmpdir();
  const markerPath = pausedPath(root);
  // Exactly what a pre-fold build's JSON.stringify stored: escaped newline and tab in the file.
  writeFileDeep(markerPath, JSON.stringify({ at: Date.now(), reason: "deploying\nthe new build\tv2" }));
  assert.equal(pausedReason(root), "deploying the new build v2", "the raw note reads as one line");
  // An over-cap note in an old marker is capped on read by the same PAUSE_REASON_MAX.
  fs.writeFileSync(markerPath, JSON.stringify({ at: Date.now(), reason: "y".repeat(PAUSE_REASON_MAX + 50) }));
  assert.equal(pausedReason(root)?.length, PAUSE_REASON_MAX, "the cap holds on read too");
  // A whitespace-only note in an old marker reads as no reason at all.
  fs.writeFileSync(markerPath, JSON.stringify({ at: Date.now(), reason: "  \n\t " }));
  assert.equal(pausedReason(root), undefined, "a whitespace-only note reads as no reason");
  // A hand-edited non-string reason must read as no reason — never a TypeError out of
  // isTeamPaused, pausedReason, or the pauseTeam no-op check that reuses this read.
  fs.writeFileSync(markerPath, JSON.stringify({ at: Date.now(), reason: 42 }));
  assert.equal(isTeamPaused(root), true, "a wrong-shaped reason leaves the pause standing");
  assert.equal(pausedReason(root), undefined, "a numeric reason reads as no reason, not a throw");
  const later = Date.now() + 60_000;
  assert.equal(pauseTeam(root, later, "next why"), true, "pauseTeam over a wrong-shaped reason still writes");
  assert.equal(pausedReason(root), "next why", "the fresh write's reason replaces the malformed one");
});

test("a fresh --for over a standing team pause overwrites the deadline; a plain pause no-ops", () => {
  const root = tmpdir();
  pauseTeam(root, Date.now() + 30 * 60_000);
  assert.equal(pauseTeam(root), false, "a plain pause over a timed pause stays the idempotent no-op");
  const later = Date.now() + 2 * 3_600_000;
  assert.equal(pauseTeam(root, later), true, "a --for over a standing pause overwrites the deadline");
  assert.equal(pausedUntil(root), later);
});

test("pauseRole with a deadline writes { roles, at, until } and expiry releases the set", () => {
  const root = tmpdir();
  const until = Date.now() + 2 * 3_600_000;
  assert.equal(pauseRole(root, "clean", until), true);
  const marker = readJson(pausedRolesPath(root)) as {
    roles: string[];
    until: number;
  };
  assert.deepEqual(marker.roles, ["clean"]);
  assert.equal(marker.until, until);
  assert.deepEqual(pausedRoles(root), ["clean"]);
  // Expiry releases the whole set on the read side…
  fs.writeFileSync(
    pausedRolesPath(root),
    JSON.stringify({ roles: ["clean"], at: Date.now() - 60_000, until: Date.now() - 30_000 }),
  );
  assert.deepEqual(pausedRoles(root), [], "a past deadline is not a pause");
  // …and a fresh pause starts a fresh set: the expired members already auto-resumed.
  assert.equal(pauseRole(root, "dedupe"), true);
  assert.deepEqual(pausedRoles(root), ["dedupe"]);
  // A plain pause of the standing role stays the no-op; a fresh --for overwrites the shared
  // deadline (extend or shorten); resume lifts a timed pause early like any other.
  assert.equal(pauseRole(root, "dedupe"), false);
  const sooner = Date.now() + 60_000;
  assert.equal(pauseRole(root, "dedupe", sooner), true);
  assert.equal((readJson(pausedRolesPath(root)) as { until: number }).until, sooner);
  assert.equal(resumeRole(root, "dedupe"), true);
  assert.equal(fs.existsSync(pausedRolesPath(root)), false);
});

test("a non-finite per-role deadline is dropped on a rewrite instead of becoming an expired marker", () => {
  const root = tmpdir();
  ensureParentDir(pausedRolesPath(root));
  fs.writeFileSync(pausedRolesPath(root), '{"roles":["docs"],"at":1,"until":1e999}');
  assert.deepEqual(pausedRoles(root), ["docs"], "the corrupted deadline leaves the set paused");
  assert.equal(pauseRole(root, "dedupe"), true, "a sibling join rewrites the marker");
  const marker = readJson(pausedRolesPath(root)) as { roles: string[]; until?: unknown };
  assert.deepEqual(marker.roles, ["docs", "dedupe"]);
  // Writing Infinity verbatim would JSON-stringify to null, which the expiry rule reads as a
  // past deadline and resumes every role the operator believed stopped.
  assert.equal(marker.until, undefined, "the unusable deadline is dropped, not persisted");
  assert.deepEqual(pausedRoles(root), ["docs", "dedupe"], "the set stays paused after the rewrite");
});

test("scheduledWakes lists every pending timed wake earliest first, headed by scheduledWake", () => {
  const root = tmpdir();
  assert.deepEqual(scheduledWakes(root, Date.now()), [], "no marker");
  requestWake(root, ["plan"], 7_200_000);
  requestWake(root, ["feature"], 3_600_000);
  const wakes = scheduledWakes(root, Date.now());
  assert.deepEqual(wakes.map((w) => w.roles), [["feature"], ["plan"]]);
  assert.deepEqual(scheduledWake(root, Date.now()), wakes[0]);
});

test("scheduledWakes carries each wake's marker-file stem as wakeId, the --expect-id identity", () => {
  const root = tmpdir();
  requestWake(root, ["feature"], 3_600_000);
  requestWake(root, ["qa"], 7_200_000);
  const wakes = scheduledWakes(root, Date.now());
  assert.equal(wakes.length, 2);
  // The wakeId is the marker file's stem (basename without .json), the stable identity that
  // wake --cancel <n> --expect-id <wakeId> compares. Read the stems from the directory so the
  // test pins the field against the files on disk, not against a constant.
  const dir = scheduledWakeDir(root);
  const stems = fs
    .readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .map((n) => path.basename(n, ".json"))
    .sort();
  assert.equal(stems.length, 2, "two marker files written");
  const wakeIds = wakes.map((w) => w.wakeId).sort();
  assert.deepEqual(wakeIds, stems, "each row's wakeId is one of the marker file stems");
  assert.ok(
    wakes.every((w) => typeof w.wakeId === "string" && w.wakeId.length > 0),
    "every row carries a non-empty wakeId",
  );
  // Pin the pairing, not just the set: each row's wakeId must name the marker file whose
  // deadline is that row's atMs, so a wakeId lifted from another wake's file fails here too.
  for (const w of wakes) {
    const marker = JSON.parse(fs.readFileSync(path.join(dir, `${w.wakeId}.json`), "utf8"));
    assert.equal(marker.notBeforeMs, w.atMs, `row ${w.wakeId} carries its own marker's deadline`);
  }
});

test("scheduledWake reads the earliest pending timed wake and nothing else, leaving the markers", () => {
  const root = tmpdir();
  assert.equal(scheduledWake(root, Date.now()), undefined, "no marker");
  const before = Date.now();
  requestWake(root, ["feature"], 3_600_000);
  const wake = scheduledWake(root, Date.now());
  assert.deepEqual(wake?.roles, ["feature"]);
  assert.ok(wake && wake.atMs >= before + 3_600_000 && wake.atMs <= Date.now() + 3_600_000, "atMs within the call's clock window");
  assert.equal(fs.readdirSync(scheduledWakeDir(root)).length, 1, "a pure reader leaves the marker");
  assert.equal(scheduledWake(root, wake!.atMs), undefined, "an expired deadline reads undefined");
  requestWake(root, ["feature"]);
  assert.deepEqual(scheduledWake(root, Date.now()), wake, "an immediate wake neither shows nor hides the scheduled one");
  requestWake(root, ["plan"], 60_000);
  assert.deepEqual(scheduledWake(root, Date.now())?.roles, ["plan"], "the earliest deadline wins");
  const empty = tmpdir();
  fs.mkdirSync(scheduledWakeDir(empty), { recursive: true });
  fs.writeFileSync(path.join(scheduledWakeDir(empty), "a.json"), "{not json");
  assert.equal(scheduledWake(empty, Date.now()), undefined, "corrupt marker");
  fs.writeFileSync(path.join(scheduledWakeDir(empty), "b.json"), JSON.stringify({ roles: ["a", 3], notBeforeMs: Date.now() + 60_000 }));
  assert.equal(scheduledWake(empty, Date.now()), undefined, "a non-string role rejects the marker");
});
