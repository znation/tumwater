/** The provider installation logic (plans/paseo-plugin.md "Setup"): what `inspect` reports for
 * the installed `tumwater` binary, and how `checkForUpdates` compares the installed version
 * against the newest one on npm. The pure half of server/provider.ts — the commands, timeouts,
 * parse rules and comparison are pinned here; the SDK's `execCommand` reaches them through the
 * injected runner, so the suite drives them directly. */

/** One command execution the version checks need: the SDK's `execCommand` in the shell, a
 * recording fake in the tests. */
export interface TumwaterVersionRunner {
  run(
    command: string,
    args: string[],
    options: { timeout: number },
  ): Promise<{ stdout: string }>;
}

/** What `inspect` reports: installed with the version when the binary answers, installed
 * without a version when it answers empty output, not installed when it cannot run. */
export type TumwaterInspection =
  | { status: "installed"; version?: string }
  | { status: "not_installed" };

/** What `checkForUpdates` reports: the installed version is current, or an update is available
 * naming the newest version, or the answer is unknown (npm could not answer, a version does not
 * parse, or no installed version was recorded). */
export type TumwaterUpdateCheck =
  | { status: "current" }
  | { status: "available"; versions?: string[]; message?: string }
  | { status: "unknown"; message?: string };

/** `tumwater --version`: installed with the version when the binary answers, installed without
 * one when its stdout trims to empty, not installed when the command cannot run. */
export async function inspectTumwaterVersion(
  runner: TumwaterVersionRunner,
): Promise<TumwaterInspection> {
  try {
    const result = await runner.run("tumwater", ["--version"], { timeout: 20_000 });
    const version = result.stdout.trim();
    return version === "" ? { status: "installed" } : { status: "installed", version };
  } catch {
    return { status: "not_installed" };
  }
}

/** The newest `tumwater` on npm versus the installed version: current, available, or unknown
 * when npm cannot answer or a version does not parse. The comparison is numeric part by part,
 * so `1.10.0` is newer than `1.2.9`. */
export async function checkTumwaterForUpdate(
  runner: TumwaterVersionRunner,
  installedVersion: string | undefined,
): Promise<TumwaterUpdateCheck> {
  let latest: string;
  try {
    const result = await runner.run(
      "npm",
      ["view", "tumwater", "version", "--json"],
      { timeout: 30_000 },
    );
    latest = JSON.parse(result.stdout) as string;
  } catch {
    return { status: "unknown", message: "npm could not report the newest tumwater version" };
  }
  if (typeof latest !== "string" || installedVersion === undefined) {
    return { status: "unknown" };
  }
  const latestParts = versionParts(latest);
  const installedParts = versionParts(installedVersion);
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
export function versionParts(version: string): number[] | null {
  const parts = version.split(".");
  if (parts.length !== 3) return null;
  const numbers: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    numbers.push(Number(part));
  }
  return numbers;
}
