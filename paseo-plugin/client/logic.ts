/** The client's decision logic (plans/paseo-plugin.md "Lint and compile scope"): the card
 * label maps, the question card's answer guard and RPC arguments, and the status-row lookup
 * the badges and panel share, extracted from the JSX components so the main suite can import
 * and test them with node:test. Pure and import-free — structural types only, no imports at
 * all — so the file compiles under both the main tsconfig (NodeNext, no DOM lib) and the
 * plugin's own (Bundler, react-jsx), gives the client import boundary nothing to forbid, and
 * passes the DOM audit with its comments included. */

/** The workspace a question card's answer needs: the checkout directory, nothing else. */
export interface ClientWorkspaceLike {
  directory: string;
}

/** A status row as the lookup and the draw rule read it: the two directory fields the match
 * compares and the state the draw rule tests. The full row carries more; structure is enough. */
export interface StatusRowLike {
  cwd: string;
  toplevel: string | null;
  state: string;
}

/** The arguments of the `tumwater.answer` RPC, with the decision already trimmed. */
export interface QuestionAnswerRequest {
  cwd: string;
  question: number;
  decision: string;
}

/** The prompt card's label: a queued prompt shows its position, any other state passes
 * through as it stands. */
export function promptCardLabel(state: string, position: number): string {
  return state === "queued" ? `queued (#${position})` : state;
}

/** The run card's state label: the wire's `in_progress` reads as `running` on the card. */
export function runCardStateLabel(state: string): string {
  return state === "in_progress" ? "running" : state;
}

/** The review card's verdict label: a null verdict is the gate still working. */
export function reviewCardVerdictLabel(verdict: string | null): string {
  return verdict === null ? "reviewing…" : verdict;
}

/** The merge card's short sha: the first eight characters of the full sha. */
export function mergeCardShortSha(sha: string): string {
  return sha.slice(0, 8);
}

/** Whether the question card's Answer control is disabled: an answered question, an in-flight
 * answer, or no workspace to answer from. */
export function questionAnswerDisabled(
  answered: boolean,
  busy: boolean,
  workspace: ClientWorkspaceLike | null,
): boolean {
  return answered || busy || workspace === null;
}

/** The `tumwater.answer` RPC arguments for a decision, or null when the answer cannot go
 * out: no workspace to send from, or a decision that is empty or only whitespace. The
 * decision is trimmed here, so the component's guard is this null and nothing else. */
export function questionAnswerRequest(
  question: number,
  decision: string,
  workspace: ClientWorkspaceLike | null,
): QuestionAnswerRequest | null {
  if (workspace === null) return null;
  const trimmed = decision.trim();
  if (trimmed === "") return null;
  return { cwd: workspace.directory, question, decision: trimmed };
}

/** The status row for a workspace directory: the row whose cwd or toplevel is that
 * directory, or undefined when no row matches. Generic so the caller keeps the row's full
 * shape — the badges read `badges`, the panel reads `dashboardUrl`. */
export function findStatusRow<T extends StatusRowLike>(
  rows: readonly T[],
  directory: string,
): T | undefined {
  return rows.find((candidate) => candidate.cwd === directory || candidate.toplevel === directory);
}

/** Whether a status row draws badges: a missing row and a `none` row draw nothing. A type
 * predicate, so a component that early-returns on it still has the row's full shape after. */
export function statusRowDrawsBadges(row: StatusRowLike | undefined): row is StatusRowLike {
  return row !== undefined && row.state !== "none";
}
