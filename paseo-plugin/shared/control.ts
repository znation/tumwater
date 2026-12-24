/** The `tumwater.control` RPC contract (plans/paseo-plugin.md "Status at a glance", part 5b/13):
 * the team panel's pause, resume, wake, stop, abort and test-notify rows run these actions
 * over the CLI.
 * The action list mirrors `PASEO_CONTROL_ACTIONS` in src/paseo minus `"answer"` — the answer
 * control belongs to the question cards, not this panel — plus the panel's own `"test-notify"`,
 * which is `tumwater paseo test-notify`, not a control action. test/paseo-plugin.test.ts reads
 * this list as text and pins it to the src/paseo list, so a CLI action rename fails the suite. */

import { z } from "zod";
import { defineRpc } from "@getpaseo/plugin";

/** The actions the team panel runs, in menu order. */
export const TEAM_CONTROL_ACTIONS = [
  "pause",
  "resume",
  "wake",
  "stop",
  "abort",
  "test-notify",
] as const;

/** One action name the panel offers. */
export type TeamControlAction = (typeof TEAM_CONTROL_ACTIONS)[number];

/** The RPC: `{ cwd, action }` in, the CLI's `{ ok, message }` answer out — a refusal comes back
 * as `ok: false` with its sentence as data. */
export const tumwaterControlContract = defineRpc({
  name: "tumwater.control",
  input: z.object({ cwd: z.string(), action: z.enum(TEAM_CONTROL_ACTIONS) }),
  output: z.object({ ok: z.boolean(), message: z.string() }),
});
