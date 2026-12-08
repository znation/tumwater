/** `tumwater paseo test-notify`'s one action (plans/paseo-plugin.md "The watcher", part 3a/13):
 * append a `paseo_notify_test` event to the checkout's events log, proving the notify route
 * end to end — a running `tumwater paseo watch` on that checkout must print a notify line for
 * it. The type joins the HarnessEvent union but not NOTIFY_EVENT_TYPES, so the orchestrator's
 * notify hook never pages a test event. */

import { logEvent, TUMWATER_SOURCE, type HarnessEvent } from "../events/events.js";
import { PASEO_NOTIFY_TEST_EVENT_TYPE } from "./paseo-notify-line.js";

/** Append one `paseo_notify_test` event and return it (stamped with its `ts`). */
export function appendPaseoNotifyTest(toplevel: string): HarnessEvent {
  return logEvent(toplevel, {
    source: TUMWATER_SOURCE,
    type: PASEO_NOTIFY_TEST_EVENT_TYPE,
    message: "Paseo notify test — appended by `tumwater paseo test-notify`",
  });
}
