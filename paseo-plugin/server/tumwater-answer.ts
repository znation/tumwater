/** The pure half of the tumwater CLI glue (plans/paseo-plugin.md "The contract"): running
 * `tumwater paseo …` through an injected exec seam and mapping its outcome to a `TumwaterAnswer`.
 * It sits apart from `tumwater-cli.ts` because that module is the one that imports the SDK's
 * `execCommand` at runtime; this one imports nothing but the contract number, so the suite drives
 * it with a fake exec the way it drives the status glue's injected runner. The failure sentences
 * are the contract: a caller shows them to the user verbatim (a hook log line, a card), and the
 * missing-binary sentence names the exact install command the README tells users to run. */

import { TUMWATER_CONTRACT, TUMWATER_FLOOR } from "../shared/contract.js";

/** A parsed answer, or the sentence to show the user when there is none. */
export type TumwaterAnswer = { ok: true; value: unknown } | { ok: false; message: string };

/** The exec seam, structurally the SDK's `execCommand`: run a program with an argv array and
 * resolve its stdout, or reject when it cannot start or exits non-zero (the rejection carries
 * `code`, `stdout`, `stderr`, and `message` when the platform or child provides them). */
export type TumwaterExec = (
  command: string,
  argv: string[],
) => Promise<{ stdout: string }>;

/** Run `tumwater <args…> --contract <n>` through `exec` and resolve its single JSON stdout value
 * as a `TumwaterAnswer`. A missing binary, a non-zero exit, or output that is not JSON resolves
 * as `{ ok: false, message }` — nothing here throws at the caller. */
export async function runTumwaterPaseoWith(
  exec: TumwaterExec,
  args: readonly string[],
): Promise<TumwaterAnswer> {
  const argv = [...args, "--contract", String(TUMWATER_CONTRACT)];
  let stdout: string;
  try {
    const result = await exec("tumwater", argv);
    stdout = result.stdout;
  } catch (error) {
    const failure = error as { code?: unknown; stdout?: string; stderr?: string; message?: unknown };
    if (failure.code === "ENOENT") {
      return {
        ok: false,
        message:
          "tumwater was not found on this machine's PATH — install it with `npm install -g tumwater` (see https://github.com/znation/tumwater#install), then restart Paseo",
      };
    }
    return failureAnswer(argv, failure.stdout ?? "", failure.stderr ?? "", String(failure.message ?? "the command failed"));
  }
  try {
    return { ok: true, value: JSON.parse(stdout) };
  } catch {
    return {
      ok: false,
      message: `tumwater paseo ${joinArgs(argv)} printed no JSON — the install may be older than tumwater ${TUMWATER_FLOOR}, the first with the \`paseo\` command; update tumwater`,
    };
  }
}

/** Build the message for a non-zero exit: the answer's own `message` when it printed one, a
 * sentence naming the contracts when it printed the contract error document, else the exit and
 * whatever the command wrote to stderr. */
export function failureAnswer(
  argv: readonly string[],
  stdout: string,
  stderr: string,
  fallback: string,
): { ok: false; message: string } {
  let answer: unknown;
  try {
    answer = JSON.parse(stdout);
  } catch {
    answer = null;
  }
  if (answer !== null && typeof answer === "object") {
    const record = answer as Record<string, unknown>;
    if (typeof record["message"] === "string") return { ok: false, message: record["message"] };
    if (record["error"] === "contract") {
      const supported = Array.isArray(record["supported"]) ? record["supported"].join(", ") : "?";
      return {
        ok: false,
        message: `tumwater does not answer contract ${TUMWATER_CONTRACT} — this build answers ${supported}; update tumwater or the plugin so the two agree`,
      };
    }
  }
  const detail = stderr.trim() === "" ? fallback : stderr.trim();
  return { ok: false, message: `tumwater paseo ${joinArgs(argv)} failed: ${detail}` };
}

function joinArgs(argv: readonly string[]): string {
  return argv.join(" ");
}
