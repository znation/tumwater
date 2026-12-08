/** The team controls over the CLI (plans/paseo-plugin.md "Status at a glance", part 5b/13): the
 * pure half of the control glue — the argv each action's call starts with, and the reading of its
 * answer into the contract's `{ ok, message }`. It sits apart from the RPC registration in
 * `index.server.ts` because that module touches the SDK; this one touches neither, so the suite
 * drives it with an injected runner the way it drives the attachment search's. */

/** The panel's action names, declared here instead of imported from ../shared/control.ts:
 * the root `test:gate` compiles test/** — including test/paseo-plugin.test.ts, which imports
 * this file — and importing shared/control.ts would pull `zod` and `@getpaseo/plugin`,
 * dependencies installed only under paseo-plugin/node_modules, into that compile. The union is
 * structural: index.server.ts passes the shared contract's action into these functions, so the
 * plugin's own typecheck fails if the two lists drift, and the suite's text check pins the
 * shared list to the CLI's. */
export type TeamControlAction = "pause" | "resume" | "wake" | "stop" | "test-notify";

/** A CLI answer, structurally what `runTumwaterPaseo` resolves to: the parsed JSON value, or
 * the sentence to show the user when there is none. */
export type ControlRunner = (
  argv: readonly string[],
) => Promise<{ ok: true; value: unknown } | { ok: false; message: string }>;

/** One action's answer: whether it succeeded, and the sentence to show. */
export interface ControlAnswer {
  ok: boolean;
  message: string;
}

/** The sentence the panel shows when `test-notify` succeeded: the CLI answers a timestamp, not a
 * message, so the panel's own wording fills the contract's `message`. */
export const TEST_NOTIFY_SENT = "test notification queued for this checkout";

/** The argv the action's call starts with: the control actions run `tumwater paseo control`,
 * `test-notify` has its own subcommand. `runTumwaterPaseo` appends `--contract <n>` to every
 * argv, so no call here names the contract. */
export function controlArgs(action: TeamControlAction, cwd: string): string[] {
  return action === "test-notify"
    ? ["paseo", "test-notify", "--cwd", cwd]
    : ["paseo", "control", "--cwd", cwd, "--action", action];
}

/** Read a control answer into `{ ok, message }`. A control action answers
 * `{ contract, ok, message }` and keeps its `message`; `test-notify` answers
 * `{ contract, ok, ts }`, so its success takes the panel's own sentence. Anything else — a
 * non-object, a missing or non-string `message` — reads as `ok: false`: the plugin and the CLI
 * disagree, and the panel must show the disagreement, not a half-answer. */
export function parseControlAnswer(action: TeamControlAction, value: unknown): ControlAnswer {
  if (value === null || typeof value !== "object")
    return { ok: false, message: `tumwater paseo ${controlArgs(action, "")[1]} answered something other than an object` };
  const record = value as { ok?: unknown; message?: unknown };
  if (record["ok"] === false && typeof record["message"] === "string")
    return { ok: false, message: record["message"] };
  if (record["ok"] !== true)
    return {
      ok: false,
      message:
        "tumwater paseo control answered a result this plugin does not understand — update tumwater and the plugin so the two agree",
    };
  if (action === "test-notify") return { ok: true, message: TEST_NOTIFY_SENT };
  if (typeof record["message"] === "string") return { ok: true, message: record["message"] };
  return { ok: false, message: "the control answer carried no message — update tumwater and the plugin so the two agree" };
}

/** Run one team control for one checkout: the action's argv through the runner, its answer read
 * into `{ ok, message }`. A failed call (a missing binary, a non-zero exit, output that is not
 * JSON) maps to `ok: false` with the CLI's message. */
export async function runTeamControl(
  action: TeamControlAction,
  cwd: string,
  run: ControlRunner,
): Promise<ControlAnswer> {
  const answer = await run(controlArgs(action, cwd));
  if (!answer.ok) return { ok: false, message: answer.message };
  return parseControlAnswer(action, answer.value);
}
