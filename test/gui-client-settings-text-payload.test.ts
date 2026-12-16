import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleBrief, handlePrinciples } from "../src/gui/gui-admin-endpoints.js";
import { BRIEF_TEXT_MAX_CHARS } from "../src/brief/brief.js";
import { PRINCIPLES_MAX_CHARS } from "../src/prompt/principles.js";
import { captureJson } from "./fakes/fake-res.js";
import { initializedRepo } from "./fixtures/repo-fixtures.js";
import { clientScope } from "./helpers/gui-client-scope.js";

// The dashboard's Settings view Brief and Principles cards, joined to the documents
// /api/brief and /api/principles actually serve: each handler serves its document over a
// seeded fixture repo (the brief block handleBrief reads from the fixture's README.md, the
// PRINCIPLES.md written here with markup-flavored text), then the view's real fetch paths —
// fetchBrief and fetchPrinciples — paint through the settings-view/settings-cards region
// chain with a getJson stand-in dispatching on path to the served documents and a $ stub
// keyed per card id. Every assertion reads the served document's own fields (file, prompt,
// text, chars, maxChars), so renaming `prompt` in handleBrief's sendJson or `text` in
// handlePrinciples's one-sided shape change reddens this file instead of silently painting
// "undefined" into the cards: test/gui-endpoints.test.ts pins the served shapes and
// test/gui-client-settings.test.ts pins the fetch paths against hand-built literals, but no
// test before this fed a served document into the render path.

interface ServedBriefDoc {
  file: string;
  prompt: string;
  chars: number;
  maxChars: number;
}

interface ServedPrinciplesDoc {
  file: string;
  text: string;
  chars: number;
  maxChars: number;
}

interface CardEl {
  innerHTML: string;
  dataset: Record<string, string>;
  value: string;
  textContent: string;
  addEventListener(ev: string, cb: () => void): void;
}

const cardEl = (): CardEl => ({ innerHTML: "", dataset: {}, value: "", textContent: "", addEventListener: () => {} });

// Seed: initializedRepo's README.md carries the "A test project." brief block, so handleBrief
// serves the fixture's own prompt; the PRINCIPLES.md is read straight by handlePrinciples
// (readRegularTextOrNull, not through git), so it needs no commit. The markup characters are
// the served document's distinctive content: the card must carry them esc'd, not raw.
const repo = await initializedRepo();
const principlesSeed = "# Principles\n\n- Keep it small. <b> & bold\n";
fs.writeFileSync(path.join(repo, "PRINCIPLES.md"), principlesSeed);

// Serve both documents through the handlers over the fake response, at 200.
const briefServed = await captureJson((res) => handleBrief(res, repo));
assert.equal(briefServed.captured.status, 200);
const briefDoc = briefServed.data as ServedBriefDoc;
const principlesServed = await captureJson((res) => handlePrinciples(res, repo));
assert.equal(principlesServed.captured.status, 200);
const principlesDoc = principlesServed.data as ServedPrinciplesDoc;

// The paint scope: the same region chain and stand-in injection test/gui-client-settings.test.ts's
// settingsScope uses, narrowed to the two text cards' fetchers. The getJson stand-in records the
// paths it was asked for and dispatches to the served documents; the $ stub is keyed per card id
// so each card's painted innerHTML is readable on its own element (a $ handing every card the
// same element would let a wrong-card paint pass).
const els: Record<string, CardEl> = {
  "settings-view": cardEl(),
  briefcard: cardEl(),
  "brief-text": { ...cardEl(), value: "" },
  "brief-usage": cardEl(),
  principlescard: cardEl(),
};
const listeners: Record<string, Array<() => void>> = {};
for (const el of Object.values(els)) {
  el.addEventListener = (ev: string, cb: () => void) => { (listeners[ev] ??= []).push(cb); };
}
const servedDocs: Record<string, unknown> = { "/api/brief": briefDoc, "/api/principles": principlesDoc };
const paths: string[] = [];
const { fetchBrief, fetchPrinciples } = clientScope<{ fetchBrief(): Promise<void>; fetchPrinciples(): Promise<void> }>(
  ["panel-build", "err-message", "settings-view", "settings-cards", "format"],
  ["fetchBrief", "fetchPrinciples"],
  {
    $: (id: string) => els[id],
    getJson: async (p: string) => { paths.push(p); return servedDocs[p]; },
    errorPanel: (title: string) => title,
    confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
  },
);
await fetchBrief();
await fetchPrinciples();

test("the served documents carry the shapes the endpoint tests document", () => {
  // The contract the endpoint tests document, read from the handler's own output — the join's
  // inputs, never from the renderers. A renamed sendJson key reddens here and in the card
  // assertions below (each test runs on its own, so both surfaces show the drift).
  assert.deepEqual(briefDoc, { file: "README.md", prompt: "A test project.", chars: 15, maxChars: BRIEF_TEXT_MAX_CHARS });
  assert.equal(briefDoc.maxChars, BRIEF_TEXT_MAX_CHARS);
  assert.equal(principlesDoc.file, "PRINCIPLES.md");
  assert.equal(principlesDoc.text, principlesSeed.trim());
  assert.equal(principlesDoc.chars, principlesDoc.text.length);
  assert.equal(principlesDoc.maxChars, PRINCIPLES_MAX_CHARS);
});

test("the Brief card paints the served brief document's file, prompt and usage figures", () => {
  assert.match(els["settings-view"]!.innerHTML, /id='briefcard'/);
  assert.match(els.briefcard!.innerHTML, /<form class='brief-form'>/);
  // The served file name in the settings-key span.
  assert.match(els.briefcard!.innerHTML, /<span class='settings-key'>README\.md<\/span>/);
  // The seeded prompt inside the brief-text textarea — the served document's own prompt field.
  assert.match(els.briefcard!.innerHTML, /id='brief-text'[^>]*>A test project\.<\/textarea>/);
  // The usage line at the served chars and maxChars.
  assert.ok(
    els.briefcard!.innerHTML.includes(`id='brief-usage'>${briefDoc.chars} of ${briefDoc.maxChars} chars</div>`),
    "the brief usage line carries the served chars and maxChars",
  );
});

test("firing the brief textarea's input listener rewrites the usage line over the served cap", () => {
  const typed = "x".repeat(22);
  els["brief-text"]!.value = typed;
  for (const cb of listeners["input"] ?? []) cb();
  assert.equal(els["brief-usage"]!.textContent, `${typed.length} of ${briefDoc.maxChars} chars`);
});

test("the Principles card paints the served document's file, esc'd text and usage figures", () => {
  assert.match(els["settings-view"]!.innerHTML, /id='principlescard'/);
  assert.match(els.principlescard!.innerHTML, /<strong>Principles<\/strong>/);
  assert.match(els.principlescard!.innerHTML, /<span class='settings-key'>PRINCIPLES\.md<\/span>/);
  assert.ok(
    els.principlescard!.innerHTML.includes(`id='principles-usage'>${principlesDoc.chars} of ${principlesDoc.maxChars} chars</div>`),
    "the principles usage line carries the served chars and maxChars",
  );
  assert.match(els.principlescard!.innerHTML, /Only the director and steward edit this file\./);
  // The served text inside the read-only pre, its markup characters esc'd — not raw. The
  // expected string is the seed's own trimmed text with the escape contract applied to it,
  // never a read-back from the renderer.
  assert.ok(
    els.principlescard!.innerHTML.includes("<pre class='principles-text'># Principles\n\n- Keep it small. &lt;b&gt; &amp; bold</pre>"),
    "the served principles text appears esc'd in its pre",
  );
  assert.ok(!els.principlescard!.innerHTML.includes("<b>"), "the raw markup never appears in the card");
  // Read-only: no textarea, button or form on the Principles card.
  assert.doesNotMatch(els.principlescard!.innerHTML, /<textarea>|<button|form class=/);
});

test("the settings view's two text cards fetch their own documents", () => {
  assert.deepEqual(paths, ["/api/brief", "/api/principles"]);
});
