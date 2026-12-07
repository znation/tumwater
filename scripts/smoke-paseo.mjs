// Opt-in live check for the Paseo side (plans/paseo-acp.md part 10). The acp suite drives the
// server in-process over fake teams; this script drives a REAL `tumwater acp` session in a
// throwaway repository — open (the team starts detached), /status, a director prompt whose turn
// waits on a real run, /stop — so a regression the in-process suite cannot see (a startup the
// session-open path cannot complete, a turn that never ends, a wire shape Paseo would refuse)
// fails here by hand instead of in the operator's session. It needs an opencode install on its
// free tier and reaches the real model, so it is NOT part of `npm test`. When the `paseo` CLI is
// on PATH and a tumwater provider is configured, it also runs one `paseo run` round-trip.
//
// Every check prints a named PASS/FAIL and the script exits nonzero on the FIRST failure.
// Run the compiled build first: `npm run build && npm run smoke:paseo`.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { requireDistBuild } from "./live-fixture.mjs";

const CLI = fileURLToPath(new URL("../dist/src/cli.js", import.meta.url));
requireDistBuild("../dist/src/cli.js", "smoke:paseo drives the compiled acp server");

/** A named check that aborts the run on failure, so the first FAIL is the last output. */
class SmokeFailure extends Error {}

function check(name, ok, detail = "") {
  if (ok) {
    console.log(`PASS ${name}`);
    return;
  }
  console.log(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  throw new SmokeFailure(name);
}

/** The free model this whole check exists to guard against a pricing or catalog regression. */
const FREE_MODEL = { backend: "opencode", model: "deepseek-v4.1-flash-free" };
/** The director turn's ceiling (plans/paseo-acp.md part 10): a real run can wait minutes. */
const TURN_CAP_MS = 10 * 60_000;

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "tw-smoke-paseo-"));
const REPO = path.join(ROOT, "repo");
fs.mkdirSync(REPO);

let exitCode = 0;
let child;
try {
  // 0. The throwaway repository: initialized through the product's own init, then pointed at the
  //    opencode free tier the way docs/backends.md's OpenCode section configures one.
  const opencode = spawnSync("opencode", ["--version"], { encoding: "utf8", timeout: 30_000 });
  check("opencode CLI present", opencode.status === 0, opencode.error?.message ?? "");
  const init = spawnSync(process.execPath, [CLI, "init", "Paseo ACP smoke repository"], {
    cwd: REPO,
    encoding: "utf8",
    timeout: 120_000,
  });
  check("tumwater init seeds the repo", init.status === 0, init.stderr || init.stdout);
  const configFile = path.join(REPO, "tumwater.json");
  const config = JSON.parse(fs.readFileSync(configFile, "utf8"));
  config.model = FREE_MODEL;
  fs.writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);

  // A minimal scripted ACP client over the child's stdio (the test suite's richer client lives
  // in TypeScript; this script runs against the compiled build with nothing else).
  child = spawn(process.execPath, [CLI, "acp"], {
    cwd: REPO,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const notifications = [];
  const waiters = [];
  const pending = new Map();
  let nextId = 1;
  let stderr = "";
  child.stderr.on("data", (d) => {
    stderr += String(d);
  });
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (line.trim() === "") return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const id = message.id;
    if (message.method === undefined && id !== undefined) {
      const entry = pending.get(id);
      if (entry === undefined) return;
      pending.delete(id);
      if (message.error !== undefined) entry.reject(new Error(message.error.message ?? "peer error"));
      else entry.resolve(message.result);
      return;
    }
    if (typeof message.method === "string" && id === undefined) {
      notifications.push(message);
      const at = waiters.findIndex(
        (w) => w.method === undefined || w.method === message.method,
      );
      if (at !== -1) waiters.splice(at, 1)[0].resolve(message);
    }
  });
  const request = (method, params, timeoutMs = 30_000) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => reject(new Error(`${method} timed out`)), timeoutMs);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  const nextUpdates = async (count) => {
    while (notifications.filter((n) => n.method === "session/update").length < count) {
      await new Promise((resolve) => {
        waiters.push({ method: "session/update", resolve });
      });
    }
    return notifications.filter((n) => n.method === "session/update").map((n) => n.params);
  };
  const updatesSoFar = () =>
    notifications.filter((n) => n.method === "session/update").map((n) => n.params);
  const agentChunkCount = () =>
    notifications.filter(
      (n) => n.params?.update?.sessionUpdate === "agent_message_chunk",
    ).length;
  /** Waits until at least `count` agent-message chunks have arrived (the response can resolve
   * before the last chunk flushes, so tests wait on the chunks, not the response). */
  const waitChunks = async (count) => {
    while (agentChunkCount() < count) {
      await new Promise((resolve) => {
        waiters.push({ method: "session/update", resolve });
      });
    }
  };
  const chunkText = (params) =>
    params
      .filter((p) => p.update?.sessionUpdate === "agent_message_chunk")
      .map((p) => p.update?.content?.text ?? "")
      .join("");

  // 1. The handshake: protocol version 1, the agent's identity.
  const initialized = await request("initialize", { protocolVersion: 1 });
  check(
    "initialize answers protocol version 1 as tumwater",
    initialized.protocolVersion === 1 && initialized.agentInfo?.name === "tumwater",
    JSON.stringify(initialized),
  );

  // 2. Open on the initialized checkout: the session id, the modes, the config option — then the
  //    title, the greeting and the command offer as session/updates (the open starts the team).
  const opened = await request("session/new", { cwd: REPO }, 120_000);
  check(
    "session/new answers the session id, modes and config options",
    typeof opened.sessionId === "string" && opened.sessionId !== "" &&
      opened.modes?.currentModeId !== undefined && Array.isArray(opened.configOptions),
    JSON.stringify(opened),
  );
  const openUpdates = await nextUpdates(3);
  const kinds = openUpdates.map((u) => u.update?.sessionUpdate);
  check(
    "the open answers with the title, the greeting and the command offer",
    kinds.includes("session_info_update") && kinds.includes("agent_message_chunk") &&
      kinds.includes("available_commands_update"),
    kinds.join(","),
  );
  const offer = openUpdates.find((u) => u.update?.sessionUpdate === "available_commands_update");
  const offered = (offer?.update?.availableCommands ?? []).map((c) => c.name);
  check(
    "the offer lists the running team's commands",
    offered.includes("status") && offered.includes("prompt") && offered.includes("plan"),
    offered.join(","),
  );

  // 3. /status: a slash command answers once and ends its turn.
  const status = await request("session/prompt", {
    sessionId: opened.sessionId,
    prompt: [{ type: "text", text: "/status" }],
  });
  check("/status ends its turn", status.stopReason === "end_turn", JSON.stringify(status));
  // The greeting was chunk 1; /status answers with its own chunk.
  await waitChunks(2);
  const statusChunks = updatesSoFar().filter(
    (u) => u.update?.sessionUpdate === "agent_message_chunk",
  );
  check(
    "/status answers with agent text",
    chunkText([statusChunks[1]]).length > 0,
    stderr,
  );

  // 4. The director prompt: a plain message rides the director's run; the turn ends when the run
  //    does (the ten-minute cap is the design's, plans/paseo-acp.md D3).
  const chunksBeforeTurn = agentChunkCount();
  const turn = await request(
    "session/prompt",
    {
      sessionId: opened.sessionId,
      prompt: [{ type: "text", text: "Reply with the word ready and change nothing." }],
    },
    TURN_CAP_MS,
  );
  check(
    "the director prompt's turn ends with end_turn",
    turn.stopReason === "end_turn",
    JSON.stringify(turn),
  );
  // The turn's text streams during the run; wait for at least one chunk past the pre-turn count.
  await waitChunks(chunksBeforeTurn + 1);
  const turnChunks = updatesSoFar().filter(
    (u) => u.update?.sessionUpdate === "agent_message_chunk",
  );
  const turnText = chunkText(turnChunks.slice(chunksBeforeTurn));
  check(
    "the director's answer streams as agent text",
    turnText.length > 0,
    `text=<${turnText.slice(0, 120)}> stderr=${stderr.slice(0, 200)}`,
  );
  console.log(`     director said: ${turnText.trim().slice(0, 200)}`);

  // 5. /stop stops the team, and closing stdin exits the server clean.
  const stopped = await request("session/prompt", {
    sessionId: opened.sessionId,
    prompt: [{ type: "text", text: "/stop" }],
  });
  check("/stop ends its turn", stopped.stopReason === "end_turn", JSON.stringify(stopped));
  child.stdin.end();
  const code = await new Promise((resolve) => child.once("exit", resolve));
  check("closing stdin exits 0", code === 0, `exit=${code} stderr=${stderr.slice(0, 200)}`);

  // 6. The Paseo leg, when this machine has one: the `paseo` CLI on PATH with a tumwater
  //    provider configured answers a /status round-trip through the real client.
  const paseo = spawnSync("paseo", ["--version"], { encoding: "utf8", timeout: 30_000 });
  if (paseo.error !== undefined || paseo.status !== 0) {
    console.log("SKIP the paseo round-trip (no paseo CLI on PATH)");
  } else {
    const paseoConfig = path.join(os.homedir(), ".paseo", "config.json");
    const hasProvider =
      fs.existsSync(paseoConfig) &&
      fs.readFileSync(paseoConfig, "utf8").includes("tumwater");
    if (!hasProvider) {
      console.log("SKIP the paseo round-trip (no tumwater provider in ~/.paseo/config.json)");
    } else {
      const run = spawnSync("paseo", ["run", "--provider", "tumwater", "/status"], {
        encoding: "utf8",
        timeout: 5 * 60_000,
      });
      check(
        "paseo run --provider tumwater /status answers",
        run.status === 0 && (run.stdout ?? "").trim().length > 0,
        `status=${run.status} stdout=${(run.stdout ?? "").slice(0, 200)} stderr=${(run.stderr ?? "").slice(0, 200)}`,
      );
    }
  }

  console.log("SMOKE PASS");
} catch (err) {
  exitCode = 1;
  if (!(err instanceof SmokeFailure)) console.error(err);
} finally {
  if (child !== undefined && child.exitCode === null) child.kill();
  // session/new starts the team detached, and the design keeps it running when the acp child
  // dies — a failure before the /stop step would otherwise leave a live team pointed at the
  // checkout about to be deleted, still free to call the real model. Stop it here so a failed
  // smoke leaks nothing; a no-op when no team ever started (the result is deliberately ignored).
  if (child !== undefined)
    spawnSync(process.execPath, [CLI, "stop"], { cwd: REPO, timeout: 60_000 });
  fs.rmSync(ROOT, { recursive: true, force: true });
}
process.exit(exitCode);
