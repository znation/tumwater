/** The status rows over the CLI (plans/paseo-plugin.md part 4/13): the pure half of the status
 * glue — the argv the status call starts with, and the reading of its answer into rows. It sits
 * apart from `status.ts` because that module is the one that touches the SDK and the row schema
 * at runtime; this one touches neither, so the suite drives it with an injected runner and a
 * row check the way it drives the registry's injected environment. */

/** A CLI answer, structurally what `runTumwaterPaseo` resolves to: the parsed JSON value, or
 * the sentence to show the user when there is none. */
export type StatusRunner = (
  argv: readonly string[],
) => Promise<{ ok: true; value: unknown } | { ok: false; message: string }>;

/** One row's check, structurally what the shell builds from `statusRowSchema.safeParse`: the
 * parsed row out, or a no — a row the schema does not understand reads as a failed call. */
export interface RowCheck<R> {
  (entry: unknown): { ok: true; row: R } | { ok: false };
}

/** The rows, or the sentence to show when the CLI could not answer or its answer disagrees. */
export type StatusAnswer<R> = { ok: true; rows: R[] } | { ok: false; message: string };

/** The argv the status call starts with: the `paseo status` subcommand and one `--cwd <dir>`
 * per asked directory, in order — the CLI's `--cwd` is repeatable and takes one value per
 * occurrence, and it answers one `checkouts` row per `--cwd` in that order. */
export function statusArgs(cwds: readonly string[]): string[] {
  return ["paseo", "status", ...cwds.flatMap((cwd) => ["--cwd", cwd])];
}

/** Read a `tumwater paseo status` answer into rows: the `checkouts` array, each entry through
 * the row check, in order. A row that fails the check reads as a failed call — a schema drift
 * means the plugin and the CLI disagree, and the badges and the usage view must show the
 * disagreement, not a half-row. */
export function parseStatusAnswer<R>(value: unknown, checkRow: RowCheck<R>): StatusAnswer<R> {
  if (value === null || typeof value !== "object")
    return { ok: false, message: "tumwater paseo status answered something other than an object" };
  const checkouts = (value as { checkouts?: unknown })["checkouts"];
  if (!Array.isArray(checkouts))
    return { ok: false, message: "tumwater paseo status answered no checkouts list" };
  const rows: R[] = [];
  for (const entry of checkouts) {
    const checked = checkRow(entry);
    if (!checked.ok)
      return {
        ok: false,
        message:
          "tumwater paseo status answered a row this plugin does not understand — update tumwater and the plugin so the two agree",
      };
    rows.push(checked.row);
  }
  return { ok: true, rows };
}

/** Fetch every asked directory's status row in one CLI call. No cwds: no call, no rows — the
 * handshake answer carries `checkouts: []`, and asking about nothing is not an ask. */
export async function fetchStatusRowsWith<R>(
  cwds: readonly string[],
  run: StatusRunner,
  checkRow: RowCheck<R>,
): Promise<StatusAnswer<R>> {
  if (cwds.length === 0) return { ok: true, rows: [] };
  const answer = await run(statusArgs(cwds));
  if (!answer.ok) return { ok: false, message: answer.message };
  return parseStatusAnswer(answer.value, checkRow);
}
