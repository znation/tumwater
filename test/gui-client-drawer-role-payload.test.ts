import { sleep } from "./helpers/wait.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleRole } from "../src/gui/gui-endpoints.js";
import { GUI_CLIENT_DRAWER_JS } from "../src/ui/gui/gui-client-drawer.js";
import { GUI_CLIENT_DRAWER_CONFIG_JS } from "../src/ui/gui/gui-client-drawer-config.js";
import { GUI_CLIENT_DRAWER_ENTRY_JS } from "../src/ui/gui/gui-client-drawer-entry.js";
import { clientRegion, ESC_LINE, iconStub, noopClickClosest } from "./helpers/gui-client-scope.js";
import { captureJson } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";
import { roleEvent, writeEvents } from "./fixtures/log-fixtures.js";
import { roleInboxDir, roleLessonsPath, roleNotesPath } from "../src/paths.js";
import { notBeforeMarker } from "../src/inbox/prompt-not-before.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";

// The GUI payload-seam family's drawer-notes member: the /api/role document handleRole serves
// (rolePayload over a seeded temp repo — the role's notes file, its lessons store, its inbox's
// deliverable and deferred prompts, and its run_end spend) run through the role drawer's real
// fetch path — openRole → loadDrawerRole over the drawerScope/drawerEnv/openDrawer rig of
// test/gui-client-drawer-payload.test.ts — into the #drawerrole panel's Notes panel and its
// Configuration section, and every assertion reads a value the served document carries.
// The two existing pins each cover one half: test/gui-endpoints.test.ts's handleRole pin
// compares the served notes and nextPrompt against rolePayload's own collection for the same
// root (a field rename moves both sides together and stays green), and
// test/gui-client-drawer.test.ts feeds the section hand-written "/api/role?role=clean" literals.
// This file joins the halves, so renaming `notes`, `lessons`, `lessonsUsage`, `deferredInbox`,
// `inboxCount` or `usage` in the payload, or the "/api/role?role=" path string loadDrawerRole
// builds, reddens this file instead of silently degrading the drawer's notes and configuration
// surfaces.

/** The seeded note's text: multi-line, with characters esc() must escape, so the painted pre
 * proves both the join and the escaping. */
const NOTES_TEXT = "the cleaner sweeps first & marks <second>\nthird line — tail\n";

/** The seeded lessons store: the next-id marker plus two bullet lines in the store's
 * "- L<id> (YYYY-MM-DD): text" format — the format parseRoleLessons reads and lessonRowHtml's
 * line regex expects. */
const LESSONS_STORE =
  "<!-- next: L3 -->\n" +
  "- L1 (2026-12-16): first lesson & <tagged>\n" +
  "- L2 (2026-12-16): second lesson\n";

/** The served usage the one seeded run_end event carries. */
const RUN_TOKENS = 1234;
const RUN_COST_USD = 0.75;

/** The seeded repo: an initialized project whose clean role carries a notes file, a two-lesson
 * store, one deliverable and one not-before-deferred inbox prompt, and one clean run_end event
 * with tokens and cost — the fixture rolePayload's every read finds populated. */
async function seededRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "gui drawer role payload");
  writeFileDeep(roleNotesPath(root, "clean"), NOTES_TEXT);
  writeFileDeep(roleLessonsPath(root, "clean"), LESSONS_STORE);
  const inbox = roleInboxDir(root, "clean");
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, "a.md"), "a deliverable prompt\n");
  fs.writeFileSync(path.join(inbox, "b.md"), notBeforeMarker(Date.now() + 60_000) + "a deferred prompt\n");
  writeEvents(root, [
    roleEvent(Date.now() - 60_000, "clean", {
      type: "run_end", run: 1, result: "changed", tokens: RUN_TOKENS, costUsd: RUN_COST_USD,
    }),
  ]);
  return root;
}

/** Serve the bare ?role=clean document through the real handler — the serveRole pattern of
 * test/gui-endpoints.test.ts — and hand back the parsed document. */
function serveRole(root: string, query: string): Promise<{ captured: { status?: number }; data: unknown }> {
  return captureJson((res) => handleRole(new URLSearchParams(query), res, root));
}

/** The served document's fields the drawer's Notes panel and Configuration section read. */
interface RoleDoc {
  id: string;
  notes: string | null;
  noteSavedAt: number | null;
  noteBytes: number | null;
  lessons: string | null;
  lessonsUsage: { lessons: number; bytes: number } | null;
  nextPrompt: string | null;
  deferredInbox: { count: number; nextAt: number } | null;
  inboxCount: number;
  usage: { tokens: number; costUsd: number } | null;
  dailyCap: unknown;
}

interface FakeEl {
  innerHTML: string;
  textContent: string;
  hidden: boolean;
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  listeners: Record<string, (ev?: unknown) => void>;
  addEventListener(type: string, fn: (ev?: unknown) => void): void;
}

interface DrawerScope {
  openRole(role: string): void;
  openRoleId(): string | null;
  esc(s: unknown): string;
  fmtUsd(n: number): string;
  fmtTokens(n: number): string;
}

/** The drawerScope of test/gui-client-drawer-payload.test.ts: the script's esc(), the real
 * format, labels, view-model and pending-table regions, and the three drawer blobs in one
 * function scope, with `inject` bound as free variables and the named declarations handed back. */
function drawerScope(names: string[], inject: Record<string, unknown>): DrawerScope {
  const keys = Object.keys(inject);
  const code = [ESC_LINE, clientRegion("format"), clientRegion("labels"), clientRegion("view-model"), clientRegion("pending-table"), GUI_CLIENT_DRAWER_JS, GUI_CLIENT_DRAWER_ENTRY_JS, GUI_CLIENT_DRAWER_CONFIG_JS,
    `return { ${names.join(", ")} };`].join("\n");
  const run = new Function(...keys, code) as (...args: unknown[]) => DrawerScope;
  return run(...keys.map((k) => inject[k]));
}

/** Let the blob's fire-and-forget async loads settle. */
const flush = async () => {
  await sleep(0);
  await sleep(0);
};

/** The DOM stand-ins, paint recorder, hash log, and fetch recorder — the drawerEnv of
 * test/gui-client-drawer-payload.test.ts, with getJson answering from `responses` (the served
 * documents, keyed by the exact URL the drawer fetches) and inert defaults for the rest. */
function drawerEnv(opts: { status?: object | null; responses?: Record<string, unknown> } = {}) {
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
    scheduledWakesFor: (l: { role: string; instanceOf?: string }, d: { scheduledWake?: { atMs: number; roles: string[] }; scheduledWakes?: Array<{ atMs: number; roles: string[] }> }) =>
      (d.scheduledWakes ?? (d.scheduledWake ? [d.scheduledWake] : [])).filter(
        (w) => w.atMs > Date.now() && (w.roles.includes(l.role) || (l.instanceOf && w.roles.includes(l.instanceOf))),
      ),
    clickClosest: noopClickClosest,
    rowAction: () => {},
    renderMarkdown: (md: string) => `<md>${md}</md>`,
    errorPanel: (title: string) => `<err>${title}</err>`,
    getJson: (url: string) => {
      jsonCalls.push(url);
      const d = responses[url];
      return Promise.resolve(d ?? (url.includes("/api/transcript") ? { lines: [] } : url.includes("/api/history") ? { rows: [] } : {}));
    },
    pollSignal: () => null,
  };
  const paintedFor = (id: string): string => [...painted].reverse().find(([i]) => i === id)?.[1] ?? "";
  return { env, painted, paintedFor, historyLog, jsonCalls, el };
}

/** A scope over the drawer with the given names, plus its env. The status names no role, so
 * renderRoleDrawer's "no longer part of the team" arm paints the Notes panel — the same
 * drawerRoleSection the full arm paints, and the drawer's own behavior for a role status
 * dropped. */
function openDrawer(names: string[], opts: Parameters<typeof drawerEnv>[0] = {}): { scope: DrawerScope } & ReturnType<typeof drawerEnv> {
  const env = drawerEnv(opts);
  return { scope: drawerScope(names, env.env), ...env };
}

const SCOPE_NAMES = ["openRole", "openRoleId", "esc", "fmtUsd", "fmtTokens"];

test("the drawer's Notes panel and Configuration section paint the served /api/role document's own values", async () => {
  const root = await seededRoot();
  const { captured, data } = await serveRole(root, "?role=clean");
  assert.equal(captured.status, 200);
  const doc = data as RoleDoc;

  // Shape sanity on the served document, named per field: every figure the assertions below
  // read is the document's own, tied to the seed — a rename or drop here reddens before the
  // paint is even judged.
  assert.equal(doc.id, "clean");
  assert.equal(typeof doc.notes, "string");
  assert.equal(doc.notes, NOTES_TEXT, "the served notes are the seeded file's text");
  assert.equal(doc.noteBytes, Buffer.byteLength(NOTES_TEXT, "utf8"));
  assert.equal(typeof doc.lessons, "string");
  const lessonLines = (doc.lessons ?? "").split("\n").filter((l) => l !== "");
  assert.equal(lessonLines.length, 2, "the served lessons carry both seeded bullet lines");
  assert.match(lessonLines[0] ?? "", /^- L1 \(2026-12-16\): first lesson & <tagged> \(\d+ bytes\)$/);
  assert.match(lessonLines[1] ?? "", /^- L2 \(2026-12-16\): second lesson \(\d+ bytes\)$/);
  const { lessons: lessonCount, bytes: lessonBytes } = doc.lessonsUsage ?? { lessons: 0, bytes: 0 };
  assert.ok(Number.isInteger(lessonCount) && lessonCount === 2, "the served store usage counts both lessons");
  assert.ok(Number.isInteger(lessonBytes) && lessonBytes > 0, "the served store usage carries the rendered file's bytes");
  assert.equal(typeof doc.nextPrompt, "string");
  assert.ok((doc.nextPrompt ?? "").trim() !== "", "the preview assembles the role's charter prompt");
  assert.ok(doc.deferredInbox?.count === 1 && Number.isFinite(doc.deferredInbox?.nextAt));
  assert.equal(doc.inboxCount, 1, "only the deliverable prompt counts; the deferred one does not");
  assert.ok(doc.usage?.tokens === RUN_TOKENS && doc.usage?.costUsd === RUN_COST_USD);
  assert.ok(doc.dailyCap == null, "the seeded role carries no daily cap");

  // Paint through the drawer's real fetch path: openRole fires loadDrawerRole, whose
  // getJson("/api/role?role=clean") the stand-in answers with the served document; the ok
  // wrap's repaint reaches drawerRoleSection, which paints #drawerrole — Notes panel and
  // Configuration section together.
  const t = openDrawer(SCOPE_NAMES, {
    status: { roles: [] },
    responses: { "/api/role?role=clean": doc },
  });
  t.scope.openRole("clean");
  assert.equal(t.scope.openRoleId(), "clean");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/role?role=clean"), "the drawer fetched the role document at the exact URL");
  const panel = t.paintedFor("drawerrole");
  assert.ok(panel !== "", "the role panel painted");
  assert.ok(!panel.includes("Loading…"), "the panel left its loading arm");
  assert.ok(!panel.includes("Notes and prompt unavailable"), "the panel is not the error arm");
  assert.ok(!panel.includes("No notes yet."), "the served note does not degrade to the empty arm");

  // The Notes panel: the served notes text escaped inside its pre (the raw "& marks <second>"
  // never paints), the served byte figure in its Note line, both served lesson lines under the
  // Lessons head, the served count and bytes in the store line, the served next prompt inside
  // the disclosure, and the served deferred count in the deferred line.
  assert.ok(panel.includes("<pre class='mono'>" + t.scope.esc(doc.notes!) + "</pre>"), "the served notes text does not paint escaped");
  assert.ok(!panel.includes("& marks <second>"), "the notes text paints unescaped");
  assert.match(panel, new RegExp("Note: " + doc.noteBytes + " of \\d+ bytes"));
  assert.ok(panel.includes("<h3>Lessons</h3>"), "the Lessons head is missing");
  for (const line of lessonLines) {
    assert.ok(panel.includes(t.scope.esc(line)), `the served lesson line does not paint: ${line}`);
  }
  assert.ok(!panel.includes("& <tagged>"), "a lesson line paints unescaped");
  assert.match(panel, new RegExp("Lessons store: " + doc.lessonsUsage!.lessons + " of \\d+ lessons, " + doc.lessonsUsage!.bytes + " of \\d+ bytes"));
  assert.ok(panel.includes("<summary>Next run's prompt</summary>"), "the next-prompt disclosure is missing");
  assert.ok(panel.includes("<pre class='mono'>" + t.scope.esc(doc.nextPrompt!) + "</pre>"), "the served next prompt does not paint");
  assert.ok(panel.includes(doc.deferredInbox!.count + " deferred — the next one delivers in "), "the served deferred count does not paint");

  // The Configuration section: the served inbox count in its Queued prompts row, the served
  // cost and token figures in its Spend row, the always-present Model overrides row at the
  // "no overrides" body, and the always-present Daily cap row at the served no-cap body.
  assert.ok(panel.includes("<h3>Configuration</h3>"), "the Configuration section is missing");
  assert.ok(panel.includes("<dt>Queued prompts</dt><dd title='" + doc.inboxCount + "'>" + doc.inboxCount + "</dd>"), "the served inbox count does not paint");
  const spend = t.scope.fmtUsd(doc.usage!.costUsd) + " · " + t.scope.fmtTokens(doc.usage!.tokens) + " tokens";
  assert.ok(panel.includes("<dt>Spend</dt>"), "the Spend row is missing");
  assert.ok(panel.includes(spend), `the served cost and token figures do not paint: ${spend}`);
  assert.ok(panel.includes("<dt>Model overrides</dt><dd title='no overrides'>no overrides"), "the Model overrides row is missing or not at its no-overrides body");
  assert.ok(panel.includes("<dt>Daily cap</dt><dd title='no cap'>no cap"), "the Daily cap row is missing");
});
