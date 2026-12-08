/** The one helper that talks to the tumwater CLI (plans/paseo-plugin.md "The contract").
 * Every call is `tumwater paseo <cmd> --contract <n> …` through the SDK's `execCommand` — an
 * argv array, never a shell string — and parses the single JSON value on stdout. This module is
 * the shell that wires the SDK's exec into the pure mapping in `./tumwater-answer.ts`; the
 * outcome mapping (a missing binary, a non-zero exit, output that is not JSON) lives there and
 * is covered by test/paseo-plugin-tumwater-answer.test.ts. Failures come back as
 * `{ ok: false, message }`: nothing here throws at the caller. */

import { execCommand } from "@getpaseo/plugin/server";
import { runTumwaterPaseoWith, type TumwaterAnswer } from "./tumwater-answer.js";

export type { TumwaterAnswer };

/** Run `tumwater <args…> --contract <n>` and resolve its single JSON stdout value as a
 * `TumwaterAnswer`. A missing binary, a non-zero exit, or output that is not JSON resolves as
 * `{ ok: false, message }` — nothing here throws at the caller. */
export function runTumwaterPaseo(args: readonly string[]): Promise<TumwaterAnswer> {
  return runTumwaterPaseoWith(execCommand, args);
}
