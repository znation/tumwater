/** The watch spawn glue (plans/paseo-plugin.md "The watcher", part 3b/13): the one module that
 * touches the SDK's process APIs. It starts `tumwater paseo watch --contract <n> --cwd <dir>
 * [--since <iso>]` with the SDK's `spawnProcess` and piped stdio — stdin stays open, so the
 * child exits with the plugin (its stdin closes) as well as on `terminateProcess` — buffers
 * stdout into lines, forwards stderr, and reports the exit with the child's run time. All the
 * decisions (which lines mean what, the restart backoff) live in the registry and
 * `shared/watch-lines.ts`; this file only moves bytes. */

import { spawnProcess, terminateProcess } from "@getpaseo/plugin/server";
import { TUMWATER_CONTRACT } from "../shared/contract.js";
import type { WatchChildHandle, WatchSpawn } from "./checkouts.js";

/** Start one watch child and return the handle the registry stops with. */
export function spawnTumwaterWatch(spawn: WatchSpawn): WatchChildHandle {
  const args = ["paseo", "watch", "--contract", String(TUMWATER_CONTRACT), "--cwd", spawn.cwd];
  if (spawn.sinceIso !== undefined) args.push("--since", spawn.sinceIso);
  const child = spawnProcess("tumwater", args, { stdio: "pipe" });
  const startedAt = Date.now();
  let buffered = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffered += chunk;
    let newline = buffered.indexOf("\n");
    while (newline !== -1) {
      const line = buffered.slice(0, newline);
      buffered = buffered.slice(newline + 1);
      spawn.onLine(line);
      newline = buffered.indexOf("\n");
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => spawn.onStderr(chunk));
  child.on("exit", (code) => spawn.onExit(Date.now() - startedAt, code));
  return {
    stop: () => terminateProcess(child),
  };
}
