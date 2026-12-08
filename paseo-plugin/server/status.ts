/** The status rows over the CLI (plans/paseo-plugin.md part 4/13): one
 * `tumwater paseo status --cwd <dir> …` call for all the cwds asked, parsed into the shared
 * schema. The CLI answers `{ contract, tumwaterVersion, checkouts: [...] }` and resolves each
 * `--cwd` to its absolute path, so a row's `cwd` is the resolved directory. A row that fails
 * the schema reads as a failed call — a schema drift means the plugin and the CLI disagree,
 * and the badges and the usage view must show the disagreement, not a half-row. */

import { statusRowSchema, type StatusRow } from "../shared/status.js";
import { runTumwaterPaseo } from "./tumwater-cli.js";

/** The rows, or the sentence to show when the CLI could not answer or its answer disagrees. */
export type StatusAnswer = { ok: true; rows: StatusRow[] } | { ok: false; message: string };

/** Fetch every asked directory's status row in one CLI call. No cwds: no call, no rows. */
export async function fetchStatusRows(cwds: readonly string[]): Promise<StatusAnswer> {
  if (cwds.length === 0) return { ok: true, rows: [] };
  const argv = ["paseo", "status", ...cwds.flatMap((cwd) => ["--cwd", cwd])];
  const answer = await runTumwaterPaseo(argv);
  if (!answer.ok) return { ok: false, message: answer.message };
  return parseStatusAnswer(answer.value);
}

/** The `checkouts` array of a `tumwater paseo status` answer, each row through the schema. */
function parseStatusAnswer(value: unknown): StatusAnswer {
  if (value === null || typeof value !== "object")
    return { ok: false, message: "tumwater paseo status answered something other than an object" };
  const checkouts = (value as { checkouts?: unknown })["checkouts"];
  if (!Array.isArray(checkouts))
    return { ok: false, message: "tumwater paseo status answered no checkouts list" };
  const rows: StatusRow[] = [];
  for (const entry of checkouts) {
    const parsed = statusRowSchema.safeParse(entry);
    if (!parsed.success)
      return {
        ok: false,
        message:
          "tumwater paseo status answered a row this plugin does not understand — update tumwater and the plugin so the two agree",
      };
    rows.push(parsed.data);
  }
  return { ok: true, rows };
}
