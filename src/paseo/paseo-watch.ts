/** The watcher half of the Paseo notify route (plans/paseo-plugin.md "The watcher", part 3a/13):
 * `tumwater paseo watch` follows one checkout's events log and prints one JSON line per
 * notify-worthy event, so a human at the CLI sees exactly what the plugin would be told, and the
 * plugin side (part 3b/13) can run the same command per remembered checkout.
 *
 * Output, one JSON value per line on stdout:
 * - `{ kind: "notify", type, title, body, key }` per notify-worthy event (the mapping lives in
 *   paseo-notify-line.ts); the page timing is the orchestrator notifier's own per-type gap,
 *   shared through event-notify.ts's createNotifyGapGate — a burst pages once now and once when
 *   the gap ends carrying the newest event and the count, exactly as the notify hook pages it.
 * - `{ kind: "cursor", ts }` at most once a minute, `ts` the newest event's stamp — the plugin
 *   feeds it back as `--since` so a restarted watch resumes without skipping or repeating.
 * - With `--since`, a replay first: events newer than it (at most 24 h back), at most 20 notify
 *   lines, then `{ kind: "summary", held }` naming the matches the cap left unprinted.
 *
 * The watch ends — always with exit 0 — when its stdin closes (the plugin's `spawnProcess` pipes
 * stdin, so the child dies with the plugin), on SIGTERM, or when the checkout's tumwater.json
 * goes away (the team was removed from the checkout). */

import fs from "node:fs";
import { configPath, eventsLogPath } from "../paths.js";
import { eventTs, parseEventLine } from "../events/event-read.js";
import { NOTIFY_MIN_GAP_MS, createNotifyGapGate, notifyBurstSuffix } from "../events/event-notify.js";
import { followFile } from "../files/tail.js";
import { watchCardsForEvent } from "../acp/acp-feed.js";
import { paseoNotifyLine, projectOfToplevel, cutAtWord } from "./paseo-notify-line.js";

/** The replay window `--since` reaches back at most: a cursor older than this starts at the
 * window's edge, not the cursor's stamp — a week-old resume replays the last day, not a week. */
export const PASEO_WATCH_REPLAY_MAX_MS = 24 * 60 * 60 * 1000;

/** The replay cap: at most this many notify lines a `--since` replay prints before the summary
 * line names the rest — the plugin re-runs a watch often, and a huge backlog must not flood it. */
export const PASEO_WATCH_REPLAY_MAX_LINES = 20;

/** The cursor's own gap: a `{ kind: "cursor", ts }` line prints at most once this often, so a
 * busy log cannot make the plugin re-read its settings document per event. */
export const PASEO_WATCH_CURSOR_GAP_MS = 60_000;

/** One watch's parsed target: the checkout's git toplevel plus the `--since` stamp in ms. */
interface PaseoWatchTarget {
  toplevel: string;
  sinceMs?: number;
}

/** The stream seam the watch reads its ending from: the three events the watch listens to, typed
 * structurally so both process.stdin and a test's PassThrough fit without a cast. */
interface WatchStdin {
  on(event: "end" | "error" | "data", listener: () => void): unknown;
  off(event: "end" | "error" | "data", listener: () => void): unknown;
}

/** Test seams and injection points; production passes only the target. */
export interface PaseoWatchOptions {
  /** The gap's clock — a test seam; production reads the wall clock. */
  now?: () => number;
  /** Runs `fn` after `delayMs`, returns a cancel function — a test seam; production uses an
   * unref'd timer. */
  schedule?: (fn: () => void, delayMs: number) => () => void;
  /** The per-type page gap — a test seam; production is NOTIFY_MIN_GAP_MS. */
  minGapMs?: number;
  /** The events-log poll interval — a test seam; production is followFile's 500 ms. */
  followIntervalMs?: number;
  /** The tumwater.json existence poll interval — a test seam; production is 1000 ms. */
  configPollMs?: number;
  /** Where one output line goes (without its newline) — a test seam; production writes
   * process.stdout. */
  write?: (line: string) => void;
  /** The stream whose EOF ends the watch — a test seam; production is process.stdin. The
   * production path is also the only one that arms the signal handlers. */
  stdin?: WatchStdin;
}

/** The production default scheduler: an unref'd timer, so a held page never keeps the process
 * alive on its own — the same rule the ACP activity feed's watcher follows. */
function defaultSchedule(fn: () => void, delayMs: number): () => void {
  const timer = setTimeout(fn, delayMs);
  timer.unref();
  return () => clearTimeout(timer);
}

/** Read the events log's lines once, for the `--since` replay. A missing or unreadable log
 * replays nothing — the watch still starts and follows. */
function readLogLines(toplevel: string): string[] {
  try {
    return fs.readFileSync(eventsLogPath(toplevel), "utf8").split("\n").filter((l) => l !== "");
  } catch {
    return [];
  }
}

/** One replayed event and its notify line, when the type is notify-worthy. */
interface ReplayMatch {
  ts: number;
  line?: ReturnType<typeof paseoNotifyLine>;
}

/** Replay the events newer than `sinceMs` (at most PASEO_WATCH_REPLAY_MAX_MS back): their
 * notify-worthy ones print as notify lines, at most PASEO_WATCH_REPLAY_MAX_LINES of them, then
 * one summary line naming the matches the cap left. Returns the newest event's ts newer than
 * `sinceMs` (notify-worthy or not — the cursor advances past every event) so the caller can seed
 * the cursor. An event whose `ts` carries no usable instant (eventTs) is no data here: it cannot
 * prove itself newer than `sinceMs`, and a corrupt stamp must not seed the cursor past every
 * event. */
function replaySince(
  target: PaseoWatchTarget,
  sinceMs: number,
  now: () => number,
  emit: (value: Record<string, unknown>) => void,
): number | undefined {
  const from = Math.max(sinceMs, now() - PASEO_WATCH_REPLAY_MAX_MS);
  const project = projectOfToplevel(target.toplevel);
  const matches: ReplayMatch[] = [];
  // Part 8/13: collect cards for all events in the window alongside the notify matches.
  const replayCards: Array<Record<string, unknown>> = [];
  let newest: number | undefined;
  for (const raw of readLogLines(target.toplevel)) {
    const event = parseEventLine(raw);
    if (event === null) continue;
    const ts = eventTs(event);
    if (ts === null || ts <= sinceMs) continue;
    newest = Math.max(newest ?? ts, ts);
    if (ts < from) continue;
    const line = paseoNotifyLine(event, project, target.toplevel);
    if (line !== undefined) matches.push({ ts, line });
    // Part 8/13: card lines for every event in the window (not capped — cards are
    // informational, not paged).
    const cards = watchCardsForEvent(event);
    for (const card of cards) {
      replayCards.push({ kind: "card", card });
    }
  }
  const printed = matches.slice(0, PASEO_WATCH_REPLAY_MAX_LINES);
  for (const match of printed) emit({ kind: "notify", ...match.line });
  for (const line of replayCards) emit(line);
  const held = matches.length - printed.length;
  if (held > 0) emit({ kind: "summary", held });
  return newest;
}

/** Follow `target`'s events log and print notify lines until stdin closes, SIGTERM lands, or the
 * checkout's tumwater.json goes away. Resolves with the exit code — always 0. */
export async function runPaseoWatch(
  target: PaseoWatchTarget,
  options: PaseoWatchOptions = {},
): Promise<number> {
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? defaultSchedule;
  const write = options.write ?? ((line: string) => void process.stdout.write(line + "\n"));
  const stdin = options.stdin ?? process.stdin;
  const production = options.stdin === undefined;
  const project = projectOfToplevel(target.toplevel);
  const emit = (value: Record<string, unknown>): void => {
    write(JSON.stringify(value));
  };

  let lastCursorAt = Number.NEGATIVE_INFINITY;
  let newestTs: number | undefined;
  const cursorIfDue = (): void => {
    if (newestTs === undefined) return;
    const at = now();
    if (lastCursorAt !== Number.NEGATIVE_INFINITY && at - lastCursorAt < PASEO_WATCH_CURSOR_GAP_MS) return;
    lastCursorAt = at;
    emit({ kind: "cursor", ts: newestTs });
  };

  // The replay first, when --since asked for one: it carries the backlog's notify lines before
  // the follow starts at the log's end, so a resume never misses events logged between the
  // cursor and this process's start.
  if (target.sinceMs !== undefined) {
    const seeded = replaySince(target, target.sinceMs, now, emit);
    if (seeded !== undefined) newestTs = seeded;
  }

  // The live follow: the notifier's own gap gate pages a burst exactly as the notify hook does —
  // one page now, one held page at gap end carrying the newest event and the count.
  const gate = createNotifyGapGate({
    minGapMs: options.minGapMs ?? NOTIFY_MIN_GAP_MS,
    now,
    schedule,
    page(type, event, heldCount) {
      const line = paseoNotifyLine(event, project, target.toplevel);
      if (line === undefined) return false;
      // The held page keeps the line's 500-char body bound: the suffix is appended first and the
      // event body is cut to leave room for it, so the whole body stays within 500 chars.
      const suffix = notifyBurstSuffix(type, heldCount);
      const body = suffix === "" ? line.body : cutAtWord(line.body, 500 - suffix.length) + suffix;
      emit({ kind: "notify", type: line.type, title: line.title, body, key: line.key });
      return true;
    },
  });
  const onLines = (lines: string[]): void => {
    for (const raw of lines) {
      const event = parseEventLine(raw);
      if (event === null) continue;
      // The cursor seeds from usable instants only (eventTs): a corrupt stamp cannot poison
      // the ts the cursor names. The event itself still pages and cards — its arrival via the
      // tail, not its stamp, is what makes it new here.
      const ts = eventTs(event);
      if (ts !== null) newestTs = Math.max(newestTs ?? ts, ts);
      cursorIfDue();
      gate.offer(event.type, event);
      // Part 8/13: emit card lines for the merges feed level's classification.
      const cards = watchCardsForEvent(event);
      for (const card of cards) {
        emit({ kind: "card", card });
      }
    }
  };

  return new Promise<number>((resolve) => {
    let settled = false;
    let stopFollow: (() => void) | undefined;
    let configTimer: NodeJS.Timeout | undefined;
    // The data listener that keeps stdin flowing; the ending removes it and releases the
    // stream's handle, so the ending drains the loop instead of leaving the process alive.
    const onData = (): void => {};
    const finish = (): void => {
      if (settled) return;
      settled = true;
      stopFollow?.();
      if (configTimer !== undefined) clearInterval(configTimer);
      stdin.off("end", finish);
      stdin.off("error", finish);
      stdin.off("data", onData);
      if (production) {
        process.off("SIGTERM", finish);
        process.off("SIGINT", finish);
        // Release stdin's handle: the data listener above ref'd it, and a ref'd handle keeps
        // the process alive past the ending. destroy() is the release present on the stdin
        // shapes measured here; unref() is undefined when stdin is not a pipe (Node 26).
        process.stdin.destroy();
      }
      resolve(0);
    };
    // Start from the log's end: the replay above (if any) already carried the older events.
    let startOffset = 0;
    try {
      startOffset = fs.statSync(eventsLogPath(target.toplevel)).size;
    } catch {
      startOffset = 0; // No log yet — followFile waits for it to appear.
    }
    stopFollow = followFile(eventsLogPath(target.toplevel), startOffset, onLines, options.followIntervalMs);
    // The checkout's tumwater.json going away is the team's removal: the watch has no checkout
    // left to follow.
    configTimer = setInterval(() => {
      if (!fs.existsSync(configPath(target.toplevel))) finish();
    }, options.configPollMs ?? 1000);
    stdin.on("end", finish);
    stdin.on("error", finish);
    if (production) {
      process.on("SIGTERM", finish);
      process.on("SIGINT", finish);
    }
    // Attach a data listener so the stream flows: a paused stdin never emits "end".
    stdin.on("data", onData);
  });
}
