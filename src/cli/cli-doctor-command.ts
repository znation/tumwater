import type { OrphanKillReport } from "../doctor/doctor-orphans.js";
import type { BacklogCommitReport } from "../doctor/doctor-backlog.js";
import type { RootInstallResync } from "../build/dep-install.js";
import type { BrokenPinDrop, LeftoverRetireReport } from "../doctor/doctor-contention-checks.js";
import {
  rejectUnknownArgs,
  JSON_FLAG,
  LIST_CHECKS_FLAG,
  PROBLEMS_FLAG,
  KILL_ORPHANS_FLAG,
  COMMIT_BACKLOG_FLAG,
  RESYNC_INSTALL_FLAG,
  DROP_BROKEN_PINS_FLAG,
  RETIRE_LEFTOVERS_FLAG,
  FOLLOW_FLAG,
  hasFollowFlag,
} from "./cli-flag-specs.js";
import { DOCTOR_CHECK_NAMES, type DoctorCheckName } from "../doctor/doctor-check-names.js";
import { fail, say, sayJson, sayJsonOrRender } from "../terminal.js";
import { followView, type FollowViewSeams } from "../follow.js";
import { loadConfigSafe } from "../config/config.js";
import { failFollowJsonRival, parseGrepFlag, peelPositionals } from "./cli-args.js";
import { typoSuffix } from "../text/suggest.js";

/** Map `tumwater doctor`'s bare tokens to check names (case-insensitive, deduplicated, in the
 * order named); undefined for none, which runs every check. An unknown name fails with the
 * closest check as a hint. */
function parseDoctorChecks(positionals: string[]): DoctorCheckName[] | undefined {
  if (positionals.length === 0) return undefined;
  const names = new Set<DoctorCheckName>();
  for (const token of positionals) {
    const name = DOCTOR_CHECK_NAMES.find((n) => n.toLowerCase() === token.toLowerCase());
    if (name === undefined)
      fail(
        `tumwater doctor: unknown check "${token}"${typoSuffix(token, DOCTOR_CHECK_NAMES)} (\`tumwater doctor\` lists every check by name)`,
      );
    else names.add(name);
  }
  return [...names];
}

/** The optional side-effect results `tumwater doctor --kill-orphans`,
 * `--commit-backlog`, `--resync-install`, `--drop-broken-pins`, `--retire-leftovers`
 * carry onto a `--json` run — one slot per flag, present only when its flag was asked
 * for, so the JSON stays one document. */
interface DoctorOptionalParts {
  orphanKill: OrphanKillReport | undefined;
  backlogCommit: BacklogCommitReport | undefined;
  resyncInstall: RootInstallResync | undefined;
  brokenPinDrop: BrokenPinDrop | undefined;
  leftoverRetire: LeftoverRetireReport | undefined;
}

/** Run one doctor side-effect (`--kill-orphans`, `--commit-backlog`, `--resync-install`,
 * `--drop-broken-pins`, `--retire-leftovers`) and return its report payload for the optional
 * `--json` run — the shape every doctor*Case side-effect wrapper follows: import the effect's
 * module and run it only when its flag is present, then (text form only) print the effect's
 * own lines before the report with a separating blank line when there is anything to print;
 * `--json` keeps stdout one document, carrying the result on the payload instead. The lazy
 * per-effect `load` keeps each module imported only when its flag is asked for. */
async function doctorSideEffect<TPayload>(
  args: string[],
  flag: string,
  load: () => Promise<{ run: () => Promise<TPayload>; lines: (p: TPayload) => string[] }>,
): Promise<TPayload | undefined> {
  if (!args.includes(flag)) return undefined;
  const { run, lines } = await load();
  const payload = await run();
  // The text form prints the effect before the report; --json keeps stdout one document.
  if (!args.includes("--json")) {
    const out = lines(payload);
    for (const line of out) say(line);
    if (out.length > 0) say("");
  }
  return payload;
}

async function doctorKillOrphans(root: string, args: string[]): Promise<OrphanKillReport | undefined> {
  return doctorSideEffect(args, "--kill-orphans", async () => {
    const { killOrphans, orphanKillLines } = await import("../doctor/doctor-orphans.js");
    return { run: () => killOrphans(root), lines: orphanKillLines };
  });
}

async function doctorCommitBacklog(root: string, args: string[]): Promise<BacklogCommitReport | undefined> {
  return doctorSideEffect(args, "--commit-backlog", async () => {
    const { commitUncommittedBacklog, backlogCommitLines } = await import("../doctor/doctor-backlog.js");
    const { config } = loadConfigSafe(root); // the report's own config, so base resolution and the off-base skip match the `uncommitted backlog` row's
    return { run: () => commitUncommittedBacklog(root, config), lines: backlogCommitLines };
  });
}

async function doctorResyncInstall(root: string, args: string[]): Promise<RootInstallResync | undefined> {
  return doctorSideEffect(args, "--resync-install", async () => {
    const { resyncRootInstall, rootInstallResyncLines } = await import("../build/dep-install.js");
    return { run: () => resyncRootInstall(root), lines: rootInstallResyncLines };
  });
}

async function doctorDropBrokenPins(root: string, args: string[]): Promise<BrokenPinDrop | undefined> {
  return doctorSideEffect(args, "--drop-broken-pins", async () => {
    const { dropBrokenPins, brokenPinDropLines } = await import("../doctor/doctor-contention-checks.js");
    return { run: () => dropBrokenPins(root), lines: brokenPinDropLines };
  });
}

async function doctorRetireLeftovers(root: string, args: string[]): Promise<LeftoverRetireReport | undefined> {
  return doctorSideEffect(args, "--retire-leftovers", async () => {
    const { retireLeftovers, leftoverRetireLines } = await import("../doctor/doctor-contention-checks.js");
    const { config } = loadConfigSafe(root); // the row's own config, so the reap and the report agree on what is retirable
    return { run: () => retireLeftovers(root, config), lines: leftoverRetireLines };
  });
}

function doctorPayload<T extends object>(payload: T, parts: DoctorOptionalParts): T {
  const out = { ...payload } as Record<string, unknown>;
  if (parts.leftoverRetire !== undefined) out.leftoverRetire = parts.leftoverRetire;
  if (parts.brokenPinDrop !== undefined) out.brokenPinDrop = parts.brokenPinDrop;
  if (parts.resyncInstall !== undefined) out.resyncInstall = parts.resyncInstall;
  if (parts.backlogCommit !== undefined) out.backlogCommit = parts.backlogCommit;
  if (parts.orphanKill !== undefined) out.orphanKill = parts.orphanKill;
  return out as T;
}

/** The doctor flags whose strict rivals `--list-checks` refuses by name — `--problems`, the
 * follow spellings, and the five repair flags — because the listing is read-only and runnable
 * only with `--json` beside it. */
const LIST_CHECKS_RIVALS = ["--problems", "-f", "--follow", "--kill-orphans", "--commit-backlog", "--resync-install", "--drop-broken-pins", "--retire-leftovers"] as const;

const DOCTOR_GREP_VALUE_ERROR = "tumwater doctor --grep needs a pattern";
const DOCTOR_GREP_FLAG = { names: ["--grep"] };

/** The checks whose name contains `needle` (already lowercased), in report order. */
function grepDoctorChecks(needle: string): DoctorCheckName[] {
  return DOCTOR_CHECK_NAMES.filter((n) => n.toLowerCase().includes(needle));
}

/** `tumwater doctor`: report what in the environment is keeping the team from running, and
 * run the optional repair side-effects. No ready-repo gate: doctor's job is to report WHY the
 * environment isn't ready, so it must run outside a git repo and print fail lines rather than
 * throwing. `--list-checks` is its own mode — print every check name in report order without
 * running any check (or touching the repo), so an operator can pick a name for
 * `tumwater doctor <check>...` without a slow, side-probing full audit. `-f/--follow` reruns
 * the checks every couple of seconds and repaints the report until Ctrl+C or the process that
 * started it exits — the live form is read-only, so `--json` and every repair flag are refused
 * with it (the repaint can never repair anything). `seams` is the follow view's test seam
 * (interval and parent-death watch), unused by the one-shot forms. */
export async function cmdDoctor(root: string, args: string[], seams: FollowViewSeams = {}): Promise<void> {
  const { rest: noGrepValue, pattern: grepRaw } = parseGrepFlag(args, DOCTOR_GREP_VALUE_ERROR);
  const { positionals: checkNames, rest: doctorFlags } = peelPositionals(noGrepValue);
  rejectUnknownArgs("doctor", doctorFlags, [JSON_FLAG, LIST_CHECKS_FLAG, PROBLEMS_FLAG, KILL_ORPHANS_FLAG, COMMIT_BACKLOG_FLAG, RESYNC_INSTALL_FLAG, DROP_BROKEN_PINS_FLAG, RETIRE_LEFTOVERS_FLAG, FOLLOW_FLAG, DOCTOR_GREP_FLAG]);
  const grepLower = grepRaw === null ? null : grepRaw.toLowerCase();
  // The names-only listing mode, before parseDoctorChecks so it never imports the check
  // modules or touches the repo: text prints each name on its own line in array order with
  // no header, verdict or blank line; --json prints the same names as one `checks` array.
  // Every mode and rival-flag scan below reads `noGrepValue`, not `args`: a flag-shaped
  // --grep pattern is the pattern, so it must not route the command (parseGrepFlag's rest).
  if (noGrepValue.includes("--list-checks")) {
    runDoctorListChecks(noGrepValue, checkNames, grepLower, grepRaw);
    return;
  }
  const follow = hasFollowFlag(noGrepValue);
  const parsed = parseDoctorChecks(checkNames);
  const only = grepLower === null ? parsed : grepNarrow(parsed, grepLower, grepRaw);
  if (follow) {
    await runDoctorFollow(root, noGrepValue, only, seams);
    return; // A Ctrl+C or parent-death end leaves process.exitCode untouched (the one-shot exit contract below is the one-shot's).
  }
  await runDoctorOnce(root, noGrepValue, only);
}

/** Narrow a parsed check-name list to the grep intersection (or the grep matches alone when
 * no check names were given). Fails (exit 1) before any check runs when the narrowed list is
 * empty — an empty `only` would otherwise run zero checks and report `ready to run`. */
function grepNarrow(parsed: DoctorCheckName[] | undefined, grepLower: string, grepRaw: string | null): DoctorCheckName[] {
  const matched = grepDoctorChecks(grepLower);
  const narrowed = parsed === undefined ? matched : parsed.filter((n) => matched.includes(n));
  if (narrowed.length === 0) fail(`no doctor check names match "${grepRaw}"`);
  return narrowed;
}

/** The `--list-checks` mode: refuse a check name (the listing is names-only) and each of the
 * flags that rival it, then print every check name in report order — one per line in text
 * form with no header, verdict or blank line, or one `checks` array under `--json`. Runs
 * before `parseDoctorChecks` so it never imports the check modules or touches the repo. */
function runDoctorListChecks(args: string[], checkNames: string[], grepLower: string | null, grepRaw: string | null): void {
  if (checkNames.length > 0) fail("tumwater doctor --list-checks takes no check names");
  const rival = LIST_CHECKS_RIVALS.find((f) => args.includes(f));
  if (rival !== undefined) fail(`tumwater doctor --list-checks takes no ${rival}`);
  const names = grepLower === null ? [...DOCTOR_CHECK_NAMES] : grepDoctorChecks(grepLower);
  if (args.includes("--json")) sayJson({ checks: names });
  else if (names.length === 0) say(`no doctor check names match "${grepRaw}"`);
  else for (const name of names) say(name);
}

/** The `-f/--follow` mode: repaint the one-shot report live. The live form is read-only, so
 * `--json` and every repair flag are refused (the repaint can never repair anything), then
 * `followView` re-runs the named checks (or all) each frame until Ctrl+C or parent exit. */
async function runDoctorFollow(root: string, args: string[], only: ReturnType<typeof parseDoctorChecks>, seams: FollowViewSeams): Promise<void> {
  const { runDoctor } = await import("../doctor/doctor.js");
  if (args.includes("--json"))
    failFollowJsonRival("doctor --json");
  const repair = ["--kill-orphans", "--commit-backlog", "--resync-install", "--drop-broken-pins", "--retire-leftovers"].find((f) =>
    args.includes(f),
  );
  if (repair !== undefined) fail(`-f/--follow repaints the report read-only; ${repair} repairs — drop one of them`);
  // The live form is the one-shot report repainted: each frame re-runs the named checks
  // (or all) afresh, and followView serializes a slow frame so ticks cannot stack.
  await followView(
    async () => {
      const { renderDoctor, renderDoctorProblems } = await import("../doctor/doctor-render.js");
      const report = await runDoctor(root, undefined, undefined, only);
      return (args.includes("--problems") ? renderDoctorProblems : renderDoctor)(report);
    },
    seams,
  );
  // A Ctrl+C or parent-death end leaves process.exitCode untouched, as does a follow; the one-
  // shot exit contract below is the one-shot's.
}

/** The one-shot mode: run the optional repair side-effects (their lines print before the
 * report in text form; `--json` carries each result on the payload), run the checks, render,
 * and set the exit code — 1 when any check fails, 0 otherwise; warnings never fail the
 * exit. `--problems` keeps the full report for the render (it counts the hidden ok rows)
 * and hands `--json` the filtered one; the exit code reads the full report either way. */
async function runDoctorOnce(root: string, args: string[], only: ReturnType<typeof parseDoctorChecks>): Promise<void> {
  const { renderDoctor, renderDoctorProblems, problemsOnly } = await import("../doctor/doctor-render.js");
  const { runDoctor } = await import("../doctor/doctor.js");
  const parts: DoctorOptionalParts = {
    orphanKill: await doctorKillOrphans(root, args),
    backlogCommit: await doctorCommitBacklog(root, args),
    resyncInstall: await doctorResyncInstall(root, args),
    brokenPinDrop: await doctorDropBrokenPins(root, args),
    leftoverRetire: await doctorRetireLeftovers(root, args),
  };
  const report = await runDoctor(root, undefined, undefined, only);
  // --json prints the collector's own payload (the DoctorReport object), not a re-parse of
  // the render — the `report --json` precedent. The exit-code contract below holds in both
  // forms: 1 when any check fails, 0 otherwise; warnings never fail the exit.
  // --kill-orphans adds the kill result to the JSON object as `orphanKill`.
  if (args.includes("--problems"))
    sayJsonOrRender(args, args.includes("--json") ? doctorPayload(problemsOnly(report), parts) : report, renderDoctorProblems);
  else sayJsonOrRender(args, args.includes("--json") ? doctorPayload(report, parts) : report, renderDoctor);
  if (report.checks.some((c) => c.level === "fail")) process.exitCode = 1; // Warnings never fail the exit.
}
