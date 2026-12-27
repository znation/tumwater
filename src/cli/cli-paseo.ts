/** `tumwater paseo` — the Paseo plugin's interface (plans/paseo-plugin.md "The contract").
 * Part 1a/13 lands `status`; part 1b/13 added `control` to this same file. Every subcommand
 * requires `--contract <n>`, answers exactly one JSON value on stdout, and prints a contract
 * error document with exit code 2 when the contract is missing or unsupported. Nothing here
 * exits through `fail()`: the plugin shows the JSON `message` as is, so prose failures would
 * break its parser. `--cwd` is repeatable and takes one value per occurrence, so this file
 * hand-parses the flags the way `--attach` does in cli-command-args.ts rather than routing
 * through rejectUnknownArgs, which refuses repeats. */

import path from "node:path";
import {
  contractErrorDocument,
  PASEO_CONTRACT,
  SUPPORTED_PASEO_CONTRACTS,
  tumwaterVersion,
} from "../paseo/paseo-contract.js";
import {
  isPaseoControlAction,
  PASEO_CONTROL_ACTIONS,
  runPaseoControlAction,
  type PaseoControlAction,
} from "../paseo/paseo-control.js";
import { collectStatusRow, type PaseoStatusRow } from "../paseo/paseo-status.js";
import { paseoContext } from "../paseo/paseo-context.js";
import {
  isPaseoAgentTool,
  PASEO_AGENT_TOOLS,
  runPaseoTool,
  type PaseoAgentTool,
} from "../paseo/paseo-tools.js";
import { errorMessage } from "../text/text.js";
import { searchItems } from "../paseo/paseo-search.js";
import { copyTumwaterConfigToWorktree } from "../paseo/paseo-worktree.js";
import {
  setDefaultModelPick,
  type DefaultModelPick,
} from "../config/config-write-model-default.js";
import { appendPaseoNotifyTest } from "../paseo/paseo-notify-test.js";
import { runPaseoWatch } from "../paseo/paseo-watch.js";
import { repoToplevel } from "../git/git.js";
import { sayJsonLine } from "../terminal.js";

/** The answer shape every `tumwater paseo` value carries: the contract version plus one or more
 * payload keys. */
interface PaseoAnswer {
  contract: number;
  [key: string]: unknown;
}

/** A usage error document: the current contract plus the `usage` error shape, exit 2. */
function usageAnswer(message: string): PaseoAnswer {
  return { contract: PASEO_CONTRACT, error: "usage", message };
}

/** Print an error document as the invocation's one JSON line and set the exit code to 2 —
 * the failure half of every `cmdPaseo` subcommand branch (parse failure, unknown
 * subcommand). */
function usageFailure(answer: PaseoAnswer): void {
  sayJsonLine(answer);
  process.exitCode = 2;
}

/** Parse the raw `--contract` value into a supported contract number, or the contract error
 * document (asked null when the flag is missing or its value is not a plain decimal integer —
 * the same `/^\d+$/` reading `--question` takes, so `0x1`, `1e0`, ` 1` and `+1` refuse instead
 * of coercing to a number the document then cannot name). */
function contractFromArg(
  contractRaw: string | null,
): { ok: true; contract: number } | { ok: false; answer: PaseoAnswer } {
  if (contractRaw === null || !/^\d+$/u.test(contractRaw))
    return { ok: false, answer: { contract: PASEO_CONTRACT, ...contractErrorDocument(null) } };
  const asked = Number(contractRaw);
  if (!SUPPORTED_PASEO_CONTRACTS.includes(asked))
    return {
      ok: false,
      answer: { contract: PASEO_CONTRACT, ...contractErrorDocument(asked) },
    };
  return { ok: true, contract: asked };
}

/** One flag a `tumwater paseo` subcommand accepts. */
interface PaseoFlagSpec {
  name: string;
  /** The flag must appear at least once (the caller checks after parsing; this only shapes
   * the duplicate wording — "exactly one" for a required flag, "at most one" for an optional). */
  required?: boolean;
  /** The flag's value may start with `--` (like `--decision`'s prose or `--input`'s JSON). */
  allowLeadingDash?: boolean;
  /** The flag may appear more than once; its values accumulate into an array. */
  repeatable?: boolean;
}

/** Parse the flag arguments every `tumwater paseo` subcommand shares: each token must be a
 * known flag, each must carry a value that does not start with `--` unless the flag opts in,
 * and a non-repeatable flag may appear at most once. Returns the values keyed by flag name
 * (a repeatable flag's value is the array of its occurrences, in order; a single flag's value
 * is the string), or the error message for the first violation. `--contract` is not special
 * here — parsePaseoSubcommandArgs below reads it from the values and runs it through
 * contractFromArg. */
function parsePaseoFlags(
  args: readonly string[],
  specs: readonly PaseoFlagSpec[],
  commandName: string,
): { ok: true; single: Map<string, string>; repeated: Map<string, string[]> } | { ok: false; message: string } {
  const byName = new Map(specs.map((s) => [s.name, s]));
  const single = new Map<string, string>();
  const repeated = new Map<string, string[]>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    const spec = byName.get(arg);
    if (spec === undefined) return { ok: false, message: `unknown argument: ${arg}` };
    const value = args[i + 1];
    const valueMissing =
      value === undefined || (!spec.allowLeadingDash && value.startsWith("--"));
    if (valueMissing) return { ok: false, message: `${arg} needs a value` };
    if (spec.repeatable) {
      const existing = repeated.get(arg);
      if (existing === undefined) repeated.set(arg, [value]);
      else existing.push(value);
    } else {
      if (single.has(arg)) {
        const wording = spec.required ? "exactly one" : "at most one";
        return { ok: false, message: `${commandName} takes ${wording} ${arg}` };
      }
      single.set(arg, value);
    }
    i++;
  }
  return { ok: true, single, repeated };
}

/** The shared preamble of every `tumwater paseo` subcommand parser: the parsePaseoFlags flag
 * pass, then `--contract` through contractFromArg, with either failure answered as the usage
 * error document (a flag problem) or the contract error document (a bad `--contract`) — the two
 * conversions all nine parsers restated. The per-subcommand flag reads stay at the call sites
 * (their names and validations differ); this owns only the preamble. Readers: parsePaseoArgs,
 * parseControlArgs, parseWorktreeCreatedArgs, parseWatchArgs, parseTestNotifyArgs,
 * parseContextArgs, parseToolArgs, parseSearchArgs and parseSetModelArgs. */
function parsePaseoSubcommandArgs(
  args: readonly string[],
  specs: readonly PaseoFlagSpec[],
  commandName: string,
):
  | { ok: true; single: Map<string, string>; repeated: Map<string, string[]>; contract: number }
  | { ok: false; answer: PaseoAnswer } {
  const parsed = parsePaseoFlags(args, specs, commandName);
  if (!parsed.ok) return { ok: false, answer: usageAnswer(parsed.message) };
  const contract = contractFromArg(parsed.single.get("--contract") ?? null);
  if (!contract.ok) return contract;
  return { ok: true, single: parsed.single, repeated: parsed.repeated, contract: contract.contract };
}

/** Parse `--contract <n>` and the repeatable `--cwd <dir>` from the args after the subcommand.
 * Returns the parsed values, or the contract error document when `--contract` is missing,
 * non-numeric, or unsupported, or a usage error document for an unknown flag or a flag missing
 * its value. */
function parsePaseoArgs(
  args: readonly string[],
):
  | { ok: true; contract: number; cwds: string[] }
  | { ok: false; answer: PaseoAnswer } {
  const parsed = parsePaseoSubcommandArgs(
    args,
    [
      { name: "--contract", required: true },
      { name: "--cwd", repeatable: true },
    ],
    "status",
  );
  if (!parsed.ok) return parsed;
  return { ok: true, contract: parsed.contract, cwds: parsed.repeated.get("--cwd") ?? [] };
}

/** Build the answer document: the asked contract, this install's version, and one status row
 * per `--cwd` in order — or, with no `--cwd`, the handshake `{ contract, tumwaterVersion,
 * checkouts: [] }`. */
async function statusAnswer(contract: number, cwds: readonly string[]): Promise<PaseoAnswer> {
  const checkouts: PaseoStatusRow[] = [];
  for (const cwd of cwds) checkouts.push(await collectStatusRow(path.resolve(cwd)));
  return { contract, tumwaterVersion: tumwaterVersion(), checkouts };
}

/** The parsed `control` flags: contract, the one target `--cwd`, the action, and the `answer`
 * action's `--question`/`--decision` pair plus its optional `--expect-title` guard. The action's
 * own validity (answer needs `--question`/`--decision`, the others must not carry them) is
 * checked here too, so every refusal is the usage error document, exit 2. */
interface ParsedControl {
  contract: number;
  cwd: string;
  action: PaseoControlAction;
  question: number | null;
  decision: string | null;
  expectTitle: string | null;
}

/** Parse `tumwater paseo control`'s flags: `--contract`, exactly one `--cwd`, `--action`,
 * and `--question <n>` / `--decision <text>` for the answer action, with `--expect-title
 * <title>` as the answer's optional seen-title guard. Returns the parsed values, or the
 * contract error document (bad `--contract`) or a usage error document (any other flag
 * problem). */
function parseControlArgs(
  args: readonly string[],
): { ok: true; parsed: ParsedControl } | { ok: false; answer: PaseoAnswer } {
  const parsed = parsePaseoSubcommandArgs(
    args,
    [
      { name: "--contract", required: true },
      { name: "--cwd", required: true },
      { name: "--action", required: true },
      { name: "--question" },
      { name: "--decision", allowLeadingDash: true },
      // A title is a structural heading, not prose like --decision: it does not opt into the
      // leading-dash rule, so a `--`-token in its value slot refuses instead of being swallowed.
      { name: "--expect-title" },
    ],
    "control",
  );
  if (!parsed.ok) return parsed;
  const cwd = parsed.single.get("--cwd") ?? null;
  const action = parsed.single.get("--action") ?? null;
  const question = parsed.single.get("--question") ?? null;
  const decision = parsed.single.get("--decision") ?? null;
  const expectTitle = parsed.single.get("--expect-title") ?? null;
  if (action === null) return { ok: false, answer: usageAnswer("control needs --action") };
  if (!isPaseoControlAction(action))
    return { ok: false, answer: usageAnswer(`unknown --action: ${action} — try one of ${PASEO_CONTROL_ACTIONS.join(", ")}`) };
  if (action === "answer") {
    if (question === null) return { ok: false, answer: usageAnswer("answer needs --question <n>") };
    if (!/^\d+$/.test(question) || Number(question) < 1)
      return { ok: false, answer: usageAnswer(`--question needs a positive question number (got "${question}")`) };
    if (decision === null) return { ok: false, answer: usageAnswer("answer needs --decision <text>") };
  } else if (question !== null || decision !== null || expectTitle !== null) {
    return { ok: false, answer: usageAnswer("--question, --decision and --expect-title only apply to --action answer") };
  }
  if (cwd === null) return { ok: false, answer: usageAnswer("control needs --cwd <dir>") };
  return {
    ok: true,
    parsed: {
      contract: parsed.contract,
      cwd,
      action,
      question: question === null ? null : Number(question),
      decision,
      expectTitle,
    },
  };
}

/** Resolve `--cwd` to its git toplevel, or answer the not-a-checkout sentence — `<dir> is not
 * a git checkout`, the current contract — when the directory holds no checkout. The three
 * subcommands that answer this file's document shape from one checkout (control, watch,
 * test-notify) share this, and it resolves exactly once: a caller that proceeds uses the
 * returned toplevel and never looks it up again. */
async function resolveCheckout(
  cwd: string,
): Promise<{ ok: true; toplevel: string } | { ok: false; answer: PaseoAnswer }> {
  const dir = path.resolve(cwd);
  const toplevel = await repoToplevel(dir);
  if (toplevel !== null) return { ok: true, toplevel };
  return {
    ok: false,
    answer: { contract: PASEO_CONTRACT, ok: false, message: `${dir} is not a git checkout` },
  };
}

/** Build the control answer: resolve `--cwd` to its git toplevel (status answers `none` for
 * a directory with none; a control action has no marker home there and says so), run the
 * action, and answer `{ contract, ok, message }`. */
async function controlAnswer(parsed: ParsedControl): Promise<PaseoAnswer> {
  const checkout = await resolveCheckout(parsed.cwd);
  if (!checkout.ok) return checkout.answer;
  const result = await runPaseoControlAction(
    checkout.toplevel,
    parsed.action,
    parsed.question,
    parsed.decision,
    parsed.expectTitle ?? undefined,
  );
  return { contract: parsed.contract, ok: result.ok, message: result.message };
}

/** Parse `tumwater paseo worktree-created`'s flags: `--contract`, exactly one `--source` and
 * exactly one `--worktree`, each needing a value. Returns the parsed values, or the contract
 * error document (bad `--contract`) or a usage error document (any other flag problem). */
function parseWorktreeCreatedArgs(
  args: readonly string[],
): { ok: true; contract: number; source: string; worktree: string } | { ok: false; answer: PaseoAnswer } {
  const parsed = parsePaseoSubcommandArgs(
    args,
    [
      { name: "--contract", required: true },
      { name: "--source", required: true },
      { name: "--worktree", required: true },
    ],
    "worktree-created",
  );
  if (!parsed.ok) return parsed;
  const source = parsed.single.get("--source") ?? null;
  const worktree = parsed.single.get("--worktree") ?? null;
  if (source === null) return { ok: false, answer: usageAnswer("worktree-created needs --source <dir>") };
  if (worktree === null) return { ok: false, answer: usageAnswer("worktree-created needs --worktree <dir>") };
  return { ok: true, contract: parsed.contract, source, worktree };
}

/** Parse `tumwater paseo watch`'s flags: `--contract`, exactly one `--cwd`, and the optional
 * `--since <iso>` resume stamp. Returns the parsed values, or the contract error document (bad
 * `--contract`) or a usage error document (any other flag problem, including an unparseable
 * `--since`). */
function parseWatchArgs(
  args: readonly string[],
): { ok: true; contract: number; cwd: string; sinceIso: string | null } | { ok: false; answer: PaseoAnswer } {
  const parsed = parsePaseoSubcommandArgs(
    args,
    [
      { name: "--contract", required: true },
      { name: "--cwd", required: true },
      { name: "--since" },
    ],
    "watch",
  );
  if (!parsed.ok) return parsed;
  const cwd = parsed.single.get("--cwd") ?? null;
  const sinceIso = parsed.single.get("--since") ?? null;
  if (cwd === null) return { ok: false, answer: usageAnswer("watch needs --cwd <dir>") };
  if (sinceIso !== null && Number.isNaN(Date.parse(sinceIso)))
    return { ok: false, answer: usageAnswer(`--since needs an ISO timestamp (got "${sinceIso}")`) };
  return { ok: true, contract: parsed.contract, cwd, sinceIso };
}

/** Run `tumwater paseo watch`: follow the checkout's events log until stdin closes, SIGTERM
 * lands, or the checkout's tumwater.json goes away. The watch's own lines go to stdout as they
 * print; this answers nothing else and returns exit 0. */
async function watchAnswer(parsed: { contract: number; cwd: string; sinceIso: string | null }): Promise<void> {
  const checkout = await resolveCheckout(parsed.cwd);
  if (!checkout.ok) {
    sayJsonLine(checkout.answer);
    return;
  }
  const sinceMs = parsed.sinceIso === null ? undefined : Date.parse(parsed.sinceIso);
  await runPaseoWatch({ toplevel: checkout.toplevel, ...(sinceMs === undefined ? {} : { sinceMs }) });
}

/** Parse `tumwater paseo test-notify`'s flags: `--contract` and exactly one `--cwd`, each
 * needing a value. Returns the parsed values, or the contract error document or a usage error
 * document. */
function parseTestNotifyArgs(
  args: readonly string[],
): { ok: true; contract: number; cwd: string } | { ok: false; answer: PaseoAnswer } {
  const parsed = parsePaseoSubcommandArgs(
    args,
    [
      { name: "--contract", required: true },
      { name: "--cwd", required: true },
    ],
    "test-notify",
  );
  if (!parsed.ok) return parsed;
  const cwd = parsed.single.get("--cwd") ?? null;
  if (cwd === null) return { ok: false, answer: usageAnswer("test-notify needs --cwd <dir>") };
  return { ok: true, contract: parsed.contract, cwd };
}

/** Parse `tumwater paseo context`'s flags: `--contract`, exactly one `--cwd` and exactly one
 * `--provider`. Returns the parsed values, or the contract error document or a usage error
 * document. */
function parseContextArgs(
  args: readonly string[],
): { ok: true; contract: number; cwd: string; provider: string } | { ok: false; answer: PaseoAnswer } {
  const parsed = parsePaseoSubcommandArgs(
    args,
    [
      { name: "--contract", required: true },
      { name: "--cwd", required: true },
      { name: "--provider", required: true },
    ],
    "context",
  );
  if (!parsed.ok) return parsed;
  const cwd = parsed.single.get("--cwd") ?? null;
  const provider = parsed.single.get("--provider") ?? null;
  if (cwd === null) return { ok: false, answer: usageAnswer("context needs --cwd <dir>") };
  if (provider === null) return { ok: false, answer: usageAnswer("context needs --provider <id>") };
  return { ok: true, contract: parsed.contract, cwd, provider };
}

/** Parse `tumwater paseo tool <name>`'s flags: the tool name as the first positional, then
 * `--contract`, exactly one `--cwd` and the optional `--input <json>`. Returns the parsed
 * values, or the contract error document or a usage error document. */
function parseToolArgs(
  args: readonly string[],
): { ok: true; contract: number; cwd: string; name: PaseoAgentTool; inputRaw: string | null } | { ok: false; answer: PaseoAnswer } {
  const [name = "", ...rest] = args;
  if (!isPaseoAgentTool(name))
    return { ok: false, answer: usageAnswer(`unknown tool: ${name} — try one of ${PASEO_AGENT_TOOLS.join(", ")}`) };
  const parsed = parsePaseoSubcommandArgs(
    rest,
    [
      { name: "--contract", required: true },
      { name: "--cwd", required: true },
      { name: "--input", allowLeadingDash: true },
    ],
    "tool",
  );
  if (!parsed.ok) return parsed;
  const cwd = parsed.single.get("--cwd") ?? null;
  const inputRaw = parsed.single.get("--input") ?? null;
  if (cwd === null) return { ok: false, answer: usageAnswer("tool needs --cwd <dir>") };
  return { ok: true, contract: parsed.contract, cwd, name, inputRaw };
}

/** Build the tool answer: parse `--input` (invalid JSON answers `isError: true` with a
 * sentence, per the design), run the tool, and answer `{ contract, text, isError }`. */
async function toolAnswer(parsed: {
  contract: number;
  cwd: string;
  name: PaseoAgentTool;
  inputRaw: string | null;
}): Promise<PaseoAnswer> {
  let input: unknown = undefined;
  if (parsed.inputRaw !== null) {
    try {
      input = JSON.parse(parsed.inputRaw);
    } catch (err) {
      return {
        contract: parsed.contract,
        text: `--input is not valid JSON: ${errorMessage(err)}`,
        isError: true,
      };
    }
  }
  const result = await runPaseoTool(parsed.name, parsed.cwd, input);
  return { contract: parsed.contract, text: result.text, isError: result.isError };
}

/** Parse `tumwater paseo search`'s flags: `--contract` (required), `--query` (required) and zero
 * or more repeatable `--cwd` (one value each — the shape `status` takes). Returns the parsed
 * values, or the contract error document (bad `--contract`) or a usage error document (any other
 * flag problem, including a missing or empty `--query`). */
function parseSearchArgs(
  args: readonly string[],
): { ok: true; contract: number; query: string; cwds: string[] } | { ok: false; answer: PaseoAnswer } {
  const parsed = parsePaseoSubcommandArgs(
    args,
    [
      { name: "--contract", required: true },
      { name: "--query", required: true },
      { name: "--cwd", repeatable: true },
    ],
    "search",
  );
  if (!parsed.ok) return parsed;
  const query = parsed.single.get("--query") ?? null;
  if (query === null) return { ok: false, answer: usageAnswer("search needs --query <text>") };
  if (query.trim() === "") return { ok: false, answer: usageAnswer("search needs --query <text>") };
  return { ok: true, contract: parsed.contract, query, cwds: parsed.repeated.get("--cwd") ?? [] };
}
/** Parse `tumwater paseo set-model`'s flags: `--contract`, exactly one `--cwd`, `--backend`,
 * `--model` and the optional `--thinking`. Returns the parsed values, or the contract error
 * document or a usage error document. */
function parseSetModelArgs(
  args: readonly string[],
):
  | { ok: true; contract: number; cwd: string; pick: DefaultModelPick }
  | { ok: false; answer: PaseoAnswer } {
  const parsed = parsePaseoSubcommandArgs(
    args,
    [
      { name: "--contract", required: true },
      { name: "--cwd", required: true },
      { name: "--backend", required: true },
      { name: "--model", required: true },
      { name: "--thinking" },
    ],
    "set-model",
  );
  if (!parsed.ok) return parsed;
  const cwd = parsed.single.get("--cwd") ?? null;
  if (cwd === null) return { ok: false, answer: usageAnswer("set-model needs --cwd <dir>") };
  const backend = parsed.single.get("--backend") ?? null;
  if (backend === null) return { ok: false, answer: usageAnswer("set-model needs --backend <id>") };
  const model = parsed.single.get("--model") ?? null;
  if (model === null) return { ok: false, answer: usageAnswer("set-model needs --model <id>") };
  const thinking = parsed.single.get("--thinking");
  const pick: DefaultModelPick = thinking === undefined ? { backend, model } : { backend, model, thinking };
  return { ok: true, contract: parsed.contract, cwd, pick };
}

/** Build the set-model answer: resolve `--cwd` to its checkout, write the pick as the team's
 * default model, and answer `{ contract, ok, message }`. A refusal answers ok: false with the
 * validator's message and leaves tumwater.json untouched. */
async function setModelAnswer(parsed: {
  contract: number;
  cwd: string;
  pick: DefaultModelPick;
}): Promise<PaseoAnswer> {
  const checkout = await resolveCheckout(parsed.cwd);
  if (!checkout.ok) return checkout.answer;
  const result = setDefaultModelPick(checkout.toplevel, parsed.pick);
  if (!result.ok) return { contract: parsed.contract, ok: false, message: result.error };
  const thinking = parsed.pick.thinking === undefined ? "" : `, thinking ${parsed.pick.thinking}`;
  return {
    contract: parsed.contract,
    ok: true,
    message: `default model set to ${parsed.pick.backend} ${parsed.pick.model}${thinking}`,
  };
}

/** One `tumwater paseo <subcommand>` invocation. Prints exactly one JSON value and returns;
 * sets `process.exitCode` to 2 on a contract or usage error (never `process.exit`, so the
 * in-process test harness sees the code as a return value like the `start --once` exit 3). */
export async function cmdPaseo(args: readonly string[]): Promise<void> {
  const [subcommand, ...rest] = args;
  if (subcommand === "search") {
    const parsed = parseSearchArgs(rest);
    if (!parsed.ok) return usageFailure(parsed.answer);
    sayJsonLine({ contract: parsed.contract, items: await searchItems(parsed.cwds, parsed.query) });
    return;
  }
  if (subcommand === "control") {
    const parsed = parseControlArgs(rest);
    if (!parsed.ok) return usageFailure(parsed.answer);
    sayJsonLine(await controlAnswer(parsed.parsed));
    return;
  }
  if (subcommand === "context") {
    const parsed = parseContextArgs(rest);
    if (!parsed.ok) return usageFailure(parsed.answer);
    const systemPrompt = await paseoContext(parsed.cwd, parsed.provider);
    sayJsonLine({ contract: parsed.contract, systemPrompt });
    return;
  }
  if (subcommand === "tool") {
    const parsed = parseToolArgs(rest);
    if (!parsed.ok) return usageFailure(parsed.answer);
    sayJsonLine(await toolAnswer(parsed));
    return;
  }
  if (subcommand === "worktree-created") {
    const parsed = parseWorktreeCreatedArgs(rest);
    if (!parsed.ok) return usageFailure(parsed.answer);
    const result = await copyTumwaterConfigToWorktree(parsed.source, parsed.worktree);
    sayJsonLine({ contract: parsed.contract, ...result });
    return;
  }
  if (subcommand === "watch") {
    const parsed = parseWatchArgs(rest);
    if (!parsed.ok) return usageFailure(parsed.answer);
    await watchAnswer(parsed);
    return;
  }
  if (subcommand === "set-model") {
    const parsed = parseSetModelArgs(rest);
    if (!parsed.ok) return usageFailure(parsed.answer);
    sayJsonLine(await setModelAnswer(parsed));
    return;
  }
  if (subcommand === "test-notify") {
    const parsed = parseTestNotifyArgs(rest);
    if (!parsed.ok) return usageFailure(parsed.answer);
    const checkout = await resolveCheckout(parsed.cwd);
    if (!checkout.ok) {
      sayJsonLine(checkout.answer);
      return;
    }
    const event = appendPaseoNotifyTest(checkout.toplevel);
    sayJsonLine({ contract: parsed.contract, ok: true, ts: event.ts });
    return;
  }
  if (subcommand !== "status") {
    return usageFailure(
      usageAnswer(
        `unknown subcommand: ${subcommand ?? "(none)"} — try \`tumwater paseo status\``,
      ),
    );
  }
  const parsed = parsePaseoArgs(rest);
  if (!parsed.ok) return usageFailure(parsed.answer);
  sayJsonLine(await statusAnswer(parsed.contract, parsed.cwds));
}
