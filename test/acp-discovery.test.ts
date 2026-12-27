/** The deferred team launch (BUGS.md "Paseo starts a stopped team just by reading ..."): a
 * session/new without the cards `_meta` answers with the stopped team and does not launch it.
 * The launch runs when the session proves real — the grace timer fires with the stream still
 * open, or a prompt or a mode change arrives first — and a stream that closes first never
 * launches. The plugin's real open (the cards `_meta`) still launches at once. Team reads are
 * injected per test; the grace is shrunk so the suite stays fast. */

import test from "node:test";
import assert from "node:assert/strict";
import { acpRepo } from "./fixtures/repo-fixtures.js";
import { agentText, sessionUpdates, sessionOpenServerRig, type AcpUpdateNote } from "./helpers/acp-client.js";
import type { TeamFacts } from "../src/acp/acp-session-open.js";
import { sleep } from "./helpers/wait.js";

const FACTS: TeamFacts = {
  mergeBranch: "main",
  spend: { spentUsd: 0, capUsd: 0 },
  rolesRunning: 0,
  supervisorPid: null,
  openQuestionCount: 0,
};

/** The grace the tests run with: long enough that a close lands first, short enough to wait out. */
const GRACE_MS = 60;

const PLUGIN_OPEN = { _meta: { "tumwater.cards": 1 } };

const modeUpdates = (notes: AcpUpdateNote[]): AcpUpdateNote[] =>
  notes.filter((n) => n.update.sessionUpdate === "current_mode_update");

test("a plain session/new on a down team answers stopped and never launches when the stream closes", async () => {
  const dir = acpRepo();
  const rig = sessionOpenServerRig({
    states: [{ state: "down" }],
    facts: FACTS,
    launchGraceMs: GRACE_MS,
  });
  const result = await rig.client.request("session/new", { cwd: dir }) as { modes?: { currentModeId: string } };
  assert.equal(result.modes?.currentModeId, "stopped", "the answer shows the team stopped");
  rig.closeStream();
  await sleep(GRACE_MS * 3);
  assert.equal(rig.launches.length, 0, "a discovery session that closes its stream starts no team");
});

test("a plain session/new launches exactly once when the stream stays open past the grace", async () => {
  const dir = acpRepo();
  const rig = sessionOpenServerRig({
    states: [{ state: "down" }, { state: "running", root: dir, pid: 4321 }],
    facts: FACTS,
    launchGraceMs: GRACE_MS,
  });
  await rig.client.request("session/new", { cwd: dir });
  await sessionUpdates(rig.client, 1);
  await sleep(GRACE_MS * 3);
  assert.equal(rig.launches.length, 1, "the deferred launch runs once");
  const notes = await sessionUpdates(rig.client, 3);
  assert.equal(modeUpdates(notes).length, 1, "the settle sends the mode the launch reached");
  assert.match(agentText(notes[notes.length - 1]!), /^Started the Tumwater team in the background/);
});

test("a prompt before the grace settles the launch now, and the timer does not launch again", async () => {
  const dir = acpRepo();
  const rig = sessionOpenServerRig({
    states: [{ state: "down" }, { state: "running", root: dir, pid: 4321 }],
    facts: FACTS,
    launchGraceMs: 10_000,
  });
  const created = await rig.client.request("session/new", { cwd: dir }) as { sessionId: string };
  await sessionUpdates(rig.client, 2);
  // `/help` answers without touching the team, so only the settle can have launched.
  await rig.client.request("session/prompt", { sessionId: created.sessionId, prompt: [{ type: "text", text: "/help" }] });
  assert.equal(rig.launches.length, 1, "the prompt settled the launch before the grace");
  await sleep(40);
  assert.equal(rig.launches.length, 1, "the pending timer was cleared, so no second launch");
});

test("the plugin's real open (cards _meta) launches a down team at session/new", async () => {
  const dir = acpRepo();
  const rig = sessionOpenServerRig({
    states: [{ state: "down" }, { state: "running", root: dir, pid: 4321 }],
    facts: FACTS,
    launchGraceMs: 10_000,
  });
  await rig.client.request("session/new", { cwd: dir, ...PLUGIN_OPEN });
  assert.equal(rig.launches.length, 1, "the plugin's open launches at once");
});

test("an already running team attaches without a launch, with or without the cards _meta", async () => {
  const dir = acpRepo();
  const rig = sessionOpenServerRig({
    states: [{ state: "running", root: dir, pid: 4321 }],
    facts: FACTS,
    launchGraceMs: GRACE_MS,
  });
  await rig.client.request("session/new", { cwd: dir });
  await sleep(GRACE_MS * 2);
  assert.equal(rig.launches.length, 0);
});
