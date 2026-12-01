import fs from "node:fs";
import path from "node:path";
import { findOnPath } from "../files/files.js";
import { GIT_MISSING_MESSAGE } from "../git/git-run.js";
import { hasCommits, isGitRepo } from "../git/git.js";
import {
  NOT_A_REPO_MESSAGE,
  NOT_INITIALIZED_MESSAGE,
  NO_COMMITS_MESSAGE,
  teamWorkspaceMessage,
} from "./readiness-gates.js";
import { owningTeamRoot } from "../paths.js";

/** The repo-level preconditions every repo-bound command shares (requireReadyRepo in
 * cli/cli-repo-gate.ts) — the repo half of `tumwater start`'s startup gate, moved here from
 * startup-gates.ts so the repo gate never pulls in the agent backends. git
 * on PATH, a repository, tumwater.json present, at least one commit. The first unmet one's
 * message, or null when the repo is ready. A missing tumwater.json is "not initialized" here,
 * never "use defaults": starting a team is the moment an operator's config must exist. */
export async function repoNotReady(root: string): Promise<string | null> {
  // Fail fast on a missing binary: without this, the probe below reads as "not a git
  // repository" — pointing at the wrong fix for a machine with no git installed.
  if (!findOnPath("git")) return GIT_MISSING_MESSAGE;
  if (!(await isGitRepo(root))) return NOT_A_REPO_MESSAGE;
  if (!fs.existsSync(path.join(root, "tumwater.json"))) {
    const owner = owningTeamRoot(root);
    return owner === undefined ? NOT_INITIALIZED_MESSAGE : teamWorkspaceMessage(owner);
  }
  if (!(await hasCommits(root))) return NO_COMMITS_MESSAGE;
  return null;
}
