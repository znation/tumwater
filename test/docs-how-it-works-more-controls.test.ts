/** docs/how-it-works.md's "More controls" section pins — the guard that keeps the operator
 * guide's standing-alert-band claims from drifting from the code that emits them. The section
 * lists the eight standing doctor-twin alert keys, names `teamAlerts` in
 * `src/ui/team-alerts.ts` (with its per-domain builders) as the entry point, and promises that
 * `tumwater status` renders the same set. Each test extracts the quoted claim from the section
 * prose with a named regex and compares it against the keys buildStandingAlerts actually emits
 * (a fixture root that stands every arm) or against the source that wires the surfaces, never
 * by recomputing an expected value from the code under test. Anchors: the emission-order arms
 * of buildStandingAlerts (src/ui/team-alert-standings.ts), teamAlerts' standing passthrough
 * (src/ui/team-alerts.ts), and the CLI renderer's teamAlerts call (src/ui/status-render.ts).
 * A failure names the doc phrase it pinned, so the stale sentence points at itself. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildStandingAlerts } from "../src/ui/team-alert-standings.js";
import { teamAlerts } from "../src/ui/team-alerts.js";
import { defaultConfig } from "../src/config/config.js";
import { BRIEF_TEXT_MAX_CHARS, PROMPT_END, PROMPT_START } from "../src/brief/brief.js";
import { ROLE_LESSONS_MAX_BYTES, ROLE_NOTES_MAX_BYTES } from "../src/roles/role-notes-write.js";
import { roleLessonsPath, roleNotesPath, salvageDir } from "../src/paths.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { quotedClaim } from "./helpers/doc-claims.js";

const DOC = fileURLToPath(new URL("../../docs/how-it-works.md", import.meta.url));
const REPO = fileURLToPath(new URL("../..", import.meta.url));

/** The More controls section's prose — from its `## More controls` heading to the next `##`
 * heading, or to the end of the file (it is the last section) — whitespace-collapsed so a
 * sentence wrapped across lines still matches one regex. The guard fails the file (not silently
 * passes) when the heading moved or the section is gone. */
const raw = fs.readFileSync(DOC, "utf8");
const section =
  /^## More controls\n([\s\S]*?)(?=^## )/m.exec(raw)?.[1] ??
  /^## More controls\n([\s\S]*)$/m.exec(raw)?.[1] ??
  "";
test("the `## More controls` section exists in docs/how-it-works.md", () => {
  assert.notEqual(section, "", "docs/how-it-works.md: the `## More controls` section is gone — the heading moved");
});
const text = section.replace(/\s+/g, " ");

/** Find one quoted claim in the section prose; the failure names the phrase so a moved sentence
 * fails pointing at itself. */
function quoted(label: string, re: RegExp): RegExpMatchArray {
  return quotedClaim(text, label, re);
}

/** The alert-key list the section names: the eight backticked keys of the standing doctor-twin
 * sentence, plus the entry-point path and the CLI surface the sentence continues with. */
const bandClaim = quoted(
  "docs/how-it-works.md More controls: the standing doctor-twin band sentence",
  /the standing doctor twins((?:\s*`[^`]+`,)+\s*`[^`]+` and `[^`]+`)\s*\(`teamAlerts` in `([^`]+)` and its per-domain builders; `([^`]+)` renders the same set\)/,
);
const docKeys: string[] = [...bandClaim[1]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);
const entryPointPath = bandClaim[2]!;
const cliSurface = bandClaim[3]!;

/** A fixture root and config that stand every one of the eight arms: an over-cap brief block
 * (checkBrief warns for both the no-brief and brief-truncated rows), an over-bound role note,
 * an over-cap lessons store, a kept salvage patch, a multi-instance role over a small pool, and
 * the snapshot flags for the rest. */
function armedFixture(): { root: string; config: ReturnType<typeof defaultConfig> } {
  const root = makeRepo();
  const config = defaultConfig();
  fs.writeFileSync(
    path.join(root, "README.md"),
    `# p\n\n${PROMPT_START}\n${"x".repeat(BRIEF_TEXT_MAX_CHARS + 1)}\n${PROMPT_END}\n`,
  );
  fs.mkdirSync(path.dirname(roleNotesPath(root, "clean")), { recursive: true });
  fs.writeFileSync(roleNotesPath(root, "clean"), "x".repeat(ROLE_NOTES_MAX_BYTES + 1));
  fs.mkdirSync(path.dirname(roleLessonsPath(root, "feature")), { recursive: true });
  fs.writeFileSync(roleLessonsPath(root, "feature"), "y".repeat(ROLE_LESSONS_MAX_BYTES + 1));
  fs.mkdirSync(salvageDir(root), { recursive: true });
  fs.writeFileSync(path.join(salvageDir(root), "a.patch"), "body");
  config.roles["feature"] = { enabled: true, instances: 3 };
  config.roles["bugfix"] = { enabled: true, instances: 1 };
  config.worktreeSlots = 3; // below maxConcurrent 6 — the pool clause the arm reads
  return { root, config };
}

/** The snapshot half of the standing input: the raw flags whose standing state the fixture's
 * tree stands (the same object-literal shape test/docs-how-it-works-interruptions.test.ts uses —
 * StandingAlertsInput is module-private, the parameter is structurally typed). */
function armedFlags(savedAt: number) {
  return {
    noDeclaredCheck: true,
    noBrief: true,
    briefTruncated: true,
    roleNotesOverCap: [{ role: "clean", chars: ROLE_NOTES_MAX_BYTES + 1 }],
    roleLessonsOverCap: [{ role: "feature", bytes: ROLE_LESSONS_MAX_BYTES + 1, lessons: 1 }],
    salvagePatches: [{ position: 1, file: "a.patch", savedAt, bytes: 4 }],
    configProblem: "tumwater.json is missing — the team is running on its last known-good config",
  };
}

test("the section's eight alert keys are exactly the keys buildStandingAlerts emits, in order", () => {
  assert.equal(docKeys.length, 8, `the doc sentence names eight keys, it names ${docKeys.length}: ${docKeys.join(", ")}`);
  const { root, config } = armedFixture();
  const alerts = buildStandingAlerts({ snap: armedFlags(Date.now() - 3_600_000), config, root });
  assert.deepEqual(
    alerts.map((a) => a.key),
    docKeys,
    `buildStandingAlerts emits ${alerts.map((a) => a.key).join(", ")} — the doc's list (${docKeys.join(", ")}) has drifted from the builder's arms and their emission order`,
  );
});

test("the section's entry point exists at the path it names and passes the standing set through", () => {
  assert.ok(
    fs.existsSync(path.join(REPO, entryPointPath)),
    `docs/how-it-works.md More controls names ${entryPointPath}, but no such file exists`,
  );
  assert.equal(typeof teamAlerts, "function", `${entryPointPath} no longer exports teamAlerts`);
  // The per-domain-builder wiring: team-alerts.ts pulls the standing builder from its own
  // module and pushes its output, so the eight keys the doc lists reach teamAlerts' callers.
  const source = fs.readFileSync(path.join(REPO, entryPointPath), "utf8");
  assert.match(
    source,
    /import \{ buildStandingAlerts \} from "\.\/team-alert-standings\.js"/,
    `${entryPointPath} no longer imports buildStandingAlerts from its per-domain standings module`,
  );
  assert.match(
    source,
    /out\.push\(\.\.\.buildStandingAlerts\(standings\)\)/,
    `${entryPointPath} no longer pushes buildStandingAlerts' output into the alert list`,
  );
  // The dashboard payload's own import of the entry point (the plan's location anchor): the
  // payload's `alerts` field is teamAlerts' output, so the standing set reaches the GUI too.
  const payload = fs.readFileSync(path.join(REPO, "src/ui/status-payload.ts"), "utf8");
  assert.match(
    payload,
    /import \{ teamAlerts \} from "\.\/team-alerts\.js"/,
    "src/ui/status-payload.ts no longer imports teamAlerts — the doc's entry-point claim has drifted",
  );
  // Behavior: the standing set flows through teamAlerts itself, in the doc's order.
  const { root, config } = armedFixture();
  const snap = armedFlags(Date.now() - 3_600_000);
  const standing = teamAlerts(
    { running: true, budget: { spentUsd: 1, capUsd: 10, capHitAt: null, free: false, fallback: null }, budgetPausedRoles: [] },
    [],
    [],
    Date.now(),
    [],
    null,
    { snap, config, root },
  );
  assert.deepEqual(
    standing.filter((a) => docKeys.includes(a.key)).map((a) => a.key),
    docKeys,
    `teamAlerts no longer passes the standing set through in the doc's order`,
  );
});

test("the section's `tumwater status` claim: the CLI renderer feeds teamAlerts the standing input", () => {
  assert.equal(cliSurface, "tumwater status", `the doc sentence names the CLI surface as \`${cliSurface}\``);
  // `tumwater status` renders its attention banners from the one shared source: status-render.ts
  // imports teamAlerts and calls it with the standing input ({ snap, config, root }), so the
  // standing set the doc lists is the set the CLI draws. Pinned at the source level — the
  // rendered-banner behavior itself is pinned in test/team-alerts.test.ts.
  const render = fs.readFileSync(path.join(REPO, "src/ui/status-render.ts"), "utf8");
  assert.match(
    render,
    /import \{ teamAlerts \} from "\.\/team-alerts\.js"/,
    "src/ui/status-render.ts no longer imports teamAlerts — the doc's `tumwater status` claim has drifted",
  );
  assert.match(
    render,
    /teamAlerts\(\s*snap,[\s\S]*?\{ snap, config: configForStatus\(root\), root \}/,
    "src/ui/status-render.ts's teamAlerts call no longer passes the standing input { snap, config, root }",
  );
});
