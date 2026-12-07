/** `tumwater paseo` — the Paseo plugin's interface (plans/paseo-plugin.md "The contract").
 * Part 1a/13 lands `status`; part 1b/13 adds `control` to this same file. Every subcommand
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
import { collectStatusRow, type PaseoStatusRow } from "../paseo/paseo-status.js";
import { sayJsonLine } from "../terminal.js";

/** The answer shape every `tumwater paseo` value carries: the contract version plus one or more
 * payload keys. */
interface PaseoAnswer {
  contract: number;
  [key: string]: unknown;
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
      if (value === undefined || value.startsWith("--")) {
        return {
          ok: false,
          answer: {
            contract: PASEO_CONTRACT,
            error: "usage",
            message: `${arg} needs a value`,
          },
        };
      }
      if (arg === "--contract") contractRaw = value;
      else cwds.push(value);
      i++;
    } else {
      return {
        ok: false,
        answer: {
          contract: PASEO_CONTRACT,
          error: "usage",
          message: `unknown argument: ${arg}`,
        },
      };
    }
  }
  if (contractRaw === null)
    return { ok: false, answer: { contract: PASEO_CONTRACT, ...contractErrorDocument(null) } };
  const asked = Number(contractRaw);
  if (!Number.isInteger(asked) || !SUPPORTED_PASEO_CONTRACTS.includes(asked))
    return {
      ok: false,
      answer: { contract: PASEO_CONTRACT, ...contractErrorDocument(Number.isInteger(asked) ? asked : null) },
    };
  return { ok: true, contract: asked, cwds };
}

/** Build the answer document: the asked contract, this install's version, and one status row
 * per `--cwd` in order — or, with no `--cwd`, the handshake `{ contract, tumwaterVersion,
 * checkouts: [] }`. */
async function statusAnswer(contract: number, cwds: readonly string[]): Promise<PaseoAnswer> {
  const checkouts: PaseoStatusRow[] = [];
  for (const cwd of cwds) checkouts.push(await collectStatusRow(path.resolve(cwd)));
  return { contract, tumwaterVersion: tumwaterVersion(), checkouts };
}

/** One `tumwater paseo <subcommand>` invocation. Prints exactly one JSON value and returns;
 * sets `process.exitCode` to 2 on a contract or usage error (never `process.exit`, so the
 * in-process test harness sees the code as a return value like the `start --once` exit 3). */
export async function cmdPaseo(args: readonly string[]): Promise<void> {
  const [subcommand, ...rest] = args;
  if (subcommand !== "status") {
    sayJsonLine({
      contract: PASEO_CONTRACT,
      error: "usage",
      message: `unknown subcommand: ${subcommand ?? "(none)"} — try \`tumwater paseo status\``,
    });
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
