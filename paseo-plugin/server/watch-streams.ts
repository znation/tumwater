/** The watch child's byte handling (plans/paseo-plugin.md "The watcher", part 3b/13): the pure
 * half of the spawn glue — the argv the watch child starts with, and the wiring that turns one
 * child's bytes into the registry's `WatchSpawn` calls. It sits apart from `watchers.ts` because
 * that module is the one that touches the SDK's process APIs at runtime; this one touches none,
 * so the suite drives it with fake streams the way it drives the registry's injected
 * environment. */

import { TUMWATER_CONTRACT } from "../shared/contract.js";
import type { WatchSpawn } from "./checkouts.js";

/** The decoded characters one stdout line may accumulate before the wiring calls it a framing
 * violation and discards it: the project's policy for every newline-delimited stream reader it
 * hand-rolls — over the cap, discard the line through the next newline and warn (src/agent/
 * agent-stream.ts's MAX_NATIVE_LINE_CHARS, 16 MiB; src/acp/acp-rpc.ts's MAX_LINE_BYTES, 32 MiB,
 * same discard policy at a larger cap the RPC transport picked). The watch child prints one
 * small JSON value per line, so
 * a line reaching this size is never a real event — but without the cap, a child streaming
 * bytes with no newline grows the buffer until the plugin server dies. Over the cap the wiring
 * warns on the spawn's stderr channel and discards through the next newline, so the lines after
 * the violation are still delivered. */
export const MAX_WATCH_LINE_CHARS = 16 * 1024 * 1024;

/** The argv `spawnTumwaterWatch` starts the child with: the `paseo watch` subcommand, the
 * contract number every `tumwater paseo` command names, the checkout's directory, and the
 * resume stamp as `--since` when the record carries one. */
export function watchArgs(cwd: string, sinceIso: string | undefined): string[] {
  const args = ["paseo", "watch", "--contract", String(TUMWATER_CONTRACT), "--cwd", cwd];
  if (sinceIso !== undefined) args.push("--since", sinceIso);
  return args;
}

/** The pieces of a spawned child the wiring reads: two encoded streams and the exit event. A
 * real child process satisfies this structurally. */
export interface WatchChildStreams {
  stdout: {
    setEncoding(encoding: string): void;
    on(event: "data", listener: (chunk: string) => void): void;
  };
  stderr: {
    setEncoding(encoding: string): void;
    on(event: "data", listener: (chunk: string) => void): void;
  };
  on(event: "exit", listener: (code: number | null) => void): void;
  on(event: "error", listener: (error: Error) => void): void;
}

/** Wire one child's pipes to the registry's handlers: stdout arrives in arbitrary chunks and is
 * split into lines — a chunk boundary never splits a line, and a trailing partial line waits
 * for its newline — stderr forwards each chunk exactly as it arrives, and the exit reports the
 * child's code with the time since wiring started. */
export function wireWatchChild(child: WatchChildStreams, spawn: WatchSpawn): void {
  const startedAt = Date.now();
  let buffered = "";
  // True once a line passed MAX_WATCH_LINE_CHARS without a newline: the bytes that arrive next
  // are the over-long line's remainder and are discarded through its first newline, resyncing
  // on the line after it (the acp-rpc.ts overflow policy, applied to the watch child's stdout).
  let overflow = false;
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffered += chunk;
    if (overflow) {
      const newline = buffered.indexOf("\n");
      if (newline < 0) {
        buffered = ""; // Still the same over-long line: keep discarding.
        return;
      }
      overflow = false;
      buffered = buffered.slice(newline + 1);
    }
    let newline = buffered.indexOf("\n");
    while (newline !== -1) {
      const line = buffered.slice(0, newline);
      buffered = buffered.slice(newline + 1);
      spawn.onLine(line);
      newline = buffered.indexOf("\n");
    }
    if (buffered.length > MAX_WATCH_LINE_CHARS) {
      spawn.onStderr(
        `watch output line exceeded ${MAX_WATCH_LINE_CHARS / (1024 * 1024)} MiB without a newline; discarded through the next newline\n`,
      );
      overflow = true;
      buffered = "";
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => spawn.onStderr(chunk));
  // A failed spawn (a missing `tumwater` on the daemon's PATH, say) surfaces as an async
  // `error` event; without a listener Node throws it and takes the plugin server down. Route
  // it through the same single exit report as `exit`, whichever of the two arrives.
  let reported = false;
  const reportExit = (code: number | null): void => {
    if (reported) return;
    reported = true;
    spawn.onExit(Date.now() - startedAt, code);
  };
  child.on("exit", reportExit);
  child.on("error", (error: Error) => {
    spawn.onStderr(`${String(error.message ?? error)}\n`);
    reportExit(null);
  });
}
