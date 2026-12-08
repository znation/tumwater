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

/** Parse `--contract <n>` and the repeatable `--cwd <dir>` from the args after the subcommand.
 * Returns the parsed values, or the contract error document when `--contract` is missing,
 * non-numeric, or unsupported, or a usage error document for an unknown flag or a flag missing
 * its value. */
function parsePaseoArgs(
  args: readonly string[],
):
  | { ok: true; contract: number; cwds: string[] }
  | { ok: false; answer: PaseoAnswer } {
  let contractRaw: string | null = null;
  const cwds: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "--contract" || arg === "--cwd") {
      const value = args[i + 1];
      if (value === undefined || value.startsWith("--"))
        return { ok: false, answer: usageAnswer(`${arg} needs a value`) };
      if (arg === "--contract") contractRaw = value;
      else cwds.push(value);
      i++;
    } else {
      return { ok: false, answer: usageAnswer(`unknown argument: ${arg}`) };
    }
  }
  const contract = contractFromArg(contractRaw);
  if (!contract.ok) return contract;
  return { ok: true, contract: contract.contract, cwds };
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
 * pair. The action's own validity (answer needs `--question`/`--decision`, the others must not
 * carry them) is checked here too, so every refusal is the usage error document, exit 2. */
interface ParsedControl {
  contract: number;
  cwd: string;
  action: PaseoControlAction;
  question: number | null;
  decision: string | null;
}

/** Parse `tumwater paseo control`'s flags: `--contract`, exactly one `--cwd`, `--action`,
 * and `--question <n>` / `--decision <text>` for the answer action. Returns the parsed
 * values, or the contract error document (bad `--contract`) or a usage error document (any
 * other flag problem). */
function parseControlArgs(
  args: readonly string[],
): { ok: true; parsed: ParsedControl } | { ok: false; answer: PaseoAnswer } {
  let contractRaw: string | null = null;
  let cwd: string | null = null;
  let action: string | null = null;
  let question: string | null = null;
  let decision: string | null = null;
  const usage = (message: string): { ok: false; answer: PaseoAnswer } => ({
    ok: false,
    answer: usageAnswer(message),
  });
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    const takesValue =
      arg === "--contract" || arg === "--cwd" || arg === "--action" ||
      arg === "--question" || arg === "--decision";
    if (!takesValue) return usage(`unknown argument: ${arg}`);
    const value = args[i + 1];
    // A decision is operator prose: only its absence (or a rival flag's value claiming it)
    // is a usage error, so its value may start with "--". Every other flag's may not.
    const valueMissing =
      value === undefined || (arg !== "--decision" && value.startsWith("--"));
    if (valueMissing) return usage(`${arg} needs a value`);
    if (arg === "--contract") contractRaw = value;
    else if (arg === "--cwd") {
      if (cwd !== null) return usage("control takes exactly one --cwd");
      cwd = value;
    } else if (arg === "--action") action = value;
    else if (arg === "--question") question = value;
    else decision = value;
    i++;
  }
  const contract = contractFromArg(contractRaw);
  if (!contract.ok) return contract;
  if (action === null) return usage("control needs --action");
  if (!isPaseoControlAction(action))
    return usage(`unknown --action: ${action} — try one of ${PASEO_CONTROL_ACTIONS.join(", ")}`);
  if (action === "answer") {
    if (question === null) return usage("answer needs --question <n>");
    if (!/^\d+$/.test(question) || Number(question) < 1)
      return usage(`--question needs a positive question number (got "${question}")`);
    if (decision === null) return usage("answer needs --decision <text>");
  } else if (question !== null || decision !== null) {
    return usage("--question and --decision only apply to --action answer");
  }
  if (cwd === null) return usage("control needs --cwd <dir>");
  return {
    ok: true,
    parsed: {
      contract: contract.contract,
      cwd,
      action,
      question: question === null ? null : Number(question),
      decision,
    },
  };
}

/** Build the control answer: resolve `--cwd` to its git toplevel (status answers `none` for
 * a directory with none; a control action has no marker home there and says so), run the
 * action, and answer `{ contract, ok, message }`. */
async function controlAnswer(parsed: ParsedControl): Promise<PaseoAnswer> {
  const dir = path.resolve(parsed.cwd);
  const toplevel = await repoToplevel(dir);
  if (toplevel === null)
    return { contract: parsed.contract, ok: false, message: `${dir} is not a git checkout` };
  const result = await runPaseoControlAction(
    toplevel,
    parsed.action,
    parsed.question,
    parsed.decision,
  );
  return { contract: parsed.contract, ok: result.ok, message: result.message };
}

/** Parse `tumwater paseo worktree-created`'s flags: `--contract`, exactly one `--source` and
 * exactly one `--worktree`, each needing a value. Returns the parsed values, or the contract
 * error document (bad `--contract`) or a usage error document (any other flag problem). */
function parseWorktreeCreatedArgs(
  args: readonly string[],
): { ok: true; contract: number; source: string; worktree: string } | { ok: false; answer: PaseoAnswer } {
  let contractRaw: string | null = null;
  let source: string | null = null;
  let worktree: string | null = null;
  const usage = (message: string): { ok: false; answer: PaseoAnswer } => ({
    ok: false,
    answer: usageAnswer(message),
  });
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg !== "--contract" && arg !== "--source" && arg !== "--worktree")
      return usage(`unknown argument: ${arg}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) return usage(`${arg} needs a value`);
    if (arg === "--contract") contractRaw = value;
    else if (arg === "--source") {
      if (source !== null) return usage("worktree-created takes exactly one --source");
      source = value;
    } else {
      if (worktree !== null) return usage("worktree-created takes exactly one --worktree");
      worktree = value;
    }
    i++;
  }
  const contract = contractFromArg(contractRaw);
  if (!contract.ok) return contract;
  if (source === null) return usage("worktree-created needs --source <dir>");
  if (worktree === null) return usage("worktree-created needs --worktree <dir>");
  return { ok: true, contract: contract.contract, source, worktree };
}

/** Parse `tumwater paseo watch`'s flags: `--contract`, exactly one `--cwd`, and the optional
 * `--since <iso>` resume stamp. Returns the parsed values, or the contract error document (bad
 * `--contract`) or a usage error document (any other flag problem, including an unparseable
 * `--since`). */
function parseWatchArgs(
  args: readonly string[],
): { ok: true; contract: number; cwd: string; sinceIso: string | null } | { ok: false; answer: PaseoAnswer } {
  let contractRaw: string | null = null;
  let cwd: string | null = null;
  let sinceIso: string | null = null;
  const usage = (message: string): { ok: false; answer: PaseoAnswer } => ({
    ok: false,
    answer: usageAnswer(message),
  });
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg !== "--contract" && arg !== "--cwd" && arg !== "--since")
      return usage(`unknown argument: ${arg}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) return usage(`${arg} needs a value`);
    if (arg === "--contract") contractRaw = value;
    else if (arg === "--cwd") {
      if (cwd !== null) return usage("watch takes exactly one --cwd");
      cwd = value;
    } else {
      if (sinceIso !== null) return usage("watch takes at most one --since");
      sinceIso = value;
    }
    i++;
  }
  const contract = contractFromArg(contractRaw);
  if (!contract.ok) return contract;
  if (cwd === null) return usage("watch needs --cwd <dir>");
  if (sinceIso !== null && Number.isNaN(Date.parse(sinceIso)))
    return usage(`--since needs an ISO timestamp (got "${sinceIso}")`);
  return { ok: true, contract: contract.contract, cwd, sinceIso };
}

/** The `tumwater paseo watch` / `test-notify` shared prefix: resolve `--cwd` to its git
 * toplevel, answering the not-a-checkout sentence (the shape `control` uses) when there is
 * none — both subcommands follow or append in one checkout, never in a plain directory. */
async function notGitAnswer(cwd: string): Promise<PaseoAnswer | null> {
  const toplevel = await repoToplevel(path.resolve(cwd));
  if (toplevel !== null) return null;
  return { contract: PASEO_CONTRACT, ok: false, message: `${path.resolve(cwd)} is not a git checkout` };
}

/** Run `tumwater paseo watch`: follow the checkout's events log until stdin closes, SIGTERM
 * lands, or the checkout's tumwater.json goes away. The watch's own lines go to stdout as they
 * print; this answers nothing else and returns exit 0. */
async function watchAnswer(parsed: { contract: number; cwd: string; sinceIso: string | null }): Promise<void> {
  const nogit = await notGitAnswer(parsed.cwd);
  if (nogit !== null) {
    sayJsonLine(nogit);
    return;
  }
  const toplevel = (await repoToplevel(path.resolve(parsed.cwd))) as string;
  const sinceMs = parsed.sinceIso === null ? undefined : Date.parse(parsed.sinceIso);
  await runPaseoWatch({ toplevel, ...(sinceMs === undefined ? {} : { sinceMs }) });
}

/** Parse `tumwater paseo test-notify`'s flags: `--contract` and exactly one `--cwd`, each
 * needing a value. Returns the parsed values, or the contract error document or a usage error
 * document. */
function parseTestNotifyArgs(
  args: readonly string[],
): { ok: true; contract: number; cwd: string } | { ok: false; answer: PaseoAnswer } {
  let contractRaw: string | null = null;
  let cwd: string | null = null;
  const usage = (message: string): { ok: false; answer: PaseoAnswer } => ({
    ok: false,
    answer: usageAnswer(message),
  });
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg !== "--contract" && arg !== "--cwd") return usage(`unknown argument: ${arg}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) return usage(`${arg} needs a value`);
    if (arg === "--contract") contractRaw = value;
    else {
      if (cwd !== null) return usage("test-notify takes exactly one --cwd");
      cwd = value;
    }
    i++;
  }
  const contract = contractFromArg(contractRaw);
  if (!contract.ok) return contract;
  if (cwd === null) return usage("test-notify needs --cwd <dir>");
  return { ok: true, contract: contract.contract, cwd };
}

/** Parse `tumwater paseo context`'s flags: `--contract`, exactly one `--cwd` and exactly one
 * `--provider`. Returns the parsed values, or the contract error document or a usage error
 * document. */
function parseContextArgs(
  args: readonly string[],
): { ok: true; contract: number; cwd: string; provider: string } | { ok: false; answer: PaseoAnswer } {
  let contractRaw: string | null = null;
  let cwd: string | null = null;
  let provider: string | null = null;
  const usage = (message: string): { ok: false; answer: PaseoAnswer } => ({
    ok: false,
    answer: usageAnswer(message),
  });
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg !== "--contract" && arg !== "--cwd" && arg !== "--provider")
      return usage(`unknown argument: ${arg}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) return usage(`${arg} needs a value`);
    if (arg === "--contract") contractRaw = value;
    else if (arg === "--cwd") {
      if (cwd !== null) return usage("context takes exactly one --cwd");
      cwd = value;
    } else {
      if (provider !== null) return usage("context takes exactly one --provider");
      provider = value;
    }
    i++;
  }
  const contract = contractFromArg(contractRaw);
  if (!contract.ok) return contract;
  if (cwd === null) return usage("context needs --cwd <dir>");
  if (provider === null) return usage("context needs --provider <id>");
  return { ok: true, contract: contract.contract, cwd, provider };
}

/** Parse `tumwater paseo tool <name>`'s flags: the tool name as the first positional, then
 * `--contract`, exactly one `--cwd` and the optional `--input <json>`. Returns the parsed
 * values, or the contract error document or a usage error document. */
function parseToolArgs(
  args: readonly string[],
): { ok: true; contract: number; cwd: string; name: PaseoAgentTool; inputRaw: string | null } | { ok: false; answer: PaseoAnswer } {
  const [name = "", ...rest] = args;
  const usage = (message: string): { ok: false; answer: PaseoAnswer } => ({
    ok: false,
    answer: usageAnswer(message),
  });
  if (!isPaseoAgentTool(name))
    return usage(`unknown tool: ${name} — try one of ${PASEO_AGENT_TOOLS.join(", ")}`);
  let contractRaw: string | null = null;
  let cwd: string | null = null;
  let inputRaw: string | null = null;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] as string;
    if (arg !== "--contract" && arg !== "--cwd" && arg !== "--input")
      return usage(`unknown argument: ${arg}`);
    const value = rest[i + 1];
    // The input is JSON: only its absence is a usage error, so a value may start with "--".
    const valueMissing = value === undefined || (arg !== "--input" && value.startsWith("--"));
    if (valueMissing) return usage(`${arg} needs a value`);
    if (arg === "--contract") contractRaw = value;
    else if (arg === "--cwd") {
      if (cwd !== null) return usage("tool takes exactly one --cwd");
      cwd = value;
    } else {
      if (inputRaw !== null) return usage("tool takes at most one --input");
      inputRaw = value;
    }
    i++;
  }
  const contract = contractFromArg(contractRaw);
  if (!contract.ok) return contract;
  if (cwd === null) return usage("tool needs --cwd <dir>");
  return { ok: true, contract: contract.contract, cwd, name, inputRaw };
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
  let contractRaw: string | null = null;
  let query: string | null = null;
  const cwds: string[] = [];
  const usage = (message: string): { ok: false; answer: PaseoAnswer } => ({
    ok: false,
    answer: usageAnswer(message),
  });
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg !== "--contract" && arg !== "--query" && arg !== "--cwd")
      return usage(`unknown argument: ${arg}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) return usage(`${arg} needs a value`);
    if (arg === "--contract") contractRaw = value;
    else if (arg === "--query") query = value;
    else cwds.push(value);
    i++;
  }
  const contract = contractFromArg(contractRaw);
  if (!contract.ok) return contract;
  if (query === null) return usage("search needs --query <text>");
  if (query.trim() === "") return usage("search needs --query <text>");
  return { ok: true, contract: contract.contract, query, cwds };
}
/** One `tumwater paseo <subcommand>` invocation. Prints exactly one JSON value and returns;
 * sets `process.exitCode` to 2 on a contract or usage error (never `process.exit`, so the
 * in-process test harness sees the code as a return value like the `start --once` exit 3). */
export async function cmdPaseo(args: readonly string[]): Promise<void> {
  const [subcommand, ...rest] = args;
  if (subcommand === "search") {
    const parsed = parseSearchArgs(rest);
    if (!parsed.ok) {
      sayJsonLine(parsed.answer);
      process.exitCode = 2;
      return;
    }
    sayJsonLine({ contract: parsed.contract, items: await searchItems(parsed.cwds, parsed.query) });
    return;
  }
  if (subcommand === "control") {
    const parsed = parseControlArgs(rest);
    if (!parsed.ok) {
      sayJsonLine(parsed.answer);
      process.exitCode = 2;
      return;
    }
    sayJsonLine(await controlAnswer(parsed.parsed));
    return;
  }
  if (subcommand === "context") {
    const parsed = parseContextArgs(rest);
    if (!parsed.ok) {
      sayJsonLine(parsed.answer);
      process.exitCode = 2;
      return;
    }
    const systemPrompt = await paseoContext(parsed.cwd, parsed.provider);
    sayJsonLine({ contract: parsed.contract, systemPrompt });
    return;
  }
  if (subcommand === "tool") {
    const parsed = parseToolArgs(rest);
    if (!parsed.ok) {
      sayJsonLine(parsed.answer);
      process.exitCode = 2;
      return;
    }
    sayJsonLine(await toolAnswer(parsed));
    return;
  }
  if (subcommand === "worktree-created") {
    const parsed = parseWorktreeCreatedArgs(rest);
    if (!parsed.ok) {
      sayJsonLine(parsed.answer);
      process.exitCode = 2;
      return;
    }
    const result = await copyTumwaterConfigToWorktree(parsed.source, parsed.worktree);
    sayJsonLine({ contract: parsed.contract, ...result });
    return;
  }
  if (subcommand === "watch") {
    const parsed = parseWatchArgs(rest);
    if (!parsed.ok) {
      sayJsonLine(parsed.answer);
      process.exitCode = 2;
      return;
    }
    await watchAnswer(parsed);
    return;
  }
  if (subcommand === "test-notify") {
    const parsed = parseTestNotifyArgs(rest);
    if (!parsed.ok) {
      sayJsonLine(parsed.answer);
      process.exitCode = 2;
      return;
    }
    const nogit = await notGitAnswer(parsed.cwd);
    if (nogit !== null) {
      sayJsonLine(nogit);
      return;
    }
    const toplevel = (await repoToplevel(path.resolve(parsed.cwd))) as string;
    const event = appendPaseoNotifyTest(toplevel);
    sayJsonLine({ contract: parsed.contract, ok: true, ts: event.ts });
    return;
  }
  if (subcommand !== "status") {
    sayJsonLine(
      usageAnswer(
        `unknown subcommand: ${subcommand ?? "(none)"} — try \`tumwater paseo status\``,
      ),
    );
    process.exitCode = 2;
    return;
  }
  const parsed = parsePaseoArgs(rest);
  if (!parsed.ok) {
    sayJsonLine(parsed.answer);
    process.exitCode = 2;
    return;
  }
  sayJsonLine(await statusAnswer(parsed.contract, parsed.cwds));
}
