/** The renderer behind `tumwater diff` — the operator-facing text for the change views the
 * collector (change-data.ts, beside src/report/report-data.ts and history-data.ts) gathers: one
 * role's pending work (`--role <id>`) and the team-wide roster (no --role). Pure function of the
 * collected view — no I/O, no clock reads. */

import { joinOr } from "../text/format.js";
import { humanAgo } from "../text/datetime.js";
import { plural } from "../text/phrases.js";
import type { ChangeOverlapsView, TeamChangeView, RoleChangeView, RoleChangesView } from "./change-data.js";

/** The work-summary phrase both change views open their work lines with — `N commits ahead
 * of <main>` plus `, K commits behind` when the branch lags main, plus `, M uncommitted
 * files` when the worktree is dirty (each count through plural, so the singular/plural
 * wording the tests pin cannot drift between the team roster and the per-role header).
 * Exactly two call sites: renderTeamChange's per-role line and renderRoleChange's header line. */
function workSummary(
  ahead: number,
  behind: number,
  mainBranch: string,
  dirtyFiles: string[],
): string {
  return (
    `${plural(ahead, "commit")} ahead of ${mainBranch}` +
    (behind > 0 ? `, ${plural(behind, "commit")} behind` : "") +
    (dirtyFiles.length > 0 ? `, ${plural(dirtyFiles.length, "uncommitted file")}` : "")
  );
}

/** The one-line phrase a change view prints when the resolved main branch is absent — shared
 * by the roster, the per-role view, the list of roles, and the overlaps view so the operator
 * wording the tests pin cannot drift between them (the workSummary precedent). */
function mainMissingPhrase(mainBranch: string): string {
  return `main branch ${mainBranch} does not exist`;
}

/** True when a team-wide roster is all no-base (every role found the same missing main branch)
 * and holds at least one role, so it opens with the single baseline phrase instead of a column
 * of per-role "does not exist" lines. */
function allRolesNoBase(roles: readonly { state: string }[]): boolean {
  return roles.length > 0 && roles.every((r) => r.state === "no-base");
}

/** Render the roster as the operator-facing text `tumwater diff` (no --role) prints: one
 * line per role that holds pending work, in roster order; roles with no worktree and roles
 * holding nothing are skipped. Every entry no-base means the baseline itself is gone — the
 * per-role view's line says so, team-wide, exit 0 like every other degraded case. */
export function renderTeamChange(view: TeamChangeView): string {
  if (allRolesNoBase(view.roles)) return mainMissingPhrase(view.mainBranch);
  const lines = view.roles
    .filter((r) => r.state !== "no-base" && (r.ahead > 0 || r.dirtyFiles.length > 0))
    .map((r) => `${r.role}: ${workSummary(r.ahead, r.behind, view.mainBranch, r.dirtyFiles)}`);
  return joinOr(lines, "\n", "no pending changes");
}

/** Render the view as the operator-facing text `tumwater diff --role <id>` prints. */
export function renderRoleChange(view: RoleChangeView, now?: number): string {
  if (view.state === "absent") return `no worktree for ${view.role}`;
  if (view.state === "no-base") return mainMissingPhrase(view.mainBranch);
  if (view.path !== undefined && view.commits.length === 0 && view.dirtyFiles.length === 0) {
    return `no pending change to ${view.path} for ${view.role}`;
  }
  if (view.ahead === 0 && view.dirtyFiles.length === 0) return `no pending change for ${view.role}`;
  const lines = [
    `${view.role}: ${view.branch}, ${workSummary(view.ahead, view.behind, view.mainBranch, view.dirtyFiles)}` +
      (view.path === undefined ? "" : `; limited to ${view.path}`),
  ];
  for (const c of view.commits) lines.push(`${c.sha} ${c.subject}` + ageSuffix(c, now));
  if (view.diff) lines.push("", view.diff.trimEnd());
  if (view.dirtyFiles.length > 0) {
    lines.push("", `uncommitted (${plural(view.dirtyFiles.length, "file")}): ${view.dirtyFiles.join(", ")}`);
    if (view.uncommittedDiff) lines.push("", view.uncommittedDiff.trimEnd());
  }
  return lines.join("\n");
}

/** Render several roles' views in the listed order, a blank line apart; every block opens with
 * its role's name, so the blank line separates them. */
export function renderRoleChanges(view: RoleChangesView, now?: number): string {
  if (allRolesNoBase(view.roles)) return mainMissingPhrase(view.mainBranch);
  return view.roles.map((r) => renderRoleChange(r, now)).join("\n\n");
}

/** The ` · <age>` suffix a commit line carries when the commit has a readable committer time
 * and the render has a clock; empty otherwise, so the line stays byte-identical to today. */
function ageSuffix(c: { committedAt?: number }, now: number | undefined): string {
  return now !== undefined && c.committedAt !== undefined && Number.isFinite(c.committedAt) && Number.isFinite(now)
    ? ` · ${humanAgo(c.committedAt, now)}`
    : "";
}

/** Render the overlaps view as the operator-facing text `tumwater diff --overlaps` prints:
 * one `<path>: <role>, <role>` line per shared file. `scope` is the `--role` list the view was
 * narrowed to and `path` the `--path` it was narrowed to; they only change the empty-list
 * wording. */
export function renderChangeOverlaps(view: ChangeOverlapsView, scope?: string[], path?: string): string {
  if (view.state === "no-base") return mainMissingPhrase(view.mainBranch);
  if (view.overlaps.length === 0 && path !== undefined) {
    return scope !== undefined
      ? `no file under ${path} held by ${scope.join(", ")} is touched by another pending change`
      : `no file under ${path} is touched by two pending changes`;
  }
  if (view.overlaps.length === 0 && scope !== undefined) {
    return `no file held by ${scope.join(", ")} is touched by another pending change`;
  }
  if (view.overlaps.length === 0) return "no file is touched by two pending changes";
  return view.overlaps.map((o) => `${o.path}: ${o.roles.join(", ")}`).join("\n");
}
