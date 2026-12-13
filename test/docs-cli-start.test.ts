// Pins docs/cli.md's "Start the team" fenced block's `tumwater init --json` claims to the code
// that emits them, so a renamed or added ack field, a new bundled template, or a changed seeded
// bootstrap figure breaks a test instead of drifting the doc. Measured 2026-12-13 against: the
// private-then-exported `initJson` function in src/cli/cli-init.ts (the fourteen-key
// acknowledgement object), `templateCatalog()` in src/init/init-templates.ts (the bundled
// template ids), the `BOOTSTRAP_PLANS` const in src/init/init.ts (the seeded
// `bootstrap.untilPlansDone` figure), and cli-init.ts's `--list-templates --json` branch, which
// prints `{ command: "init", status: "templates", templates: templateCatalog() }` at source
// level. test/cli.test.ts pins the payload's behavior; this file pins the doc side of the same
// contract. The "Scripting the writes" ack fields stay pinned by test/docs-cli-scripting.test.ts
// in the other section. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { initJson } from "../src/cli/cli-init.js";
import { templateCatalog } from "../src/init/init-templates.js";
import { BOOTSTRAP_PLANS } from "../src/init/init.js";
import type { InitResult } from "../src/init/init.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DOC_PATH = `${ROOT}/docs/cli.md`;
const CLI_INIT_PATH = `${ROOT}/src/cli/cli-init.ts`;

/** The Start-the-team block: from its heading to the next `##` heading. */
function startBlock(): string {
  const doc = fs.readFileSync(DOC_PATH, "utf8");
  const start = doc.indexOf("## Start the team");
  assert.notEqual(start, -1, "docs/cli.md no longer has a `## Start the team` section");
  const rest = doc.slice(start + "## Start the team".length);
  const end = rest.indexOf("\n## ");
  assert.notEqual(end, -1, "the `## Start the team` section never ends with a `##` heading");
  return rest.slice(0, end);
}

/** The block's text with each bash-comment `#` marker and the line breaks removed, so a claim
 * that wraps across comment lines reads as one flowing sentence. */
function blockText(): string {
  return startBlock()
    .split("\n")
    .map((line) => line.replace(/^\s*#\s?/, ""))
    .join(" ");
}

/** A stub init result for the keys-only shape check: the field values do not matter, only that
 * the object initJson builds carries the doc's field list. */
function stubResult(overrides: Partial<InitResult> = {}): InitResult {
  return {
    created: ["tumwater.json"],
    leftAlone: [],
    committedFiles: [],
    committed: false,
    repoInitialized: true,
    branch: "main",
    adopted: false,
    readmeExists: false,
    wasRepo: false,
    dryRun: false,
    template: "blank",
    bootstrap: BOOTSTRAP_PLANS,
    ...overrides,
  };
}

test("docs-cli-start: the ack list names exactly the fields initJson returns", () => {
  const match = /one acknowledgement object \(([^)]*)\)/.exec(blockText());
  assert.ok(match, "the block no longer describes `one acknowledgement object (…) --json`");
  const docFields = match[1]!
    .split(",")
    .map((item) => item.trim().split(/\s+/)[0]!)
    .filter((word) => word.length > 0);
  const codeFields = Object.keys(initJson(stubResult()));
  assert.deepEqual(
    docFields,
    codeFields,
    "docs/cli.md's Start-the-team ack field list drifted from initJson's keys — " +
      `doc says [${docFields.join(", ")}], code returns [${codeFields.join(", ")}]`,
  );
});

test("docs-cli-start: the status claim names the two statuses initJson prints", () => {
  const initialized = initJson(stubResult({ created: ["tumwater.json"] }));
  const already = initJson(stubResult({ created: [] }));
  const claim = `status ${initialized.status} or ${already.status}`;
  assert.equal(already.status, "already_initialized", "the no-op status must stay a distinct value");
  assert.ok(
    blockText().includes(claim),
    `the block must claim \`${claim}\` for the status field, matching initJson's output`,
  );
});

test("docs-cli-start: the template-id list is exactly templateCatalog()'s ids", () => {
  const match = /bundled starting point \(([^)]*)\)/.exec(blockText());
  assert.ok(match, "the block no longer lists the bundled template ids");
  const docIds = match[1]!.split(",").map((id) => id.trim());
  const codeIds = templateCatalog().map((tpl) => tpl.id);
  assert.deepEqual(
    docIds,
    codeIds,
    "docs/cli.md's template-id list drifted from templateCatalog() — " +
      `doc says [${docIds.join(", ")}], code catalogs [${codeIds.join(", ")}]`,
  );
});

test("docs-cli-start: the seeded bootstrap figure equals BOOTSTRAP_PLANS", () => {
  const match = /"bootstrap": \{"untilPlansDone": (\d+)\}/.exec(blockText());
  assert.ok(
    match,
    "the block no longer claims the seeded `\"bootstrap\": {\"untilPlansDone\": N}` figure",
  );
  assert.equal(
    Number(match![1]),
    BOOTSTRAP_PLANS,
    `docs/cli.md claims untilPlansDone ${match![1]} but src/init/init.ts seeds ${BOOTSTRAP_PLANS}`,
  );
});

test("docs-cli-start: the init block documents --dry-run like the help topic does", () => {
  // BUGS.md 2026-12-13: the block listed every other init flag but --dry-run, so the reference
  // the README points at hid a flag `tumwater help init` documents and the command accepts.
  const text = blockText();
  assert.match(text, /add --dry-run\b/, "the Start-the-team block does not document --dry-run");
  assert.match(
    text,
    /--dry-run\b.*writing nothing/,
    "the block's --dry-run note must say the mode writes nothing, like help's `write nothing`",
  );
});

test("docs-cli-start: the --list-templates --json claim matches cli-init.ts's emission", () => {
  assert.ok(
    blockText().includes("--list-templates --json prints the catalog as a templates array"),
    "the block must claim `--list-templates --json prints the catalog as a templates array`",
  );
  const source = fs.readFileSync(CLI_INIT_PATH, "utf8");
  assert.match(
    source,
    /sayJson\(\{ command: "init", status: "templates", templates: templateCatalog\(\) \}\)/,
    "cli-init.ts's --list-templates --json branch no longer prints the templates-array object",
  );
});
