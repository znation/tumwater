/** Plumbing shared by the ACP command-family modules: the handler signature, the CLI-wording
 * wrapper, position and role-word parsing, and the stop/start reply lines the mode picker and
 * the team commands share. */

import { parseRoleFlag } from "../cli/cli-args.js";
import { INSTANCE_ROLES } from "../roles/runner-ids.js";
import { parsePositiveInt } from "../text/text.js";
import { CliExit, runInCliIo, type CliIo } from "../terminal.js";
import type { DetachedStartOutcome } from "../cli/cli-start-detach.js";
import type { CommandContext, TeamControlDeps } from "./acp-commands.js";

/** Runs a handler whose arguments parse through the CLI's own `fail()` wording: inside a
 * `runInCliIo` scope a bad argument throws `CliExit` after `fail()` writes its line, and the
 * captured line (minus the `tumwater: ` prefix) becomes the reply. */
export async function withCliWording<T>(root: string, fn: () => Promise<T> | T): Promise<T> {
  const lines: string[] = [];
  const io: CliIo = { cwd: root, out: () => {}, err: (line) => { lines.push(line); } };
  try {
    return await runInCliIo(io, fn);
  } catch (err) {
    if (err instanceof CliExit) {
      const last = lines[lines.length - 1] ?? "";
      throw new Error(last.replace(/^tumwater: /, "").replace(/\n$/, ""));
    }
    throw err;
  }
}

/** The role ids one `--role`-shaped word accepts: the CLI's own resolver, so an unknown id
 * replies with the CLI's "unknown role" wording (valid ids plus the typo suggestion). */
export async function resolveRoleWord(root: string, word: string, deps: TeamControlDeps): Promise<string> {
  return withCliWording(root, () => parseRoleFlag(["--role", word], deps.knownRoleIds(root)) ?? "");
}

/** The role words `/pause` and `/resume` accept: `resolveRoleWord` plus the instance-1 pause
 * key (`feature-1`, `bugfix-1`) — the key the streak gate and the dashboard's row pause write,
 * which `knownRoleIds` lacks because instance 1 is the bare id. The CLI's pause/resume take it
 * through the same `${base}-1` check; wake and abort keep `resolveRoleWord` alone, as the CLI
 * refuses the instance key there too. */
export async function resolvePauseRoleWord(root: string, word: string, deps: TeamControlDeps): Promise<string> {
  if ([...INSTANCE_ROLES].some((base) => word === `${base}-1`)) return word;
  return resolveRoleWord(root, word, deps);
}

/** `/stop`'s three answers, shared by the command and the mode picker: not running says so, a
 * delivered SIGTERM says in-flight runs are aborted and resumed at the next start (the plan's
 * sentence), and a pid gone before the signal arrived is already stopped. */
export function stopReply(outcome: "signalled" | "gone" | "not running"): string {
  if (outcome === "signalled")
    return "Stop requested — in-flight runs are aborted and resumed at the next start.";
  if (outcome === "gone") return "The orchestrator exited before the stop signal arrived — nothing is running.";
  return "The team is not running — nothing to stop.";
}

/** `/start`'s answer from a launch outcome: the failure's reason and the log's last lines, or
 * the backgrounded start with its supervisor pid. */
export function startReply(outcome: DetachedStartOutcome): string {
  if (outcome.status === "failed")
    return `The team did not start: ${outcome.reason ?? "no reason recorded"}.\nStart log (last lines):\n` +
      (outcome.tail ?? "(the start log could not be read)");
  const pid = outcome.pid === undefined ? "" : ` (supervisor pid ${outcome.pid})`;
  return `Started the Tumwater team in the background${pid}.`;
}

/** Reads a rest word as a 1-based position through parsePositiveInt — the one definition of a
 * valid position across every input surface: plain decimal, no zero padding, exactly
 * representable, at least 1. A zero-padded or past-exact word refuses here as the CLI's own
 * position flags refuse it. The caller owns the shape checks around it (rest length, verb
 * word) and the refusal sentence; an unreadable word is null. */
export function positionFromWord(raw: string | undefined): number | null {
  return raw === undefined ? null : parsePositiveInt(raw);
}

/** One command's handler: the words after `/name` on the command's first line, the context,
 * the cores, the command's later lines (the `/plan`/`/bug` body — empty for a one-line
 * command), and the reply. */
export type CommandHandler = (rest: string[], ctx: CommandContext, deps: TeamControlDeps, bodyLines: string[]) => Promise<string>;
