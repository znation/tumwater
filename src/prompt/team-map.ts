/** The `<team>` block every run and director prompt carries (Team context, part 1/2): the
 * enabled roles with one line each on what they own, and the channels work moves through. Pure
 * and derived from the roster alone — config and the catalog decide it, never the event log or
 * live state — so the block cannot drift from what the team is configured to run. */

import type { Role } from "../roles/roles.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";

/** One enabled role in the roster: the catalog or custom role, and how many parallel instances
 * it runs. The run prompt reads an instance role's count through `configuredInstances` (its unset
 * default included) and gives every other role 1. */
export interface TeamMember {
  role: Role;
  instances: number;
}

const DIRECTOR_DUTY = "routes the user's requests into PLANS.md, BUGS.md, PRINCIPLES.md and QUESTIONS.md";
const REVIEWER_DUTY = "judges every change before it merges and again after; a rejection goes back to the author role with its reasons";

const HANDOFF_LINES: readonly string[] = [
  "Work worth building: a plan under PLANS.md ## Planned. The plan role writes plans and the feature role builds them.",
  "A defect: a bug under BUGS.md ## Open, stamped with the role that found it. The bugfix role fixes it.",
  "A plan that cannot be built as written: its plan-defect note, for the plan role to rework or retire.",
  "A decision only the user can make: QUESTIONS.md ## Open. The user answers through the director.",
  "An entry that would harm the project: a Refused note. Only the user, through the director, clears it.",
  "Work in another role's lane: record it for that role in the file above. Do not do it in this run.",
  "Your levers are these files and tumwater-notes. To see what the team is doing, run tumwater-team status (each role's current entry, main's check, the merge queue) or tumwater-team runs (recent runs and their results); both only read. You cannot pause, prompt or configure another role.",
];

/** One `- <id> — <duty>` row. `you` marks the row that is the prompt's own role. */
function teamRow(id: string, instances: number, duty: string, selfId: string): string {
  const count = instances > 1 ? ` (${instances} instances in parallel)` : "";
  const you = id === selfId ? " (you)" : "";
  return `- ${id}${count}${you} — ${duty}`;
}

/** The `<team>` block for a run or the director: the lead line, the director and reviewer rows
 * fixed, then one row per roster member in roster order, then the handoff channels. `selfId` is
 * the prompt's own base role id (the director passes DIRECTOR_ROLE), and its row carries
 * ` (you)`. */
export function teamMapBlock(roster: readonly TeamMember[], selfId: string): string {
  const rows = [
    teamRow(DIRECTOR_ROLE, 1, DIRECTOR_DUTY, selfId),
    teamRow("reviewer", 1, REVIEWER_DUTY, selfId),
    ...roster.map((m) => teamRow(m.role.id, m.instances, m.role.duty, selfId)),
  ];
  return [
    "<team>",
    "The team you work on — tumwater schedules these roles, runs the merge gate, and does every git operation:",
    ...rows,
    "",
    "How work moves between roles:",
    ...HANDOFF_LINES.map((line) => `- ${line}`),
    "</team>",
  ].join("\n");
}
