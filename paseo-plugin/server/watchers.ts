/** The watch spawn glue (plans/paseo-plugin.md "The watcher", part 3b/13): the one module that
 * touches the SDK's process APIs. It starts `tumwater paseo watch --contract <n> --cwd <dir>
 * [--since <iso>]` with the SDK's `spawnProcess` and piped stdio — stdin stays open, so the
 * child exits with the plugin (its stdin closes) as well as on `terminateProcess` — and hands
 * the child's bytes to `wireWatchChild`. All the decisions (which lines mean what, the restart
 * backoff) live in the registry and `shared/watch-lines.ts`; the argv and the byte handling live
 * in `watch-streams.ts`, which touches no SDK, so the suite can drive them with fake streams. */

import { spawnProcess, terminateProcess } from "@getpaseo/plugin/server";
import type { WatchChildHandle, WatchSpawn } from "./checkouts.js";
import { watchArgs, wireWatchChild } from "./watch-streams.js";

/** Start one watch child and return the handle the registry stops with. */
export function spawnTumwaterWatch(spawn: WatchSpawn): WatchChildHandle {
  const child = spawnProcess("tumwater", watchArgs(spawn.cwd, spawn.sinceIso), { stdio: "pipe" });
  wireWatchChild(child, spawn);
  return {
    stop: () => terminateProcess(child),
  };
}
