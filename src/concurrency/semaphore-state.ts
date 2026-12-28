/** The persisted cap-1 maintenance share state (src/concurrency/semaphore-state.ts): the
 * orchestrator reads it into `new Semaphore` at startup and writes it after a poll changes it,
 * so an auto-restart does not reset a parked maintenance waiter's bounded share. The file lives
 * under .tumwater/state/ and is written atomically; a missing, torn or foreign file reads as no
 * saved state, never an error. */
import { readJsonFile, writeJsonAtomic } from "../files/json-files.js";
import { tryOrWarn, TUMWATER_SOURCE } from "../events/events.js";
import { semaphoreSharePath } from "../paths.js";
import type { SemaphoreShareState } from "./semaphore.js";

/** Read the saved share state, or undefined when the file is absent or not a JSON object. */
export function readSemaphoreShareState(root: string): SemaphoreShareState | undefined {
  const raw = readJsonFile<{
    workRunsWhileMaintenanceParked?: unknown;
    maintenanceWaitSince?: unknown;
  }>(semaphoreSharePath(root));
  if (raw === null) return undefined;
  const count = raw.workRunsWhileMaintenanceParked;
  const state: SemaphoreShareState = {
    workRunsWhileMaintenanceParked:
      typeof count === "number" && Number.isFinite(count) && count >= 0 ? Math.floor(count) : 0,
  };
  const since = raw.maintenanceWaitSince;
  if (typeof since === "number" && Number.isFinite(since)) state.maintenanceWaitSince = since;
  return state;
}

/** Persist the share state best-effort, like the poll heartbeat: an unwritable tree must never
 * break the poll loop. */
export function writeSemaphoreShareStateBestEffort(root: string, state: SemaphoreShareState): void {
  tryOrWarn(root, TUMWATER_SOURCE, "save the semaphore share state", () =>
    writeJsonAtomic(semaphoreSharePath(root), state),
  );
}
