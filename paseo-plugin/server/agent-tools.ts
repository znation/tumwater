/** The four agent tools the plugin adds to an agent another provider opened on a team's
 * repository (plans/paseo-plugin.md "Other agents in the same repository", part 10/13): each
 * `defineAgentTool`'s `execute` runs `tumwater paseo tool <name> --cwd <dir>` through the one
 * CLI helper, so the tool's answer is exactly the CLI's `{ contract, text, isError }`. The
 * names here must equal `PASEO_AGENT_TOOLS` in src/paseo/paseo-tools.ts — test/paseo-plugin.test.ts
 * pins the two lists together. */

import { z } from "zod";
import { defineAgentTool, type AgentToolDefinition } from "@getpaseo/plugin/server";
import { runTumwaterPaseo } from "./tumwater-cli.js";

/** Run one tool over the agent's checkout and shape the CLI's answer as an agent-tool result:
 * the CLI's own `text`, and `isError` when the call failed or the tool refused. */
async function runTool(
  name: string,
  cwd: string,
  input?: unknown,
): Promise<{ text: string; isError?: boolean }> {
  const args = ["paseo", "tool", name, "--cwd", cwd];
  if (input !== undefined) args.push("--input", JSON.stringify(input));
  const answer = await runTumwaterPaseo(args);
  if (!answer.ok) return { text: answer.message, isError: true };
  const value = answer.value as { text?: unknown; isError?: unknown } | null;
  const text = value !== null && typeof value["text"] === "string" ? value["text"] : "";
  const isError = value !== null && value["isError"] === true;
  return isError ? { text, isError: true } : { text };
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

/** The fields of the `agent.open.before` request the decoration reads. */
export interface AgentOpenDecorateFields {
  provider: string;
  background?: boolean;
  cwd: string;
  appendSystemPrompt?: string[];
}

/** The `agent.open.before` decoration (plans/paseo-plugin.md "Other agents in the same
 * repository"): undefined — the open stays as it was — for the team's own provider, a
 * background agent, a checkout whose state could not be read or is `none`, or when the
 * `tumwater paseo context` call fails; otherwise the context text appended to the request's
 * own `appendSystemPrompt` and the four tools. The caller spreads it over the request. */
export async function agentOpenDecorations(
  request: AgentOpenDecorateFields,
  status: (cwd: string) => Promise<{ state: string; toplevel: string | null } | undefined>,
): Promise<{ appendSystemPrompt: string[]; tools: AgentToolDefinition[] } | undefined> {
  if (request.provider === "tumwater" || request.background === true) return undefined;
  const answer = await status(request.cwd);
  if (answer === undefined || answer.state === "none") return undefined;
  const context = await runTumwaterPaseo([
    "paseo",
    "context",
    "--cwd",
    request.cwd,
    "--provider",
    request.provider,
  ]);
  if (!context.ok) return undefined;
  const value = context.value as { systemPrompt?: unknown } | null;
  const systemPrompt = value !== null && typeof value["systemPrompt"] === "string" ? value["systemPrompt"] : null;
  if (systemPrompt === null) return undefined;
  return {
    appendSystemPrompt: [...(request.appendSystemPrompt ?? []), systemPrompt],
    tools: tumwaterAgentTools,
  };
}
