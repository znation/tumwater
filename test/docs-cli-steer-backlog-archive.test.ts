// Pins docs/cli.md's "Steer the project" table row's archive segment — the `tumwater archive`
// move/drop rules with their base-branch commit and merge-wait, the `--dry-run` and both
// `--json` shapes, and the Health card's two-click Archive backlog button — to the code that
// emits them, so a changed stamp, drop rule, json field or button shape breaks a named case
// instead of silently stale-ing the doc. Emitters measured: cmdArchive in src/cli/cli-backlog.ts
// over archiveFinishedOnMain and previewArchiveOnMain in src/backlog/backlog-archive.ts (the
// bulk archive and its read-only twin), archiveAtTeamStart (the team-start call) and
// archiveNewFinishedEntries (the commit-time sweep run-stage.ts calls before a run's commit);
// the Health card's two-click confirm — archiveBacklogClick and paintArchiveBacklogButton in
// src/ui/gui/gui-client-settings-cards.ts over the shared postConfirmedHealthAction — with
// handleArchiveBacklog in src/gui/gui-operator-commands.ts (routed in src/gui/gui-routes.ts as
// POST /api/doctor-archive-backlog) running the same archiveFinishedOnMain `tumwater archive`
// runs. Part 4c/4 of the row's pin — the last of the split; the siblings pin the row's CLI
// mutation verbs (test/docs-cli-steer-backlog-mutate.test.ts) and the dashboard drawer twins
// and New form (test/docs-cli-steer-backlog-drawer.test.ts). The behavior side of the archive
// and the button is pinned without the doc by test/backlog-archive.test.ts and
// test/gui-client-settings.test.ts; this file pins the doc side of the same claims and the
// doc-to-emitter link, deriving every expected value from the row text or the fixture's own
// entries — never from the emitter's own output and never by importing the emitter's constants.
// Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { clientScope } from "./helpers/gui-client-scope.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo, sh, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { sleep } from "./helpers/wait.js";
import { cmdArchive } from "../src/cli/cli-backlog.js";
import { runInCliIo } from "../src/terminal.js";
import { archiveAtTeamStart, archiveNewFinishedEntries } from "../src/backlog/backlog-archive.js";
import { handleArchiveBacklog } from "../src/gui/gui-endpoint-commands.js";
import { withLock } from "../src/concurrency/lock.js";
import { mergeLockDir } from "../src/paths.js";

// --- the row and its archive segment ---

/** The clause that opens the segment: everything before it is the row's git, prompt-inbox,
 * filing/list and drawer claims, pinned by parts 1/4–4b/4 (test/docs-cli-steer-git.test.ts,
 * test/docs-cli-steer-prompt.test.ts, test/docs-cli-steer-backlog-list.test.ts,
 * test/docs-cli-steer-backlog-mutate.test.ts and test/docs-cli-steer-backlog-drawer.test.ts).
 * The segment runs to the row's end — the Health card sentence is its last claim. */
const ARCHIVE_CLAUSE = "`tumwater archive [--dry-run] [--json]`";

/** The row's archive-and-Health-card segment, whitespace-collapsed. A moved or renamed opening
 * fails by name so the slice cannot silently widen into a sibling's claims. */
function archiveSegment(): string {
  const row = cliDocRowText("Steer the project");
  const start = row.indexOf(ARCHIVE_CLAUSE);
  assert.ok(start >= 0, `the Steer the project row no longer carries ${ARCHIVE_CLAUSE} opening the archive segment`);
  return row.slice(start);
}

// --- fixture entries and helpers ---

// The fixture's own finished entries: a done plan and a fixed bug whose heading stamps the
// archive's identity key reads, exactly the shape test/backlog-archive.test.ts seeds.
const D1 = "### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne.\n";
const D2 = "### D2 (planned 2026-10-04, done 2026-10-05)\n\nTwo.\n";
const B1 = "### B1 (found 2026-10-01; fixed 2026-10-02)\n\nFix.\n";
const D1_TITLE = "D1 (planned 2026-10-02, done 2026-10-03)";
const D2_TITLE = "D2 (planned 2026-10-04, done 2026-10-05)";
const B1_TITLE = "B1 (found 2026-10-01; fixed 2026-10-02)";

/** A makeRepo'd repo whose PLANS.md carries `done` under its `## Done` and BUGS.md carries
 * `fixed` under its `## Fixed`, committed once so the archive's dirty-file gate sees a clean
 * worktree on the base branch — the bulk archive's seeds. `.tumwater/` (the merge lock's parent)
 * is created and kept out of git status, as test/backlog-archive.test.ts's ignoreInRepo does. */
function seedFinished(repo: string, done: string, fixed: string): void {
  fs.mkdirSync(path.join(repo, ".tumwater"), { recursive: true });
  fs.mkdirSync(path.join(repo, ".git", "info"), { recursive: true });
  fs.appendFileSync(path.join(repo, ".git", "info", "exclude"), ".tumwater/\n");
  fs.writeFileSync(path.join(repo, "PLANS.md"), `# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n\n${done}`);
  fs.writeFileSync(path.join(repo, "BUGS.md"), `# Bugs\n\n## Open\n\n_None yet._\n\n## Fixed\n\n${fixed}`);
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "seed finished entries");
}

/** The repo's HEAD sha and the subject of the commit it names — the row's base-branch commit
 * claim, measured against git itself, never the emitter's own report. */
function head(repo: string): string {
  return sh(repo, "git", "rev-parse", "HEAD").trim();
}

function headSubject(repo: string): string {
  return sh(repo, "git", "log", "-1", "--format=%s").trim();
}

/** The HEAD commit's diff, as file names. */
function committedFiles(repo: string): string[] {
  return sh(repo, "git", "show", "--pretty=format:", "--name-only", "HEAD").split("\n");
}

/** One resolved later — the merge-lock hold's "the merge finished" signal. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Run one cmdArchive call under the CLI's own output sink — the seam runCli opens around a
 * pass — and return the text it printed. The sink is the clean read of a command's output:
 * under `node --test` the harness writes its own protocol frames to process.stdout, so a
 * process.stdout wrap would capture those beside the command's. A fail() inside the sink
 * throws CliExit, which fails the case loudly. */
async function runArchive(root: string, args: string[] = []): Promise<string> {
  let out = "";
  await runInCliIo(
    {
      cwd: root,
      out: (text) => {
        out += text;
      },
      err: () => {},
    },
    () => cmdArchive(root, args),
  );
  return out;
}

// --- doc-side claims: the row says what the emitters must do ---

test("the row's archive claim: the finished entries move to the top of the archive files and commit on the base branch, waiting for a merge in progress", () => {
  const segment = archiveSegment();
  quotedClaim(segment, "docs cli.md Steer row: the archive move, commit and merge-wait",
    /moves the finished entries still under PLANS\.md's `## Done` and BUGS\.md's `## Fixed` to the top of PLANS-DONE\.md and BUGS-FIXED\.md and commits them on the base branch as `tumwater\(operator\): Archive …`, waiting for a merge in progress/);
});

test("the row's drop-rule claim: a word-for-word duplicate is dropped rather than archived twice; one with other text stays put", () => {
  const segment = archiveSegment();
  quotedClaim(segment, "docs cli.md Steer row: the archive drop rule",
    /\(an entry the archive already holds word for word is dropped from the live file rather than archived twice; one with other text stays put\)/);
});

test("the row's team-start and commit-time-sweep claim: a starting team does the same and a role's own finished entry moves when its change commits", () => {
  const segment = archiveSegment();
  quotedClaim(segment, "docs cli.md Steer row: the team-start and own-finished-entry claims",
    /— a starting team does the same, and a role's own finished entry moves when its change commits, so the live files hold only open work/);
});

test("the row's dry-run and json claim: the preview lists moves and drops with no commit; --json prints the moved rows and the full sha or null", () => {
  const segment = archiveSegment();
  quotedClaim(segment, "docs cli.md Steer row: the dry-run and json shapes",
    /\(`tumwater archive --dry-run` lists the entries it would move and drop, writing nothing and making no commit, and `--json` with it prints the same `moved` rows with `dryRun: true`, `archived: false` and `commit: null`; `--json` prints `\{ archived, commit, moved \}`, each moved file carrying `file`, `archive`, `titles` and `dropped`; `commit` is the full sha, or `null` when there was nothing to archive\)/);
});

test("the row's Health-card claim: the Archive backlog button runs the same archive after a confirming second click", () => {
  const segment = archiveSegment();
  quotedClaim(segment, "docs cli.md Steer row: the Health card's two-click archive button",
    /the dashboard Health card's Archive backlog button runs the same archive after a confirming second click/);
});

// --- the bulk archive: move, to the top, and the base-branch commit ---

test("archive moves the finished entries to the top of PLANS-DONE.md and BUGS-FIXED.md and commits them on the base branch as tumwater(operator): Archive …", async () => {
  const repo = makeRepo();
  seedFinished(repo, D1, B1);
  const before = head(repo);
  await runArchive(repo);
  const plansDone = fs.readFileSync(path.join(repo, "PLANS-DONE.md"), "utf8");
  const bugsFixed = fs.readFileSync(path.join(repo, "BUGS-FIXED.md"), "utf8");
  assert.ok(plansDone.includes(`## Done\n\n### ${D1_TITLE}`), "the done plan does not sit at the top of the new archive");
  assert.ok(bugsFixed.includes(`## Fixed\n\n### ${B1_TITLE}`), "the fixed bug does not sit at the top of the new archive");
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.ok(!plans.includes("### D1"), "the live file no longer holds the moved entry");
  assert.notEqual(head(repo), before, "the archive committed no new HEAD");
  assert.equal(sh(repo, "git", "rev-parse", "--abbrev-ref", "HEAD").trim(), "main", "the archive did not commit on the base branch");
  assert.match(headSubject(repo), /^tumwater\(operator\): Archive/, `the commit lacks the row's stamp: ${headSubject(repo)}`);
  for (const file of ["PLANS.md", "PLANS-DONE.md", "BUGS.md", "BUGS-FIXED.md"]) {
    assert.ok(committedFiles(repo).includes(file), `the archive commit's diff does not name ${file}`);
  }
  assert.equal(sh(repo, "git", "status", "--porcelain"), "", "the worktree is not clean after the archive");

  // A second move lands on top of what the archive already holds: the row's "to the top".
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Planned" },
    { heading: "## Done", body: D2 },
  ]);
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "seed a second finished entry");
  const before2 = head(repo);
  await runArchive(repo);
  const grown = fs.readFileSync(path.join(repo, "PLANS-DONE.md"), "utf8");
  assert.ok(grown.includes(`## Done\n\n### ${D2_TITLE}`), "the newer entry did not move to the top of the archive");
  assert.match(grown, new RegExp(`## Done\\n\\n### ${D2_TITLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^]*\\n\\n### ${D1_TITLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), "the newer entry did not land above the older one");
  assert.notEqual(head(repo), before2, "the second archive committed no new HEAD");
  assert.match(headSubject(repo), /^tumwater\(operator\): Archive/);
});

test("archive waits for a merge in progress", async () => {
  const repo = makeRepo();
  seedFinished(repo, D1, B1);
  const before = head(repo);
  // Hold the team's merge lock — the in-progress merge — and release it a beat later.
  const acquired = deferred();
  const held = withLock(mergeLockDir(repo), () => {
    acquired.resolve();
    return sleep(500);
  });
  await acquired.promise;
  const running = runArchive(repo);
  await sleep(200);
  assert.equal(fs.existsSync(path.join(repo, "PLANS-DONE.md")), false, "the archive wrote while a merge held the lock");
  assert.equal(fs.existsSync(path.join(repo, "BUGS-FIXED.md")), false, "the archive wrote while a merge held the lock");
  assert.equal(head(repo), before, "the archive committed while a merge held the lock");
  await held;
  await running;
  assert.ok(fs.readFileSync(path.join(repo, "PLANS-DONE.md"), "utf8").includes(`## Done\n\n### ${D1_TITLE}`), "the archive never ran after the merge released the lock");
  assert.notEqual(head(repo), before, "the archive never committed after the merge released the lock");
  assert.match(headSubject(repo), /^tumwater\(operator\): Archive/);
});

// --- the drop rule: word for word dropped, other text stays put ---

test("an entry the archive already holds word for word is dropped rather than archived twice; one with other text stays put", async () => {
  const repo = makeRepo();
  seedFinished(repo, D1, "");
  await runArchive(repo);
  const archive = path.join(repo, "PLANS-DONE.md");
  assert.equal(fs.readFileSync(archive, "utf8").split("### D1").length - 1, 1, "the first archive does not hold the entry once");

  // Re-paste the entry word for word, beside an edited copy of it.
  const edited = D1.replace("One.", "One, edited.");
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    `# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n\n${D1}\n${edited}`,
  );
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "re-paste a finished entry beside an edited copy");
  const data = JSON.parse(await runArchive(repo, ["--json"])) as { moved: Array<{ file: string; titles: string[]; dropped: string[] }> };
  const row = data.moved.find((f) => f.file === "PLANS.md");
  assert.ok(row, "the re-paste's file did not move a row");
  assert.deepEqual(row.titles, [], "the word-for-word copy was archived twice instead of dropped");
  assert.deepEqual(row.dropped, [D1_TITLE], "the drop did not name the re-pasted entry");
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.ok(!plans.includes("One.\n"), "the word-for-word copy stayed in the live file");
  assert.ok(plans.includes("### D1 (planned 2026-10-02, done 2026-10-03)\n\nOne, edited."), "the edited copy did not stay put");
  assert.equal(fs.readFileSync(archive, "utf8").split("### D1").length - 1, 1, "the archive no longer holds the entry once");
});

// --- the team-start and commit-time-sweep twins ---

test("a starting team does the same", async () => {
  const repo = makeRepo();
  seedFinished(repo, D1, B1);
  const before = head(repo);
  await archiveAtTeamStart(repo);
  assert.ok(fs.readFileSync(path.join(repo, "PLANS-DONE.md"), "utf8").includes(`## Done\n\n### ${D1_TITLE}`), "the team start did not move the done plan");
  assert.ok(fs.readFileSync(path.join(repo, "BUGS-FIXED.md"), "utf8").includes(`## Fixed\n\n### ${B1_TITLE}`), "the team start did not move the fixed bug");
  assert.notEqual(head(repo), before, "the team start committed no new HEAD");
  assert.match(headSubject(repo), /^tumwater\(operator\): Archive/);
});

test("a role's own finished entry moves when its change commits", async () => {
  const repo = makeRepo();
  seedFinished(repo, "", "");
  sh(repo, "git", "checkout", "-q", "-b", "work");
  // The role's change: a finished entry under ## Done, written before the sweep that runs
  // right before the change's own commit (run-stage.ts's archiveNewFinishedEntries call).
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    `# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n\n${D1}`,
  );
  const moved = await archiveNewFinishedEntries(repo, "main");
  assert.deepEqual(moved, [{ file: "PLANS.md", archive: "PLANS-DONE.md", titles: [D1_TITLE], dropped: [] }]);
  assert.ok(!fs.readFileSync(path.join(repo, "PLANS.md"), "utf8").includes("### D1"), "the live section still holds the role's entry");
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "the role's change");
  assert.ok(committedFiles(repo).includes("PLANS-DONE.md"), "the change's commit does not carry the archived form");
});

// --- --dry-run: the lists, and nothing written ---

test("--dry-run lists the entries it would move and drop, writing nothing and making no commit", async () => {
  const repo = makeRepo();
  seedFinished(repo, D1, B1);
  const before = head(repo);
  const out = await runArchive(repo, ["--dry-run"]);
  assert.match(out, /would move/);
  const wouldMoves = out.match(/would move [^\n]*/g) ?? [];
  assert.ok(wouldMoves.some((l) => l.includes("PLANS.md") && l.includes("PLANS-DONE.md")), `the preview did not name the plans move: ${out}`);
  assert.ok(wouldMoves.some((l) => l.includes("BUGS.md") && l.includes("BUGS-FIXED.md")), `the preview did not name the bugs move: ${out}`);
  assert.match(out, /dry run — nothing archived/);
  assert.equal(fs.existsSync(path.join(repo, "PLANS-DONE.md")), false, "the dry run wrote an archive file");
  assert.equal(fs.existsSync(path.join(repo, "BUGS-FIXED.md")), false, "the dry run wrote an archive file");
  assert.equal(head(repo), before, "the dry run made a commit");
  assert.equal(sh(repo, "git", "status", "--porcelain"), "", "the dry run left the worktree dirty");

  // A word-for-word duplicate shows as a drop in the listing — still writing nothing.
  await runArchive(repo);
  fs.writeFileSync(
    path.join(repo, "PLANS.md"),
    `# Plans\n\n## Planned\n\n_None yet._\n\n## Done\n\n${D1}`,
  );
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-m", "re-paste a finished entry");
  const before2 = head(repo);
  const again = await runArchive(repo, ["--dry-run"]);
  assert.match(again, /would move [^\n]*dropped/, `the preview did not list the drop: ${again}`);
  assert.equal(head(repo), before2, "the dry run made a commit");
  assert.equal(sh(repo, "git", "status", "--porcelain"), "", "the dry run left the worktree dirty");
});

test("--json with --dry-run prints the same moved rows with dryRun: true, archived: false and commit: null", async () => {
  const dry = makeRepo();
  seedFinished(dry, D1, B1);
  const real = makeRepo();
  seedFinished(real, D1, B1);
  const data = JSON.parse(await runArchive(dry, ["--dry-run", "--json"])) as Record<string, unknown>;
  assert.deepEqual(Object.keys(data).sort(), ["archived", "commit", "dryRun", "moved"]);
  assert.equal(data.dryRun, true);
  assert.equal(data.archived, false);
  assert.equal(data.commit, null);
  const realData = JSON.parse(await runArchive(real, ["--json"])) as Record<string, unknown>;
  assert.deepEqual(data.moved, realData.moved, "the dry run's moved rows are not the real run's rows");
  const dryMoved = data.moved as Array<{ file: string; titles: string[] }>;
  assert.deepEqual(dryMoved.map((f) => f.file), ["PLANS.md", "BUGS.md"]);
  assert.deepEqual(dryMoved.map((f) => f.titles), [[D1_TITLE], [B1_TITLE]]);
  assert.equal(fs.existsSync(path.join(dry, "PLANS-DONE.md")), false, "the dry run wrote an archive file");
  assert.equal(sh(dry, "git", "status", "--porcelain"), "", "the dry run left the worktree dirty");
});

test("--json prints { archived, commit, moved } with the full sha, or null when there was nothing to archive", async () => {
  const repo = makeRepo();
  seedFinished(repo, D1, B1);
  const data = JSON.parse(await runArchive(repo, ["--json"])) as Record<string, unknown>;
  assert.deepEqual(Object.keys(data).sort(), ["archived", "commit", "moved"]);
  assert.equal(data.archived, true);
  assert.equal(data.commit, head(repo), "the json commit is not the full sha of the new HEAD");
  assert.match(data.commit as string, /^[0-9a-f]{40}$/);
  const moved = data.moved as Array<{ file: string; archive: string; titles: string[]; dropped: string[] }>;
  assert.deepEqual(moved.map((f) => [f.file, f.archive]), [
    ["PLANS.md", "PLANS-DONE.md"],
    ["BUGS.md", "BUGS-FIXED.md"],
  ]);
  for (const f of moved) {
    assert.deepEqual(Object.keys(f).sort(), ["archive", "dropped", "file", "titles"], "a moved row does not carry exactly the row's four fields");
    assert.deepEqual(f.dropped, []);
  }
  assert.deepEqual(moved.map((f) => f.titles), [[D1_TITLE], [B1_TITLE]]);

  const again = await runArchive(repo, ["--json"]);
  assert.deepEqual(JSON.parse(again), { archived: false, commit: null, moved: [] });
});

// --- the Health card: a confirming second click, then the same archive ---

/** The two Health-card functions this case drives, as clientScope hands them back. */
interface ArchiveCardFns {
  archiveBacklogClick: () => Promise<void>;
  paintArchiveBacklogButton: () => void;
}

test("the dashboard Health card's Archive backlog button runs the same archive after a confirming second click", async () => {
  // The client half: the settings-cards region's archiveBacklogClick, driven in-process as
  // test/gui-client-settings.test.ts drives it — the first click only arms the confirm slot
  // (the button repaints to its confirm label and posts nothing), the second posts the
  // endpoint src/gui/gui-routes.ts wires to handleArchiveBacklog.
  const posts: Array<{ path: string; body: unknown }> = [];
  const flashes: string[] = [];
  const button = { textContent: "" };
  let armed = false;
  const { archiveBacklogClick, paintArchiveBacklogButton } = clientScope<ArchiveCardFns>(
    ["panel-build", "err-message", "settings-view", "settings-cards", "format"],
    ["archiveBacklogClick", "paintArchiveBacklogButton"],
    {
      confirmSlot: () => ({
        armed: () => armed,
        arm: () => {
          armed = true;
        },
        disarm: () => {
          armed = false;
        },
      }),
      document: { querySelector: () => button },
      $: () => ({ innerHTML: "", dataset: {} }),
      getJson: async () => ({ checks: [] }),
      postJson: async (path: string, body: unknown) => {
        posts.push({ path, body });
        return { ok: true, message: "" };
      },
      showFlash: (msg: string) => void flashes.push(msg),
    },
  );
  await archiveBacklogClick();
  assert.deepEqual(posts, [], "the first click posted instead of only arming the confirm");
  paintArchiveBacklogButton();
  assert.equal(button.textContent, "Confirm archive", "the armed button did not repaint to its confirm label");
  await archiveBacklogClick();
  assert.deepEqual(posts, [{ path: "/api/doctor-archive-backlog", body: {} }], "the confirming second click did not post the archive endpoint");
  assert.equal(button.textContent, "Archive backlog", "the button did not repaint to its idle label after the post");
  assert.equal(flashes[0], "Archiving the finished backlog entries…");

  // The handler half: the endpoint's default archive is the same archiveFinishedOnMain
  // `tumwater archive` runs — measured on a repo with finished entries, no injection.
  const repo = makeRepo();
  seedFinished(repo, D1, B1);
  const r = await captureJson((res) => handleArchiveBacklog(fakeReq("{}"), res, repo));
  const data = r.data as { ok: boolean; archived?: boolean; commit?: string };
  assert.equal(r.captured.status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.archived, true, "the endpoint did not run the archive on a repo holding finished entries");
  assert.equal(data.commit, head(repo), "the endpoint's commit is not the new HEAD");
  assert.match(headSubject(repo), /^tumwater\(operator\): Archive/);
  assert.ok(fs.readFileSync(path.join(repo, "PLANS-DONE.md"), "utf8").includes(`## Done\n\n### ${D1_TITLE}`), "the endpoint did not move the done plan");
  assert.ok(fs.readFileSync(path.join(repo, "BUGS-FIXED.md"), "utf8").includes(`## Fixed\n\n### ${B1_TITLE}`), "the endpoint did not move the fixed bug");
});
