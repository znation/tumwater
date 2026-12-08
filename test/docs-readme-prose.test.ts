import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { DEFAULT_DASHBOARD_PORT } from "../src/gui/gui-command.js";
import { defaultConfig } from "../src/config/config.js";
import { ONCE_FAILED_EXIT_CODE } from "../src/process/supervisor.js";

/** The README prose carries four factual claims only the code can keep true: the dashboard
 * port (7180), the Node floor (20.3), the issues-mirror scan cadence ("hourly"), and the
 * `--once` failure exit code (3). This test pins those claims — each case reads the README
 * line, extracts the numeric or temporal claim, and asserts it equals the constant the code
 * actually uses. A failure names the README line number and both values. */

const ROOT = repoRoot(fileURLToPath(import.meta.url));

function readmeLines(): { n: number; text: string }[] {
  return fs.readFileSync(path.join(ROOT, "README.md"), "utf8").split("\n").map((text, i) => ({ n: i + 1, text }));
}

test("docs-readme-prose: every http://127.0.0.1:<port> in README prose equals DEFAULT_DASHBOARD_PORT", () => {
  const lines = readmeLines();
  const portRegex = /http:\/\/127\.0\.0\.1:(\d+)/g;
  for (const line of lines) {
    portRegex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = portRegex.exec(line.text)) !== null) {
      const claimedPort = Number(match[1]);
      assert.equal(
        claimedPort,
        DEFAULT_DASHBOARD_PORT,
        `README.md:${line.n} claims port ${claimedPort} but DEFAULT_DASHBOARD_PORT is ${DEFAULT_DASHBOARD_PORT}`,
      );
    }
  }
});

test("docs-readme-prose: every 'Node <floor>' claim in README equals package.json engines.node", () => {
  const lines = readmeLines();
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as { engines?: { node?: string } };
  const enginesStr = pkg.engines?.node;
  assert.ok(typeof enginesStr === "string", "package.json must declare engines.node");
  const codeMatch = />=\s*(\d+\.\d+)/.exec(enginesStr);
  assert.ok(codeMatch !== null, `package.json engines.node must be a '>=N.N' constraint, got "${enginesStr}"`);
  const codeFloor = codeMatch![1];

  const nodeRegex = /Node\s+(\d+\.\d+)/g;
  for (const line of lines) {
    nodeRegex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = nodeRegex.exec(line.text)) !== null) {
      const claimedFloor = match[1];
      assert.equal(
        claimedFloor,
        codeFloor,
        `README.md:${line.n} claims "Node ${claimedFloor}" but package.json engines.node floor is ${codeFloor}`,
      );
    }
  }
});

test("docs-readme-prose: the 'reads the repo's open issues hourly' claim holds while scanIntervalMinutes is 60", () => {
  const lines = readmeLines();
  const hourlyLine = lines.find((l) => l.text.includes("reads the repo's open issues hourly"));
  assert.ok(hourlyLine !== undefined, "README.md must contain the 'reads the repo's open issues hourly' sentence");

  const scanInterval = defaultConfig().githubIssues?.scanIntervalMinutes;
  assert.ok(scanInterval !== undefined, "defaultConfig().githubIssues.scanIntervalMinutes must be defined");
  if (scanInterval !== 60) {
    assert.fail(
      `README.md:${hourlyLine.n} says "hourly" but defaultConfig().githubIssues.scanIntervalMinutes is ${scanInterval}; update the README sentence to match`,
    );
  }
});

test("docs-readme-prose: the '--once' line's 'exits 3' equals ONCE_FAILED_EXIT_CODE", () => {
  const lines = readmeLines();
  const onceLine = lines.find((l) => /exits\s+(\d+)\s+if a run failed/.test(l.text));
  assert.ok(onceLine !== undefined, "README.md must contain the 'exits N if a run failed' sentence");

  const exitMatch = /exits\s+(\d+)\s+if a run failed/.exec(onceLine.text);
  assert.ok(exitMatch !== null, "the --once line must match 'exits N if a run failed'");
  const claimedExit = Number(exitMatch![1]);

  assert.equal(
    claimedExit,
    ONCE_FAILED_EXIT_CODE,
    `README.md:${onceLine.n} claims "exits ${claimedExit}" but ONCE_FAILED_EXIT_CODE is ${ONCE_FAILED_EXIT_CODE}`,
  );
});
