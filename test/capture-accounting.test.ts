/** Regression test for the 2026-12-07 accounting collapse: a capture held across an await
 * swallowed the `node --test` child's report frames flushed inside the stub window, so the
 * suite counted fewer tests than ran. The probe below is the smallest shape that reproduced
 * it — three tests, the middle one holding a captureStdout+attemptAsync window across a timer
 * await — which counted 2 on the discarding stub and counts 3 once the helper forwards writes.
 * The nested window pins both forwarding sites: stubIo's stdout/stderr stubs and captureWrite's
 * (used by captureStdout/captureStderr), so a revert of either back to discarding collapses the
 * probe's count and fails this test. */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "./fixtures/repo-fixtures.js";

test("a capture held across an await does not swallow the runner's test frames", () => {
  const dir = tmpdir("capture-accounting-");
  try {
    const helper = new URL("./helpers/exit-capture.js", import.meta.url).href;
    const wait = new URL("./helpers/wait.js", import.meta.url).href;
    const probe = path.join(dir, "probe.test.mjs");
    fs.writeFileSync(
      probe,
      `import test from "node:test";
import assert from "node:assert/strict";
import { sleep } from ${JSON.stringify(wait)};
import { attemptAsync, captureStdout } from ${JSON.stringify(helper)};
test("probe-a", () => { assert.ok(true); });
test("probe-b", async () => {
  const cap = captureStdout();
  try {
    await attemptAsync(async () => {
      await sleep(30);
      return 1;
    });
  } finally { cap.restore(); }
});
test("probe-c", () => { assert.ok(true); });
`
    );
    // The runner sets NODE_TEST_CONTEXT for every test file; inheriting it makes the child
    // --test run itself recursively ("run() is being called recursively") and report nothing.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const res = spawnSync(process.execPath, ["--test", probe], { encoding: "utf8", env });
    const out = `${res.stdout}\n${res.stderr}`;
    const tests = /^ℹ tests (\d+)$/m.exec(out);
    const fail = /^ℹ fail (\d+)$/m.exec(out);
    assert.ok(tests, `no test summary in the probe run's output:\n${out}`);
    assert.ok(fail, `no fail summary in the probe run's output:\n${out}`);
    assert.equal(tests[1], "3", `the probe's own tests collapsed in the count:\n${out}`);
    assert.equal(fail[1], "0", `the probe reported failures:\n${out}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
