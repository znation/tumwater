/** The terminal output and exit boundary: the one home of how a tumwater command writes to
 * the operator (stdout lines, `--json` documents, and the uniform failure exit) so the write
 * targets and the exit convention cannot drift per call site. The command shells in cli/ use
 * it, and the domain collectors (report, history, backlog, events, inbox, gui) render their
 * result through it too — that is why it sits at the source root beside text/ and paths/
 * rather than inside the command layer: a core module importing it reaches sideways into a
 * leaf, not up into the commands. Its only dependency is the pure stripTerminalControls
 * (text/text.js). Argument parsing lives in cli/cli-args.ts — a parser that fails calls
 * fail() from this module.
 *
 * Inside a `runCli` scope (src/cli.ts) the same helpers write to the call's per-call sink
 * instead of process.stdout/process.stderr, and `fail()` throws a CliExit carrying the code
 * instead of calling process.exit. With no scope active, every helper behaves exactly as
 * before — the `tumwater` binary still runs main() as a process. */
import { AsyncLocalStorage } from "node:async_hooks";
import { stripTerminalControls } from "./text/text.js";

/** The per-call output sink a `runCli` pass writes to. */
export interface CliIo {
  cwd: string;
  out(text: string): void;
  err(text: string): void;
}

/** Thrown by fail() inside a runCli scope; carries the exit code the process would have used. */
export class CliExit extends Error {
  readonly code: number;
  constructor(code: number) {
    super(`cli exit ${code}`);
    this.code = code;
  }
}

const storage = new AsyncLocalStorage<CliIo>();

/** Run fn with `io` as the active sink; every helper below writes through it. Exported so
 * the caller (src/cli.ts's runCli/main) can open the scope around a single pass. */
export async function runInCliIo<T>(io: CliIo, fn: () => Promise<T> | T): Promise<T> {
  return storage.run(io, async () => fn());
}

function activeIo(): CliIo | undefined {
  return storage.getStore();
}

/** The raw stdout write the line-writing stdout helpers (say, sayJson, sayJsonLine) funnel
 * through: one `write(text + "\n")`, so the trailing newline and write target cannot drift per
 * call site and the one boundary that sanitizes (say) and the ones that must not (the JSON
 * writers) share it. rawOut, the stderr writers, and fail write directly instead. */
function writeLine(text: string): void {
  const io = activeIo();
  if (io !== undefined) io.out(text + "\n");
  else process.stdout.write(text + "\n");
}

/** Write one line to stdout — the `say(text)` idiom every CLI command's user-facing output
 * renders through (status lines, confirmations, report bodies, log events), the stdout twin
 * of fail() below. This is a terminal boundary: the text is stripped of terminal control
 * characters (stripTerminalControls) so model-written summaries, errors, backlog titles, and
 * transcripts cannot emit an OSC/CSI sequence into the operator's shell. Text carrying its own
 * interior newlines (multi-line reports) keeps them; say() only supplies the final newline and
 * never touches data — `--json` goes through sayJson/sayJsonLine below. */
export function say(text: string): void {
  writeLine(stripTerminalControls(text));
}

/** Raw stdout write with no trailing newline and no sanitization — for pre-formatted
 * documents (the full help text) whose bytes are the contract. */
export function rawOut(text: string): void {
  const io = activeIo();
  if (io !== undefined) io.out(text);
  else process.stdout.write(text);
}

/** One line to stderr — the terminal-boundary twin of say(), for diagnostics that are not
 * failures and must not exit. Sanitized like say()/fail(). */
export function stderrLine(text: string): void {
  const line = `${stripTerminalControls(text)}\n`;
  const io = activeIo();
  if (io !== undefined) io.err(line);
  else process.stderr.write(line);
}

/** Tell the operator, on stderr, that their backlog write was rolled back
 * (commitOperatorBacklogEdit returned false: the commit failed — the primary is off the base
 * branch, or git failed — and the file is restored to its committed state). The write is
 * discarded, so this warning is the operator's only signal; a no-op when the commit landed. */
export function warnIfUncommitted(committed: boolean, file: string): void {
  if (committed) return;
  const line = `warning: the ${file} write was rolled back — the commit failed and the file is back at its committed state; the write is gone, redo it\n`;
  const io = activeIo();
  if (io !== undefined) io.err(line);
  else process.stderr.write(line);
}

/** The `committed: false` key a CLI `--json` backlog-write ack adds when its commit failed and
 * the write rolled back — the machine twin of warnIfUncommitted's stderr warning. Spreads to
 * `{}` when the commit landed, so a landed ack keeps its no-extra-key shape; one home for the
 * acks' rollback clause, so a contract change lands here and not at every sayJson site. */
export function committedAck(committed: boolean): { committed?: false } {
  return committed ? {} : { committed: false };
}

/** The prose twin of committedAck's rollback clause — for the surfaces that answer a failed
 * operator backlog write with a sentence instead of a JSON key. The fixed shape names the
 * verb and the file back at HEAD; the caller's tail carries that site's consequence and
 * remedy. One home for the skeleton, so a wording change lands here and not at every site:
 * ACP's /plan and /bug retire, file, release, cancel and answer arms, and the paseo tool/control
 * twins. The GUI client regions (String.raw) keep warnIfUncommitted's "committed state"
 * wording, a different sentence family. */
export function rolledBackSentence(verb: string, file: string, tail: string): string {
  return `${verb} rolled back — the commit failed, so ${file} is back at HEAD and ${tail}`;
}

/** Print a value as pretty-printed (2-space) JSON — the `--json` output every CLI query
 * command (status, history, report, config) renders through: the pretty-print spelling
 * (indent 2) decided once so the machine-readable surface cannot drift per command. Writes
 * raw, deliberately bypassing say()'s terminal sanitization: JSON is a data surface, and
 * JSON.stringify escapes C0 but not DEL/C1, so sanitizing here would alter the bytes. */
export function sayJson(value: unknown): void {
  writeLine(JSON.stringify(value, null, 2));
}

/** One compact JSON document per line — the raw NDJSON/compact-value twin of sayJson, for
 * `--json` streams (logs) and single machine values (config get). Also bypasses say()'s
 * terminal sanitization so the data surface stays byte-exact. */
export function sayJsonLine(value: unknown): void {
  writeLine(JSON.stringify(value));
}

/** Print a query command's result as `--json` or human text — the shared convention behind
 * doctor/report --since/diff/backlog --json: the flag prints the collector's own payload
 * pretty-printed, not a re-parse of the render, so every exit-0 output is parseable. The
 * payload may arrive already collected (doctor/report/diff's shape) or as a thunk (backlog's,
 * whose Markdown view is its own collection of the same files): the `--json` branch is chosen
 * FIRST, then the payload is resolved exactly once inside the branch that consumes it — a
 * thunk never runs for a discarded result, so the human path never gathers the JSON document
 * and vice versa. (status --json stays hand-rolled in cli/cli-query-commands.ts: its JSON
 * document and human table collect different data, so neither branch can feed the other.) */
export function sayJsonOrRender<T>(args: string[], payload: T | (() => T), render: (payload: T) => string): void {
  const resolve = () => (typeof payload === "function" ? (payload as () => T)() : payload);
  if (args.includes("--json")) sayJson(resolve());
  else say(render(resolve()));
}

/** The single uniform failure exit for CLI flag/argument validation and command preflight:
 * write a `tumwater: <message>` line to stderr and exit 1. Inside a runCli scope it throws a
 * CliExit(1) instead of calling process.exit; the declared return type stays `never` because
 * every caller relies on it stopping execution — unreachable after a fail() call. Like
 * say(), this is a terminal boundary: the message is stripped of terminal control characters,
 * because a validation error echoes values from tumwater.json (validateConfig through
 * loadConfigSafe), and JSON.stringify escapes C0 but not DEL/C1 — a config value carrying a
 * raw C1 sequence would otherwise reach the operator's terminal as-is. */
export function fail(message: string): never {
  const line = `tumwater: ${stripTerminalControls(message)}\n`;
  const io = activeIo();
  if (io !== undefined) {
    io.err(line);
    throw new CliExit(1);
  }
  process.stderr.write(line);
  process.exit(1);
}
