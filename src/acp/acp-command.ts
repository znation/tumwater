/** The `tumwater acp` command: the stdout guard plus the server on the process's own stdio.
 * The guard goes up first and replaces `process.stdout.write` so only the transport's writer
 * (which captured the real one before the patch) reaches fd 1 — anything else, a `say()` deep
 * in a core for instance, is redirected to stderr, which Paseo logs (plans/paseo-acp.md
 * "Process discipline"). stdin ending or an EPIPE on stdout ends the process promptly, exit 0:
 * nothing the acp process did is load-bearing for anything it started. */

import process from "node:process";
import { runAcpServer } from "./acp-server.js";

/** Installs the stdout guard: every `process.stdout.write` is redirected to stderr until the
 * returned restore function runs. The transport pairs with it by keeping the real write
 * function (`process.stdout.write.bind(process.stdout)` before the patch) as its writer. */
export function installStdoutGuard(): () => void {
  const patched = ((chunk: unknown, encodingOrCallback?: unknown, callback?: unknown): boolean => {
    const enc = typeof encodingOrCallback === "string" ? encodingOrCallback : undefined;
    const cb = typeof encodingOrCallback === "function"
      ? (encodingOrCallback as () => void)
      : typeof callback === "function" ? (callback as () => void) : undefined;
    try {
      process.stderr.write(chunk as string, enc as never);
      cb?.();
    } catch {
      // A dead stderr must not take the process down mid-write; the message is lost, not fatal.
    }
    return true;
  }) as typeof process.stdout.write;
  const real = process.stdout.write;
  process.stdout.write = patched;
  return () => {
    process.stdout.write = real;
  };
}

/** Runs `tumwater acp`: guard up, server on process.stdin/process.stdout, exit 0 when stdin
 * ends or stdout breaks. Takes no flags (`--help` is answered by the dispatcher's topic path
 * before this runs). */
export async function cmdAcp(): Promise<void> {
  const realWrite = process.stdout.write.bind(process.stdout);
  const restore = installStdoutGuard();
  const finish = (): void => {
    restore();
    process.exit(0);
  };
  const output = {
    write: (chunk: string | Uint8Array): boolean => {
      try {
        return realWrite(chunk);
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "EPIPE") {
          finish();
          return false;
        }
        throw err;
      }
    },
  } as NodeJS.WritableStream;
  runAcpServer({ input: process.stdin, output });
  // EPIPE usually surfaces as an async stdout error event rather than a throwing write.
  process.stdout.on("error", (err: unknown) => {
    if ((err as NodeJS.ErrnoException)?.code === "EPIPE") finish();
  });
  process.stdin.once("end", finish);
  process.stdin.once("close", finish);
  // Keep the loop alive on stdin alone; the server holds no timers of its own.
  process.stdin.resume();
}
