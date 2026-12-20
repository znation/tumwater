/** Load pieces of the dashboard's browser script into a test. The script is one blob the page
 * inlines (src/ui/gui/gui-client.ts), so its testable parts are marked regions (`// <name>:start`
 * … `// <name>:end`); clientScope runs the chosen regions in one function scope — after the
 * script's own esc() — with stand-ins for whatever else they reach (the DOM, postJson, …),
 * and hands back the names asked for. Pure regions need no stand-ins at all. */
import { GUI_CLIENT_JS } from "../../src/ui/gui/gui-client.js";

/** The source of one marked region of the served script. Exported for tests that run a
 * region alongside code outside the marked regions (the drawer blob). */
export function clientRegion(name: string): string {
  const start = GUI_CLIENT_JS.indexOf(`// ${name}:start`);
  const end = GUI_CLIENT_JS.indexOf(`// ${name}:end`);
  if (start < 0 || end < start) throw new Error(`no "${name}" region in the dashboard script`);
  return GUI_CLIENT_JS.slice(start, end);
}

/** The script's own escape function, as served. Exported for the same callers. */
export const ESC_LINE = (/^\s*const esc = .*$/m.exec(GUI_CLIENT_JS))?.[0] ?? "";

/** The script's shared server-message reader, as served — CORE_JS's serverMessage beside
 * postAction. No test imports it: the region tests that run the row-action, wake, run-act or
 * stop-control regions alone reach serverMessage through clientScope, which prepends it beside
 * ESC_LINE so the primitive is in scope exactly as the served script has it. A one-line
 * const in the source keeps this regex extract exact. */
const SERVER_MESSAGE_LINE = (/^\s*const serverMessage = .*$/m.exec(GUI_CLIENT_JS))?.[0] ?? "";

/** The script's shared title-casing helper, as served — format region's capitalize, exported
 * for the full-asset tests that run a single GUI_CLIENT_*_JS alone (which have no format
 * region in scope) and so must provide the primitive the asset's regions reach for. */
export const CAPITALIZE_LINE = (/^\s*const capitalize = .*$/m.exec(GUI_CLIENT_JS))?.[0] ?? "";

/** The script's shared whole-hour/day window-span helper, as served — format region's
 * timeSpan, exported for the same full-asset tests that run GUI_CLIENT_HISTORY_JS alone and so
 * must provide the primitive the history window phrase reaches for. */
export const TIMESPAN_LINE = (/^\s*const timeSpan = .*$/m.exec(GUI_CLIENT_JS))?.[0] ?? "";

/** The script's shared prompt-token share builder, as served — format region's promptShares, a
 * one-line const the team stats tile, the Usage report's prompt tile and the role drawer's Spend
 * row all build their "N% cached"/"N% pre-edit" shares through. The report seams run blobs with
 * no format region and inject stand-ins, so reportFormatStubs carries this served function
 * itself (evaluated here) and the shares cannot drift on a stub. */
const PROMPT_SHARES_FN: (prompt: number, cache: number, preEdit: number) => string[] = (() => {
  const line = (/^\s*const promptShares = .*$/m.exec(GUI_CLIENT_JS))?.[0];
  if (line === undefined) throw new Error("no one-line promptShares const in the dashboard script");
  return new Function(`return (${line.replace(/^\s*const promptShares = /, "").replace(/;$/, "")});`)();
})();

/** Run `regions` (in order, after esc and the serverMessage primitive) in one scope with
 * `inject` bound as free variables, and return the declarations named in `names`. */
export function clientScope<T>(regions: string[], names: string[], inject: Record<string, unknown> = {}): T {
  const code = [ESC_LINE, SERVER_MESSAGE_LINE, ...regions.map(clientRegion)].join("\n");
  const keys = Object.keys(inject);
  const run = new Function(...keys, `${code}\nreturn { ${names.join(", ")} };`) as (...args: unknown[]) => T;
  return run(...keys.map((k) => inject[k]));
}

/** One recorded ask: the path a rig posted and the body it posted. */
export interface RecordedAsk { path: string; body: unknown }

/** The payload-seam rigs' record-and-answer stand-ins, one home so their recording shape
 * cannot drift from the seam each pins: postJson records { path, body } into asks and answers
 * with state.doc — the test swaps the served document in per arm; showFlash records the
 * painted message into flashes. A rig whose state carries more (the stop-schedule rig's
 * lastStatus) passes its own object; the default state is { doc: {} }. */
export function postRecorder(state: { doc: unknown } = { doc: {} }): {
  asks: RecordedAsk[];
  flashes: string[];
  state: { doc: unknown };
  postJson: (path: string, body: unknown) => Promise<unknown>;
  showFlash: (message: string) => void;
} {
  const asks: RecordedAsk[] = [];
  const flashes: string[] = [];
  return {
    asks,
    flashes,
    state,
    postJson: async (path: string, body: unknown) => {
      asks.push({ path, body });
      return state.doc;
    },
    showFlash: (message: string) => { flashes.push(message); },
  };
}

/** The Settings view rig's region chain, in load order: the five regions every settings-view
 * rig loads, and the docs-cli tests that run a settings region (the doctor, steer-git, control-
 * action and archive cards). One list so a region added or renamed in the served script lands
 * in every rig at once. */
export const SETTINGS_REGIONS = ["panel-build", "err-message", "settings-view", "settings-cards", "format"];

/** The Settings view rig's inert stand-ins, spread under a rig's own overrides: a confirmSlot
 * that never arms (the settings-cards region builds its confirm-slot-backed cards at scope
 * build, so every rig needs one), a $ handing back an empty element, a getJson serving the
 * empty entries list — the Changed-from-defaults card's reads: a stub card and an empty list
 * let a test that does not care about the card still run its Save/Clear refetch to completion
 * — and an errorPanel that returns the title verbatim. Rigs that paint (the payload seams)
 * override $ and getJson with their own element records and path routers; write rigs add
 * postJson/showFlash; the armed-confirm rigs override confirmSlot. */
export const settingsStands: Record<string, unknown> = {
  confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
  $: () => ({ innerHTML: "", dataset: {} }),
  getJson: async () => ({ entries: [] }),
  errorPanel: (title: string) => title,
};

/** An icon() stand-in: the icon's name in a marker the assertions can find. */
export const iconStub = (name: string): string => `<i:${name}>`;

/** The sidebar seam's scope: runs the restart-button+sidebar regions and hands back
 * renderSidebar plus the panels record paintPanel writes into. fmtAgo is the one stub a
 * test varies (the age its badge assertions expect); the rest are the sidebar's fixed
 * stand-ins — identity formatters, a $ handing back an empty textContent element, and
 * no-op badge/stop renders. */
export function sidebarScope(
  fmtAgo: () => string = () => "just now",
): { renderSidebar: (d: unknown) => void; panels: Record<string, string> } {
  const panels: Record<string, string> = {};
  const { renderSidebar } = clientScope<{ renderSidebar: (d: unknown) => void }>(
    ["restart-button", "sidebar"],
    ["renderSidebar"],
    {
      offline: false,
      $: () => ({ textContent: "" }),
      plural: (n: number, word: string) => `${n} ${n === 1 ? word : word + "s"}`,
      capitalize: (s: string) => s.charAt(0).toUpperCase() + s.slice(1),
      icon: iconStub,
      shortSha: (s: string) => String(s).slice(0, 8),
      localizeInstants: (s: string) => s,
      fmtAgo,
      mergeTitle: () => "",
      paintPanel: (id: string, html: string) => { panels[id] = html; },
      renderBudgetBadge: () => {},
      renderPauseBadge: () => {},
      renderStopControl: () => {},
    },
  );
  return { renderSidebar, panels };
}

/** Shared report-test stand-ins: the trivial formatters the report/usage regions reach for, plus
 * the served promptShares (the report blob's reportSummary builds its share strings through it at
 * runtime). One home so the ~9 report-test call sites cannot drift on the stub — identity token
 * counts, two-decimal dollars, the Number(x) || 0 scalar guard, and the "<n> <one>" pluralizer. */
export const reportFormatStubs = {
  fmtTokens: (n: number) => String(n),
  fmtUsd: (n: number) => "$" + n.toFixed(2),
  num: (x: unknown) => Number(x) || 0,
  plural: (n: number, one: string) => `${n} ${one}`,
  promptShares: PROMPT_SHARES_FN,
};

/** Identity markdown stub — the renderer is not under test in the report seams. */
export const identityMarkdown = (md: string) => md;

/** The report seams' error panel: a div carrying the title verbatim. */
export const errorPanelDiv = (title: string) => "<div class='error'>" + title + "</div>";

/** The clickClosest stand-in for tests that never narrow to a target. */
export const noopClickClosest = (): null => null;

/** Shared no-op stand-ins for the report/team/history seams: recall() returns null, store()
 * and markActive() are side-effect-free. */
export const noopRecall = (): null => null;
export const noopStore = (): void => {};
export const noopMarkActive = (): void => {};

/** The `els[id] ?? null` lookup shared by the report/client tests: a stand-in for both the
 * DOM `document.getElementById` and the `$` alias, keyed by the element-record id. */
export function byId<T>(els: Record<string, T>): (id: string) => T | null {
  return (id: string) => els[id] ?? null;
}
