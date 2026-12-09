/** The four agent tools the plugin adds to an agent another provider opened on a team's
 * repository (plans/paseo-plugin.md "Other agents in the same repository", part 10/13): each
 * `defineAgentTool`'s `execute` runs `tumwater paseo tool <name> --cwd <dir>` through the one
 * CLI helper, so the tool's answer is exactly the CLI's `{ contract, text, isError }`. The
 * names here must equal `PASEO_AGENT_TOOLS` in src/paseo/paseo-tools.ts — test/paseo-plugin.test.ts
 * pins the two lists together. The argv build, answer shaping and the decoration's guard
 * cascade live in the pure half, shared/agent-tool-map.ts. */

import { z } from "zod";
import { defineAgentTool, type AgentToolDefinition } from "@getpaseo/plugin/server";
import { runTumwaterPaseo } from "./tumwater-cli.js";
import {
  agentToolArgv,
  mapToolAnswer,
  resolveAgentOpen,
  type AgentOpenRequestFields,
} from "../shared/agent-tool-map.js";

/** Run one tool over the agent's checkout and shape the CLI's answer as an agent-tool result
 * (the pure argv build and answer shaping live in shared/agent-tool-map.ts). */
async function runTool(
  name: string,
  cwd: string,
  input?: unknown,
): Promise<{ text: string; isError?: boolean }> {
  const answer = await runTumwaterPaseo(agentToolArgv(name, cwd, input));
  return mapToolAnswer(answer);
}

/** The four tools, in `PASEO_AGENT_TOOLS`' order. */
export const tumwaterAgentTools: AgentToolDefinition[] = [
  defineAgentTool({
    name: "tumwater_status",
    title: "Tumwater status",
    description:
      "The tumwater team's state on this repository: team state, merge branch, pause, open questions and today's spend.",
    input: z.object({}),
    execute: (_input, context) => runTool("tumwater_status", context.agent.cwd),
  }),
  defineAgentTool({
    name: "tumwater_questions",
    title: "Tumwater open questions",
    description:
      "The team's open questions in QUESTIONS.md, numbered, read-only — answering one is the human's call, never yours.",
    input: z.object({}),
    execute: (_input, context) => runTool("tumwater_questions", context.agent.cwd),
  }),
  defineAgentTool({
    name: "tumwater_file_bug",
    title: "File a tumwater bug",
    description:
      "File a bug for the tumwater team under BUGS.md ## Open and wake the bugfix role. Use it for anything broken in the team's own behaviour — never to edit the repository's code yourself.",
    input: z.object({
      symptom: z.string().describe("One line naming what is broken."),
      details: z.string().optional().describe("Optional detail: what you saw, what you expected."),
    }),
    execute: (_input, context) => runTool("tumwater_file_bug", context.agent.cwd, _input),
  }),
  defineAgentTool({
    name: "tumwater_file_plan",
    title: "File a tumwater plan",
    description:
      "File a plan for the tumwater team under PLANS.md ## Planned. Use it for a feature or refactor worth planning — never to build it yourself.",
    input: z.object({
      title: z.string().describe("One line naming the change."),
      body: z.string().optional().describe("Optional detail: goal, approach, acceptance criteria."),
    }),
    execute: (_input, context) => runTool("tumwater_file_plan", context.agent.cwd, _input),
  }),
];

export type { AgentOpenRequestFields };

/** The `agent.open.before` decoration (plans/paseo-plugin.md "Other agents in the same
 * repository"): the pure guard cascade in shared/agent-tool-map.ts decides whether the open
 * is decorated, and this shell adds the four tools to the decision. Undefined — the open
 * stays as it was — for the team's own provider, a background agent, an unread or `none`
 * checkout, or a failed or promptless context call. The caller spreads it over the request. */
export async function agentOpenDecorations(
  request: AgentOpenRequestFields,
  status: (cwd: string) => Promise<{ state: string; toplevel: string | null } | undefined>,
): Promise<{ appendSystemPrompt: string[]; tools: AgentToolDefinition[] } | undefined> {
  const decision = await resolveAgentOpen(request, status, runTumwaterPaseo);
  if (decision === undefined) return undefined;
  return { ...decision, tools: tumwaterAgentTools };
}
