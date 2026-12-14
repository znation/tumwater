/** An in-process `tumwater report` run and a reader for the report's markdown lines, shared
 * by the four docs-cli-audit-report doc-pin files so the run capture and the `**Label:**`
 * line read live in one place instead of four copies.
 * Readers: test/docs-cli-audit-report-forms.test.ts,
 * test/docs-cli-audit-report-models.test.ts, test/docs-cli-audit-report-tallies.test.ts,
 * test/docs-cli-audit-report-usage.test.ts. */
import { cmdReport } from "../../src/report/report.js";
import { runInCliIo, type CliIo } from "../../src/terminal.js";

/** Drive cmdReport inside a runInCliIo capture: the stdout text the CLI prints and the exit
 * code (a flag refusal throws CliExit in scope). The forms the doc-pin tests drive never fail
 * on a fixture repo, so the code stays 0 in every case — the capture keeps the seam honest. */
export async function reportRun(root: string, args: string[]): Promise<{ out: string; code: number }> {
  let out = "";
  const io: CliIo = { cwd: root, out: (text) => void (out += text), err: () => {} };
  let code = 0;
  try {
    await runInCliIo(io, () => cmdReport(root, args));
  } catch (e) {
    code = (e as { code?: number }).code ?? 1;
  }
  return { out, code };
}

/** One report line by its bold label, or undefined when the window printed no such line —
 * the zero-means-absent rule's read side: a label the emitter dropped reads undefined. */
export function lineOf(out: string, label: string): string | undefined {
  return out.split("\n").find((l) => l.startsWith(`**${label}:**`));
}
