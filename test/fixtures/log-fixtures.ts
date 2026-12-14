/** Fixtures for the files tests write and assert on: events.jsonl under a fixture root, the
 * marker/request files that simulate CLI/operator side effects, and synthetic pi session logs.
 * Plus the two assertions over the event log every topic's tests repeat (eventsOfType,
 * harnessWarnings). The pure time/text oracles assertions compare against live in oracles.ts;
 * the fake-pi line builders these logs are assembled from live in pi-events.ts. */
import fs from "node:fs";
import path from "node:path";
import { readEvents } from "../../src/events/event-read.js";
import type { HarnessEvent } from "../../src/events/events.js";
import { eventsLogPath, orchestratorStatePath, piLogPath } from "../../src/paths.js";
import { tmpdir } from "./repo-fixtures.js";
import { FIXED_TS, agentStart, assistantBlocks, runMarker, userLine } from "./pi-events.js";
import { ensureParentDir } from "../../src/files/files.js";

/** Stamp a marker/request file the way tests simulate CLI/operator side effects: create the
 * parent directories, then write `value` as compact JSON directly to `file` with a plain
 * writeFileSync (not the CLI's tmp+rename pretty-printed writeJsonFile path). The only
 * contract that matters is that the orchestrator's readers can parse the bytes. */
export function writeMarker(file: string, value: unknown): void {
  ensureParentDir(file);
  fs.writeFileSync(file, JSON.stringify(value));
}

/** Simulate the orchestrator state marker the harness writes at startup — the
 * {pid, startedAt, roles} payload src/orchestrator/orchestrator.ts stamps (plus an optional
 * redeploy build
 * record), written through writeMarker so every test agrees on where the file lives and how the
 * payload is spelled. `pid` defaults to this test process, which the alive-check reads as a live
 * harness; tests simulating a dead or foreign orchestrator pass an explicit pid. */
export function writeOrchestratorMarker(
  root: string,
  roles: readonly string[],
  opts: { pid?: number; build?: unknown; budget?: { spentUsd: number; capUsd: number }; chain?: unknown } = {},
): void {
  writeMarker(orchestratorStatePath(root), {
    pid: opts.pid ?? process.pid,
    startedAt: Date.now(),
    roles: [...roles],
    ...(opts.build !== undefined ? { build: opts.build } : {}),
    ...(opts.budget !== undefined ? { budget: opts.budget } : {}),
    ...(opts.chain !== undefined ? { chain: opts.chain } : {}),
  });
}

/** Write a fixture log file (a pi session log or the harness's events.jsonl) the way the real
 * writers stamp them: create the parent directories, then emit `lines` as newline-joined JSONL
 * with a trailing newline. Strings pass through verbatim (for malformed or blank lines); any
 * other value is JSON-encoded like logEvent writes it. The single place tests stamp raw log
 * bytes — writeEvents, writePiLog, and writeTurnLog build on it, and tests that need a shape
 * the named helpers don't cover call it directly instead of hand-rolling the write. */
export function writeLogLines(file: string, lines: readonly unknown[]): void {
  ensureParentDir(file);
  fs.writeFileSync(
    file,
    lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n",
  );
}

/** One event-log line stamped `ts` and attributed to `role` through the legacy `loop` field
 * the reader maps to `source` (the same shape report-cli.test.ts seeds), with the caller's
 * extra fields landing last so a test can set any event field through `rest`.
 * Readers: test/docs-cli-audit-report-forms.test.ts, test/docs-cli-audit-report-models.test.ts,
 * test/docs-cli-audit-report-tallies.test.ts, test/docs-cli-audit-report-usage.test.ts. */
export function roleEvent(ts: number, role: string, rest: Record<string, unknown>): Record<string, unknown> {
  return { ts, loop: role, ...rest }; // retired-name-ok: legacy event field in a fixture
}

/** Write events.jsonl under a fixture root's .tumwater/log/ (strings pass through verbatim —
 * for malformed lines; objects are JSON-encoded like logEvent writes them). */
export function writeEvents(root: string, lines: unknown[]): void {
  writeLogLines(path.join(root, ".tumwater", "log", "events.jsonl"), lines);
}

/** Put a directory where the append-only events log belongs: every logEvent under `root`
 * throws EISDIR, while every other file under the real root still writes normally. The
 * fault the event-best-effort tests inject to prove a logging failure never cancels a
 * durable effect (a gate crossing, a queued prompt, the startup event, a merge decision, a
 * scheduling bookkeeping). Callers: the three *-event-best-effort files,
 * orchestrator-scheduling, merge-drain, leftover, revision, run-stage, and
 * orchestrator-divergence. */
export function unwritableEvents(root: string): void {
  const file = eventsLogPath(root);
  fs.rmSync(file, { recursive: true, force: true });
  fs.mkdirSync(file, { recursive: true });
}

/** Write a synthetic pi session log of `turns` complete runs — the fixture most transcript
 * and tail tests need: run i is agentStart, userLine(`prompt ${i}`) at FIXED_TS + i·60s, and
 * assistantBlocks with text `turn ${i}`. Creates the log's directory and returns the temp root
 * and log file path. `reviewMarkerAt` labels runs: when it returns true for turn i, the
 * harness-written tumwater_run marker line precedes that run — every interleaved-label shape
 * (every run, every other run, one stale marker) is a predicate, not a hand-rolled loop.
 * Callers that need a shape past the standard turns (a pending separator, a truncated orphan
 * tail, per-run noise) append extra lines with fs.appendFileSync instead of hand-rolling the
 * whole role, and turn-count variants pass a different `turns`. */
export function writeTurnLog(
  turns: number,
  opts: { reviewMarkerAt?: (turn: number) => boolean } = {},
): { root: string; file: string } {
  const root = tmpdir();
  const file = piLogPath(root, "feature");
  ensureParentDir(file);
  const lines: string[] = [];
  for (let i = 1; i <= turns; i++) {
    if (opts.reviewMarkerAt?.(i)) lines.push(runMarker());
    lines.push(agentStart());
    lines.push(userLine(`prompt ${i}`, FIXED_TS + i * 60_000));
    lines.push(assistantBlocks([{ type: "text", text: `turn ${i}` }]));
  }
  writeLogLines(file, lines);
  return { root, file };
}

/** Every event of one type in the repo's harness event log. This was the dominant way tests
 * consumed the log — `readEvents(x).filter((e) => e.type === "...")` appeared well over a hundred
 * times — so the filter lives here once and each call site names just the type it wants. */
export function eventsOfType(root: string, type: HarnessEvent["type"]): HarnessEvent[] {
  return readEvents(root).filter((e) => e.type === type);
}

/** Every `main_red_hold` event in the repo's harness event log, oldest first. */
export function mainRedHolds(root: string): HarnessEvent[] {
  return eventsOfType(root, "main_red_hold");
}

/** Every event type in the repo's harness event log, oldest first. Pass one or more types to
 * keep only those, sorted — the shape the edge-triggered gate tests assert on; omit them for
 * the raw run order. Single-homes the no-limit `readEvents(root).map((e) => e.type)` phrase;
 * the one boundary read in events.test.ts passes its own limit and stays inline. */
export function eventTypes(root: string, ...names: HarnessEvent["type"][]): string[] {
  const types = readEvents(root).map((e) => e.type);
  return names.length === 0 ? types : types.filter((t) => names.includes(t)).sort();
}

/** Every warning event in an already-read event array. The array-taking counterpart of
 * `eventsOfType`; `warningMessagesOf` and the tests that already hold the list build on it.
 * Generic so both a read-back `HarnessEvent[]` and a harness's in-memory `HarnessEventInput[]`
 * pass through with their own element type. */
export function warningEvents<T extends { type: HarnessEvent["type"] }>(events: readonly T[]): T[] {
  return events.filter((e) => e.type === "warning");
}

/** Every warning event's message in an already-read event array, coerced to string (the schema
 * leaves message unknown). `warningMessages` is the same list read straight from the repo's log. */
export function warningMessagesOf(events: HarnessEvent[]): string[] {
  return warningEvents(events).map((e) => String(e.message));
}

/** Every warning event's message in the repo's harness event log, coerced to string. This was the
 * dominant way tests read the warnings — an inline `eventsOfType(x, "warning").map((e) =>
 * String(e.message))` — so the type+coercion pair lives here once and each call site names just
 * the warnings it wants. */
export function warningMessages(root: string): string[] {
  return warningMessagesOf(readEvents(root));
}

/** The harness's own warnings (source "tumwater") — the events tests assert on when pinning that a
 * misbehavior was reported instead of silently swallowed. */
export function harnessWarnings(root: string): HarnessEvent[] {
  return eventsOfType(root, "warning").filter((e) => e.source === "tumwater");
}

/** A mixed log of several event types, seeded directly into events.jsonl, that the `logs` filter
 * tests (cli-logs-filtering.test.ts, cli-logs-type.test.ts) share: the events are
 * distinguishable by their rendered lines, and review_rejected's rendering ("review rejected")
 * paraphrases its type id, which is what makes type-id matching worth testing separately.
 * COMMIT_A and COMMIT_B are the commits its merge_failed and review_rejected events name. */
export const COMMIT_A = "abc1234567890ef";
export const COMMIT_B = "def4567890abcdef";

export function seedMixedLog(repo: string): void {
  const now = Date.now();
  const file = eventsLogPath(repo);
  const events = [
    { ts: now - 6000, loop: "feature", type: "merge_failed", commit: COMMIT_A, result: "review_rejected", durationMs: 800 }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 5000, loop: "feature", type: "run_start", run: 1 }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 4000, loop: "feature", type: "review_rejected", head: COMMIT_A, reasons: ["sloppy error handling"], durationMs: 1200 }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 3000, loop: "bugfix", type: "run_start", run: 2 }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 2000, loop: "bugfix", type: "run_end", run: 2, result: "refused", summary: "nothing to do" }, // retired-name-ok: legacy event field in a fixture
    { ts: now - 1000, loop: "bugfix", type: "merge_failed", commit: COMMIT_B, result: "build_check", durationMs: 900 }, // retired-name-ok: legacy event field in a fixture
  ];
  writeLogLines(file, events);
}
