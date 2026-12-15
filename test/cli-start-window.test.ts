import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import { logEvent } from "../src/events/events.js";
import { initProject } from "../src/init/init.js";
import { readEvents } from "../src/events/event-read.js";
import { orchestratorStatePath } from "../src/paths.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { fakePi } from "./fakes/fake-pi.js";
import { exitCode, spawnCli } from "./helpers/cli-harness.js";
import { sleep } from "./helpers/wait.js";
import { onlyCleanRole } from "./helpers/start-live-harness.js";
import { readJson } from "./helpers/json-read.js";
import { helpTopic } from "../src/cli/cli-help.js";
import { oneLine } from "./helpers/oracles.js";
import { parseHelpBraceList, type HelpBraceList } from "./helpers/help-brace-lists.js";
import { assertFieldListDrift } from "./helpers/field-list-drift.js";

// `tumwater start`'s two live run modes: the `--for` bounded window that stops itself at its
// deadline, and `--gui`, which serves the browser dashboard from the supervisor so it outlives
// orchestrator generations. Both boot a real team; the pre-boot guards live in
// cli-start-guards.test.ts, the lifecycle and shutdown tests in cli-start-shutdown.test.ts, the
// terminal-Ctrl+C handling in cli-start-sigint.test.ts, the forced second-Ctrl+C exit in
// cli-start-force-exit.test.ts, and the scoped --once round in cli-start-once.test.ts.

/** `run --gui`'s default dashboard port. The live test skips when it is already taken, because
 * a second binder would fail to bind and prove nothing about `run --gui`. */
const DASHBOARD_PORT = 7180;

// The windowed run's exit wait budget (started once the info file publishes stopsAt, i.e. right
// at boot). The deadline itself is 3s later and the graceful drain then finishes the in-flight
// round against the fake shim before the supervisor hands the exit back; under full-suite load
// that boot+drain can run well past exitCode's 15s default, and a clean-but-slow exit must not
// read as a crash — the same load tolerance the harness's waitFor budget already gives
// (BUGS.md 2026-09-30's cold-start bumps).
const EXIT_BUDGET_MS = 60_000;

// Name whether a non-0 windowed-exit wait was a wrong exit code or a budget-elapsed no-exit, so
// a flake's message carries the cause instead of a bare "expected clean exit".
function exitWaitMessage(what: string, code: number | null, out: string): string {
  return code === null
    ? `${what} did not exit within ${EXIT_BUDGET_MS / 1000}s of the deadline (a hang or an over-long drain); output so far:\n${out}`
    : `${what} exited ${code} instead of 0; output so far:\n${out}`;
}

/** The start topic's --json brace list one clause carries: all three lists parsed with the
 * keys-only family's annotation-aware parser — loud on a count other than three, so a stanza
 * rewording that breaks the extraction fails here, never passing silently — and the clause's
 * own list taken as the first {…} span at or after its anchor, so a list that moved across
 * clauses is never mistaken for this document's. The file's runs go through the `run` alias,
 * and helpTopic("run") is helpTopic("start") (test/help.test.ts pins the alias). */
function startClauseList(anchor: string): HelpBraceList {
  const topic = oneLine(helpTopic("start")!);
  const lists = [...topic.matchAll(/\{([^{}]*)\}/g)];
  assert.ok(
    lists.length === 3,
    `help start carries ${lists.length} brace lists, expected exactly three`,
  );
  const from = topic.indexOf(anchor);
  assert.ok(from !== -1, `the start topic no longer carries its "${anchor}" clause`);
  const match = /\{([^{}]*)\}/.exec(topic.slice(from));
  assert.ok(match, `the "${anchor}" clause carries no brace list`);
  return parseHelpBraceList(match[1]!);
}
/** True when nothing is listening on `port` on loopback — the live test can then let `run --gui`
 * bind it and can confirm it is free again after teardown. */
function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port, "127.0.0.1");
  });
}

/** Pick a free loopback port for a `run --gui --port N` live test, then release it so the
 * spawned dashboard can bind it. A tiny race (another process taking it in between) is handled
 * by the skip-if-in-use check the test already runs before spawning. */
function pickFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as net.AddressInfo).port;
      server.close(() => resolve(port));
    });
  });
}

/** One GET of a dashboard path, resolved once the body is fully read; a connection error or a
 * stalled response rejects so the caller fails instead of hanging. */
function getDashboardBody(port: number, path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port, path, timeout: 5_000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve(body));
    });
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("dashboard request timed out")));
  });
}

/** Poll `GET /` until the dashboard answers or the deadline passes, so a boot that printed its
 * banner but has not bound yet does not fail the test on the first try. */
async function waitForDashboard(port: number, ms = 30_000): Promise<string> {
  const deadline = performance.now() + ms;
  for (;;) {
    try {
      return await getDashboardBody(port, "/");
    } catch {
      if (performance.now() > deadline) throw new Error(`dashboard on port ${port} never answered`);
      await sleep(200);
    }
  }
}

/** Poll until `port` is bindable again, or the deadline passes. */
async function waitForPortFree(port: number, ms = 15_000): Promise<boolean> {
  const deadline = performance.now() + ms;
  while (performance.now() <= deadline) {
    if (await portFree(port)) return true;
    await sleep(200);
  }
  return false;
}

// `run --for <duration>`: the windowed run boots the daemon-shaped team, stops itself at the
// deadline through the same graceful stop a Ctrl+C runs, prints the deadline line and the
// summary, and exits 0 — no operator signal needed.
test("run --for boots, stops itself at the deadline, and prints the summary", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli run for window");

  onlyCleanRole(repo);
  // A run that ended before the window opened must not be counted in the window's summary.
  logEvent(repo, { ts: Date.now() - 3_600_000, source: "ghost", type: "run_end", run: 1, result: "changed" } as never);
  const restore = fakePi("exit 0");
  const spawnedAt = Date.now();
  const s = spawnCli(repo, ["run", "--for", "3s"]);
  try {
    let stopsAt: unknown;
    // Bound the wait by a generous boot allowance, not the 3s window: the deadline counts from the
    // child's own start, so a slow boot under host load only shifts stopsAt later.
    const bootAllowance = 20_000;
    const polled = Date.now() + bootAllowance;
    while (stopsAt === undefined && Date.now() < polled) {
      try {
        stopsAt = readJson<{ stopsAt?: number }>(orchestratorStatePath(repo)).stopsAt;
      } catch { /* not written yet, or torn */ }
      if (stopsAt === undefined) await sleep(50);
    }
    assert.equal(typeof stopsAt, "number", "the info file publishes the window's deadline");
    assert.ok((stopsAt as number) >= spawnedAt + 3000 - 100 && (stopsAt as number) < spawnedAt + 3000 + bootAllowance, `stopsAt ${String(stopsAt)} near spawn + 3s`);
    const code = await exitCode(s.child, EXIT_BUDGET_MS);
    assert.equal(code, 0, exitWaitMessage("run --for", code, s.out()));
    assert.match(s.out(), /tumwater running on branch main · for 3s ·/);
    assert.match(s.out(), /deadline reached — stopping/);
    assert.match(s.out(), /stopping — finishing current runs/);
    assert.match(s.out(), /for 3s: \d+ runs?/);
    assert.ok(!s.out().includes("ghost"), `a pre-window run leaked into the summary:\n${s.out()}`);
    assert.ok(!s.out().split("\n").some((l) => l.startsWith("once:")), "no once: line under --for");
    assert.ok(!fs.existsSync(orchestratorStatePath(repo)), "orchestrator info file removed");
    // A deadline stop the run asked for is not the team dying: no supervisor_exit trace.
    assert.equal(eventsOfType(repo, "supervisor_exit").length, 0,
      `a deadline stop must not be recorded as a team death:\n${JSON.stringify(readEvents(repo))}`);
  } finally {
    s.kill();
    restore();
  }
});

// `run --for <duration> --json`: the same bounded window as the prose form, but the only
// stdout at exit is one JSON object whose window/covered/roles/total carry the same facts the
// prose table renders — no banner, no event stream, no deadline/stop prose, no pre-window runs.
test("run --for --json prints one JSON object and no banner or event stream", async () => {
  const repo = makeRepo();
  await initProject(repo, "cli run for json");

  onlyCleanRole(repo);
  // A run that ended before the window opened must not be counted in the window's summary.
  logEvent(repo, { ts: Date.now() - 3_600_000, source: "ghost", type: "run_end", run: 1, result: "changed" } as never);
  const restore = fakePi("exit 0");
  const s = spawnCli(repo, ["run", "--for", "3s", "--json"]);
  try {
    let stopsAt: unknown;
    const bootAllowance = 20_000;
    const polled = Date.now() + bootAllowance;
    while (stopsAt === undefined && Date.now() < polled) {
      try {
        stopsAt = readJson<{ stopsAt?: number }>(orchestratorStatePath(repo)).stopsAt;
      } catch { /* not written yet, or torn */ }
      if (stopsAt === undefined) await sleep(50);
    }
    assert.equal(typeof stopsAt, "number", "the info file publishes the window's deadline");
    const code = await exitCode(s.child, EXIT_BUDGET_MS);
    assert.equal(code, 0, exitWaitMessage("run --for --json", code, s.out()));
    const parsed = JSON.parse(s.out().trim()) as { window: string; covered: boolean; roles: unknown[]; total: { runs: number } };
    assert.equal(parsed.window, "3s");
    assert.equal(typeof parsed.total.runs, "number");
    assert.equal(typeof parsed.covered, "boolean");
    assert.ok(Array.isArray(parsed.roles));
    // The keys-only family's drift check for the window report: the --for clause's brace
    // list deepEquales the document's keys in the emitter's insertion order — a renamed
    // or added top-level key reddens this through the drift message.
    const windowList = startClauseList("--for --json prints");
    assertFieldListDrift(
      "help start's --for --json brace list",
      "a `run --for --json` run's payload keys",
      windowList.keys,
      Object.keys(parsed),
    );
    const out = s.out();
    assert.ok(!out.includes("tumwater running on branch"), `no banner in json output:\n${out}`);
    assert.ok(!out.includes("deadline reached — stopping"), `no deadline prose in json output:\n${out}`);
    assert.ok(!out.includes("stopping — finishing current runs"), `no stop prose in json output:\n${out}`);
    assert.ok(!out.includes("ghost"), `a pre-window run leaked into the json output:\n${out}`);
    assert.equal(eventsOfType(repo, "supervisor_exit").length, 0,
      `a deadline stop must not be recorded as a team death:\n${JSON.stringify(readEvents(repo))}`);
  } finally {
    s.kill();
    restore();
  }
});

// `run --gui`: one command boots the team and serves the browser dashboard (the `tumwater gui`
// server on its defaults) from the supervisor, so the dashboard outlives orchestrator
// generations and dies with the team. This is the only test that exercises the wiring end to
// end, so it skips cleanly (t.skip, not an early return that would read as a pass) when port 7180
// is already taken by another dashboard.
test("run --gui serves the dashboard from the supervisor and frees the port on SIGTERM", async (t) => {
  if (!(await portFree(DASHBOARD_PORT))) {
    t.skip(`port ${DASHBOARD_PORT} is already in use; skipping the live run --gui test`);
    return;
  }
  const repo = makeRepo();
  await initProject(repo, "cli run gui");
  onlyCleanRole(repo);
  const restore = fakePi("exit 0");
  const s = spawnCli(repo, ["run", "--gui"]);
  try {
    await s.waitFor(
      (out) =>
        out.includes("tumwater running on branch main") &&
        out.includes(`tumwater gui at http://127.0.0.1:${DASHBOARD_PORT}`),
      "the run banner and the dashboard banner",
    );
    const body = await waitForDashboard(DASHBOARD_PORT);
    assert.match(body, /tumwater/i, `GET / serves the tumwater page; body starts: ${body.slice(0, 120)}`);

    // SIGTERM reaches the supervisor alone; it forwards to the orchestrator generation and
    // aborts the dashboard, and both must be gone when the supervisor exits.
    s.child.kill("SIGTERM");
    const code = await exitCode(s.child);
    assert.equal(code, 0, `expected a clean supervisor exit after SIGTERM; output so far:\n${s.out()}`);
    assert.ok(
      await waitForPortFree(DASHBOARD_PORT),
      `the dashboard port must be free after the supervisor exits; output so far:\n${s.out()}`,
    );
  } finally {
    s.kill();
    restore();
  }
});

// `run --gui --port N`: the one-command form serves the dashboard on the chosen port instead
// of the 7180 default, and still frees it on shutdown. Skips cleanly when the picked port is
// already taken. (The chosen port is fetched, so the default 7180 is not bound by this run.)
test("run --gui --port serves the dashboard on the chosen port and frees it on SIGTERM", async (t) => {
  const port = await pickFreePort();
  if (!(await portFree(port))) {
    t.skip(`port ${port} is already in use; skipping the live run --gui --port test`);
    return;
  }
  const repo = makeRepo();
  await initProject(repo, "cli run gui port");
  onlyCleanRole(repo);
  const restore = fakePi("exit 0");
  const s = spawnCli(repo, ["run", "--gui", "--port", String(port)]);
  try {
    await s.waitFor(
      (out) =>
        out.includes("tumwater running on branch main") &&
        out.includes(`tumwater gui at http://127.0.0.1:${port}`),
      "the run banner and the dashboard banner on the chosen port",
    );
    const body = await waitForDashboard(port);
    assert.match(body, /tumwater/i, `GET / serves the tumwater page; body starts: ${body.slice(0, 120)}`);

    s.child.kill("SIGTERM");
    const code = await exitCode(s.child);
    assert.equal(code, 0, `expected a clean supervisor exit after SIGTERM; output so far:\n${s.out()}`);
    assert.ok(
      await waitForPortFree(port),
      `the chosen dashboard port must be free after the supervisor exits; output so far:\n${s.out()}`,
    );
  } finally {
    s.kill();
    restore();
  }
});
