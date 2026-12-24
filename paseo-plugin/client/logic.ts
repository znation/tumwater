/** The client's decision logic (plans/paseo-plugin.md "Lint and compile scope"): the card
 * label maps, the question card's answer guard and RPC arguments, the status-row lookup the
 * badges and panel share, and the tone-to-color map the cards and panel share, extracted from
 * the JSX components so the main suite can import and test them with node:test. Pure and
 * import-free — structural types only, no imports at all — so the file compiles under both
 * the main tsconfig (NodeNext, no DOM lib) and the plugin's own (Bundler, react-jsx), gives
 * the client import boundary nothing to forbid, and passes the DOM audit with its comments
 * included. */

/** The workspace a question card's answer needs: the checkout directory, nothing else. */
interface ClientWorkspaceLike {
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
interface QuestionAnswerRequest {
  cwd: string;
  question: number;
  decision: string;
  title: string;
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
 * decision is trimmed here, so the component's guard is this null and nothing else. The
 * title rides through as the card displays it — the handler passes it on as the CLI's
 * `--expect-title` guard, pinning the answer to the question the card shows. */
export function questionAnswerRequest(
  question: number,
  title: string,
  decision: string,
  workspace: ClientWorkspaceLike | null,
): QuestionAnswerRequest | null {
  if (workspace === null) return null;
  const trimmed = decision.trim();
  if (trimmed === "") return null;
  return { cwd: workspace.directory, question, decision: trimmed, title };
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

/** A Lucide icon name as Paseo's `Icon` and badge slots expect it: PascalCase (`DollarSign`).
 * tumwater's CLI emits Lucide's kebab-case file names (`dollar-sign`), which Paseo draws as
 * nothing, so every icon the client passes on goes through here. A PascalCase name passes
 * through unchanged. */
export function lucideName(name: string): string {
  return name
    .split("-")
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

/** The tone a headline or meter takes: the theme's three status colors plus a neutral. */
export type PanelTone = "success" | "warning" | "danger" | "muted";

/** The theme colors a tone reads: the three status colors plus the neutral text color. The
 * theme's colors object carries more; structure is enough. */
export interface ThemeColorsLike {
  statusSuccess: string;
  statusWarning: string;
  statusDanger: string;
  foregroundMuted: string;
}

/** The theme color for a tone: each status tone reads its own color, and `muted` — the panel's
 * neutral — reads the theme's secondary text color. */
export function toneColor(colors: ThemeColorsLike, tone: PanelTone): string {
  if (tone === "success") return colors.statusSuccess;
  if (tone === "warning") return colors.statusWarning;
  if (tone === "danger") return colors.statusDanger;
  return colors.foregroundMuted;
}

/** The panel's headline for a team: a title, one sentence of detail, an icon and a tone. */
interface TeamHeadline {
  title: string;
  detail: string;
  icon: string;
  tone: PanelTone;
}

/** The fields of a status row the panel's headline and controls read. */
interface TeamRowLike {
  state: string;
  paused: boolean;
  elsewhere?: { checkout: string; branch: string } | undefined;
}

/** The headline for a status row's team state. */
export function teamHeadline(row: TeamRowLike): TeamHeadline {
  if (row.state === "running" && row.paused) {
    return {
      title: "Team paused",
      detail: "Roles finish their current run, then wait until you resume.",
      icon: "Pause",
      tone: "warning",
    };
  }
  switch (row.state) {
    case "running":
      return {
        title: "Team running",
        detail: "Roles are picking up work on this checkout.",
        icon: "Activity",
        tone: "success",
      };
    case "restarting":
      return {
        title: "Team restarting",
        detail: "The team is moving onto a new build and will be back shortly.",
        icon: "RefreshCw",
        tone: "warning",
      };
    case "elsewhere":
      return {
        title: "Running in another checkout",
        detail:
          row.elsewhere === undefined
            ? "This repository's team runs from another checkout."
            : `This repository's team runs from ${row.elsewhere.checkout} on ${row.elsewhere.branch}.`,
        icon: "ArrowUpRight",
        tone: "muted",
      };
    case "down":
      return {
        title: "Team stopped",
        detail: "Start it with tumwater start, or open a Tumwater agent on this workspace.",
        icon: "CircleStop",
        tone: "muted",
      };
    case "uninitialized":
      return {
        title: "Not set up",
        detail: "This checkout has no tumwater.json. Open a Tumwater agent here and run /init.",
        icon: "CircleDashed",
        tone: "muted",
      };
    default:
      return {
        title: "No team here",
        detail: "This workspace is not a git checkout tumwater can run on.",
        icon: "CircleOff",
        tone: "muted",
      };
  }
}

/** The team controls the panel offers for a state, in display order. A paused team offers
 * Resume in Pause's place; a stopped team can still take a test notification; a team that
 * runs elsewhere, a restarting one and a checkout with no team offer nothing. */
export function panelActions(row: TeamRowLike): Array<"pause" | "resume" | "wake" | "stop" | "abort" | "test-notify"> {
  if (row.state === "running") {
    return row.paused
      ? ["resume", "wake", "stop", "abort", "test-notify"]
      : ["pause", "wake", "stop", "abort", "test-notify"];
  }
  if (row.state === "down") return ["test-notify"];
  return [];
}

/** Today's spend as a 0–1 share of the cap (0 with no cap) and the meter's tone: success
 * below 80%, warning from 80%, danger at the cap. */
export function spendMeter(spentUsd: number, capUsd: number): { share: number; tone: PanelTone } {
  if (!(capUsd > 0)) return { share: 0, tone: "muted" };
  const share = Math.min(1, Math.max(0, spentUsd / capUsd));
  return { share, tone: share >= 1 ? "danger" : share >= 0.8 ? "warning" : "success" };
}

/** The tone a card's status takes from the state word the card carries: failures read as
 * danger, work in flight and anything waiting as warning, finished and approving words as
 * success, and anything else as muted. */
export function stateTone(state: string): PanelTone {
  const word = state.toLowerCase();
  if (/fail|error|reject|refus|abort|crash/u.test(word)) return "danger";
  if (/progress|running|queued|waiting|review|pending|working/u.test(word)) return "warning";
  if (/done|success|approve|merged|complete|pass|ok\b/u.test(word)) return "success";
  return "muted";
}

/** A dollar amount as the panel prints it: cents below $100, whole dollars from there. */
export function formatUsd(amount: number): string {
  if (amount >= 100) return `$${Math.round(amount).toLocaleString("en-US")}`;
  return `$${amount.toFixed(2)}`;
}
