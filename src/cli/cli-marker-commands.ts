import {
  ABORT_ALL_FLAG,
  DRY_RUN_FLAG,
  JSON_FLAG,
  durationFlagSpec,
  PAUSE_FOR_OVERFLOW_HINT,
  REASON_FLAG,
  WAKE_CANCEL_FLAG,
  WAKE_EXPECT_ID_FLAG,
  WAKE_LIST_FLAG,
  WAKE_IN_FLAG,
  rejectUnknownArgs,
  ROLE_FLAG,
  type FlagSpec,
} from "./cli-flag-specs.js";
import { requireReadyRepo } from "./cli-repo-gate.js";
import { cmdAbort, cmdPause, cmdReclaim, cmdResetCounters, cmdRestart, cmdResume, cmdWake } from "./cli-operator-commands.js";

/** The marker commands that share runMarkerCommand's guard+dispatch shape below. */
export type MarkerCommand = "reset-counters" | "wake" | "abort" | "pause" | "resume" | "reclaim" | "restart";

/** The CLI command layer of each marker command, keyed by its CLI name (the command bodies
 * live in cli-operator-commands.ts, the shared marker-writing cores in
 * operator/operator-intent.ts). One map so a new marker command registers its core beside its
 * case label instead of growing another copy of the guard sequence. */
const markerCommandCores: Record<MarkerCommand, (root: string, args: string[]) => Promise<void>> = {
  "reset-counters": cmdResetCounters,
  wake: cmdWake,
  abort: cmdAbort,
  pause: cmdPause,
  resume: cmdResume,
  reclaim: cmdReclaim,
  restart: cmdRestart,
};

/** The shared shape of the seven marker commands (reset-counters, wake, abort, pause,
 * resume, reclaim, restart): reject unknown args against each command's flag set, gate on a
 * ready repo, then dispatch to its cli-operator-commands core. One copy of the guard sequence so
 * the seven cannot drift on validation order or gating. Lives beside
 * cli-operator-commands.ts's importers
 * as the marker commands' CLI layer, with cli.ts's main() dispatch casting to MarkerCommand
 * here. */
export async function runMarkerCommand(root: string, command: MarkerCommand, args: string[]): Promise<void> {
  // `pause` alone accepts `--for <duration>` (the timed pause), `--reason <text>` (the
  // operator pause's why), and `--json` (one acknowledgement object instead of the prose
  // confirmation); `wake` alone accepts `--in <duration>` (the scheduled wake),
  // `--cancel [<n>]` (drop the pending scheduled wakes, or just the Nth as `--list` numbers
  // it), `--expect-id <wakeId>` (pin the positional cancel to the wake id `--list --json`
  // shows), `--list` (show them), and `--json` (one acknowledgement object on every form,
  // or the wake rows with --list); `reclaim` alone accepts `--dry-run` (list the
  // candidates, clean nothing) and `--json` (one acknowledgement object on either form — the
  // dry-run candidates, or the requested/reclaimed/nothing outcome of the real pass);
  // `abort` takes `--role <id>[,<id>...]` or `--all`, plus `--json`; `restart` takes `--json`
  // alone; `reset-counters` and `resume` take `--role` and `--json`. So a stray --for,
  // --reason, --in, --cancel, --all, or --dry-run fails fast on any command whose row does
  // not list it, instead of being silently ignored (cli-arg-strictness.test.ts pins rows).
  const perCommandFlags: Record<MarkerCommand, FlagSpec[]> = {
    "reset-counters": [ROLE_FLAG, JSON_FLAG],
    wake: [ROLE_FLAG, WAKE_IN_FLAG, WAKE_CANCEL_FLAG, WAKE_EXPECT_ID_FLAG, WAKE_LIST_FLAG, JSON_FLAG],
    abort: [ROLE_FLAG, ABORT_ALL_FLAG, JSON_FLAG],
    pause: [
      ROLE_FLAG,
      durationFlagSpec("pause --for", PAUSE_FOR_OVERFLOW_HINT),
      REASON_FLAG,
      JSON_FLAG,
    ],
    resume: [ROLE_FLAG, JSON_FLAG],
    reclaim: [DRY_RUN_FLAG, JSON_FLAG],
    restart: [JSON_FLAG],
  };
  rejectUnknownArgs(command, args, perCommandFlags[command] ?? [ROLE_FLAG]);
  await requireReadyRepo(root);
  await markerCommandCores[command](root, args);
}
