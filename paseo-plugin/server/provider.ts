/** The Tumwater provider registration (plans/paseo-plugin.md "Setup"): the ACP agent behind
 * `tumwater acp`, plus an installation section so Paseo can show how to install and update the
 * CLI — `inspect` runs `tumwater --version`, `checkForUpdates` asks npm for the newest published
 * version. There is no `update` member: the plugin never installs software. */

import { execCommand } from "@getpaseo/plugin/server";
import { runAcpProvider } from "@getpaseo/plugin/server/acp";
import type {
  ProviderInspection,
  ProviderInstallationContext,
  ProviderRegistration,
  ProviderUpdateCheck,
  ProviderUpdateCheckContext,
} from "@getpaseo/plugin/server/provider";
import { runTumwaterPaseo } from "./tumwater-cli.js";
import { createCardTransformer } from "./cards.js";

/** The README's Install section on GitHub — both installation links point here. */
export const TUMWATER_INSTALL_URL = "https://github.com/znation/tumwater#install";

/** The description the provider list shows for the Tumwater provider. */
export const TUMWATER_PROVIDER_DESCRIPTION =
  "A tumwater team works this repository: one director steers, work roles implement, and tumwater merges what passes review.";

/** Assemble the registration `index.server.ts` hands to Paseo: the ACP provider that runs
 * `tumwater acp`, plus the installation section — both links point at the README's Install
 * section, `inspect` and `checkForUpdates` below answer it. */
export function buildTumwaterProvider(): ProviderRegistration {
  return {
    ...runAcpProvider({
      id: "tumwater",
      label: "Tumwater",
      description: TUMWATER_PROVIDER_DESCRIPTION,
      icon: "assets/provider.svg",
      command: ["tumwater", "acp"],
      transformers: [createCardTransformer()],
    }),
    installation: {
      installUrl: TUMWATER_INSTALL_URL,
      updateUrl: TUMWATER_INSTALL_URL,
      inspect: inspectTumwater,
      checkForUpdates: checkTumwaterForUpdates,
    },
  };
}

/** `tumwater --version`: installed with the version when the binary answers, not installed
 * when it cannot run. */
async function inspectTumwater(_context: ProviderInstallationContext): Promise<ProviderInspection> {
  try {
    const result = await execCommand("tumwater", ["--version"], { timeout: 20_000 });
    const version = result.stdout.trim();
    return version === "" ? { status: "installed" } : { status: "installed", version };
  } catch {
    return { status: "not_installed" };
  }
}

/** The newest `tumwater` on npm versus the installed version: current, available, or unknown
 * when npm cannot answer or a version does not parse. */
async function checkTumwaterForUpdates(context: ProviderUpdateCheckContext): Promise<ProviderUpdateCheck> {
  let latest: string;
  try {
    const result = await execCommand("npm", ["view", "tumwater", "version", "--json"], { timeout: 30_000 });
    latest = JSON.parse(result.stdout) as string;
  } catch {
    return { status: "unknown", message: "npm could not report the newest tumwater version" };
  }
  if (typeof latest !== "string" || context.installedVersion === undefined) {
    return { status: "unknown" };
  }
  const latestParts = versionParts(latest);
  const installedParts = versionParts(context.installedVersion);
  if (latestParts === null || installedParts === null) return { status: "unknown" };
  for (let i = 0; i < 3; i += 1) {
    const a = latestParts[i] ?? 0;
    const b = installedParts[i] ?? 0;
    if (a > b) return { status: "available", versions: [latest] };
    if (a < b) return { status: "current" };
  }
  return { status: "current" };
}

/** Parse `x.y.z` into its three numbers, or null when the string is not a plain version. */
function versionParts(version: string): number[] | null {
  const parts = version.split(".");
  if (parts.length !== 3) return null;
  const numbers: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    numbers.push(Number(part));
  }
  return numbers;
}
