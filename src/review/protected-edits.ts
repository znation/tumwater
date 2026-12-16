import path from "node:path";
import { promptBlockOf } from "../brief/brief.js";
import { readDirTextOrEmpty } from "../files/files.js";
import { changeBaseRev, fileContentAt } from "../git/git.js";
import { briefCandidates } from "../paths.js";
import { baseRoleOf } from "../roles/runner-ids.js";
import { validateLessonsFile } from "../roles/role-notes-write.js";

/** The brief files that may carry the brief text block: the basenames of `briefCandidates`. */
const BRIEF_FILES = briefCandidates("").map((p) => path.basename(p));
/** The roles that may edit the project's standing-guidance files: PRINCIPLES.md and the
 * tracked shared-lessons store LESSONS.md (plans/shared-lessons.md "Shared design") — both
 * carry into every prompt, so neither is edited by a role that only works within one run. */
const GUIDANCE_ROLES = new Set(["director", "steward"]);

/** The deterministic gate/stage finding for a change that edits the brief text block of a brief
 * file (changed, removed, or the file deleted — a block that only moves passes); the role-
 * independent half of protectedEditReason, split out so the main watch still runs it when it
 * cannot name the tip's merging role (an unknown role is no basis for calling a PRINCIPLES.md
 * edit unauthorized, but the brief block forbids its edit for every role alike): a brief edit
 * could otherwise land on main un-watched ("Every commit is verified on main, part 1/3").
 * undefined when no brief-file change touches the block. Reads the worktree and the change's
 * baseRev (a commit or branch) like backlogStructureReason; a missing file reads as empty and
 * never throws. */
export async function briefEditReason(
  wt: string,
  baseRev: string,
  files: string[],
): Promise<string | undefined> {
  const briefs = BRIEF_FILES.filter((f) => files.includes(f));
  if (briefs.length > 0) {
    for (const file of briefs) {
      const base = promptBlockOf(await fileContentAt(wt, baseRev, file));
      if (base === null) continue;
      const head = promptBlockOf(readDirTextOrEmpty(wt, file));
      if (head !== base)
        return `${file} changes the brief between the tumwater:prompt markers — only you edit it (tumwater brief); restore the block`;
    }
  }
  return undefined;
}

/** The deterministic gate/stage finding for a change that edits what the role prompts forbid
 * editing: the brief text block of a brief file (changed, removed, or the file deleted —
 * a block that only moves passes), PRINCIPLES.md or LESSONS.md from a role other than director
 * or steward, or a LESSONS.md that does not parse or stands over the lessons store caps. undefined
 * when none happened. Reads the worktree and the change's merge-base
 * like backlogStructureReason; a missing file reads as empty and never throws. `baseRev` is the
 * change's base revision, resolved here when the caller has not resolved it already (the stage
 * check resolves it once for all of its checks). */
export async function protectedEditReason(
  wt: string,
  mainBranch: string,
  files: string[],
  role: string,
  baseRev?: string,
): Promise<string | undefined> {
  const rev = baseRev ?? (await changeBaseRev(wt, mainBranch));
  const brief = await briefEditReason(wt, rev, files);
  if (brief !== undefined) return brief;
  if (files.includes("PRINCIPLES.md") && !GUIDANCE_ROLES.has(baseRoleOf(role)))
    return `PRINCIPLES.md is edited by the ${role} role — only the director and steward roles may edit it; record an objection in PLANS.md instead and revert the edit`;
  if (files.includes("LESSONS.md") && !GUIDANCE_ROLES.has(baseRoleOf(role)))
    return `LESSONS.md is edited by the ${role} role — only the director and steward roles may edit it; record an objection in PLANS.md instead and revert the edit`;
  // The format/cap refusal runs for every role that may edit the file (and the role refusal
  // above runs first): LESSONS.md rides into every run and director prompt, so a malformed or
  // over-cap file never merges, whoever writes it.
  if (files.includes("LESSONS.md")) {
    const refusal = validateLessonsFile("LESSONS.md", readDirTextOrEmpty(wt, "LESSONS.md"));
    if (refusal !== null) return refusal;
  }
  return undefined;
}
