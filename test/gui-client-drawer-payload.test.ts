import { sleep } from "./helpers/wait.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleDiff } from "../src/gui/gui-endpoints.js";
import { GUI_CLIENT_DRAWER_JS } from "../src/ui/gui/gui-client-drawer.js";
import { GUI_CLIENT_DRAWER_CONFIG_JS } from "../src/ui/gui/gui-client-drawer-config.js";
import { GUI_CLIENT_DRAWER_ENTRY_JS } from "../src/ui/gui/gui-client-drawer-entry.js";
import { clientRegion, ESC_LINE, iconStub, noopClickClosest } from "./helpers/gui-client-scope.js";
import { captureJson } from "./fakes/fake-res.js";
import { makeRepo, commitIn, writeConfig } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";
import { ensureWorktree } from "../src/git/worktree.js";

// The GUI payload-seam family's role-drawer member: the documents handleDiff's ?role,
// ?role&path and ?stat=1&role forms serve (change-data.ts's collectRoleChange over a fixture
// repo's real git state) run through the role drawer's Pending change consumption paths —
// the fetch path (openRole → loadDrawerChange → toggleDrawerChangeStat over the served URLs)
// and the pure drawerChangeHtml(view) — and the painted section is asserted against the
// served document's own fields. test/gui-endpoints.test.ts pins the served document only
// against the collector's own output (a self-referential deepEquals) and a named slice, and
// test/gui-client-drawer.test.ts feeds the section hand-written literals, so a field the
// section reads (mainBranch, ahead, commits[].sha/.subject/.committedAt, uncommittedDiff,
// path) renamed or dropped in collectRoleChange would leave both green while the drawer
// paints undefined. This file joins the two halves: every assertion reads a value the served
// document carries, never a literal copied from the fixture.

interface ChangeDoc {
  role: string;
  branch: string;
  mainBranch: string;
  state: string;
  ahead: number;
  behind: number;
  commits: Array<{ sha: string; subject: string; committedAt?: number }>;
  diff: string;
  dirtyFiles: string[];
  uncommittedDiff: string;
  path?: string;
}

/** Serve one /api/diff query through the real handler — the serveDiff pattern of
 * test/gui-endpoints.test.ts — and hand back the parsed document. */
function serveDiff(root: string, query: string): Promise<{ data: unknown }> {
  return captureJson((res) => handleDiff(new URLSearchParams(query), res, root));
}

/** A ready fixture: main seeded with notes.txt, the feature worktree holding one committed
 * feature.md ("feature work") and an uncommitted notes.txt append — the server pins' own seed
 * pattern, so the served ?role=feature document carries a commit, a diff, a dirty file and an
 * uncommitted patch. */
async function readyRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "gui drawer payload");
  fs.writeFileSync(path.join(root, "notes.txt"), "seeded\n");
  commitIn(root, "seed notes.txt");
  const wt = await ensureWorktree(root, "feature", "main");
  fs.writeFileSync(path.join(wt, "feature.md"), "work\n");
  commitIn(wt, "feature work");
  fs.appendFileSync(path.join(wt, "notes.txt"), "uncommitted\n");
  return root;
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
  loadDrawerChange(role: string): Promise<void>;
  toggleDrawerChangeStat(): void;
  drawerChangeHtml(view: unknown): string;
  drawerChangeSection(): string;
  esc(s: unknown): string;
}

/** The drawerScope of test/gui-client-drawer.test.ts: the script's esc(), the real format,
 * labels, view-model and pending-table regions, and the three drawer blobs in one function
 * scope, with `inject` bound as free variables and the named declarations handed back. */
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
 * test/gui-client-drawer.test.ts, with getJson answering from `responses` (the served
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
 * renderRoleDrawer's "no longer part of the team" arm paints the Pending change section — the
 * same section the full arm paints, and the drawer's own behavior for a role status dropped. */
function openDrawer(names: string[], opts: Parameters<typeof drawerEnv>[0] = {}): { scope: DrawerScope } & ReturnType<typeof drawerEnv> {
  const env = drawerEnv(opts);
  return { scope: drawerScope(names, env.env), ...env };
}

/** The escaped text the section's diff pre carries: the document's patch with the trailing
 * newlines diffPre trims, escaped as served. */
const preText = (t: { esc(s: unknown): string }, doc: string) => t.esc(doc.replace(/\n+$/, ""));

/** The plural word the served counts paint, spelled the way format's plural does. */
const countWord = (n: number, one: string) => n + " " + one + (n === 1 ? "" : "s");

const SCOPE_NAMES = ["openRole", "openRoleId", "loadDrawerChange", "toggleDrawerChangeStat", "drawerChangeHtml", "drawerChangeSection", "esc"];

test("the drawer's fetch path paints the served ?role and ?stat=1 documents' own values", async () => {
  const root = await readyRoot();
  const ready = (await serveDiff(root, "?role=feature")).data as ChangeDoc;
  const stat = (await serveDiff(root, "?stat=1&role=feature")).data as ChangeDoc;
  // The fixture's own git state flows through the served document: the committed feature.md,
  // the uncommitted notes.txt append, and the commit's subject.
  assert.equal(ready.state, "ready");
  assert.ok(ready.ahead >= 1);
  assert.ok(ready.commits.length >= 1);
  assert.deepEqual(ready.dirtyFiles, ["notes.txt"]);
  assert.ok(ready.diff.includes("feature.md"));
  assert.ok(ready.uncommittedDiff.includes("notes.txt"));
  assert.ok(stat.diff.includes("feature.md | "), "the stat document carries the diffstat summary");

  const t = openDrawer(SCOPE_NAMES, {
    status: { roles: [] },
    responses: { "/api/diff?role=feature": ready, "/api/diff?stat=1&role=feature": stat },
  });
  t.scope.openRole("feature");
  assert.equal(t.scope.openRoleId(), "feature");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/diff?role=feature"), "the drawer fetched the role's change document");
  const meta = t.paintedFor("drawermeta");
  assert.match(meta, /Pending change/);
  // The note names the served branch, the served ahead count and the served main branch.
  assert.ok(meta.includes(t.scope.esc(ready.branch) + " · " + countWord(ready.ahead, "commit") +
    " ahead of " + t.scope.esc(ready.mainBranch) + " · " + countWord(ready.dirtyFiles.length, "uncommitted file")),
  `note does not carry the served fields: ${meta}`);
  // One commit row per served commit, each carrying that commit's sha and subject, and the
  // relative time when the document carries committedAt.
  assert.equal((meta.match(/<div class='mono clamp1'>/g) ?? []).length, ready.commits.length);
  const c0 = ready.commits[0]!;
  assert.ok(typeof c0.committedAt === "number" && c0.committedAt > 0);
  assert.match(meta, new RegExp(t.scope.esc(c0.sha) + " " + t.scope.esc(c0.subject) + " · (just now|[0-9]+[smhd] ago)"));
  // The served diff text in its diff pre, and the dirty state's Uncommitted line and
  // uncommittedDiff pre.
  assert.ok(meta.includes(preText(t.scope, ready.diff)), "the served diff does not paint");
  assert.ok(meta.includes("Uncommitted: " + t.scope.esc(ready.dirtyFiles.join(", "))));
  assert.ok(meta.includes(preText(t.scope, ready.uncommittedDiff)), "the served uncommittedDiff does not paint");

  // The stat toggle refetches and repaints: the stat document's summary through the diff pre,
  // the button flipped, the full patch gone.
  t.scope.toggleDrawerChangeStat();
  await flush();
  assert.ok(t.jsonCalls.includes("/api/diff?stat=1&role=feature"), "the toggle fetched the stat document");
  const metaStat = t.paintedFor("drawermeta");
  assert.match(metaStat, /Full patch/);
  assert.ok(metaStat.includes(preText(t.scope, stat.diff)), "the stat text does not paint");
  assert.ok(!metaStat.includes(preText(t.scope, ready.diff)), "the full patch still paints under stat");
});

test("the pure drawerChangeHtml paints the served path-scoped documents", async () => {
  const root = await readyRoot();
  const scoped = (await serveDiff(root, "?role=feature&path=notes.txt")).data as ChangeDoc;
  const quiet = (await serveDiff(root, "?role=feature&path=nothing.txt")).data as ChangeDoc;
  assert.equal(scoped.state, "ready");
  assert.equal(scoped.path, "notes.txt");
  assert.deepEqual(scoped.commits, [], "the committed feature.md is outside the notes.txt scope");
  assert.deepEqual(scoped.dirtyFiles, ["notes.txt"]);
  assert.equal(quiet.state, "ready");
  assert.equal(quiet.path, "nothing.txt");
  assert.deepEqual(quiet.commits, []);
  assert.deepEqual(quiet.dirtyFiles, []);

  const t = openDrawer(SCOPE_NAMES);
  // The scoped document with work: the "limited to <path>" wording, the Uncommitted line and
  // the uncommittedDiff pre, all from the document's own fields.
  const html = t.scope.drawerChangeHtml(scoped);
  assert.ok(html.includes("limited to " + t.scope.esc(scoped.path!)), "the scoped wording is missing");
  assert.ok(html.includes("Uncommitted: " + t.scope.esc(scoped.dirtyFiles.join(", "))));
  assert.ok(html.includes(preText(t.scope, scoped.uncommittedDiff)));
  // The scoped document with no commits and no dirty files: the no-pending sentence.
  const quietHtml = t.scope.drawerChangeHtml(quiet);
  assert.ok(quietHtml.includes("No pending change to " + t.scope.esc(quiet.path!) + "."), `no-pending sentence missing: ${quietHtml}`);
});

test("the served absent and no-base documents paint their degraded sentences", async () => {
  const root = await readyRoot();
  // qa is a valid id whose worktree was never created: the absent document.
  const absent = (await serveDiff(root, "?role=qa")).data as ChangeDoc;
  assert.equal(absent.state, "absent");
  const t = openDrawer(SCOPE_NAMES);
  assert.ok(t.scope.drawerChangeHtml(absent).includes("No workspace yet — this role has not run."));

  // A team pointed off a main branch that does not exist: the no-base document.
  const noBaseRoot = makeRepo();
  await initProject(noBaseRoot, "gui drawer payload no-base");
  writeConfig(noBaseRoot, { baseBranch: "no-such-base" });
  const noBase = (await serveDiff(noBaseRoot, "?role=feature")).data as ChangeDoc;
  assert.equal(noBase.state, "no-base");
  assert.equal(noBase.mainBranch, "no-such-base");
  const phrase = t.scope.drawerChangeHtml(noBase);
  assert.ok(phrase.includes("Main branch " + t.scope.esc(noBase.mainBranch) + " does not exist"),
    `the sentence does not carry the document's own main branch: ${phrase}`);
});
