/** The status rows over the CLI (plans/paseo-plugin.md part 4/13): one
 * `tumwater paseo status --cwd <dir> …` call for all the cwds asked. The pure half — the argv
 * and the reading of the answer — lives in `status-rows.ts`; this module is the thin SDK shell
 * that supplies the real row schema (`paseo-plugin/server/status-rows.ts` touches neither the
 * SDK nor zod, so the suite drives it). The CLI answers
 * `{ contract, tumwaterVersion, checkouts: [...] }` and resolves each `--cwd` to its absolute
 * path, so a row's `cwd` is the resolved directory. A row that fails the schema reads as a
 * failed call — a schema drift means the plugin and the CLI disagree, and the badges and the
 * usage view must show the disagreement, not a half-row. */

import { statusRowSchema, type StatusRow } from "../shared/status.js";
import { runTumwaterPaseo } from "./tumwater-cli.js";
import { fetchStatusRowsWith, type RowCheck } from "./status-rows.js";

/** The rows, or the sentence to show when the CLI could not answer or its answer disagrees. */
export type StatusAnswer = { ok: true; rows: StatusRow[] } | { ok: false; message: string };

/** The row check the status call reads its answer with: one entry through the shared schema. */
const checkRow: RowCheck<StatusRow> = (entry) => {
  const parsed = statusRowSchema.safeParse(entry);
  return parsed.success ? { ok: true, row: parsed.data } : { ok: false };
};

/** Fetch every asked directory's status row in one CLI call. No cwds: no call, no rows. */
export async function fetchStatusRows(cwds: readonly string[]): Promise<StatusAnswer> {
  return fetchStatusRowsWith<StatusRow>(cwds, runTumwaterPaseo, checkRow);
}
