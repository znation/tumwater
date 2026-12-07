/** The tail team alerts: a stopped tumwater. One of the per-domain builders split out of
 * src/ui/team-alerts.ts; the shared types and wording helpers live in team-alert-shared.ts. */

import type { TeamAlert } from "./team-alert-shared.js";
import type { StatusSnapshot } from "../status/status-types.js";
import type { OrphanAlert } from "./status-payload.js";
import { elsewhereRefusal, restartingRefusal, type TeamLiveness } from "../team/team-liveness.js";
import { plural } from "../text/phrases.js";

interface TailAlertsInput {
  snap: Pick<StatusSnapshot, "running">;
  orphans: OrphanAlert | null;
  /** The teamLiveness(root) reading the caller made beside its snapshot read: when the team is
   * elsewhere or restarting, the stopped banner is replaced by the start guard's own refusal
   * sentence. Optional so a caller that holds no reading (a test exercising only the other
   * arms) keeps today's stopped banner. */
  liveness?: TeamLiveness | null;
}

function pushStoppedAlert(out: TeamAlert[], snap: TailAlertsInput["snap"], liveness: TeamLiveness | null): void {
  if (snap.running) return;
  if (liveness?.state === "elsewhere" || liveness?.state === "restarting") {
    // The banner's twin of the start guard's refusal: the same sentence `tumwater start` prints
    // (elsewhereRefusal / restartingRefusal, the single homes those refusals share), keyed on the
    // lease state, with no actions — there is no command here to copy.
    out.push({
      key: liveness.state,
      tone: "gray",
      title: liveness.state === "elsewhere" ? elsewhereRefusal(liveness) : restartingRefusal(liveness),
      detail:
        liveness.state === "elsewhere"
          ? "The team runs in another checkout of this repository; this checkout holds none."
          : "This checkout's team is between builds of itself; the dashboard picks the new one up on its own.",
      actions: [],
    });
    return;
  }
  // No live lease: today's stopped banner, byte-unchanged — `tumwater start` here is advice.
  out.push({
    key: "stopped",
    tone: "gray",
    title: "tumwater is not running — start it with `tumwater start`",
    detail: "Start it with tumwater start in the project directory; the dashboards pick it up on their own.",
    actions: [{ label: "Copy the command", act: "copy", arg: "tumwater start" }],
  });
}

function pushOrphansAlert(out: TeamAlert[], orphans: OrphanAlert | null): void {
  // Orphaned worktree processes — the always-on twin of the doctor's `orphans` row
  // (doctor-orphans.ts checkOrphans): a detected orphan holds no lock, writes no event and
  // touches no state file, so nothing else on the always-on surfaces names it until an operator
  // runs `tumwater doctor`, and it then burns CPU for days unnoticed. alert-feeds.ts's
  // getOrphanAlert feeds it the doctor's own orphanFailDetail sentence and count, so the alert
  // and the row cannot drift on the trigger, the cpu, or the remediation. The caller passes the
  // GATED value (alert-feeds.ts's orphanAlertVisible), so this banner shows only for leaks the
  // team's own sweep has not cleared — a stopped team, or a listed set older than two sweeps —
  // never for a leak the running team is on the case for.
  if (orphans) {
    out.push({
      key: "orphans",
      tone: "amber",
      title: `${plural(orphans.count, "orphaned process is", "orphaned processes are")} burning CPU (PPID 1)`,
      detail: orphans.detail,
      actions: [],
    });
  }
}

/** The tail alerts: a stopped team — as the start guard's own refusal sentence when the
 * repository's lease says the team is elsewhere or restarting, else as the stopped banner.
 * Extracted from teamAlerts
 * (part 5/5 of the teamAlerts split) so the shared module stays small; the input names exactly
 * the fields this run reads. The caller pushes the returned alerts at the position this run
 * used to occupy, so the emitted key order is unchanged. */
export function buildTailAlerts(input: TailAlertsInput): TeamAlert[] {
  const out: TeamAlert[] = [];
  const { snap, orphans } = input;
  pushOrphansAlert(out, orphans);
  pushStoppedAlert(out, snap, input.liveness ?? null);
  return out;
}
