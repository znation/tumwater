/** test/paseo-search.test.ts — `tumwater paseo search` payload builder (src/paseo/paseo-search.ts,
 * part 11a/13) over a temp checkout with fixture runs, backlog entries and a pi transcript: the
 * `<role> <run>` query, word queries over entries, entry-number queries, the 10-item cap, the
 * 64 KiB text cut with its truncation note (and the cut never splitting a surrogate pair), the
 * url forms (file:// without a GitHub remote, a github.com URL with one), and a --cwd with no
 * tumwater.json contributing nothing. Plus the CLI surface: the contract error for a bad
 * --contract and the help listing the subcommand. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  searchItems,
  clampText,
  PASEO_SEARCH_MAX_ITEMS,
  PASEO_SEARCH_MAX_TEXT_BYTES,
  PASEO_SEARCH_TRUNCATION_NOTE,
} from "../src/paseo/paseo-search.js";
import { piLogPath } from "../src/paths.js";
import { HELP } from "../src/cli/cli-help-text.js";
import { cli } from "./helpers/cli-harness.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { writeEvents, writeLogLines } from "./fixtures/log-fixtures.js";
import { kindMarker, userLine, assistantBlocks } from "./fixtures/pi-events.js";

/** Make `dir` a git checkout — the shape repoToplevel resolves — so the fixture root answers a
 * toplevel without depending on where the temp tree sits in another repo. */
function gitInit(dir: string): void {
  execFileSync("git", ["init", "-q"], { cwd: dir });
}

/** A fixture checkout the search walks: a tumwater.json (the initialized marker), one bugfix run
 * (#812) in the events log with a pi transcript, one planned feature, one open bug and one open
 * question. Returns the root. */
function fixtureCheckout(): string {
  const root = tmpdir("paseo-search-");
  gitInit(root);
  fs.writeFileSync(path.join(root, "tumwater.json"), "{}\n");
  writeEvents(root, [{ ts: 1000, source: "bugfix", type: "run_start", run: 812 }]);
  writeLogLines(piLogPath(root, "bugfix"), [
    kindMarker("author"),
    userLine("Why did the flake fail?", 1500),
    assistantBlocks([{ type: "text", text: "I fixed the flake by pinning the clock." }]),
  ]);
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    ["# Plans", "", "## Planned", "",
     "### Fix the widget flake (planned 2026-12-01 by the plan role)", "",
     "**Goal.** Make the widget suite deterministic.", "",
     "## Done", ""].join("\n"),
  );
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    ["# Bugs", "", "## Open", "",
     "### Widget flickers on hover (found by the qa role 2026-12-02)", "",
     "**Repro.** Hover the widget.", "",
     "## Fixed", ""].join("\n"),
  );
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    ["# Questions", "", "## Open", "",
     "### Which theme should ship? (asked by the director role 2026-12-03)", "",
     "Pick a theme.", ""].join("\n"),
  );
  return root;
}

test("a `<role> <run>` query returns that run with its transcript as text", async () => {
  const items = await searchItems([fixtureCheckout()], "bugfix 812");
  assert.equal(items.length, 1);
  const run = items[0]!;
  assert.equal(run.resourceType, "run");
  assert.equal(run.identifier, "bugfix 812");
  assert.match(run.text, /I fixed the flake by pinning the clock\./);
});

test("a word query finds the planned entry containing it", async () => {
  const items = await searchItems([fixtureCheckout()], "deterministic");
  const plans = items.filter((i) => i.resourceType === "plan");
  assert.equal(plans.length, 1);
  assert.equal(plans[0]!.identifier, "plan 1");
  assert.equal(plans[0]!.title, "Fix the widget flake");
  assert.equal(plans[0]!.subtitle, "PLANS.md ## Planned");
  assert.match(plans[0]!.text, /Fix the widget flake\n\n/); // the --show shape: title, blank line, body
});

test("a query by question number returns the open question's text", async () => {
  const items = await searchItems([fixtureCheckout()], "1");
  const questions = items.filter((i) => i.resourceType === "question");
  assert.equal(questions.length, 1);
  assert.equal(questions[0]!.identifier, "question 1");
  assert.match(questions[0]!.text, /Pick a theme\./);
});

test("more than 10 matches return exactly 10 items", async () => {
  const root = tmpdir("paseo-search-cap-");
  gitInit(root);
  fs.writeFileSync(path.join(root, "tumwater.json"), "{}\n");
  const entries = ["# Plans", "", "## Planned", ""];
  for (let n = 1; n <= 12; n++) entries.push(`### zquery entry ${n} (planned 2026-12-01 by the plan role)`, "");
  fs.writeFileSync(path.join(root, "PLANS.md"), entries.join("\n"));
  const items = await searchItems([root], "zquery");
  assert.equal(items.length, PASEO_SEARCH_MAX_ITEMS);
  assert.equal(items[0]!.identifier, "plan 1");
});

test("a 100 KiB transcript comes back cut at 64 KiB with the truncation note", async () => {
  const root = tmpdir("paseo-search-cut-");
  gitInit(root);
  fs.writeFileSync(path.join(root, "tumwater.json"), "{}\n");
  writeEvents(root, [{ ts: 1000, source: "perf", type: "run_start", run: 7 }]);
  // The transcript renderer keeps at most 4 lines per assistant message (transcript.ts's
  // TEXT_LINES_PER_MESSAGE), so a big rendered transcript takes many messages: 200 messages of
  // 4 lines each render well past 64 KiB.
  writeLogLines(piLogPath(root, "perf"), [
    kindMarker("author"),
    userLine("Make it fast.", 1500),
    ...Array.from({ length: 200 }, (_, n) =>
      assistantBlocks([{ type: "text", text: Array.from({ length: 6 }, (_, k) => `${"measured win ".repeat(20)} ${n}-${k}`).join("\n") }]),
    ),
  ]);
  const items = await searchItems([root], "perf 7");
  assert.equal(items.length, 1);
  const text = items[0]!.text;
  assert.ok(Buffer.byteLength(text, "utf8") <= PASEO_SEARCH_MAX_TEXT_BYTES);
  assert.ok(text.endsWith(PASEO_SEARCH_TRUNCATION_NOTE));
});

test("a cut landing inside a surrogate pair drops the lone half", () => {
  const budget = PASEO_SEARCH_MAX_TEXT_BYTES - Buffer.byteLength(PASEO_SEARCH_TRUNCATION_NOTE, "utf8");
  // Each `x` costs 1 byte, the emoji's two code units 3 bytes each: budget - 4 `x`s fit, the
  // high half fits (budget - 1 bytes used), the low half does not — so the raw code-unit cut
  // would keep a lone high surrogate. The pair guard drops the whole emoji instead.
  const cut = clampText("x".repeat(budget - 4) + "\u{1F600}" + "y".repeat(100));
  assert.equal(cut, "x".repeat(budget - 4) + PASEO_SEARCH_TRUNCATION_NOTE);
  assert.ok(Buffer.byteLength(cut, "utf8") <= PASEO_SEARCH_MAX_TEXT_BYTES);
});

test("every url parses: file:// without a GitHub remote, a github.com URL with one", async () => {
  const plain = fixtureCheckout();
  const noRemote = await searchItems([plain], "widget");
  assert.ok(noRemote.length > 0);
  for (const item of noRemote) {
    const url = new URL(item.url); // throws when it does not parse
    assert.equal(url.protocol, "file:");
  }
  const hosted = tmpdir("paseo-search-gh-");
  execFileSync("git", ["init", "-q"], { cwd: hosted });
  execFileSync("git", ["config", "remote.origin.url", "git@github.com:acme/widgets.git"], {
    cwd: hosted,
  });
  fs.writeFileSync(path.join(hosted, "tumwater.json"), "{}\n");
  fs.writeFileSync(path.join(hosted, "BUGS.md"), ["# Bugs", "", "## Open", "", "### One bug (found by the qa role 2026-12-02)", "", "body", ""].join("\n"));
  const withRemote = await searchItems([hosted], "bug");
  assert.ok(withRemote.length > 0);
  for (const item of withRemote) {
    const url = new URL(item.url);
    assert.equal(url.origin, "https://github.com");
    assert.ok(url.pathname.startsWith("/acme/widgets"));
  }
  const plan = withRemote.find((i) => i.resourceType === "bug");
  assert.equal(plan?.url, "https://github.com/acme/widgets/blob/HEAD/BUGS.md");
});

test("a --cwd with no tumwater.json contributes no items and is not an error", async () => {
  const plain = tmpdir("paseo-search-plain-");
  gitInit(plain); // a git checkout with no tumwater.json: uninitialized, contributes nothing
  const items = await searchItems([plain], "widget");
  assert.deepEqual(items, []);
});

test("a bad contract answers the contract error and exits 2 (spawned CLI)", async () => {
  const res = await cli(tmpdir("paseo-search-cli-"), "paseo", "search", "--contract", "2", "--query", "x");
  assert.equal(res.code, 2);
  const value = JSON.parse(res.stdout);
  assert.equal(value.error, "contract");
  assert.equal(value.asked, 2);
  assert.deepEqual(value.supported, [1]);
});

test("tumwater help lists the search subcommand with its flags", () => {
  assert.match(HELP, /tumwater paseo search --contract <n> --query <text> \[--cwd <dir>\]…/);
});
