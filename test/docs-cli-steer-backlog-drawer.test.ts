// Pins docs/cli.md's "Steer the project" table row's dashboard-drawer and New-form segment —
// the drawer's release/top/bottom/cancel/retire/edit twins with their click shapes and
// still-held notes, and the New form's optional markdown body — to the code that emits them,
// so a changed button shape, confirm rule, note or filing behavior breaks a named case
// instead of silently stale-ing the doc. Handlers measured: handleBacklogRelease,
// handleBacklogTop, handleBacklogBottom, handleBacklogCancel, handleBacklogRetire,
// handleBacklogEdit and handleBacklogFile in src/gui/gui-backlog-commands.ts (wired in
// src/gui/gui-routes.ts as POST /api/backlog-release/top/bottom/cancel/retire/edit/file),
// over the domain cores tryReleaseEntry, tryMoveEntryToTop, tryMoveEntryToBottom,
// tryCancelEntry, tryRetirePlan/tryRetireBug, tryEditEntry and fileBacklogEntry, each
// committing through commitOperatorBacklogEdit in src/backlog/backlog-commit.ts under
// stampedSubject in src/run/commit-message.ts; the two-click confirm dispatch — the
// entry-cancel, entry-retire and entry-edit-save branches of the run-act region in
// src/ui/gui/gui-client-run-act.ts over the entryCancel/entryRetire confirm slots in
// src/ui/gui/gui-client-drawer-entry.ts; and the New form's save POST (backlognew's
// title/body boxes to /api/backlog-file) in src/ui/gui/gui-client-backlog.ts. Wakes are
// measured through requestWake's marker (wakeRequestPath in src/paths.ts); still-held
// notes through stillHeldNote in src/backlog/backlog-eligibility.ts. Part 4b/4 of the row's
// pin; the siblings pin the row's CLI mutation verbs, git verbs, prompt inbox family,
// filing/list verbs and the archive command and Health card button. The behavior side of the
// drawer and the New form is pinned without the doc by test/gui-client-drawer.test.ts,
// test/gui-client-team.test.ts, test/gui-client-boot.test.ts and test/gui-endpoints.test.ts;
// this file pins the doc side of the same claims and the doc-to-emitter link, deriving every
// expected value from the row text or the fixture's own entries — never from the emitter's
// own output and never by importing the emitter's constants. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type http from "node:http";
import { clientScope } from "./helpers/gui-client-scope.js";
import { cliDocRowSegment, quotedClaim } from "./helpers/doc-claims.js";
import { dateOf } from "./helpers/oracles.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { commitIn, initializedRepo, sh, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import {
  handleBacklogBottom,
  handleBacklogCancel,
  handleBacklogEdit,
  handleBacklogFile,
  handleBacklogRelease,
  handleBacklogRetire,
  handleBacklogTop,
} from "../src/gui/gui-endpoint-commands.js";
import { wakeRequestPath } from "../src/paths.js";
import { queuedTexts } from "./helpers/queued-prompts.js";

// --- the row and its drawer-and-New-form segment ---

/** The clause that opens the segment: everything before it is the row's git, prompt-inbox and
 * CLI mutation-verb claims, pinned by parts 1/4–4a/4 (test/docs-cli-steer-git.test.ts,
 * test/docs-cli-steer-prompt.test.ts, test/docs-cli-steer-backlog-list.test.ts and
 * test/docs-cli-steer-backlog-mutate.test.ts). */
const DRAWER_CLAUSE = "the dashboard's plan/bug drawer";

/** The clause that closes the segment: the archive command and Health card button claims from
 * "`tumwater archive" on belong to part 4c/4
 * (test/docs-cli-steer-backlog-archive.test.ts). */
const ARCHIVE_CLAUSE = "`tumwater archive";

/** The row's drawer-and-New-form segment, whitespace-collapsed: from the drawer clause up to
 * the archive clause. A moved or renamed boundary fails by name so the slice cannot silently
 * widen into a sibling's claims. */
function drawerSegment(): string {
  return cliDocRowSegment("Steer the project", DRAWER_CLAUSE, ARCHIVE_CLAUSE, "drawer");
}

// --- measurement helpers ---

/** Today's local date in the shape the retired stamps carry — the test's own clock, never the
 * retire emitter's (oracles.ts's dateOf raw-parts builder, never datetime.ts's formatDate). */
function today(): string {
  return dateOf(new Date());
}

/** The wake marker's roles, or null when no marker exists — how the cases measure which role
 * a drawer action wakes and, for the no-wake claims, that it wakes no one. */
function wakeRoles(repo: string): string[] | null {
  const marker = wakeRequestPath(repo);
  if (!fs.existsSync(marker)) return null;
  return (JSON.parse(fs.readFileSync(marker, "utf8")) as { roles?: string[] }).roles ?? null;
}

/** An initialized repo with both backlog files overwritten to the sections the drawer claims
 * name; each case seeds its entries on top. */
async function drawerRepo(): Promise<string> {
  const repo = await initializedRepo();
  writeBacklogFile(repo, "PLANS.md", [{ heading: "## Planned" }, { heading: "## Done" }]);
  writeBacklogFile(repo, "BUGS.md", [{ heading: "## Open" }, { heading: "## Fixed" }]);
  return repo;
}

/** Commit the seeded entries so the worktree starts clean: the handler's own commit is then
 * the only thing porcelain can show afterwards. */
function commitSeed(repo: string): void {
  commitIn(repo, "seed backlog entries");
}

/** POST one body at one of the drawer's route handlers and return the captured response with
 * its JSON body parsed — the fake-res idiom test/gui-endpoints.test.ts uses for the same
 * handlers. */
function serveEntry(
  repo: string,
  handler: (req: http.IncomingMessage, res: http.ServerResponse, root: string) => Promise<void>,
  body: unknown,
): Promise<{ captured: { status?: number; body: string }; data: unknown }> {
  return captureJson((res) => handler(fakeReq(JSON.stringify(body)), res, repo));
}

/** The row's commit-on-main rule, measured: HEAD moved, the new commit carries the
 * `tumwater(operator):` stamp the CLI verbs' commits carry, its diff names <file>, and the
 * worktree is clean afterwards. Returns the commit subject — the drawer twin's match against
 * the CLI verb's own subject is the claim's measurement. */
function assertCommittedOnMain(repo: string, before: string, file: string): string {
  const after = sh(repo, "git", "rev-parse", "HEAD");
  assert.notEqual(after, before, `${file}'s drawer action committed no new HEAD`);
  const subject = sh(repo, "git", "log", "-1", "--format=%s");
  assert.match(subject, /^tumwater\(operator\): /, `the drawer commit lacks the filing stamp: ${subject}`);
  const files = sh(repo, "git", "show", "--pretty=format:", "--name-only", "HEAD").split("\n");
  assert.ok(files.includes(file), `the drawer commit's diff does not name ${file}: ${subject}`);
  assert.equal(sh(repo, "git", "status", "--porcelain"), "", "the worktree is not clean after the drawer action");
  return subject;
}

// --- doc-side claims: the row says what the emitters must do ---

test("the row's drawer release claim: the same release on a refused or Needs-review-held entry, a held entry saying so and waking no one, Move to top the same, Move to bottom what --bottom does", () => {
  const segment = drawerSegment();
  quotedClaim(segment, "docs cli.md Steer row: the drawer release, held note, top and bottom",
    /the dashboard's plan\/bug drawer offers the same release on a refused or Needs-review-held entry \(a held entry says so and, on release, wakes no one; Move to top does the same, and its Move to bottom does what `--bottom` does\)/);
});

test("the row's drawer cancel claim: cancels an entry the same way, after a confirming second click", () => {
  const segment = drawerSegment();
  quotedClaim(segment, "docs cli.md Steer row: the drawer cancel confirm",
    /cancels an entry the same way, after a confirming second click/);
});

test("the row's drawer retire claim: both drawers alike, the open plan to ## Done, the open bug to ## Fixed, retired without a reason line", () => {
  const segment = drawerSegment();
  quotedClaim(segment, "docs cli.md Steer row: the drawer retire move and no-reason twin",
    /and retires an open plan or bug the same way, on the Plan drawer and the Bugs drawer alike, moving an open plan to `## Done`, or an open bug to `## Fixed`, as retired without building or fixing it \(the dashboard twin of `tumwater plan --retire` \/ `tumwater bug --retire`, which these match except that they take no reason line\)/);
});

test("the row's drawer edit claim: title and body edited in place, saying when the entry is still held", () => {
  const segment = drawerSegment();
  quotedClaim(segment, "docs cli.md Steer row: the drawer edit and still-held note",
    /and the dashboard's Plans and Bugs drawer edits an entry's title and body in place \(and says when the entry is still held\)/);
});

test("the row's New form claim: the Plans/Bugs tabs' New form files one with an optional markdown body", () => {
  const segment = drawerSegment();
  quotedClaim(segment, "docs cli.md Steer row: the New form's optional markdown body",
    /and the Plans\/Bugs tabs' New form files one with an optional markdown body/);
});

// --- release: the refused lift and wake, and the still-held rule ---

test("the drawer's release on a refused entry clears the note and wakes the role, on the bug and plan twins alike", async () => {
  const bugs = await drawerRepo();
  writeBacklogFile(bugs, "BUGS.md", [
    {
      heading: "## Open",
      body: "### crash on start (reported by the operator 2026-12-01)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nbody one",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(bugs);
  const before = sh(bugs, "git", "rev-parse", "HEAD");
  const bug = await serveEntry(bugs, handleBacklogRelease, {
    kind: "bug", position: 1, title: "crash on start (reported by the operator 2026-12-01)",
  });
  assert.equal(bug.captured.status, 200, bug.captured.body);
  const bugData = bug.data as { status: string; heldNote?: string; committed: boolean };
  assert.equal(bugData.status, "released");
  assert.ok(!("heldNote" in bugData), "a freshly released entry carries no still-held note");
  assert.ok(!fs.readFileSync(path.join(bugs, "BUGS.md"), "utf8").includes("**Refused"), "the Refused note is cleared");
  assert.deepEqual(wakeRoles(bugs), ["bugfix"], "the bug drawer's release wakes bugfix");
  assert.equal(assertCommittedOnMain(bugs, before, "BUGS.md"), "tumwater(operator): Release bug: crash on start (reported by the operator 2026-12-01)");

  const plans = await drawerRepo();
  writeBacklogFile(plans, "PLANS.md", [
    {
      heading: "## Planned",
      body: "### Export command (planned 2026-12-01)\n\n**Needs review 2026-12-06 by feature: too large for one run**\n\nbody two",
    },
    { heading: "## Done" },
  ]);
  commitSeed(plans);
  const beforeP = sh(plans, "git", "rev-parse", "HEAD");
  const plan = await serveEntry(plans, handleBacklogRelease, {
    kind: "plan", position: 1, title: "Export command (planned 2026-12-01)",
  });
  assert.equal(plan.captured.status, 200, plan.captured.body);
  assert.equal((plan.data as { status: string }).status, "released");
  assert.ok(!fs.readFileSync(path.join(plans, "PLANS.md"), "utf8").includes("**Needs review"), "the Needs review note is cleared");
  assert.deepEqual(wakeRoles(plans), ["feature"], "the plan drawer's release wakes feature");
  assert.equal(assertCommittedOnMain(plans, beforeP, "PLANS.md"), "tumwater(operator): Release plan: Export command (planned 2026-12-01)");
});

test("the drawer's release on a still-held entry says so and wakes no one", async () => {
  const repo = await drawerRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      // Both note kinds on one entry: the release lifts the Refused note first, leaving the
      // Needs review note — the entry stays held, so the drawer says so and wakes no one.
      body: "### two notes (reported by the operator 2026-12-01)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\n**Needs review 2026-12-06 by feature: waiting for a recurrence**\n\nbody one",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await serveEntry(repo, handleBacklogRelease, {
    kind: "bug", position: 1, title: "two notes (reported by the operator 2026-12-01)",
  });
  assert.equal(r.captured.status, 200, r.captured.body);
  const data = r.data as { status: string; heldNote?: string };
  assert.equal(data.status, "released");
  assert.match(String(data.heldNote), /^still held \[blocked: needs review\]: no role takes it until that clears$/);
  assert.equal(wakeRoles(repo), null, "a still-held entry wakes no one");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(!bugs.includes("**Refused"), "the Refused note is lifted");
  assert.ok(bugs.includes("**Needs review 2026-12-06 by feature: waiting for a recurrence**"), "the other note keeps the entry held");
  assert.equal(assertCommittedOnMain(repo, before, "BUGS.md"), "tumwater(operator): Release bug: two notes (reported by the operator 2026-12-01)");
});

// --- moves: Move to top what --top does, Move to bottom what --bottom does ---

test("the drawer's Move to top does what --top does: head of the section, committed on main, the still-held note when it stays held", async () => {
  const repo = await drawerRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      body: "### plain open bug (reported by the operator 2026-12-02)\n\nbody one\n\n### refused bug (reported by the operator 2026-12-04)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nbody two",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await serveEntry(repo, handleBacklogTop, {
    kind: "bug", position: 2, title: "refused bug (reported by the operator 2026-12-04)",
  });
  assert.equal(r.captured.status, 200, r.captured.body);
  const data = r.data as { status: string; heldNote?: string };
  assert.equal(data.status, "moved_to_top");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.indexOf("### refused bug") < bugs.indexOf("### plain open bug"), "the moved entry heads ## Open");
  assert.ok(bugs.includes("**Refused 2026-12-05 by bugfix: not reproducible**"), "the move lifts no note — the entry stays held");
  // --top on a held entry says so (the CLI verb prints stillHeldNote); the drawer twin
  // carries the same note in its response.
  assert.match(String(data.heldNote), /^still held \[blocked: refused\]: no role takes it until that clears$/);
  assert.equal(wakeRoles(repo), null, "a reorder wakes no one");
  // The commit subject is the --top verb's own (`Prioritize <command>: <title>` stamped by
  // topAndAnnounce in src/cli/cli-backlog.ts) — the drawer twin's match is the claim.
  assert.equal(assertCommittedOnMain(repo, before, "BUGS.md"), "tumwater(operator): Prioritize bug: refused bug (reported by the operator 2026-12-04)");
});

test("the drawer's Move to bottom does what --bottom does: end of the section, committed on main, naming no hold", async () => {
  const repo = await drawerRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      body: "### refused bug (reported by the operator 2026-12-04)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nbody two\n\n### plain open bug (reported by the operator 2026-12-02)\n\nbody one",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await serveEntry(repo, handleBacklogBottom, {
    kind: "bug", position: 1, title: "refused bug (reported by the operator 2026-12-04)",
  });
  assert.equal(r.captured.status, 200, r.captured.body);
  const data = r.data as { status: string; heldNote?: string };
  assert.equal(data.status, "moved_to_bottom");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.indexOf("### plain open bug") < bugs.indexOf("### refused bug"), "the moved entry ends ## Open");
  // The row's `--bottom` names no hold ("it names no hold", docs/cli.md's flag list;
  // bottomAndAnnounce's shell adds no hold note), so the twin adds none either — the held
  // entry's Refused note stays, unremarked.
  assert.ok(!("heldNote" in data), "Move to bottom names no hold, matching --bottom");
  assert.ok(bugs.includes("**Refused 2026-12-05 by bugfix: not reproducible**"), "the defer lifts no note");
  assert.equal(wakeRoles(repo), null, "a defer wakes no one");
  // The commit subject is the --bottom verb's own (`Defer <command>: <title>` stamped by
  // bottomAndAnnounce in src/cli/cli-backlog.ts) — the drawer twin's match is the claim.
  assert.equal(assertCommittedOnMain(repo, before, "BUGS.md"), "tumwater(operator): Defer bug: refused bug (reported by the operator 2026-12-04)");
});

// --- cancel: the confirming second click, and what it posts ---

test("the drawer's cancel fires after a confirming second click, and the posted body cancels the entry", async () => {
  const posts: [string, unknown][] = [];
  let armed = false;
  const scope = clientScope<{ runAct(a: string, b: string): void }>(
    ["run-act"], ["runAct"],
    {
      lastStatus: { bugs: ["crash on start (reported by the operator 2026-12-01)", "zebra bug (reported by the operator 2026-12-02)"] },
      entryCancelArmed: () => armed,
      armEntryCancel: () => { armed = true; },
      disarmEntryCancel: () => { armed = false; },
      closeDrawer: () => {},
      postAction: (p: string, body: unknown) => posts.push([p, body]),
      splitTitle: (t: string) => ({ title: t }),
    },
  );
  // The first click only arms the confirm slot: no POST goes out.
  scope.runAct("entry-cancel", "bugs:1");
  assert.deepEqual(posts, [], "the first click arms, posting nothing");
  // The confirming second click posts the cancel at the drawer's 1-based position.
  scope.runAct("entry-cancel", "bugs:1");
  assert.deepEqual(posts, [["/api/backlog-cancel", { kind: "bug", position: 2, title: "zebra bug (reported by the operator 2026-12-02)" }]]);
  // Firing disarms: the next click on the same position only re-arms.
  scope.runAct("entry-cancel", "bugs:1");
  assert.equal(posts.length, 1, "firing disarms — the next click re-arms");

  // The posted body, at the route handler, removes the entry: no record, no wake, committed.
  const cancelPost = posts[0];
  assert.ok(cancelPost !== undefined, "the confirming second click posted the cancel");
  const repo = await drawerRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      body: "### crash on start (reported by the operator 2026-12-01)\n\nbody one\n\n### zebra bug (reported by the operator 2026-12-02)\n\nbody two",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await serveEntry(repo, handleBacklogCancel, cancelPost[1]);
  assert.equal(r.captured.status, 200, r.captured.body);
  const data = r.data as { status: string };
  assert.equal(data.status, "cancelled");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(!bugs.includes("### zebra bug"), "the cancelled entry is gone with no record");
  assert.ok(bugs.includes("### crash on start"), "the other entry stays");
  assert.equal(wakeRoles(repo), null, "a cancel wakes no one");
  assert.equal(assertCommittedOnMain(repo, before, "BUGS.md"), "tumwater(operator): Cancel bug: zebra bug (reported by the operator 2026-12-02)");
});

// --- retire: the confirming second click posts no reason, and both drawers' moves ---

test("the drawer's retire fires after a confirming second click and posts no reason field", () => {
  const posts: [string, unknown][] = [];
  let armed = false;
  const scope = clientScope<{ runAct(a: string, b: string): void }>(
    ["run-act"], ["runAct"],
    {
      lastStatus: { plans: ["Export command (planned 2026-12-01)", "B (planned 2026-12-03 by the plan role)"] },
      entryRetireArmed: () => armed,
      armEntryRetire: () => { armed = true; },
      disarmEntryRetire: () => { armed = false; },
      closeDrawer: () => {},
      postAction: (p: string, body: unknown) => posts.push([p, body]),
      splitTitle: (t: string) => ({ title: t }),
    },
  );
  scope.runAct("entry-retire", "plans:1");
  assert.deepEqual(posts, [], "the first click arms, posting nothing");
  scope.runAct("entry-retire", "plans:1");
  // The posted body is the drawer twin's whole ask — kind, position and title, no reason:
  // the row's "they take no reason line" measured at the click.
  assert.deepEqual(posts, [["/api/backlog-retire", { kind: "plan", position: 2, title: "B (planned 2026-12-03 by the plan role)" }]]);
  scope.runAct("entry-retire", "plans:1");
  assert.equal(posts.length, 1, "firing disarms — the next click re-arms");
});

test("the drawer's retire moves an open plan to ## Done and an open bug to ## Fixed as retired, without a reason line", async () => {
  const repo = await drawerRepo();
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Planned", body: "### Export command (planned 2026-12-01)\n\nbody one" },
    { heading: "## Done" },
  ]);
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: "### crash on start (reported by the operator 2026-12-01)\n\nbody two" },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const plan = await serveEntry(repo, handleBacklogRetire, {
    kind: "plan", position: 1, title: "Export command (planned 2026-12-01)",
  });
  assert.equal(plan.captured.status, 200, plan.captured.body);
  const planData = plan.data as { status: string; retiredOn: string; committed: boolean };
  assert.equal(planData.status, "retired");
  assert.equal(planData.retiredOn, today(), "the retired stamp carries today");
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.ok(!plans.includes("## Planned\n\n### Export command"), "the plan leaves ## Planned");
  // The retired record: the heading stamp inside the parentheses, then a first body line
  // `**Retired <date> by the user**` — exact, so a `: <reason>` suffix would fail it, the
  // drawer twin taking no reason line.
  assert.ok(
    plans.includes(
      `## Done\n\n### Export command (planned 2026-12-01, retired ${today()} by the user)\n\n**Retired ${today()} by the user**\n\nbody one`,
    ),
    "the plan's retired record carries the stamps and no reason line",
  );
  assert.equal(wakeRoles(repo), null, "retiring a plan wakes no one");
  assert.equal(assertCommittedOnMain(repo, before, "PLANS.md"), "tumwater(operator): Retire plan: Export command");

  const beforeB = sh(repo, "git", "rev-parse", "HEAD");
  const bug = await serveEntry(repo, handleBacklogRetire, {
    kind: "bug", position: 1, title: "crash on start (reported by the operator 2026-12-01)",
  });
  assert.equal(bug.captured.status, 200, bug.captured.body);
  assert.equal((bug.data as { status: string }).status, "retired");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(!bugs.includes("## Open\n\n### crash on start"), "the bug leaves ## Open");
  assert.ok(
    bugs.includes(
      `## Fixed\n\n### crash on start (reported by the operator 2026-12-01, retired ${today()} by the user)\n\n**Retired ${today()} by the user**\n\nbody two`,
    ),
    "the bug's retired record carries the stamps and no reason line",
  );
  assert.equal(wakeRoles(repo), null, "retiring a bug wakes no one");
  assert.equal(assertCommittedOnMain(repo, beforeB, "BUGS.md"), "tumwater(operator): Retire bug: crash on start");
});

// --- edit: the drawer's save branch, and the in-place rewrite with the still-held note ---

test("the drawer's edit-save posts the typed title and body with the title captured when editing began", () => {
  const posts: [string, unknown][] = [];
  const flashes: string[] = [];
  const scope = clientScope<{ runAct(a: string, b: string): void }>(
    ["run-act"], ["runAct"],
    {
      entryEditing: { key: "bugs:0", title: "crash on start (reported by the operator 2026-12-01)" },
      $: (id: string) =>
        id === "entryedittitle" ? { value: "  Revised crash  " } : id === "entryeditbody" ? { value: "new body\n" } : null,
      postAction: (p: string, body: unknown) => posts.push([p, body]),
      stopEntryEdit: () => {},
      closeDrawer: () => {},
      showFlash: (m: string) => flashes.push(m),
      splitTitle: (t: string) => ({ title: t }),
    },
  );
  scope.runAct("entry-edit-save", "bugs:0");
  // The original heading travels as the title guard; the typed title arrives trimmed and the
  // body as typed — the in-place rewrite's two fields.
  assert.deepEqual(posts, [[
    "/api/backlog-edit",
    {
      kind: "bug",
      position: 1,
      title: "crash on start (reported by the operator 2026-12-01)",
      newTitle: "Revised crash",
      newBody: "new body\n",
    },
  ]]);
  // An empty typed title flashes instead of posting.
  posts.length = 0;
  const empty = clientScope<{ runAct(a: string, b: string): void }>(
    ["run-act"], ["runAct"],
    {
      entryEditing: { key: "bugs:0", title: "crash on start" },
      $: (id: string) => (id === "entryedittitle" ? { value: "   " } : id === "entryeditbody" ? { value: "" } : null),
      postAction: (p: string, body: unknown) => posts.push([p, body]),
      stopEntryEdit: () => {},
      closeDrawer: () => {},
      showFlash: (m: string) => flashes.push(m),
      splitTitle: (t: string) => ({ title: t }),
    },
  );
  empty.runAct("entry-edit-save", "bugs:0");
  assert.deepEqual(posts, [], "an empty title posts nothing");
  assert.deepEqual(flashes, ["Write a title first"]);
});

test("the drawer's edit rewrites title and body in place, saying when the entry is still held", async () => {
  const repo = await drawerRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      body: "### crash on start (reported by the operator 2026-12-01)\n\nbody one\n\n### refused bug (reported by the operator 2026-12-04)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nbody two",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const plain = await serveEntry(repo, handleBacklogEdit, {
    kind: "bug", position: 1, title: "crash on start (reported by the operator 2026-12-01)",
    newTitle: "Revised crash", newBody: "new body\n",
  });
  assert.equal(plain.captured.status, 200, plain.captured.body);
  const plainData = plain.data as { status: string; heldNote?: string };
  assert.equal(plainData.status, "edited");
  assert.ok(!("heldNote" in plainData), "an eligible entry's edit carries no still-held note");
  let bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(
    bugs.includes("### Revised crash (reported by the operator 2026-12-01)\n\nnew body"),
    "the rewrite keeps the entry's stamp and takes the new body",
  );
  assert.equal(wakeRoles(repo), null, "an edit wakes no one");
  assert.equal(assertCommittedOnMain(repo, before, "BUGS.md"), "tumwater(operator): Edit bug: Revised crash");

  // The replacement keeps the Refused note, so the entry stays held after the rewrite —
  // the shape the row's "says when the entry is still held" names.
  const beforeH = sh(repo, "git", "rev-parse", "HEAD");
  const held = await serveEntry(repo, handleBacklogEdit, {
    kind: "bug", position: 2, title: "refused bug (reported by the operator 2026-12-04)",
    newTitle: "Renamed refused bug",
    newBody: "**Refused 2026-12-05 by bugfix: not reproducible**\n\nkept body\n",
  });
  assert.equal(held.captured.status, 200, held.captured.body);
  const heldData = held.data as { status: string; heldNote?: string };
  assert.equal(heldData.status, "edited");
  assert.match(String(heldData.heldNote), /^still held \[blocked: refused\]: no role takes it until that clears$/);
  assert.equal(wakeRoles(repo), null, "a still-held entry's edit wakes no one");
  bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(
    bugs.includes("### Renamed refused bug (reported by the operator 2026-12-04)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nkept body"),
    "the held entry was rewritten in place",
  );
  assert.equal(assertCommittedOnMain(repo, beforeH, "BUGS.md"), "tumwater(operator): Edit bug: Renamed refused bug");
});

test("the drawer's edit the write door refuses answers 400 with the finding sentence, writing and committing nothing", async () => {
  // The edit endpoint's refused arm (handleBacklogEdit): a rebuilt file that re-adds a finished
  // plan answers 400 with the write door's own sentence — never the 200 gone body, which would
  // tell the operator a refused edit vanished. Same fixture shape as the write-door checks'
  // tryEditEntry case; the handler's mapping is the measured behavior here.
  const repo = await drawerRepo();
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Planned", body: "### Q (planned 2026-12-14 by the plan role)\n\nBody." },
    { heading: "## Done" },
  ]);
  fs.writeFileSync(
    path.join(repo, "PLANS-DONE.md"),
    "# Plans done\n\n## Done\n\n### Q — done 2026-12-14 by the feature role\n\nBuilt.\n",
  );
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const plansBefore = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const r = await serveEntry(repo, handleBacklogEdit, {
    kind: "plan",
    position: 1,
    title: "Q (planned 2026-12-14 by the plan role)",
    newTitle: "Q — done 2026-12-15 by the feature role",
    newBody: "Done text.\n",
  });
  assert.equal(r.captured.status, 400, r.captured.body);
  const data = r.data as { error?: string };
  assert.match(String(data.error), /already finished/);
  assert.match(String(data.error), /PLANS-DONE\.md/);
  assert.equal(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), plansBefore, "a refused edit writes nothing");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), before, "a refused edit commits nothing");
  assert.equal(wakeRoles(repo), null, "a refused edit wakes no one");
});

// --- the New form: an optional markdown body reaching the filing handler ---

test("the New form files an entry with an optional markdown body and wakes its role", async () => {
  // The form's save box wiring (backlognewbody's value into the POST's body) is pinned
  // without the doc by test/gui-client-team.test.ts; this measures the filing handler the
  // form posts to, against the row's "files one with an optional markdown body".
  const repo = await drawerRepo();
  commitSeed(repo);
  const withBody = await serveEntry(repo, handleBacklogFile, {
    kind: "bug", title: "  crash   on start ", body: "Steps.\n1. go\n",
  });
  assert.equal(withBody.captured.status, 200, withBody.captured.body);
  const filed = withBody.data as { ok: boolean; file: string; title: string; committed: boolean };
  assert.equal(filed.title, "crash on start", "the title arrives collapsed");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.includes("### crash on start (reported by the user"), "the bug is filed under ## Open");
  assert.ok(bugs.includes("Steps.\n1. go"), "the optional markdown body is kept");
  assert.deepEqual(wakeRoles(repo), ["bugfix"], "the filing wakes bugfix");
  assert.ok(
    queuedTexts(repo, "bugfix").some((t) => t.includes("crash on start")),
    "the filing queues the role a wake prompt naming the entry",
  );

  const withoutBody = await serveEntry(repo, handleBacklogFile, { kind: "plan", title: "Export command" });
  assert.equal(withoutBody.captured.status, 200, withoutBody.captured.body);
  assert.equal((withoutBody.data as { title: string }).title, "Export command");
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.ok(plans.includes("### Export command (reported by the user"), "the body-less plan is filed under ## Planned");
  assert.deepEqual(wakeRoles(repo), ["feature"], "the filing wakes feature");
});
