import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleDiff } from "../src/gui/gui-endpoints.js";
import { drawerEnv, drawerScope, flush, type DrawerEnv, type DrawerEnvOpts } from "./helpers/gui-drawer-scope.js";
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

interface DrawerScope {
  openRole(role: string): void;
  openRoleId(): string | null;
  loadDrawerChange(role: string): Promise<void>;
  toggleDrawerChangeStat(): void;
  drawerChangeHtml(view: unknown): string;
  drawerChangeSection(): string;
  esc(s: unknown): string;
}

/** A scope over the drawer with the given names, plus its env. */
function openDrawer(names: string[], opts: DrawerEnvOpts = {}): { scope: DrawerScope } & DrawerEnv {
  const env = drawerEnv(opts);
  return { scope: drawerScope<DrawerScope>(names, env.env), ...env };
}

/** The coloured text the section's diff pre carries: the document's patch with the trailing
 * newlines diffPre trims, split into lines, each escaped, and the added, removed and hunk
 * lines wrapped in the palette's line spans — the client's diffHtml contract restated. */
const preText = (t: { esc(s: unknown): string }, doc: string) =>
  doc.replace(/\n+$/, "").split("\n").map((line) =>
    line.startsWith("+") && !line.startsWith("+++") ? "<span class='diff-add'>" + t.esc(line) + "</span>" :
    line.startsWith("-") && !line.startsWith("---") ? "<span class='diff-del'>" + t.esc(line) + "</span>" :
    line.startsWith("@@") ? "<span class='diff-hunk'>" + t.esc(line) + "</span>" :
    t.esc(line)).join("\n");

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
