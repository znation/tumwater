/** The notify line `tumwater paseo watch` prints per notify-worthy event (plans/paseo-plugin.md
 * "The watcher", part 3a/13): a pure map from one events-log event to the `{ type, title, body,
 * key }` the plugin forwards to `server.notifications.send`. Nothing here touches the log or the
 * terminal — the watcher owns the I/O, this module owns the shape.
 *
 * - `title` is `Tumwater · <project>: <what>`, a short per-type phrase cut to 160 characters on
 *   a word boundary.
 * - `body` is the line `tumwater logs` renders for the event (`formatEvent`), terminal controls
 *   stripped and cut to 500 characters on a word boundary.
 * - `key` is `<type>:<toplevel hash>:<ts>` — stable per event and per checkout, so Paseo's own
 *   key dedupe can tell two pages of one type apart without tumwater tracking state. */

import { createHash } from "node:crypto";
import path from "node:path";
import type { HarnessEvent } from "../events/events.js";
import { NOTIFY_EVENT_TYPES } from "../events/event-notify.js";
import { formatEvent } from "../events/event-format.js";
import { stripTerminalControls } from "../text/text.js";

/** The Paseo notify-test event type: joins the HarnessEvent union but not NOTIFY_EVENT_TYPES
 * (the orchestrator's notifier never pages it), so the watcher's allowlist is the union of the
 * two — one home here, so the watcher and any future surface agree on what is notify-worthy. */
export const PASEO_NOTIFY_TEST_EVENT_TYPE = "paseo_notify_test";

/** Whether an event type is notify-worthy on the Paseo route: the orchestrator's allowlist plus
 * the notify-test type. */
export function isPaseoNotifyWorthy(type: string): boolean {
  return (NOTIFY_EVENT_TYPES as readonly string[]).includes(type) || type === PASEO_NOTIFY_TEST_EVENT_TYPE;
}

/** The short per-type phrase a notify title names — the event's kind, not its payload (the body
 * carries the rendered line with the payload). */
const TITLE_WHAT: Record<string, string> = {
  budget_warning: "budget warning — daily spend crossed 80% of the cap",
  role_cap_warning: "role budget warning — one role crossed 80% of its cap",
  budget_paused: "budget paused — the spend cap is hit and roles are stopped",
  subscription_window_warning: "subscription window warning — the window reported allowed_warning",
  subscription_window_limited: "subscription window limited — subscriptions are on hold",
  role_streak_paused: "role paused — the error-streak breaker fired",
  role_cap_paused: "role cap reached — the role stops starting runs",
  disk_low: "low disk — new work is held",
  main_red_hold: "main is red — its check is failing",
  remote_ci_failed: "remote CI failed on the pushed main",
  merge_failed: "merge failed — the merge slot finished without merging",
  restart_blocked: "update blocked — the self-redeploy is latched",
  question_posted: "question posted — only a human can answer it",
  entry_refused: "refusal merged — the entry is held",
  supervisor_exit: "the team is down — the supervisor gave up",
  [PASEO_NOTIFY_TEST_EVENT_TYPE]: "notify test — the Paseo notify route is live",
};

/** The notify line's shape, one home for the plugin's parser. */
interface PaseoNotifyLine {
  type: string;
  title: string;
  body: string;
  key: string;
}

/** Cut `text` to at most `max` characters on a word boundary, marking the cut with an ellipsis:
 * as many whole words as fit with room for the ellipsis are kept. A text already within the bound
 * passes through untouched; a single word longer than the bound is hard-cut (no boundary to
 * honor). */
export function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  let kept = "";
  for (const word of text.split(" ")) {
    const next = kept === "" ? word : `${kept} ${word}`;
    if (next.length + 1 > max) break; // +1: the ellipsis takes the last slot
    kept = next;
  }
  if (kept === "") return `${text.slice(0, max - 1)}…`;
  return `${kept}…`;
}

/** Map one event to its Paseo notify line, or undefined when the type is not notify-worthy.
 * `project` names the checkout in the title (the toplevel's basename); `toplevel` feeds the key's
 * checkout hash, so two checkouts' same-type-same-ts events never collide. */
export function paseoNotifyLine(
  event: HarnessEvent,
  project: string,
  toplevel: string,
): PaseoNotifyLine | undefined {
  if (!isPaseoNotifyWorthy(event.type)) return undefined;
  const what = TITLE_WHAT[event.type] ?? event.type;
  const title = cutAtWord(`Tumwater · ${project}: ${what}`, 160);
  const body = cutAtWord(stripTerminalControls(formatEvent(event)), 500);
  const toplevelHash = createHash("sha256").update(toplevel).digest("hex").slice(0, 12);
  const key = `${event.type}:${toplevelHash}:${event.ts}`;
  return { type: event.type, title, body, key };
}

/** The project name a checkout's notify titles carry: its toplevel's basename. */
export function projectOfToplevel(toplevel: string): string {
  return path.basename(toplevel);
}
