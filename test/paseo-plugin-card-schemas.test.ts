/** The card and attachment schemas EXECUTED. test/paseo-plugin.test.ts reads shared/cards.ts
 * and shared/attachments.ts as text and pins their field lists against src's builders; that
 * check cannot see the shapes the schemas enforce. This file runs each schema over the data the
 * src builders actually emit and pins the rest of the wire contract: the state and verdict
 * vocabularies really reject (including a crossed vocabulary — a prompt state on a run card),
 * the nullable fields are nullable but still required keys, the card method and version the
 * plugin declares are the ones src sends, and the two RPC contracts plus the attachment source
 * descriptor name and shape the RPCs the server registers. A schema that drifted from the
 * builders would make every card read as a failed validation on the client — the mirror and
 * the rejections are both the plugin's card views' guarantee.
 *
 * The schema modules import zod and the SDK, and the root package holds neither (Budgets): only
 * paseo-plugin/node_modules has them, and the check's checkouts do not install them there — a
 * static import would drag the plugin's source into the root tsc program, where neither module
 * resolves (TS2307). So this file loads the plugin's SOURCE modules through computed specifiers
 * tsc cannot follow, run directly by node's native type stripping, and registers a scoped
 * resolve hook that re-resolves `zod` and `@getpaseo/*` as if the importer sat inside
 * paseo-plugin/. Where the plugin's deps are absent — the check's checkouts — or node cannot
 * strip types, the tests skip instead of failing, as test/paseo-plugin-status-schema.test.ts
 * does. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";
import { repoRoot } from "./helpers/repo-root.js";
import {
  promptCard,
  runCard,
  reviewCard,
  teamCard,
  mergeCard,
  questionCard,
  CARD_METHOD as SRC_CARD_METHOD,
  CARD_VERSION as SRC_CARD_VERSION,
} from "../src/acp/acp-cards.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
/** An importer inside the plugin package: node reads its package.json (type module) and finds
 * the plugin package's node_modules walking up from there. */
const PLUGIN_PARENT = pathToFileURL(path.join(ROOT, "paseo-plugin", "index.server.ts")).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "zod" || specifier.startsWith("@getpaseo/"))
      return nextResolve(specifier, { ...context, parentURL: PLUGIN_PARENT });
    return nextResolve(specifier, context);
  },
});

/** The exports the tests execute, typed as the tests use them: the import's specifier is
 * computed, so tsc types it `any` — the shape is pinned here by hand instead. */
interface Schema {
  safeParse(value: unknown): { success: true; data: unknown } | { success: false; error: { issues: unknown[] } };
}
interface Contract {
  name: string;
  input: Schema;
  output: Schema;
}
interface Descriptor {
  id: string;
  title: string;
  icon: string;
  pickerTitle: string;
  searchPlaceholder: string;
  search: Contract;
}

const depsInstalled = fs.existsSync(path.join(ROOT, "paseo-plugin", "node_modules", "zod"));
const SKIP =
  depsInstalled && process.features.typescript !== false
    ? false
    : `needs paseo-plugin/node_modules installed and a node that strips types (running node ${process.version})`;

const cardsModule = (depsInstalled
  ? await import(pathToFileURL(path.join(ROOT, "paseo-plugin", "shared", "cards.ts")).href)
  : undefined) as
  | {
      promptCardDataSchema: Schema;
      runCardDataSchema: Schema;
      reviewCardDataSchema: Schema;
      mergeCardDataSchema: Schema;
      teamCardDataSchema: Schema;
      questionCardDataSchema: Schema;
      CARD_METHOD: string;
      CARD_VERSION: number;
      tumwaterAnswerContract: Contract;
    }
  | undefined;
const attachmentsModule = (depsInstalled
  ? await import(pathToFileURL(path.join(ROOT, "paseo-plugin", "shared", "attachments.ts")).href)
  : undefined) as
  | { searchItemSchema: Schema; tumwaterSearchContract: Contract; attachmentSourceDescriptor: Descriptor }
  | undefined;

const promptCardData = cardsModule?.promptCardDataSchema as Schema;
const runCardData = cardsModule?.runCardDataSchema as Schema;
const reviewCardData = cardsModule?.reviewCardDataSchema as Schema;
const mergeCardData = cardsModule?.mergeCardDataSchema as Schema;
const teamCardData = cardsModule?.teamCardDataSchema as Schema;
const questionCardData = cardsModule?.questionCardDataSchema as Schema;
const pluginCardMethod = cardsModule?.CARD_METHOD as string;
const pluginCardVersion = cardsModule?.CARD_VERSION as number;
const answerContract = cardsModule?.tumwaterAnswerContract as Contract;
const searchItemSchema = attachmentsModule?.searchItemSchema as Schema;
const searchContract = attachmentsModule?.tumwaterSearchContract as Contract;
const sourceDescriptor = attachmentsModule?.attachmentSourceDescriptor as Descriptor;

/** One data object per card kind, built by the src builders whose output the schemas mirror. */
function builtCardData(): [string, Schema, unknown][] {
  return [
    ["prompt", promptCardData, promptCard({ id: "turn:p1", state: "taken", position: 2, role: "feature", source: "pi", run: 7 }).data],
    ["run", runCardData, runCard({ id: "run:pi#3@100", source: "pi", run: 3, state: "completed", result: "ok", summary: "one change", costUsd: 0.01, durationMs: 1200 }).data],
    ["review", reviewCardData, reviewCard({ id: "review:g1", verdict: null }).data],
    ["merge", mergeCardData, mergeCard({ sha: "0123456789abcdef0123456789abcdef01234567", role: "feature", summary: "a fix", ts: 1765000000000 }).data],
    ["team", teamCardData, teamCard({ id: "team:state", state: "paused", sentence: "The team is paused." }).data],
    ["question", questionCardData, questionCard({ id: "question:2", number: 2, title: "Which database?", asker: null, answered: false }).data],
  ];
}

/** A complete search hit, the shape src/paseo/paseo-search.ts's SearchItem declares. */
function searchHit(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "/repo:run:pi#3",
    identifier: "pi 3",
    title: "Run 3 finished",
    subtitle: "feature · completed",
    url: "file:///repo",
    text: "the run's output",
    resourceType: "run",
    ...overrides,
  };
}

test("each card schema accepts the data the src builders emit, unchanged", { skip: SKIP }, () => {
  // The mirror promise: each schema declares exactly what its builder emits — no field dropped,
  // renamed, or reshaped on the way through — and the vocabulary admits the built values.
  for (const [kind, schema, data] of builtCardData()) {
    const parsed = schema.safeParse(data);
    if (!parsed.success) assert.fail(`${kind} card data failed the schema: ${JSON.stringify(parsed.error.issues)}`);
    assert.deepEqual(parsed.data, data, `${kind} card data did not survive the schema unchanged`);
  }
});

test("the card state vocabularies reject states outside them", { skip: SKIP }, () => {
  // Each schema's own enum: a state word its kind never sends must read as a failed card, not
  // a half-card the client cannot render. The run card's list is the feed's run states — a
  // prompt state like "done" crossed onto it is exactly the drift this check exists for.
  assert.equal(promptCardData.safeParse({ state: "exploded", position: 1, role: "feature" }).success, false);
  assert.equal(runCardData.safeParse({ source: "pi", run: 1, state: "done" }).success, false);
  assert.equal(teamCardData.safeParse({ state: "restarting", sentence: "x" }).success, false);
  assert.equal(reviewCardData.safeParse({ verdict: "maybe", reasons: [] }).success, false);
});

test("the review schema takes a null verdict while the gate works, and requires reasons", { skip: SKIP }, () => {
  // ReviewCardVerdict carries null while the gate segment is still working; the reasons list is
  // a required field (the builder defaults it to []), not an optional one.
  const working = reviewCardData.safeParse({ verdict: null, reasons: [] });
  if (!working.success) assert.fail(`a working-gate card failed: ${JSON.stringify(working.error.issues)}`);
  assert.equal((working.data as { verdict: unknown }).verdict, null);
  assert.equal(reviewCardData.safeParse({ verdict: "approve" }).success, false);
});

test("the question schema requires the asker key even when null, and requires answered", { skip: SKIP }, () => {
  // asker is string | null — the key must be present either way; a heading that names no asker
  // still carries the key. answered is a required boolean: the card's whole state.
  assert.equal(questionCardData.safeParse({ number: 1, title: "t", asker: null, answered: true }).success, true);
  assert.equal(questionCardData.safeParse({ number: 1, title: "t", answered: true }).success, false);
  assert.equal(questionCardData.safeParse({ number: 1, title: "t", asker: "coverage", answered: "yes" }).success, false);
});

test("the plugin's card method and version are the ones src sends", { skip: SKIP }, () => {
  // The server builds every card with src's CARD_METHOD/CARD_VERSION (src/acp/acp-cards.ts);
  // the plugin registers its renderers under its own declarations. The two must be identical —
  // a drift here means no card ever reaches a renderer.
  assert.equal(pluginCardMethod, SRC_CARD_METHOD);
  assert.equal(pluginCardMethod, "_tumwater/card");
  assert.equal(pluginCardVersion, SRC_CARD_VERSION);
  assert.equal(pluginCardVersion, 1);
});

test("the answer contract is the tumwater.answer RPC the card's Answer button calls", { skip: SKIP }, () => {
  assert.equal(answerContract.name, "tumwater.answer");
  // `{ cwd, question, decision }` in: the question NUMBER and the decision text — a string
  // question or a missing cwd is not the call the server handler runs.
  assert.equal(answerContract.input.safeParse({ cwd: "/repo", question: 3, decision: "yes" }).success, true);
  assert.equal(answerContract.input.safeParse({ cwd: "/repo", question: "3", decision: "yes" }).success, false);
  assert.equal(answerContract.input.safeParse({ question: 3, decision: "yes" }).success, false);
  // `{ ok, message }` out: both required — the button shows the message.
  assert.equal(answerContract.output.safeParse({ ok: true, message: "answered" }).success, true);
  assert.equal(answerContract.output.safeParse({ ok: "true", message: "x" }).success, false);
  assert.equal(answerContract.output.safeParse({ ok: true }).success, false);
});

test("the search item schema accepts the CLI's SearchItem shape and rejects incomplete hits", { skip: SKIP }, () => {
  // The item schema mirrors SearchItem (src/paseo/paseo-search.ts): all seven keys required,
  // all strings. A hit missing one reads as a failed item on the wire, not a half-row.
  const parsed = searchItemSchema.safeParse(searchHit());
  if (!parsed.success) assert.fail(`a complete hit failed the schema: ${JSON.stringify(parsed.error.issues)}`);
  assert.deepEqual(parsed.data, searchHit());
  assert.equal(searchItemSchema.safeParse(searchHit({ resourceType: undefined })).success, false);
  assert.equal(searchItemSchema.safeParse(searchHit({ url: undefined })).success, false);
  assert.equal(searchItemSchema.safeParse(searchHit({ id: 42 })).success, false);
});

test("the search contract is the tumwater.search RPC the source descriptor registers", { skip: SKIP }, () => {
  assert.equal(searchContract.name, "tumwater.search");
  // `{ query }` in: the picker's text — nothing else, and not optional.
  assert.equal(searchContract.input.safeParse({ query: "budget" }).success, true);
  assert.equal(searchContract.input.safeParse({}).success, false);
  // `{ items }` out: the schema-enforced hit list — at most ten is the server's cap, not the
  // schema's; a non-array or an incomplete item fails.
  assert.equal(searchContract.output.safeParse({ items: [searchHit()] }).success, true);
  assert.equal(searchContract.output.safeParse({ items: "no" }).success, false);
  assert.equal(searchContract.output.safeParse({ items: [searchHit({ title: undefined })] }).success, false);
  // The descriptor's search IS the contract the server answers — the same object, so the
  // client's picker runs the RPC tested above.
  assert.equal(sourceDescriptor.id, "tumwater");
  assert.equal(sourceDescriptor.search, searchContract);
});
