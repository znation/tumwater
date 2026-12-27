/** Opening a Tumwater session in an initialized checkout (plans/paseo-acp.md "Opening a
 * session", part 4a): the checkout's team is attached when it runs here, started with part
 * 2b's detached launch when none runs, and refused with the elsewhere sentence when the
 * repository's team runs in another checkout (D9). The response grows the mode picker
 * (D12: running/paused/stopped, current from liveness and the team pause marker) and the
 * `feed` config option part 4b switches through; after the response the server sends the
 * title update and the one greeting message. Every team read is injected, so the tests drive
 * all five outcomes in-process without a team, a filesystem, or a launcher. */

import fs from "node:fs";
import path from "node:path";
import { commonGitDir } from "../git/git.js";
import { readTeamLease, teamLiveness, type TeamLiveness } from "../team/team-liveness.js";
import { isTeamPaused } from "../team/team-state.js";
import { readOrchestratorInfo } from "../team/team-orchestrator-info.js";
import { startTeamDetached, type DetachedStartOutcome } from "../cli/cli-start-detach.js";
import { loadConfigCached } from "../config/config.js";
import { runnerIds } from "../roles/runner-ids.js";
import { loadRunnerState } from "../runner/runner-state-load.js";
import { budgetSpend } from "../budget/budget.js";
import { openQuestions } from "../backlog/backlog.js";
import { usd } from "../text/format.js";
import { RpcError } from "./acp-rpc.js";
import { agentMessageChunk, sessionInfoUpdate } from "./acp-updates.js";
import { feedConfigOptions, type ConfigOption } from "./acp-config-options.js";

/** The JSON-RPC code the elsewhere refusal answers with: JSON-RPC has no code for "the world
 * is in another state", so the implementation-defined server-error range carries it and the
 * message is the sentence the user acts on. */
export const TEAM_ELSEWHERE_CODE = -32001;

/** One entry of the mode picker (D12): the team's power switch. */
export interface AgentMode {
  id: string;
  name: string;
  description: string;
}

/** The picker's fixed order: running, paused, stopped. Part 6 wires the choice to
 * startTeamDetached/pauseTeam/cmdStop; part 4a only announces it. */
export const AGENT_MODES: AgentMode[] = [
  { id: "running", name: "Running", description: "the team runs, or starts if it is stopped" },
  { id: "paused", name: "Paused", description: "the team holds between runs" },
  { id: "stopped", name: "Stopped", description: "the team is stopped" },
];

/** What the greeting message reports about the team: the branch it merges into, today's spend
 * against the daily cap, the roles running, and the open questions. Nulls mean "no honest
 * figure to state" (an unreadable config, a team whose info file is gone) and drop the line. */
export interface TeamFacts {
  mergeBranch: string | null;
  spend: { spentUsd: number; capUsd: number } | null;
  rolesRunning: number | null;
  supervisorPid: number | null;
  openQuestionCount: number;
}

/** The injected reads an initialized session/open needs; the server defaults them to the
 * product's own and the tests replace them one by one. */
export interface SessionOpenDeps {
  /** This checkout's team reading (src/team/team-liveness.ts). */
  readLiveness: (root: string) => TeamLiveness;
  /** The detached launch (src/cli/cli-start-detach.ts's startTeamDetached), called with no
   * flags. */
  launchTeam: (root: string, flags: string[]) => Promise<DetachedStartOutcome>;
  /** Is the team-wide pause marker standing (src/team/team-state.ts). */
  readPaused: (root: string) => boolean;
  /** The repository's default branch, for the title's ` · <branch>` suffix, or null. */
  readDefaultBranch: (root: string) => string | null;
  /** The greeting's figures, with the liveness state and the checkout's branch as context. */
  readTeamFacts: (
    root: string,
    ctx: { branch: string | null; state: TeamLiveness["state"] },
  ) => TeamFacts;
}

/** The production reads: the lease-backed liveness, part 2b's launch, the pause marker, the
 * origin/HEAD default branch, and figures from the config, the runners' state files and the
 * running orchestrator's info file. */
export function defaultSessionOpenDeps(): SessionOpenDeps {
  return {
    readLiveness: teamLiveness,
    launchTeam: startTeamDetached,
    readPaused: isTeamPaused,
    readDefaultBranch: repoDefaultBranch,
    readTeamFacts: defaultTeamFacts,
  };
}

/** The repository's default branch: origin/HEAD's symbolic ref in the shared git dir (a
 * linked worktree resolves through commonGitDir), or null when it is not set — an unknown
 * default earns no title suffix rather than a guess. */
export function repoDefaultBranch(root: string): string | null {
  const gitDir = commonGitDir(root);
  if (gitDir === undefined) return null;
  try {
    const raw = fs.readFileSync(path.join(gitDir, "refs", "remotes", "origin", "HEAD"), "utf8").trim();
    const m = /^ref:\s*refs\/remotes\/origin\/(\S+)$/.exec(raw);
    return m?.[1] ?? null;
  } catch {
    return null;
  }
}

/** The default facts read: the merge branch is the config's baseBranch or the checkout's own
 * (the branch-agnostic default, plans/paseo-acp.md "Facts about tumwater"); the spend is the
 * persisted per-role day sums against the configured cap; the running roles come from the
 * orchestrator's info file while the team runs; the open questions are QUESTIONS.md's. */
export function defaultTeamFacts(
  root: string,
  ctx: { branch: string | null; state: TeamLiveness["state"] },
): TeamFacts {
  const { config } = loadConfigCached(root);
  const states = config === undefined ? [] : runnerIds(config).map((id) => loadRunnerState(root, id));
  const lease = readTeamLease(root);
  const info = ctx.state === "running" ? readOrchestratorInfo(root) : null;
  return {
    mergeBranch: config?.baseBranch ?? ctx.branch ?? null,
    spend: config === undefined ? null : budgetSpend(states, config),
    rolesRunning: info?.roles === undefined ? null : info.roles.length,
    supervisorPid: lease?.supervisorPid ?? null,
    openQuestionCount: openQuestions(root).length,
  };
}

/** The picker's current id: the team up and the pause marker standing reads `paused`, the
 * team up without one reads `running`, and a team that is not up reads `stopped` (a pause
 * marker outlives the team it paused — D12's power switch reads the team, not the file). */
export function currentModeId(liveness: TeamLiveness, paused: boolean): "running" | "paused" | "stopped" {
  const up = liveness.state === "running" || liveness.state === "restarting";
  if (!up) return "stopped";
  return paused ? "paused" : "running";
}

/** The session title: `Tumwater · <project>`, plus ` · <branch>` when the checkout is not on
 * the repository's default branch (an unknown default or a missing branch adds nothing). */
export function sessionTitle(project: string, branch: string | null, defaultBranch: string | null): string {
  const named = branch !== null && branch !== "" && defaultBranch !== null && branch !== defaultBranch;
  return `Tumwater · ${project}${named ? ` · ${branch}` : ""}`;
}

/** The elsewhere refusal (D9): the sentence the user sees, naming the other checkout and the
 * branch its team runs on. */
export function elsewhereError(l: TeamLiveness): RpcError {
  return new RpcError(
    TEAM_ELSEWHERE_CODE,
    `This repository's team is running in ${l.root ?? "another checkout"} on ` +
      `${l.branch ?? "another branch"}. Open the Tumwater agent there, or stop that team first ` +
      "(`tumwater stop` in that checkout).",
  );
}

/** The one `Today's spend:` wording both ACP surfaces show — this file's greeting (factsLines)
 * and `/status` (acp-team-commands.ts's statusText): n/a on free models, spend against the cap when
 * one is set, spend alone without one. One home so the two cannot drift on the sentence; `free`
 * is optional because the greeting's spend facts carry no free flag. */
export function todaySpendLine(budget: { free?: boolean; spentUsd: number; capUsd: number }): string {
  if (budget.free) return "Today's spend: n/a (free models only).";
  return budget.capUsd > 0
    ? `Today's spend: ${usd(budget.spentUsd)} of the ${usd(budget.capUsd)} daily cap.`
    : `Today's spend: ${usd(budget.spentUsd)} (no daily cap set).`;
}

/** The greeting's spend line, or null when no config was readable to state one against. */
function spendLine(spend: TeamFacts["spend"]): string | null {
  return spend === null ? null : todaySpendLine(spend);
}

/** The greeting's trailing figures: spend, running roles, open questions, and the line that
 * tells the user what the session is for. */
function factsLines(facts: TeamFacts): string[] {
  const lines: string[] = [];
  const spend = spendLine(facts.spend);
  if (spend !== null) lines.push(spend);
  if (facts.rolesRunning !== null) lines.push(`Roles: ${facts.rolesRunning} running.`);
  lines.push(`Open questions: ${facts.openQuestionCount}.`);
  lines.push("Send a message to prompt the director; /help lists commands.");
  return lines;
}

const MERGE_FALLBACK = "this checkout's current branch";

/** The first message of an initialized session: what happened to the team (started, attached,
 * restarting, or a launch that failed with the start log's evidence), then the figures. */
export function teamMessage(
  liveness: TeamLiveness,
  outcome: DetachedStartOutcome | null,
  facts: TeamFacts,
): string {
  const merge = facts.mergeBranch === null ? MERGE_FALLBACK : facts.mergeBranch;
  const lines: string[] = [];
  if (outcome !== null && outcome.status === "failed") {
    // Part 6 adds /start; until then the hint is the command the user can run.
    lines.push(`The team did not start: ${outcome.reason ?? "no reason recorded"}.`);
    lines.push("Start log (last lines):");
    lines.push(outcome.tail ?? "(the start log could not be read)");
    lines.push("Run `tumwater start --detach` to try again.");
    lines.push(`Open questions: ${facts.openQuestionCount}.`);
    return lines.join("\n");
  }
  if (outcome !== null) {
    const pid = outcome.pid === undefined ? "" : ` (supervisor pid ${outcome.pid})`;
    lines.push(`Started the Tumwater team in the background${pid}; it merges into ${merge}.`);
  } else if (liveness.state === "restarting") {
    const pid = liveness.pid === undefined ? "" : ` (supervisor pid ${liveness.pid})`;
    lines.push(`The Tumwater team is restarting onto a new build${pid}; it merges into ${merge}.`);
  } else {
    const pid = facts.supervisorPid ?? liveness.pid;
    const pidText = pid === undefined || pid === null ? "" : ` (supervisor pid ${pid})`;
    lines.push(`Attached to the Tumwater team${pidText}; it merges into ${merge}.`);
  }
  lines.push(...factsLines(facts));
  return lines.join("\n");
}

/** How long a deferred open waits for a prompt or a mode pick before launching anyway: a session
 * still connected after this is a real open, while a discovery read has closed by then. */
export const LAUNCH_GRACE_MS = 2000;

/** What the server folds into the session/new answer and its follow-up updates. */
export interface OpenedSession {
  modes: { currentModeId: string; availableModes: AgentMode[] };
  configOptions: ConfigOption[];
  /** The session_info_update (title) and the one agent message, in send order. */
  updates: { sessionUpdate: string; [key: string]: unknown }[];
  /** True when a deferred open left a stopped team unlaunched: the server launches it once
   * the session proves real (src/acp/acp-server-handlers.ts). */
  pendingLaunch?: boolean;
}

/** The title update every open sends first. */
function openTitle(deps: SessionOpenDeps, s: { toplevel: string; project: string; branch: string | null }) {
  return sessionInfoUpdate({ title: sessionTitle(s.project, s.branch, deps.readDefaultBranch(s.toplevel)) });
}

/** The initialized checkout's session/open: attach, start, or refuse (D4/D6/D9), then the
 * modes, the `feed` option, the title and the greeting. Throws `RpcError` for `elsewhere`;
 * a failed launch still opens the session with the log's evidence. With `deferLaunch`, a
 * stopped team is not launched here: the answer reads stopped with the title alone, and
 * `pendingLaunch` tells the server to launch later (a discovery session never gets there). */
export async function openTeamSession(
  deps: SessionOpenDeps,
  s: { toplevel: string; project: string; branch: string | null },
  opts: { deferLaunch?: boolean } = {},
): Promise<OpenedSession> {
  let liveness = deps.readLiveness(s.toplevel);
  if (liveness.state === "elsewhere") throw elsewhereError(liveness);
  if (liveness.state === "down" && opts.deferLaunch === true) {
    return {
      modes: { currentModeId: "stopped", availableModes: AGENT_MODES },
      configOptions: feedConfigOptions(),
      updates: [openTitle(deps, s)],
      pendingLaunch: true,
    };
  }
  let outcome: DetachedStartOutcome | null = null;
  if (liveness.state === "down") {
    outcome = await deps.launchTeam(s.toplevel, []);
    // Re-read after the launch attempt: a started team is running, a failed one is still down.
    liveness = deps.readLiveness(s.toplevel);
  }
  const paused = deps.readPaused(s.toplevel);
  const facts = deps.readTeamFacts(s.toplevel, { branch: s.branch, state: liveness.state });
  return {
    modes: { currentModeId: currentModeId(liveness, paused), availableModes: AGENT_MODES },
    configOptions: feedConfigOptions(),
    updates: [openTitle(deps, s), agentMessageChunk(teamMessage(liveness, outcome, facts))],
  };
}
