/** The one helper that talks to the tumwater CLI (plans/paseo-plugin.md "The contract").
 * Every call is `tumwater paseo <cmd> --contract <n> …` through the SDK's `execCommand` — an
 * argv array, never a shell string — and parses the single JSON value on stdout. Failures come
 * back as `{ ok: false, message }`: a missing binary, a non-zero exit (the JSON `message` when
 * the answer carries one, a contract sentence when the answer is the contract error document),
 * or output that is not JSON. Nothing here throws at the caller. */

import { execCommand } from "@getpaseo/plugin/server";
import { TUMWATER_CONTRACT } from "../shared/contract.js";

/** A parsed answer, or the sentence to show the user when there is none. */
export type TumwaterAnswer = { ok: true; value: unknown } | { ok: false; message: string };

/** Run `tumwater <args…> --contract <n>` and resolve its single JSON stdout value as a
 * `TumwaterAnswer`. A missing binary, a non-zero exit, or output that is not JSON resolves as
 * `{ ok: false, message }` — nothing here throws at the caller. */
export async function runTumwaterPaseo(args: readonly string[]): Promise<TumwaterAnswer> {
  const argv = [...args, "--contract", String(TUMWATER_CONTRACT)];
  let stdout: string;
  try {
    const result = await execCommand("tumwater", argv);
    stdout = result.stdout;
  } catch (error) {
    const failure = error as { code?: unknown; stdout?: string; stderr?: string; message?: string };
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
      message: `tumwater paseo ${joinArgs(argv)} printed no JSON — the install may be too old for the \`paseo\` command; update tumwater`,
    };
  }
}

/** Build the message for a non-zero exit: the answer's own `message` when it printed one, a
 * sentence naming the contracts when it printed the contract error document, else the exit and
 * whatever the command wrote to stderr. */
function failureAnswer(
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
