// Pins docs/cli.md's "Steer from your own agent" table row's machine-checkable claims to the
// code that emits them, so a renamed guide section, a changed mirror phrase, a changed
// project-section fact, a changed no-arg rule, or drifted row text breaks a named case instead
// of silently stale-ing the doc. Measured 2026-12-13 against: GUIDE_BODY, projectSection,
// guideText, cmdGuide, MIRROR_CLAUSE and REQUIRES_CLAUSE in src/operator/operator-guide.ts,
// cmdGuideCase in src/cli.ts (the `guide` row of COMMAND_HANDLERS:
// rejectUnknownArgs("guide", args, []), deliberately no ready-repo gate), the takes-no-arguments
// refusal in src/cli/cli-flag-specs.ts's rejectUnknownFlag, HELP/helpStanzas in
// src/cli/cli-help.ts (the listing the row's "always names the commands" claim checks against),
// and describeCheck in src/build/build-check-report.ts (the Declared-check line's wording). The
// behavior is already pinned by test/operator-guide.test.ts; this file pins the doc side of the
// same contract — what the row says about the guide, checked against the emitters — so each case
// quotes the row's claim, then checks the printed text it points at. The row's "(claude, codex,
// omp)" parenthetical is an audience description that lives in the emitter's module doc comment
// and is never printed, so the pin covers the claims about the printed text. Tests only; no
// behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { quotedClaim, tableRowText } from "./helpers/doc-claims.js";
import { oneLine } from "./helpers/oracles.js";
import { cli } from "./helpers/cli-harness.js";
import { makeRepo, tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { writeOrchestratorMarker } from "./fixtures/log-fixtures.js";
import { guideText } from "../src/operator/operator-guide.js";
import { HELP, helpStanzas } from "../src/cli/cli-help.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DOC_PATH = `${ROOT}/docs/cli.md`;

/** The "Steer from your own agent" table row with its whitespace collapsed, so a claim wrapped
 * across the table's lines still matches one regex; a moved row fails the file by name. */
function rowText(): string {
  return tableRowText(DOC_PATH, "Steer from your own agent");
}

/** The whitespace-collapsed text of a `## <heading>` section of the printed guide body, so a
 * claim the body hard-wraps across lines still matches one regex; a renamed section fails by
 * name. */
function guideSection(heading: string): string {
  const text = guideText();
  const start = text.indexOf(`## ${heading}`);
  assert.ok(start >= 0, `the guide has no \`## ${heading}\` section`);
  const rest = text.slice(start);
  const next = rest.indexOf("\n## ", 5);
  return oneLine(next >= 0 ? rest.slice(0, next) : rest);
}

test("docs-cli-guide: the row's orient theme is the Orient first section naming the five state commands", () => {
  const row = rowText();
  quotedClaim(row, "docs-cli-guide: the orient theme", /how to orient/);
  // The five state commands the row's "how to orient" theme maps to, each as a printed
  // `- `tumwater <command>` — ` bullet of the section.
  const section = guideSection("Orient first");
  for (const cmd of [
    "tumwater status",
    "tumwater history --result problems",
    "tumwater backlog",
    "tumwater doctor",
    "tumwater issues",
  ]) {
    assert.ok(section.includes(`\`${cmd}\` — `), `the Orient first section has no ${cmd} bullet`);
  }
});

test("docs-cli-guide: the row's one-run theme is the Writing a plan and Writing a bug sections", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-guide: the one-run theme",
    /how to write a plan or bug entry that one run can finish/,
  );
  // The one-run rule the theme maps to, stated in the section that carries it; the bug section
  // teaches the entry form the theme's "bug entry" half names.
  assert.ok(
    guideSection("Writing a plan").includes("One entry is one run's worth of work."),
    "the Writing a plan section states the one-run rule",
  );
  const bug = guideSection("Writing a bug");
  assert.ok(bug.includes("**Reproduce.**"), "the Writing a bug section teaches Reproduce.");
  assert.ok(bug.includes("**Suspected cause.**"), "the Writing a bug section teaches Suspected cause.");
});

test("docs-cli-guide: the row's mirror theme is the Mirroring section's literal phrase and closing rule", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-guide: the mirror theme",
    /how to mirror a GitHub issue from an entry's heading so tumwater closes it when the work finishes/,
  );
  const section = guideSection("Mirroring a GitHub issue");
  // The literal phrase the mirror scan reads out of a `### ` heading (issue-mirrors.ts's
  // mirroredNumbersOf); a paraphrase breaks the scan silently, so the exact text is written out
  // here, never read back out of the guide.
  assert.ok(section.includes("`mirrors GitHub issue #<n>`"), "the singular mirror phrase");
  // The placement rule and the closing rule the row's theme names.
  assert.ok(section.includes("Only a `### ` heading counts"), "the heading-only placement rule");
  assert.match(
    section,
    /closes it once every entry mirroring it sits in a `## Done`, `## Fixed` or `## Verified` section/,
  );
});

test("docs-cli-guide: the row's held-entries theme is the Rules section's working-on-it refusal", () => {
  const row = rowText();
  quotedClaim(row, "docs-cli-guide: the held-entries theme", /the rules about entries a role holds/);
  assert.match(
    guideSection("Rules"),
    /Never edit or move an entry `--list` marks `\[working on it: …\]` — a role holds it\./,
  );
});

test("docs-cli-guide: the row's own-edits theme is the Getting edits onto main section's land rule", () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-guide: the own-edits theme",
    /how to get your own edit onto main with `tumwater land`/,
  );
  const section = guideSection("Getting edits onto main");
  assert.ok(section.includes("`tumwater land`"), "the section names tumwater land");
  assert.match(section, /refusing \(exit 1\) a code conflict/);
});

test("docs-cli-guide: the row's always-names-its-commands claim holds against the help listing", () => {
  const row = rowText();
  quotedClaim(row, "docs-cli-guide: the commands claim", /always names the commands this tumwater has/);
  // The drift check the row makes about the shipped body: every backquoted `tumwater <command>`
  // token must be a command the help listing names, so a renamed command cannot leave the text
  // stale. Prose words after `tumwater` (the body's "tumwater runs a development team") do not
  // match the backquoted form, so only command tokens are checked.
  const listed = new Set(helpStanzas(HELP).map((s) => s.command));
  const quoted = [...guideText().matchAll(/`tumwater ([a-z][\w-]*)/g)].map((m) => m[1] as string);
  assert.ok(quoted.length > 0, "the guide quotes at least one command");
  assert.deepEqual(
    quoted.filter((c) => !listed.has(c)),
    [],
  );
});

/** A ready fixture repo with the given config: a git repo with one commit and a tumwater.json,
 * nothing installed under it. The expectations below are these literals, never values read back
 * out of the guide. */
function guideRepo(config: Record<string, unknown>): string {
  const root = makeRepo();
  writeConfig(root, config);
  return root;
}

test("docs-cli-guide: the row's ready-repo claim is projectSection's three fact lines, ending the guide", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-guide: the ready-repo claim",
    /inside a ready repo it ends with a \*\*This project\*\* section naming the base branch, the declared check, and whether a team is running/,
  );
  // Fixture A's own inputs: an explicit baseBranch and a `check.command` no npm detection could
  // produce, so a wrong lookup or an npm assumption fails here.
  const root = guideRepo({
    baseBranch: "release/3",
    check: { command: "cargo fmt --check && cargo test" },
  });
  const r = await cli(root, "guide");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stderr, "");
  assert.match(r.stdout, /## This project/);
  assert.match(r.stdout, /- Base branch: `release\/3`/);
  assert.match(r.stdout, /- Declared check: `cargo fmt --check && cargo test`/);
  assert.match(r.stdout, /- Team: no team is running here\./);
  // The row's "it ends with": the project section is the last thing the guide prints.
  const lines = r.stdout.trimEnd().split("\n");
  assert.match(lines[lines.length - 1] ?? "", /^- Team: /);
  // Fixture B: a repo declaring no check says so, and a recorded orchestrator pid reads as a
  // running team.
  const running = guideRepo({});
  writeOrchestratorMarker(running, ["feature"]);
  const r2 = await cli(running, "guide");
  assert.equal(r2.code, 0, r2.stderr);
  assert.match(r2.stdout, /- Declared check: none — tumwater\.json sets no `check\.command`/);
  assert.match(r2.stdout, /- Team: a team is running here now\./);
});

test("docs-cli-guide: the row's no-arguments claim is the takes-no-arguments refusal", async () => {
  const row = rowText();
  quotedClaim(row, "docs-cli-guide: the no-arguments claim", /Takes no arguments/);
  const root = guideRepo({ check: { command: "pytest -q" } });
  for (const arg of ["--json", "plan", "extra"]) {
    const r = await cli(root, "guide", arg);
    assert.equal(r.code, 1, `guide ${arg} exited ${r.code}: ${r.stdout}`);
    assert.match(r.stderr, /tumwater guide takes no arguments/);
    assert.equal(r.stdout, "");
  }
});

test("docs-cli-guide: the row's outside-a-repo claim is the static body alone at exit 0", async () => {
  const row = rowText();
  quotedClaim(
    row,
    "docs-cli-guide: the outside-a-repo claim",
    /works outside a repo, where it prints the same text without that section/,
  );
  // A plain temp dir: not a git repo, so no repo facts exist to print — the same static body
  // guideText() returns, with no project section.
  const dir = tmpdir("docs-cli-guide-no-repo-");
  const r = await cli(dir, "guide");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout.trimEnd(), guideText());
  assert.doesNotMatch(r.stdout, /This project/);
});
