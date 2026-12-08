// Pins docs/backends.md's "**Per-run cap.**" and "**Stalled tool calls.**" paragraphs to the
// code they cite, so the prose cannot quote a dead fact: a config-key rename fails the cap's
// key check, a flag rename fails the cap's flag check, and a `toolCallStallSeconds` default
// change or threshold-formula change fails the stall check ("twice toolCallStallSeconds, at
// least 10 minutes"). The behavior itself is tested in test/runner-pi-claude.test.ts,
// test/run-resume.test.ts and test/command-shape.test.ts; this file only pins the doc.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { TOP_LEVEL_KEYS } from "../src/config/config-schema.js";
import { defaultConfig } from "../src/config/config.js";
import { stallThresholdMs } from "../src/pi/command-shape.js";
import { claudeArgs } from "../src/agent/claude/claude-args.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import type { OpenToolCall } from "../src/pi/pi-event-line.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The text of the docs/backends.md paragraph that starts with `lead`, up to the first blank
 * line (the file separates paragraphs with blank lines). */
function paragraph(lead: string): string {
  const lines = fs.readFileSync(path.join(ROOT, "docs/backends.md"), "utf8").split("\n");
  const anchor = lines.findIndex((l) => l.startsWith(lead));
  assert.ok(anchor >= 0, `docs/backends.md must contain the ${JSON.stringify(lead)} paragraph`);
  const body: string[] = [lines[anchor] ?? ""];
  for (let i = anchor + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "") break;
    body.push(line);
  }
  return body.join(" ");
}

/** The inline code spans (backtick fragments) of a paragraph, in order. */
function codeSpans(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? "");
}

test("docs-backends-guards: the Per-run cap paragraph quotes real config keys and claude's flag", () => {
  const text = paragraph("**Per-run cap.**");
  const spans = codeSpans(text);

  // The config keys the paragraph quotes: identifier-like spans (no dash, dot or space, so
  // `--max-budget-usd` is excluded), minus `handoff` — a resume cause, not a config key.
  const keys = spans.filter((s) => /^[A-Za-z][A-Za-z0-9_]*$/.test(s) && s !== "handoff");
  assert.deepEqual(
    keys.toSorted(),
    ["maxDailyCostUsd", "maxDailyCostUsdPerRole"],
    "docs/backends.md's Per-run cap paragraph must quote exactly the two cap config keys",
  );
  for (const key of keys) {
    assert.ok(
      (TOP_LEVEL_KEYS as readonly string[]).includes(key),
      `docs/backends.md's Per-run cap paragraph quotes \`${key}\`, but TOP_LEVEL_KEYS in src/config/config-schema.ts has no such key`,
    );
  }

  // The paragraph's quoted flag must reach claude's argv for an API-billed run.
  assert.ok(spans.includes("--max-budget-usd"), "the Per-run cap paragraph must quote `--max-budget-usd`");
  const { args } = claudeArgs({
    cwd: tmpdir(),
    model: "claude-sonnet-5-5",
    sessionId: "11111111-1111-4111-8111-111111111111",
    maxBudgetUsd: 1,
    prompt: "do it",
  });
  assert.ok(
    args.includes("--max-budget-usd"),
    "docs/backends.md says API-billed claude runs carry `--max-budget-usd`, but claudeArgs does not emit that flag",
  );
});

test("docs-backends-guards: the Stalled tool calls paragraph's threshold numbers match the code", () => {
  const text = paragraph("**Stalled tool calls.**");
  const spans = codeSpans(text);
  assert.ok(
    spans.includes("toolCallStallSeconds"),
    "docs/backends.md's Stalled tool calls paragraph must quote `toolCallStallSeconds`",
  );
  assert.ok(
    (TOP_LEVEL_KEYS as readonly string[]).includes("toolCallStallSeconds"),
    "docs/backends.md quotes `toolCallStallSeconds`, but TOP_LEVEL_KEYS in src/config/config-schema.ts has no such key",
  );

  const seconds = defaultConfig().toolCallStallSeconds;
  // The paragraph claims "at least 10 minutes, twice `toolCallStallSeconds`": twice the
  // default must equal the 10-minute floor the buffered threshold applies.
  assert.equal(
    2 * seconds * 1000,
    600_000,
    `docs/backends.md says the buffered threshold is "at least 10 minutes, twice toolCallStallSeconds", but twice the default (${seconds}s) is ${2 * seconds * 1000}ms`,
  );

  const call: OpenToolCall = { id: "1", label: "npm test", command: "npm test", lastActivityAt: 0 };
  // claude never streams tool output, so every open claude call — even one whose command
  // looks live (no pipe or redirect) — is judged by the buffered threshold.
  assert.equal(
    stallThresholdMs("claude", call, seconds * 1000),
    600_000,
    "docs/backends.md says every open claude tool call takes the buffered threshold of 10 minutes, but stallThresholdMs answers differently",
  );
  // The fork is real: a streaming backend (pi) with the same live command keeps the silence
  // threshold itself, which is what makes claude's buffered path the doc's subject.
  assert.equal(
    stallThresholdMs("pi", call, seconds * 1000),
    seconds * 1000,
    "a pi call with a live command must keep the plain silence threshold, unlike claude's buffered one",
  );
});
