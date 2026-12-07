/** The Paseo plugin's answer contract (plans/paseo-plugin.md "The contract: `tumwater paseo`"):
 * the version number every `tumwater paseo` answer carries, the list this build supports, and the
 * one error document a missing or unsupported `--contract` prints. The plugin execs these
 * commands and decides nothing, so both sides pin the contract version: a build that no longer
 * supports the asked version says so here instead of answering in a shape the plugin cannot
 * read. */

import { PACKAGE_JSON, packageVersion } from "../version.js";

/** The newest contract version this build answers. */
export const PASEO_CONTRACT = 1;

/** Every contract version this build answers, newest first. */
export const SUPPORTED_PASEO_CONTRACTS: readonly number[] = [PASEO_CONTRACT];

/** This install's version, or `"unknown"` when package.json cannot answer (a half-pruned install
 * prints the sentence instead of masquerading with `undefined`). */
export function tumwaterVersion(): string {
  return packageVersion(PACKAGE_JSON).version ?? "unknown";
}

/** The contract error document, printed as the command's only stdout value with exit code 2:
 * `asked` is the integer version the caller named (`null` when it named none or named a value
 * that is not a plain decimal integer, which `cli-paseo.ts` refuses before the document),
 * `supported` what this build answers, and `tumwaterVersion` lets the plugin log which
 * tumwater refused it. */
export function contractErrorDocument(asked: number | null): {
  error: "contract";
  asked: number | null;
  supported: readonly number[];
  tumwaterVersion: string;
} {
  return {
    error: "contract",
    asked,
    supported: SUPPORTED_PASEO_CONTRACTS,
    tumwaterVersion: tumwaterVersion(),
  };
}
