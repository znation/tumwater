// Pins docs/feature-doctor.md's machine-checkable claims to the code that emits them, so a
// renamed or removed check, a changed DoctorReport field set, or a moved sentence breaks a named
// case instead of silently stale-ing the doc. The "Check families" section's example check names
// are measured against DOCTOR_CHECK_NAMES (src/doctor/doctor-check-names.ts) — the section names
// them by example, so a name the code does not hold is drift; its `codex …` placeholder is pinned
// to the codex family the code holds; its closing paragraph's outcome constructors and
// CheckOutcome shape to src/doctor/doctor-outcome.ts's exports; its intro's doctorSteps table to
// the private table runDoctor wires in src/doctor/doctor.ts. The Summary's
// `DoctorReport { header, checks, routing, verdict }` claim is measured against the interface's
// own fields (src/doctor/doctor-checks.ts) and against the object literal runDoctor returns. The
// check count, the config-key list and the `--only` absence are pinned by
// test/docs-commands.test.ts, and runDoctor's fixed order, header, verdict counting and the row
// behaviors by test/doctor.test.ts, test/doctor-checks.test.ts and the doctor-reap and
// doctor-follow files; none of those are re-pinned here. Every expected value comes from the
// code's own exports, never from what the command printed. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { runDoctor } from "../src/doctor/doctor.js";
import { checkBuildCheck } from "../src/doctor/doctor-project-checks.js";
import {
  failOutcome,
  noConfigOutcome,
  okOutcome,
  warnOutcome,
} from "../src/doctor/doctor-outcome.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DOC_TEXT = fs.readFileSync(path.join(ROOT, "docs/feature-doctor.md"), "utf8");

function srcText(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

/** Collapse every whitespace run to one space, so a claim wrapped across lines matches one
 * regex regardless of how the markdown wraps it. */
function collapsed(text: string): string {
  return text.replace(/\s+/g, " ");
}

/** The text of the doc's `## <name>` section: from its heading to the next top-level heading. */
function docSection(name: string): string {
  const m = new RegExp(`^## ${name}\\n([\\s\\S]*?)(?=^## )`, "m").exec(DOC_TEXT);
  assert.ok(m !== null, `docs/feature-doctor.md no longer has a ## ${name} section`);
  return m[1] ?? "";
}

function checkFamiliesSection(): string {
  return docSection("Check families");
}

/** Every backticked token in `text`, in order. */
function backtickedTokens(text: string): string[] {
  return [...text.matchAll(/`([^`\n]+)`/g)]
    .map((m) => m[1])
    .filter((t): t is string => t !== undefined);
}

/** The section's backticked tokens that name code identifiers, commands, the gh binary or a
 * dashboard key rather than a doctor check name. The ones that are claims about this codebase —
 * doctorSteps, checkBuildCheck, the four outcome constructors, CheckOutcome's shape, the
 * github-upstream-closes banner key, the --list-checks listing, the git clean dry run — get their
 * own pin below; `gh` is an external binary the github issues row probes. */
const NON_CHECK_NAME_TOKENS = new Set([
  "doctorSteps",
  "tumwater doctor --list-checks",
  "codex …",
  "checkBuildCheck",
  "gh",
  "github-upstream-closes",
  "git clean -nd",
  "name",
  "CheckOutcome",
  "okOutcome",
  "warnOutcome",
  "failOutcome",
  "noConfigOutcome",
]);

/** The DoctorReport interface's own field names, parsed from its declaration: an interface is a
 * compile-time shape, so its source text is the only runtime-readable form of it. */
function doctorReportFields(): string[] {
  const m = /export interface DoctorReport \{([\s\S]*?)\n\}/.exec(
    srcText("src/doctor/doctor-checks.ts"),
  );
  assert.ok(
    m !== null,
    "src/doctor/doctor-checks.ts no longer exports interface DoctorReport — the doc's Summary names it",
  );
  return [...(m[1] ?? "").matchAll(/^ {2}(\w+)\??:/gm)].map((f) => f[1] ?? "");
}

/** runDoctor's own source text: the function the doc's Summary and the Check families intro
 * both point at. */
function runDoctorBody(): string {
  const body = /export async function runDoctor\([\s\S]*?\n\}/.exec(
    srcText("src/doctor/doctor.ts"),
  );
  assert.ok(
    body !== null,
    "src/doctor/doctor.ts no longer exports an async function runDoctor — the doc's Summary names it",
  );
  return body[0] ?? "";
}

/** The keys of the object literal runDoctor returns — the doc's Summary claims runDoctor
 * composes the DoctorReport shape, and this is the composition's source-level form. */
function runDoctorReturnKeys(): string[] {
  const ret = /return \{([^}]*)\};/.exec(runDoctorBody());
  assert.ok(
    ret !== null,
    "runDoctor no longer returns an object literal — the doc's Summary claims it composes the DoctorReport shape",
  );
  return (ret[1] ?? "")
    .split(",")
    .map((part) => part.split(":")[0]?.trim() ?? "")
    .filter((key) => key !== "");
}

test("every backticked check name in docs/feature-doctor.md's Check families section is a DOCTOR_CHECK_NAMES member", () => {
  const section = checkFamiliesSection();
  const bullets = section.split("\n").filter((line) => line.startsWith("- **"));
  assert.ok(
    bullets.length > 0,
    "docs/feature-doctor.md's Check families section lists no family bullets — the section's shape has changed",
  );
  for (const bullet of bullets) {
    const named = backtickedTokens(bullet).filter((t) => !NON_CHECK_NAME_TOKENS.has(t));
    assert.ok(
      named.length > 0,
      `the Check families bullet "${collapsed(bullet).slice(0, 60)}…" names no check name — the section's shape has changed`,
    );
  }
  const names = backtickedTokens(section).filter((t) => !NON_CHECK_NAME_TOKENS.has(t));
  assert.ok(
    names.length >= 20,
    `the Check families scan found only ${names.length} check names — the section's shape has changed`,
  );
  for (const name of names) {
    assert.ok(
      (DOCTOR_CHECK_NAMES as readonly string[]).includes(name),
      `docs/feature-doctor.md's "Check families" section names \`${name}\` as a doctor check, but DOCTOR_CHECK_NAMES holds no such name — the check was renamed or removed`,
    );
  }
});

test("docs/feature-doctor.md's `codex …` placeholder stands for codex checks the code holds", () => {
  assert.ok(
    backtickedTokens(checkFamiliesSection()).includes("codex …"),
    "docs/feature-doctor.md's Check families section no longer elides the codex rows with `codex …` — the placeholder the name scan skips is gone",
  );
  const codexNames = DOCTOR_CHECK_NAMES.filter((n) => n.startsWith("codex "));
  assert.ok(
    codexNames.length > 0,
    "docs/feature-doctor.md's Check families section names the `codex …` rows, but DOCTOR_CHECK_NAMES holds no codex check — the codex checks were renamed or removed",
  );
});

test("docs/feature-doctor.md's Summary DoctorReport shape claim matches the DoctorReport interface's fields", () => {
  const claim = /`DoctorReport` \(src\/doctor\/doctor-checks\.ts: `\{ ([^}]+) \}`\)/.exec(
    collapsed(docSection("Summary")),
  );
  assert.ok(
    claim !== null,
    "docs/feature-doctor.md's Summary no longer claims the DoctorReport shape at src/doctor/doctor-checks.ts as `{ header, checks, routing, verdict }`",
  );
  const claimed = (claim[1] ?? "").split(",").map((f) => f.trim());
  const fields = doctorReportFields();
  assert.ok(
    fields.length > 0,
    "the DoctorReport interface parse found no fields — the interface's shape has changed",
  );
  const missing = claimed.filter((f) => !fields.includes(f));
  const extra = fields.filter((f) => !claimed.includes(f));
  assert.deepEqual(
    { missing, extra },
    { missing: [], extra: [] },
    `docs/feature-doctor.md's Summary claims DoctorReport { ${claim[1] ?? ""} } but the interface holds { ${fields.join(", ")} } — missing and extra fields must both be empty`,
  );
});

test("docs/feature-doctor.md's Summary claim that runDoctor composes the DoctorReport shape matches runDoctor's return", () => {
  assert.ok(
    collapsed(docSection("Summary")).includes("`runDoctor` (src/doctor/doctor.ts)"),
    "docs/feature-doctor.md's Summary no longer names runDoctor in src/doctor/doctor.ts",
  );
  assert.equal(
    typeof runDoctor,
    "function",
    "runDoctor is not an exported function of src/doctor/doctor.ts — the doc's Summary names it",
  );
  const keys = runDoctorReturnKeys();
  const fields = doctorReportFields();
  assert.deepEqual(
    [...keys].sort(),
    [...fields].sort(),
    `runDoctor returns { ${keys.join(", ")} } but DoctorReport holds { ${fields.join(", ")} } — the doc's Summary claims runDoctor composes the DoctorReport shape`,
  );
});

test("docs/feature-doctor.md's Check families closing paragraph names the outcome constructors and shape the code exports", () => {
  const section = collapsed(checkFamiliesSection());
  const claim =
    /Each row carries a `name` and a `CheckOutcome` \(ok\/warn\/fail \+ detail\), built with the `okOutcome`\/`warnOutcome`\/`failOutcome`\/`noConfigOutcome` constructors in src\/doctor\/doctor-outcome\.ts\./.exec(
      section,
    );
  assert.ok(
    claim !== null,
    "docs/feature-doctor.md's Check families section no longer claims the okOutcome/warnOutcome/failOutcome/noConfigOutcome constructors of src/doctor/doctor-outcome.ts",
  );
  for (const build of [okOutcome, warnOutcome, failOutcome, noConfigOutcome])
    assert.equal(
      typeof build,
      "function",
      "docs/feature-doctor.md's Check families paragraph names an outcome constructor src/doctor/doctor-outcome.ts no longer exports",
    );
  const outcomes = [okOutcome("d"), warnOutcome("d"), failOutcome("d"), noConfigOutcome()];
  for (const outcome of outcomes)
    assert.deepEqual(
      Object.keys(outcome).sort(),
      ["detail", "level"],
      "the doc's CheckOutcome claim: every outcome carries a level and a detail",
    );
  assert.deepEqual(
    [okOutcome("d").level, warnOutcome("d").level, failOutcome("d").level],
    ["ok", "warn", "fail"],
    "docs/feature-doctor.md's Check families paragraph claims the ok/warn/fail levels",
  );
  assert.ok(
    (["ok", "warn", "fail"] as string[]).includes(noConfigOutcome().level),
    "noConfigOutcome must produce one of the doc's ok/warn/fail levels",
  );
});

test("docs/feature-doctor.md's Check families intro names the doctorSteps table runDoctor composes", () => {
  assert.ok(
    collapsed(checkFamiliesSection()).includes(
      "The ordered `doctorSteps` table (src/doctor/doctor.ts) groups into families",
    ),
    "docs/feature-doctor.md's Check families intro no longer names the ordered doctorSteps table in src/doctor/doctor.ts",
  );
  assert.ok(
    srcText("src/doctor/doctor.ts").includes("function doctorSteps("),
    "src/doctor/doctor.ts no longer declares the doctorSteps table the doc's Check families intro names",
  );
  assert.ok(
    runDoctorBody().includes("doctorSteps("),
    "runDoctor no longer composes the doctorSteps table — the doc's Check families intro says the report's families come from that table",
  );
});

test("docs/feature-doctor.md's Check families section names code surfaces the code holds", () => {
  const tokens = backtickedTokens(checkFamiliesSection());
  if (tokens.includes("checkBuildCheck"))
    assert.equal(
      typeof checkBuildCheck,
      "function",
      "docs/feature-doctor.md's Check families section names checkBuildCheck, which src/doctor/doctor-project-checks.ts no longer exports",
    );
  if (tokens.includes("github-upstream-closes"))
    assert.ok(
      srcText("src/ui/team-alert-status.ts").includes('"github-upstream-closes"'),
      "docs/feature-doctor.md's Check families section names the github-upstream-closes banner key, which src/ui/team-alert-status.ts no longer holds",
    );
  if (tokens.includes("tumwater doctor --list-checks"))
    assert.ok(
      srcText("src/cli/cli-flag-specs.ts").includes('"--list-checks"'),
      "docs/feature-doctor.md's Check families section names tumwater doctor --list-checks, which src/cli/cli-flag-specs.ts no longer specs",
    );
  if (tokens.includes("git clean -nd"))
    assert.ok(
      srcText("src/doctor/doctor-project-checks.ts").includes('["clean", "-nd"]'),
      "docs/feature-doctor.md's Check families section describes the clean blockers row's git clean -nd dry run, which src/doctor/doctor-project-checks.ts no longer spawns",
    );
});
