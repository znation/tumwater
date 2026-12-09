/** The Tumwater provider registration (plans/paseo-plugin.md "Setup"): the ACP agent behind
 * `tumwater acp`, plus an installation section so Paseo can show how to install and update the
 * CLI — `inspect` runs `tumwater --version`, `checkForUpdates` asks npm for the newest published
 * version. There is no `update` member: the plugin never installs software. The inspection and
 * update-check logic lives in `../shared/provider-update.ts`, which touches neither the SDK nor
 * zod, so the suite drives it directly; this module is the shell that wires the SDK's
 * `execCommand` into it. */

import { execCommand } from "@getpaseo/plugin/server";
import { runAcpProvider } from "@getpaseo/plugin/server/acp";
import type {
  ProviderInspection,
  ProviderInstallationContext,
  ProviderRegistration,
  ProviderUpdateCheck,
  ProviderUpdateCheckContext,
} from "@getpaseo/plugin/server/provider";
import {
  checkTumwaterForUpdate,
  inspectTumwaterVersion,
  type TumwaterVersionRunner,
} from "../shared/provider-update.js";
import { createCardTransformer } from "./cards.js";

/** The README's Install section on GitHub — both installation links point here. */
export const TUMWATER_INSTALL_URL = "https://github.com/znation/tumwater#install";

/** The description the provider list shows for the Tumwater provider. */
export const TUMWATER_PROVIDER_DESCRIPTION =
  "A tumwater team works this repository: one director steers, work roles implement, and tumwater merges what passes review.";

/** The SDK exec behind the version checks: the shared logic decides what to run and with which
 * timeout; the SDK runs it. */
const versionRunner: TumwaterVersionRunner = {
  run: (command, args, options) => execCommand(command, args, options),
};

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
  return inspectTumwaterVersion(versionRunner);
}

/** The newest `tumwater` on npm versus the installed version: current, available, or unknown
 * when npm cannot answer or a version does not parse. */
async function checkTumwaterForUpdates(
  context: ProviderUpdateCheckContext,
): Promise<ProviderUpdateCheck> {
  return checkTumwaterForUpdate(versionRunner, context.installedVersion);
}
