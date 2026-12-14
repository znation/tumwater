/** The watch child's output lines (plans/paseo-plugin.md "The watcher", part 3b/13): one JSON
 * value per line from `tumwater paseo watch`, parsed here into the three kinds the plugin acts
 * on — `notify` (a notification to send), `cursor` (the resume stamp to record) and `card` (a
 * timeline row, handed to the card sink part 8/13 wires) — and everything else (the `summary`
 * replay line, a malformed line) is dropped. The notify mapping and the restart backoff are the
 * two decisions the watcher makes; both live here as pure functions the tests drive. */

import { isDateStamp, type CheckoutRecord } from "./settings.js";

/** A `notify` line: one notify-worthy event, shaped by src/paseo/paseo-notify-line.ts. */
export interface NotifyWatchLine {
  kind: "notify";
  type: string;
  title: string;
  body: string;
  key?: string;
}

/** A `cursor` line: the newest event stamp the child has seen, ms — non-negative and inside
 * JS Date's ±8.64e15 range; a stamp outside it parses to null like a missing field, so a
 * corrupted or hand-edited line never becomes a lastTs `new Date` would later reject. */
export interface CursorWatchLine {
  kind: "cursor";
  ts: number;
}

/** A `card` line: a timeline row for part 8/13; the plugin passes it through untouched. */
export interface CardWatchLine {
  kind: "card";
  card: unknown;
}

/** The three line kinds `tumwater paseo watch` prints on stdout, one JSON value each; each
 * member above documents what its kind carries. */
export type WatchLine = NotifyWatchLine | CursorWatchLine | CardWatchLine;

/** Parse one output line. A line that is not JSON, carries an unknown `kind`, or misses a
 * required field parses to null — the watcher logs nothing for it and moves on: a contract the
 * plugin does not understand must not kill the child's stream. */
export function parseWatchLine(text: string): WatchLine | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (value === null || typeof value !== "object") return null;
  const line = value as Record<string, unknown>;
  switch (line["kind"]) {
    case "notify": {
      if (typeof line["title"] !== "string" || typeof line["body"] !== "string") return null;
      const type = typeof line["type"] === "string" ? line["type"] : "";
      const key = typeof line["key"] === "string" ? line["key"] : undefined;
      const parsed: NotifyWatchLine = { kind: "notify", type, title: line["title"], body: line["body"] };
      if (key !== undefined) parsed.key = key;
      return parsed;
    }
    case "cursor":
      return typeof line["ts"] === "number" && isDateStamp(line["ts"])
        ? { kind: "cursor", ts: line["ts"] }
        : null;
    case "card":
      return line["card"] === undefined ? null : { kind: "card", card: line["card"] };
    default:
      return null;
  }
}

/** The `open` target a notification carries: the checkout's latest Tumwater agent, else its
 * workspace, else none (Paseo then just shows the notification). */
export type WatchNotificationOpen =
  | { type: "agent"; agentId: string }
  | { type: "workspace"; workspaceId: string };

/** What `server.notifications.send` takes for one notify line. */
export interface WatchNotificationInput {
  title: string;
  body: string;
  key?: string;
  open?: WatchNotificationOpen;
}

/** Map one notify line to the send input for the record it arrived on: the record's newest
 * Tumwater agent id is the open target, else its workspace, else the notification opens nothing. */
export function watchNotificationInput(line: NotifyWatchLine, record: CheckoutRecord): WatchNotificationInput {
  const agentId = record.tumwaterAgentIds[record.tumwaterAgentIds.length - 1];
  const input: WatchNotificationInput = { title: line.title, body: line.body };
  if (line.key !== undefined) input.key = line.key;
  if (agentId !== undefined) input.open = { type: "agent", agentId };
  else if (record.workspaceId !== undefined) input.open = { type: "workspace", workspaceId: record.workspaceId };
  return input;
}

/** The restart backoff: 5 s after the first fast death, doubling while the child keeps dying
 * fast, capped at 5 min. */
export const WATCH_RESTART_BASE_MS = 5_000;
export const WATCH_RESTART_MAX_MS = 5 * 60_000;
/** A child that stayed up at least this long counts as healthy: its next fast death starts the
 * backoff over at 5 s instead of continuing a run that ended well. */
export const WATCH_HEALTHY_MS = 60_000;

/** The delay before the restart after `consecutiveFailures` fast deaths (at least 1). */
export function restartDelayMs(consecutiveFailures: number): number {
  const failures = Math.max(1, consecutiveFailures);
  return Math.min(WATCH_RESTART_BASE_MS * 2 ** (failures - 1), WATCH_RESTART_MAX_MS);
}
