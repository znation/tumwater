/** The pure half of the agent tools the plugin adds to another provider's agent
 * (plans/paseo-plugin.md "Other agents in the same repository", part 10/13): the argv one
 * tool call builds, the shaping of the CLI's answer into an agent-tool result, and the
 * `agent.open.before` decoration's guard cascade. The SDK shell in server/agent-tools.ts
 * stays thin — this module imports neither the SDK nor zod, so the root suite drives it the
 * way card-map, status-rows, usage-report and tumwater-answer are driven. */

/** A parsed `tumwater paseo …` answer, structurally the shell's `TumwaterAnswer`: a value,
 * or the sentence to show when there is none. */
export type ToolAnswer = { ok: true; value: unknown } | { ok: false; message: string };

/** The checkout-state answer the decoration reads before deciding to decorate an open. */
export type CheckoutStateAnswer = { state: string; toplevel: string | null } | undefined;

/** The fields of the `agent.open.before` request the decoration reads. */
export type AgentOpenRequestFields = {
  provider: string;
  background?: boolean;
  cwd: string;
  appendSystemPrompt?: string[];
};

/** Build the argv for one tool call: `paseo tool <name> --cwd <dir>`, plus `--input` with
 * the JSON-encoded input only when an input was given (the CLI reads its own flags). */
export function agentToolArgv(name: string, cwd: string, input?: unknown): string[] {
  const args = ["paseo", "tool", name, "--cwd", cwd];
  if (input !== undefined) args.push("--input", JSON.stringify(input));
  return args;
}

/** Shape one CLI answer as an agent-tool result: the tool's own `text`, and `isError` when
 * the call failed or the tool refused. A value without a string `text` reads as `""`, and
 * `isError` is true only for the literal `true` — a truthy non-boolean is not a refusal. */
export function mapToolAnswer(answer: ToolAnswer): { text: string; isError?: boolean } {
  if (!answer.ok) return { text: answer.message, isError: true };
  const value = answer.value as { text?: unknown; isError?: unknown } | null;
  const text = value !== null && typeof value["text"] === "string" ? value["text"] : "";
  return value !== null && value["isError"] === true ? { text, isError: true } : { text };
}

/** The decoration's decision: undefined — the open stays as it was — for the team's own
 * provider, a background agent, a checkout whose state could not be read or is `none`, or
 * when the `tumwater paseo context` call fails or carries no string `systemPrompt`;
 * otherwise the request's own `appendSystemPrompt` with the context text appended. The
 * caller adds the tools; the `status` and `run` seams are injected so no SDK or CLI is
 * needed to drive the cascade. */
export async function resolveAgentOpen(
  request: AgentOpenRequestFields,
  status: (cwd: string) => Promise<CheckoutStateAnswer>,
  run: (args: string[]) => Promise<ToolAnswer>,
): Promise<{ appendSystemPrompt: string[] } | undefined> {
  if (request.provider === "tumwater" || request.background === true) return undefined;
  const answer = await status(request.cwd);
  if (answer === undefined || answer.state === "none") return undefined;
  const context = await run(["paseo", "context", "--cwd", request.cwd, "--provider", request.provider]);
  if (!context.ok) return undefined;
  const value = context.value as { systemPrompt?: unknown } | null;
  const systemPrompt = value !== null && typeof value["systemPrompt"] === "string" ? value["systemPrompt"] : null;
  if (systemPrompt === null) return undefined;
  return { appendSystemPrompt: [...(request.appendSystemPrompt ?? []), systemPrompt] };
}
