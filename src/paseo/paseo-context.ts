/** `tumwater paseo context`'s answer (plans/paseo-plugin.md "Other agents in the same
 * repository", part 10/13): the few sentences the Paseo plugin appends to the system prompt of
 * an agent another provider opened on a team's repository, so it does not collide with the
 * team and knows how to hand it work. The builder is pure over the checkout's branch; the
 * collector reads only the config and the git toplevel, so the plugin's `agent.open.before`
 * hook stays well inside its 30 s. */

import fs from "node:fs";
import path from "node:path";
import { currentBranch, repoToplevel } from "../git/git.js";
import { configPath } from "../paths.js";
import { PASEO_AGENT_TOOLS } from "./paseo-tools.js";

/** The context text for one initialized checkout: the team merges into `branch`, its branches,
 * refs and state directory are its own, the agent's commits land with `tumwater land`, work is
 * filed with the four tools, and the open questions are the human's. */
export function buildContextText(branch: string): string {
  return [
    `A tumwater team works in this repository and merges its work into ${branch}.`,
    `The team's role branches (tumwater/*), refs/tumwater/* and the .tumwater/ directory belong to it — never commit to them or merge into ${branch} directly.`,
    "A commit of your own reaches the team's branch with `tumwater land` (the team's merge lock); never merge or push to it yourself.",
    `File work for the team with the ${PASEO_AGENT_TOOLS.join(", ")} tools (or \`tumwater bug\` / \`tumwater plan\` on the command line); open questions in QUESTIONS.md are the human's to answer.`,
  ].join("\n");
}

/** The context for the agent of `provider` opened at `cwd`: null for the team's own provider
 * (`tumwater`), a directory with no git toplevel (state `none`), or a checkout whose
 * `tumwater.json` is missing (`uninitialized`) — no team, nothing to say. */
export async function paseoContext(cwd: string, provider: string): Promise<string | null> {
  if (provider === "tumwater") return null;
  const toplevel = await repoToplevel(path.resolve(cwd));
  if (toplevel === null) return null;
  if (!fs.existsSync(configPath(toplevel))) return null;
  const branch = (await currentBranch(toplevel)) ?? "(detached HEAD)";
  return buildContextText(branch);
}
