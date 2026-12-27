import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { fileUnder, repoRoot } from "./helpers/repo-root.js";
import { parseEntryDetails } from "../src/backlog/backlog-md.js";
import { policyOffenderLine, reportPolicyOffenders } from "../src/build/policy-offenders.js";

// Every live backlog entry heading carries a dated filing stamp: plans end with
// "(planned YYYY-MM-DD by the <role> role …)", bugs are filed "(found by the <role> role
// YYYY-MM-DD)" — or the stage self-check's "(filed by tumwater YYYY-MM-DD)" or a quarantined
// flake's "(quarantined by tumwater YYYY-MM-DD)" — and close
// "— fixed YYYY-MM-DD by the <role> role", and questions carry "(asked by <who>
// YYYY-MM-DD)". Every reader degrades silently without it: doctor's checkStaleBugs and
// checkStaleQuestions skip an undated heading, and questionAsker returns null on a
// malformed ask clause, so an unstamped entry never ages and the staleness row never
// names it. This scan makes the convention mechanical where entries are filed: one node:test
// over the three live backlog files, reporting through src/build/policy-offenders.ts so the
// merge gate attributes an unstamped heading to the change that filed it. Test-side only,
// node built-ins, no src change. The archives (PLANS-DONE.md, BUGS-FIXED.md), QUESTIONS.md's
// ## Answered, and PLANS.md's ## Done stay unread: their pre-gate stamp variants are valid
// records, and ## Done's stranded detection already reads those headings' stamps.

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));

// Each shape mirrors a reader of the stamp, and the token class is any single word (custom
// roles exist — the scan checks the shape, not role existence): the plans stamp behind
// filingDate's STAMP_DATE_RE (src/backlog/backlog.ts), the found-by stamp in the same regex's
// "found by" arm, the filed-by stamp the stage self-check files with (src/run/run-stage.ts),
// the quarantine stamp fileQuarantineBugsOnMain files and quarantinedTestId reads back for the
// filing dedupe (src/backlog/backlog-file-bugs.ts), the closer FIXED_DATE_RE reads, and the
// question clause questionAsker and
// questionFilingDate (src/backlog/backlog-question-answer.ts) parse — the date after
// "asked by", inside the clause's closing paren.
const PLANNED_STAMP_RE = /\(planned \d{4}-\d{2}-\d{2} by the [A-Za-z0-9_-]+ role\b/;
const FOUND_BY_STAMP_RE = /\(found by the [A-Za-z0-9_-]+ role \d{4}-\d{2}-\d{2}\b/;
const FILED_BY_STAMP_RE = /\(filed by tumwater \d{4}-\d{2}-\d{2}\b/;
const QUARANTINED_STAMP_RE = /\(quarantined by tumwater \d{4}-\d{2}-\d{2}\b/;
const FIXED_CLOSER_RE = /— fixed \d{4}-\d{2}-\d{2} by the [A-Za-z0-9_-]+ role\b/;
const ASKED_STAMP_RE = /\(asked by [A-Za-z0-9_-]+[^)]*?\b\d{4}-\d{2}-\d{2}/;
// The operator's own filing stamp: `tumwater plan` and `tumwater bug` append it as the heading's
// last parenthetical (src/backlog/backlog-write.ts's operatorStamp), and STAMP_DATE_RE reads its
// "reported" word, so the scan accepts it wherever a plan or a bug carries a filing stamp.
const OPERATOR_STAMP_RE = /\(reported by the user \d{4}-\d{2}-\d{2}\b/;

/** The filing stamp a ## Open bug heading may carry: the harness-dictated found-by shape, the
 * stage self-check's filed-by-tumwater shape, or the quarantine filing's quarantined-by shape.
 * The last two STAMP_DATE_RE deliberately does not age: self-check findings re-fire each run
 * until closed, and a quarantined flake waits by the quarantine list's own age, so neither is
 * a staleness row. */
function carriesFilingStamp(title: string): boolean {
  return (
    FOUND_BY_STAMP_RE.test(title) ||
    FILED_BY_STAMP_RE.test(title) ||
    QUARANTINED_STAMP_RE.test(title) ||
    OPERATOR_STAMP_RE.test(title)
  );
}

/** One gated (file, section) pair: the entries the scan reads, and the stamp test each of
 * their headings must carry. */
interface Gate {
  file: "PLANS.md" | "BUGS.md" | "QUESTIONS.md";
  section: "Planned" | "Open" | "Fixed";
  stamped: (title: string) => boolean;
}

const GATES: readonly Gate[] = [
  {
    file: "PLANS.md",
    section: "Planned",
    stamped: (title) => PLANNED_STAMP_RE.test(title) || OPERATOR_STAMP_RE.test(title),
  },
  { file: "BUGS.md", section: "Open", stamped: carriesFilingStamp },
  {
    file: "BUGS.md",
    section: "Fixed",
    stamped: (title) => carriesFilingStamp(title) && FIXED_CLOSER_RE.test(title),
  },
  { file: "QUESTIONS.md", section: "Open", stamped: (title) => ASKED_STAMP_RE.test(title) },
];

function gateOf(file: Gate["file"], section: Gate["section"]): Gate {
  const gate = GATES.find((g) => g.file === file && g.section === section);
  assert.ok(gate !== undefined, `no gate for ${file} ## ${section}`);
  return gate;
}

/** The headings of one gated section whose filing stamp its shape does not carry — read through
 * the same fence-aware parseEntryDetails walk plannedPlans, openBugs and openQuestions use, so
 * the scan sees exactly the headings the staleness rows would skip. A `### ` line inside a
 * fenced block is quoted content, never an entry. */
function unstampedHeadings(md: string, gate: Gate): string[] {
  return parseEntryDetails(md, gate.section)
    .filter((entry) => !gate.stamped(entry.title))
    .map((entry) => entry.title);
}

const POLICY_TITLE = "every live backlog entry heading carries its section's dated filing stamp";

/** The scan's one-line remedy, printed as `fix: <remedy>` before the offender lines: the shape
 * each gated section's heading must carry, so a run that trips the scan learns the stamp from
 * the failure itself. Shared with the report test below so the pinned `fix:` line cannot drift
 * from what the scan prints. */
const FIX_REMEDY =
  "add the dated filing stamp to the heading the scan names, in the shape its readers read: a " +
  "plan's trailing parenthetical \"(planned YYYY-MM-DD by the <role> role …)\", an open bug's " +
  "\"(found by the <role> role YYYY-MM-DD)\", \"(filed by tumwater YYYY-MM-DD)\" or \"(quarantined " +
  "by tumwater YYYY-MM-DD)\" or \"(reported by the user YYYY-MM-DD)\", a fixed " +
  "bug's filing stamp plus a \"— fixed YYYY-MM-DD by the <role> role\" closer, and an open " +
  "question's \"(asked by <who> YYYY-MM-DD)\" with the date after \"asked by\"";

test(POLICY_TITLE, () => {
  const root = repoRoot(TEST_DIR);
  const offenders: string[] = [];
  for (const gate of GATES) {
    for (const title of unstampedHeadings(fileUnder(root, gate.file), gate)) {
      offenders.push(`${gate.file}: ${title}`);
    }
  }
  // Name each offender as its own failing test, so a new offender on a red main is
  // distinguishable from main's own (the aggregate name alone hid it; BUGS.md 2026-11-05).
  for (const offender of offenders) {
    test(`violation ${offender}`, () => {
      assert.ok(false, `undated filing stamp on a live backlog heading: ${offender}`);
    });
  }
  // The offender lines themselves (policy-offenders.ts) print before the assertion fails, so
  // the check's complete output carries the list as well as this diff (BUGS.md 2026-11-08).
  reportPolicyOffenders(POLICY_TITLE, offenders, FIX_REMEDY);
  assert.deepEqual(offenders, []);
});

test("this scan reports each offender on a machine-readable policy-offender line", () => {
  // The scan must emit its own exact failing-test title with the shared prefix, or
  // runBuildCheck's failingOffenders never lists this scan's offenders for later attribution
  // (policy-offenders.ts).
  const line = policyOffenderLine(POLICY_TITLE, "BUGS.md: a heading");
  assert.ok(line.startsWith(`tumwater-policy-offender\t${POLICY_TITLE}\t`), `contracted line: ${line}`);
  assert.ok(line.endsWith("BUGS.md: a heading"), `contracted line: ${line}`);
});

test("a planted unstamped heading makes the scan's report carry its fix line first", (t) => {
  // The fixture's offender, computed exactly as the scan computes it, reported through the
  // same call: the `fix:` line leads, then one machine-readable line per offender.
  const printed: string[] = [];
  t.mock.method(console, "log", (line: string) => {
    printed.push(line);
  });
  const md = "## Planned\n\n### A plan filed without a stamp\n";
  const offenders = unstampedHeadings(md, gateOf("PLANS.md", "Planned")).map((t) => `PLANS.md: ${t}`);
  assert.deepEqual(offenders, ["PLANS.md: A plan filed without a stamp"]);
  reportPolicyOffenders(POLICY_TITLE, offenders, FIX_REMEDY);
  assert.deepEqual(printed, [
    `fix: ${FIX_REMEDY}`,
    policyOffenderLine(POLICY_TITLE, "PLANS.md: A plan filed without a stamp"),
  ]);
});

/** One `## <section>` document holding a single planted heading. */
function sectionDoc(section: Gate["section"], heading: string): string {
  return `# Doc\n\n## ${section}\n\n${heading}\n\nBody text.\n`;
}

test("the planned gate flags an unstamped heading and passes the dictated stamp", () => {
  const gate = gateOf("PLANS.md", "Planned");
  assert.deepEqual(unstampedHeadings(sectionDoc("Planned", "### A plan filed without a stamp"), gate), [
    "A plan filed without a stamp",
  ]);
  const stamped = sectionDoc("Planned", "### A plan (planned 2026-12-19 by the plan role; context)");
  assert.deepEqual(unstampedHeadings(stamped, gate), []);
  // The date rides the "planned" word in the dictated order, and the role word is part of the
  // shape: a stamp that puts the role before the date, drops the "role" word, or renames it is
  // malformed even though a date is present.
  for (const heading of [
    "### P (planned by the plan role 2026-12-19)",
    "### P (planned 2026-12-19 by plan)",
    "### P (planned 2026-12-19 by the planner)",
  ]) {
    const title = heading.slice("### ".length);
    assert.deepEqual(unstampedHeadings(sectionDoc("Planned", heading), gate), [title], heading);
  }
});

test("the planned and open-bug gates pass the operator's reported-by stamp, dateless stays out", () => {
  const planned = gateOf("PLANS.md", "Planned");
  const open = gateOf("BUGS.md", "Open");
  const operator = "(reported by the user 2026-12-26)";
  assert.deepEqual(unstampedHeadings(sectionDoc("Planned", `### P ${operator}`), planned), []);
  assert.deepEqual(unstampedHeadings(sectionDoc("Open", `### B ${operator}`), open), []);
  // The date is part of the shape: a bare "reported by the user" is still an offender.
  assert.deepEqual(
    unstampedHeadings(sectionDoc("Open", "### B (reported by the user)"), open),
    ["B (reported by the user)"],
  );
});

test("the open-bug gate flags a dateless found-by and passes each filing stamp", () => {
  const gate = gateOf("BUGS.md", "Open");
  assert.deepEqual(
    unstampedHeadings(sectionDoc("Open", "### B (found by the qa role)"), gate),
    ["B (found by the qa role)"],
  );
  assert.deepEqual(
    unstampedHeadings(sectionDoc("Open", "### B (found by the qa role 2026-12-19)"), gate),
    [],
  );
  // The stage self-check's own filing shape (src/run/run-stage.ts) is valid too, and a custom
  // role token — any single [A-Za-z0-9_-]+ word — passes: the shape, not the role's existence.
  assert.deepEqual(
    unstampedHeadings(sectionDoc("Open", "### B (filed by tumwater 2026-12-19)"), gate),
    [],
  );
  assert.deepEqual(
    unstampedHeadings(sectionDoc("Open", "### B (found by the my-custom_role-1 role 2026-12-19)"), gate),
    [],
  );
  // The quarantine filing's own shape (src/backlog/backlog-file-bugs.ts's QUARANTINE_TITLE_TAIL,
  // read back by quarantinedTestId for the filing dedupe) is a stamp shape too: the flake wait
  // ages by the quarantine list, not the staleness rows, the filed-by shape's trade.
  assert.deepEqual(
    unstampedHeadings(
      sectionDoc("Open", "### `flake one` failed, then passed on the same tree (quarantined by tumwater 2026-12-19)"),
      gate,
    ),
    [],
  );
  // The shape needs its date: a dateless quarantine heading stays an offender.
  assert.deepEqual(
    unstampedHeadings(
      sectionDoc("Open", "### `flake one` failed, then passed on the same tree (quarantined by tumwater)"),
      gate,
    ),
    ["`flake one` failed, then passed on the same tree (quarantined by tumwater)"],
  );
});

test("the fixed-bug gate requires the filing stamp and the closer together", () => {
  const gate = gateOf("BUGS.md", "Fixed");
  const filing = "B (found by the bugfix role 2026-12-10)";
  // A closer without the filing stamp, and a filing stamp without the closer, both fail: the
  // heading carries the ## Open filing stamp AND closes "— fixed …", the shape FIXED_DATE_RE
  // reads and the archive identity depends on.
  assert.deepEqual(
    unstampedHeadings(sectionDoc("Fixed", "### B — fixed 2026-12-19 by the bugfix role"), gate),
    ["B — fixed 2026-12-19 by the bugfix role"],
  );
  assert.deepEqual(unstampedHeadings(sectionDoc("Fixed", `### ${filing}`), gate), [filing]);
  const both = `### ${filing} — fixed 2026-12-19 by the bugfix role`;
  assert.deepEqual(unstampedHeadings(sectionDoc("Fixed", both), gate), []);
  // A quarantine entry fixed and moved to ## Fixed keeps its filing shape and closes: the
  // scan's Fixed gate reads the same filing-stamp-and-closer pair for it.
  const quarantined = "`flake one` failed, then passed on the same tree (quarantined by tumwater 2026-12-10)";
  assert.deepEqual(
    unstampedHeadings(sectionDoc("Fixed", `### ${quarantined} — fixed 2026-12-20 by the bugfix role`), gate),
    [],
  );
});

test("the open-question gate flags a date-before-asked-by stamp and passes the reader's shape", () => {
  const gate = gateOf("QUESTIONS.md", "Open");
  // The date must follow "asked by" inside the clause — exactly the shape questionFilingDate
  // reads; a date before it leaves the asker null and the question unageable.
  assert.deepEqual(
    unstampedHeadings(sectionDoc("Open", "### Q (asked 2026-10-19 by the plan role)"), gate),
    ["Q (asked 2026-10-19 by the plan role)"],
  );
  assert.deepEqual(unstampedHeadings(sectionDoc("Open", "### Q (asked by director)"), gate), [
    "Q (asked by director)",
  ]);
  assert.deepEqual(
    unstampedHeadings(sectionDoc("Open", "### Q (asked by director 2026-10-01)"), gate),
    [],
  );
  assert.deepEqual(
    unstampedHeadings(sectionDoc("Open", "### Q (asked by the plan role 2026-11-21)"), gate),
    [],
  );
});

test("the scan reads the gated sections only — the answered history stays unread", () => {
  // A pre-gate ask variant under ## Answered is a valid record (its stamp is tool-written by
  // backlog-question-answer.ts's markdown surgery); the same heading under ## Open would fail.
  const gate = gateOf("QUESTIONS.md", "Open");
  const md = "## Open\n\n_None yet._\n\n## Answered\n\n### Q (asked 2026-10-19 by the plan role)\n";
  assert.deepEqual(unstampedHeadings(md, gate), []);
});
