import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  readSemaphoreShareState,
  writeSemaphoreShareStateBestEffort,
} from "../src/concurrency/semaphore-state.js";
import { semaphoreSharePath } from "../src/paths.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

test("the persisted cap-1 share state round-trips and tolerates malformed files", () => {
  const root = tmpdir("semaphore-state-");
  assert.equal(readSemaphoreShareState(root), undefined, "no file reads as no saved state");

  writeSemaphoreShareStateBestEffort(root, {
    workRunsWhileMaintenanceParked: 1,
    maintenanceWaitSince: 1234,
  });
  assert.deepEqual(readSemaphoreShareState(root), {
    workRunsWhileMaintenanceParked: 1,
    maintenanceWaitSince: 1234,
  });

  const file = semaphoreSharePath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "not json");
  assert.equal(readSemaphoreShareState(root), undefined, "a torn file reads as no saved state");
  fs.writeFileSync(file, JSON.stringify({ workRunsWhileMaintenanceParked: "one", maintenanceWaitSince: "x" }));
  assert.deepEqual(
    readSemaphoreShareState(root),
    { workRunsWhileMaintenanceParked: 0 },
    "foreign fields drop to the defaults",
  );
});
