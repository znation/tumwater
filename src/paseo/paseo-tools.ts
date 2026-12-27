/** The four tools the Paseo plugin hands agents opened on a team's repository by another
 * provider (plans/paseo-plugin.md "Other agents in the same repository", part 10/13): read the
 * team's state and questions, file a bug or a plan for it. The cores are the ones the CLI and
 * the dashboard use — `snapshotForStatus`, `openQuestionEntries`, `readEvents` and
 * `fileBacklogEntry` — so a tool's answer or filed entry is exactly what the human's own
 * command would have produced. */

import path from "node:path";
import { openQuestionEntries } from "../backlog/backlog.js";
import { fileBacklogEntry } from "../backlog/backlog-file-entry.js";
import { OPERATOR_FILE_KINDS } from "../backlog/backlog-write.js";
import { filingWakeFailureClause } from "../operator/operator-intent.js";
import { readEvents } from "../events/event-read.js";
import { currentBranch, repoToplevel } from "../git/git.js";
import { snapshotForStatus } from "../status/status-data.js";
import { shortSha, usd } from "../text/format.js";
import { textOr } from "../text/text.js";
import { rolledBackSentence } from "../terminal.js";

/** The tool names, in the order the plugin registers them. `PASEO_AGENT_TOOLS` is the one list
 * the context text, the CLI's `tool` subcommand and the plugin's `defineAgentTool`s all read,
 * and test/paseo-plugin.test.ts pins the plugin's names to it. */
export const PASEO_AGENT_TOOLS = [
  "tumwater_status",
  "tumwater_questions",
  "tumwater_file_bug",
  "tumwater_file_plan",
] as const;

/** One of the four tool names. */
export type PaseoAgentTool = (typeof PASEO_AGENT_TOOLS)[number];

/** Whether `name` is one of the four tool names. */
export function isPaseoAgentTool(name: string): name is PaseoAgentTool {
  return (PASEO_AGENT_TOOLS as readonly string[]).includes(name);
}

/** One tool's answer: the text for the agent, and whether the call failed (bad input, a
 * checkout without a team, a refused entry). */
interface PaseoToolResult {
  text: string;
  isError: boolean;
}

/** One input field's string value, or null when the input is not an object or the field is not
 * a string (the tool answers with its own sentence rather than throwing). */
function stringField(input: unknown, key: string): string | null {
  if (input === null || typeof input !== "object") return null;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

/** The same field passed through untouched (undefined when absent) — the file cores run their
 * own type checks, so a wrong-typed `details` answers the core's sentence, not a second copy
 * of it here. */
function rawField(input: unknown, key: string): unknown {
  if (input === null || typeof input !== "object") return undefined;
  return (input as Record<string, unknown>)[key];
}

/** `tumwater_status`'s text: the team's state, roles running, open questions and today's
 * spend from the snapshot the dashboards read, the branch from `currentBranch`, and the last
 * merges from the event log's recent merged events — a few lines. */
async function statusText(root: string): Promise<string> {
  const snap = snapshotForStatus(root);
  const branch = await currentBranch(root);
  const state = snap.running ? "running" : (snap.teamLiveness?.state ?? "down");
  const cap = snap.budget.capUsd > 0 ? ` of ${usd(snap.budget.capUsd)}` : "";
  // The ACP /status line's count, comparison and wording verbatim: the snapshot's own roles
  // rows, an unset `running` flag reading as not running.
  const running = snap.roles.filter((role) => role.running === true).length;
  const lines = [
    `Team state: ${state}${snap.paused ? " (paused)" : ""}.`,
    `Branch: ${branch ?? "(detached HEAD)"}.`,
    `Roles: ${running} of ${snap.roles.length} running.`,
    `Open questions: ${snap.questions}.`,
    `Today's spend: ${usd(snap.budget.spentUsd)}${cap}.`,
  ];
  // The merged-owner lookup's 2000-event tail (event-read.ts's mergingRoleOf; its
  // MERGED_EVENT_TAIL is module-private) — the family's precedent for finding recent merged
  // events. The reverse makes the list newest-first; for equal stamps the later-appended
  // leads (the log's order reversed), as the lookup's does.
  const merges = readEvents(root, 2000)
    .reverse()
    .filter((ev) => ev.type === "merged" && typeof ev.commit === "string")
    .slice(0, 3);
  if (merges.length === 0) lines.push("Last merges: none yet.");
  else {
    lines.push("Last merges:");
    // The Failures view's merged-row shape: the 8-character abbreviation, then the summary —
    // textOr, the event feed's one home for a torn or hand-edited field: a missing summary is read
    // as "?", never String(undefined), in the agent-facing text.
    for (const ev of merges) lines.push(`${shortSha(ev.commit)} — ${textOr(ev.summary)}`);
  }
  return lines.join("\n");
}

/** `tumwater_questions`'s text: the open questions numbered, or the one line that says there
 * are none — read-only, answering a question is the human's. */
function questionsText(root: string): string {
  const entries = openQuestionEntries(root);
  if (entries.length === 0) return "No open questions.";
  return entries.map((entry, index) => `${index + 1}. ${entry.title}`).join("\n");
}

/** The `fileBacklogEntry` outcome as a tool answer: the filed sentence, or the problem — and
 * a filing whose commit failed and rolled the file back — with `isError`. */
function filedText(
  outcome: Awaited<ReturnType<typeof fileBacklogEntry>>,
  kind: "bug" | "plan",
): PaseoToolResult {
  if (outcome.status === "problem") return { text: outcome.problem, isError: true };
  if (!outcome.committed)
    return { text: rolledBackSentence("Filing", outcome.file, "the entry is discarded; re-file it."), isError: true };
  if (outcome.wakeFailure !== undefined)
    return {
      text: `Filed a ${kind} entry "${outcome.title}" in ${outcome.file}, but ${filingWakeFailureClause(OPERATOR_FILE_KINDS[kind].role, outcome.wakeFailure)}.`,
      isError: false,
    };
  return {
    text: `Filed a ${kind} entry "${outcome.title}" in ${outcome.file}; the owning role has been woken.`,
    isError: false,
  };
}

/** Run one tool over the checkout at `cwd`: resolve the toplevel (a directory without one
 * answers the not-a-checkout sentence), then the tool's core. `input` is the parsed
 * `--input` JSON; each tool checks its own fields. */
export async function runPaseoTool(
  name: PaseoAgentTool,
  cwd: string,
  input: unknown,
): Promise<PaseoToolResult> {
  const toplevel = await repoToplevel(path.resolve(cwd));
  if (toplevel === null) return { text: `${path.resolve(cwd)} is not a git checkout`, isError: true };
  switch (name) {
    case "tumwater_status":
      return { text: await statusText(toplevel), isError: false };
    case "tumwater_questions":
      return { text: questionsText(toplevel), isError: false };
    case "tumwater_file_bug": {
      const symptom = stringField(input, "symptom");
      if (symptom === null || symptom.trim() === "")
        return { text: "tumwater_file_bug needs a string \"symptom\" field", isError: true };
      return filedText(
        await fileBacklogEntry(toplevel, "bug", symptom, rawField(input, "details")),
        "bug",
      );
    }
    case "tumwater_file_plan": {
      const title = stringField(input, "title");
      if (title === null || title.trim() === "")
        return { text: "tumwater_file_plan needs a string \"title\" field", isError: true };
      return filedText(
        await fileBacklogEntry(toplevel, "plan", title, rawField(input, "body")),
        "plan",
      );
    }
  }
}
