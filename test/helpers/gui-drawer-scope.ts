/** The drawer test rig, one home for the five drawer test files (gui-client-drawer and the
 * payload-seam family): the script's esc() plus the real format, labels, view-model and
 * pending-table regions and the three drawer blobs run in one function scope, with the DOM
 * stand-ins, paint recorder, hash log, and fetch recorder the drawer reaches for injected as
 * free variables. Each caller keeps its own scope interface (the names it asks for) and a
 * typed openDrawer wrapper over drawerEnv + drawerScope. */
import { sleep } from "./wait.js";
import { GUI_CLIENT_DRAWER_JS } from "../../src/ui/gui/gui-client-drawer.js";
import { GUI_CLIENT_DRAWER_CONFIG_JS } from "../../src/ui/gui/gui-client-drawer-config.js";
import { GUI_CLIENT_DRAWER_ENTRY_JS } from "../../src/ui/gui/gui-client-drawer-entry.js";
import { clientRegion, ESC_LINE, iconStub, noopClickClosest } from "./gui-client-scope.js";

/** One DOM stand-in element: the fields the drawer's paints and the drawerhead's scroll
 * checks read, plus the listener map the toggle tests fire through. */
export interface FakeEl {
  innerHTML: string;
  textContent: string;
  hidden: boolean;
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  listeners: Record<string, (ev?: unknown) => void>;
  addEventListener(type: string, fn: (ev?: unknown) => void): void;
}

/** What one drawerEnv run accepts: `status` is the lastStatus the drawer paints from,
 * `responses` maps the getJson path each async load calls to its payload, `overrides`
 * replaces any injected stand-in for a test that varies one. */
export interface DrawerEnvOpts {
  status?: object | null;
  responses?: Record<string, unknown>;
  overrides?: Record<string, unknown>;
}

/** Run the drawer blob after the script's own esc() and the real format and view-model
 * regions, with `inject` bound as free variables, and hand back the names asked for —
 * typed as the caller's own scope interface. */
export function drawerScope<S>(names: string[], inject: Record<string, unknown>): S {
  const keys = Object.keys(inject);
  const code = [ESC_LINE, clientRegion("format"), clientRegion("labels"), clientRegion("view-model"), clientRegion("pending-table"), GUI_CLIENT_DRAWER_JS, GUI_CLIENT_DRAWER_ENTRY_JS, GUI_CLIENT_DRAWER_CONFIG_JS,
    `return { ${names.join(", ")} };`].join("\n");
  const run = new Function(...keys, code) as (...args: unknown[]) => S;
  return run(...keys.map((k) => inject[k]));
}

/** Let the blob's fire-and-forget async loads (runs, transcript, entry) settle. */
export const flush = async (): Promise<void> => {
  await sleep(0);
  await sleep(0);
};

/** The DOM stand-ins, paint recorder, hash log, and fetch recorder one drawer test runs
 * against. `responses` maps the getJson path each async load calls to its payload; unknown
 * paths answer the inert defaults the drawer's own loads tolerate (empty transcript lines,
 * empty history rows, empty object). */
export function drawerEnv(opts: DrawerEnvOpts = {}) {
  const els = new Map<string, FakeEl>();
  const el = (id: string): FakeEl => {
    let node = els.get(id);
    if (!node) {
      node = {
        innerHTML: "", textContent: "", hidden: true, scrollTop: 0, clientHeight: 100, scrollHeight: 100,
        listeners: {},
        addEventListener(type, fn) { node!.listeners[type] = fn; },
      };
      els.set(id, node);
    }
    return node;
  };
  const painted: Array<[string, string]> = [];
  const lastPaint: Record<string, string> = {};
  const historyLog: string[] = [];
  const jsonCalls: string[] = [];
  const responses = opts.responses ?? {};
  const location = { hash: "" };
  const env: Record<string, unknown> = {
    $: el,
    lastPaint,
    paintPanel: (id: string, html: string): boolean => {
      if (lastPaint[id] === html) return false;
      lastPaint[id] = html;
      painted.push([id, html]);
      el(id).innerHTML = html;
      return true;
    },
    lastStatus: opts.status ?? null,
    renderTeam: () => {},
    location,
    history: {
      replaceState(_s: unknown, _t: string, hash: string) { historyLog.push(hash); location.hash = hash; },
    },
    activeView: "team",
    pill: (info: { tone: string; label: string }) => `<pill ${info.tone}:${info.label}>`,
    icon: iconStub,
    abortConfirming: () => false,
    disableConfirming: () => false,
    confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
    // The real editSlot factory lives in the roles splice, which this scope does not load, so a
    // working stand-in: one open draft per slot, start/stop repainting through the repaint it is
    // handed (the drawer's repaintDrawerRole), close clearing silently.
    editSlot: (repaint: () => void) => {
      let draft: { role: string } | null = null;
      return {
        get: () => draft,
        roleIs: (role: string) => Boolean(draft?.role === role),
        start(fields: { role: string }) { draft = fields; repaint(); },
        stop() { draft = null; repaint(); },
        close() { draft = null; },
      };
    },
    rolePauseMenuOpen: () => false,
    ROLE_PAUSE_CHOICES: [[3600, "1h"]],
    roleWakeMenuOpen: () => false,
    ROLE_WAKE_CHOICES: [[1800, "30m"], [3600, "1h"]],
    phaseDetail: () => "phase detail",
    // Mirrors the real helper: an instance row also matches a wake naming its base role.
    scheduledWakesFor: (l: { role: string; instanceOf?: string }, d: { scheduledWake?: { atMs: number; roles: string[] }; scheduledWakes?: Array<{ atMs: number; roles: string[] }> }) =>
      (d.scheduledWakes ?? (d.scheduledWake ? [d.scheduledWake] : [])).filter(
        (w) => w.atMs > Date.now() && (w.roles.includes(l.role) || (l.instanceOf && w.roles.includes(l.instanceOf))),
      ),
    clickClosest: noopClickClosest,
    rowAction: () => {},
    renderMarkdown: (md: string) => `<md>${md}</md>`,
    errorPanel: (title: string) => `<err>${title}</err>`,
    getJson: (path: string) => {
      jsonCalls.push(path);
      const d = responses[path];
      return Promise.resolve(d ?? (path.includes("/api/transcript") ? { lines: [] } : path.includes("/api/history") ? { rows: [] } : {}));
    },
    pollSignal: () => null,
    ...(opts.overrides ?? {}),
  };
  const paintedFor = (id: string): string => [...painted].reverse().find(([i]) => i === id)?.[1] ?? "";
  return { env, painted, paintedFor, historyLog, jsonCalls, el };
}

/** What one drawerEnv run hands back: the injected env plus the paint, hash, fetch and
 * element recorders to assert against. */
export type DrawerEnv = ReturnType<typeof drawerEnv>;
