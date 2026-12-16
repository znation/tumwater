import test from "node:test";
import assert from "node:assert/strict";
import { handleRetireList } from "../src/gui/gui-endpoints.js";
import { captureJson } from "./fakes/fake-res.js";
import { initializedWorktree, writeConfig } from "./fixtures/repo-fixtures.js";
import { disableRole } from "./helpers/disable-role.js";
import { clientScope } from "./helpers/gui-client-scope.js";

// The dashboard's Settings view Disabled-roles card, joined to the document /api/retire
// actually serves: handleRetireList serves the leftover repo (improve disabled, its worktree
// and branch kept as leftovers) and the nothing-disabled repo (the two opt-in roles
// re-enabled) over captureJson, then the view's real fetch path — fetchRetirable — paints
// through the settings-view/settings-cards region chain with a getJson stand-in dispatching
// on path and a per-card $ stub. Every assertion reads the served document's own fields
// (role, wouldRemove, phrases), so a one-sided shape change — renaming `roles` in
// handleRetireList's sendJson, the "/api/retire" path string fetchRetirable requests, or the
// $("retirecard") paint target — reddens this file instead of silently degrading the card:
// test/gui-retire.test.ts pins the served side, test/gui-client-settings.test.ts's literal
// pin and test/docs-cli-control-actions.test.ts's direct renderRetirable call pin the card
// side, but no test before this fed a served document into the card's fetch path.

interface ServedRetireRow {
  role: string;
  wouldRemove: string[];
  phrases: string[];
  objections: string[];
}

interface ServedRetireDoc {
  roles: ServedRetireRow[];
}

interface CardEl {
  innerHTML: string;
  dataset: Record<string, string>;
}

const cardEl = (): CardEl => ({ innerHTML: "", dataset: {} });

// The served esc() contract (GUI_CLIENT_JS's esc line): the five HTML entities. Mirrored here
// so an assertion can escape a served value the way the card's render escapes it.
const escHtml = (s: string): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// Seed: initializedWorktree's improve worktree and branch are the leftovers the served
// document must carry; disableRole makes improve the leftover row, and the fixture config's
// two opt-in roles (selfcheck, feedback) stay disabled and clean beside it.
const repo = await initializedWorktree();
disableRole(repo.root, "improve");
const served = await captureJson((res) => handleRetireList(res, repo.root));
assert.equal(served.captured.status, 200);
const doc = served.data as ServedRetireDoc;

// The nothing-disabled repo: the two opt-in roles re-enabled, nothing left disabled — the
// served document is { roles: [] }, the shape the card's empty state reads.
const cleanRepo = await initializedWorktree();
writeConfig(cleanRepo.root, { roles: { selfcheck: { enabled: true }, feedback: { enabled: true } } });
const emptyServed = await captureJson((res) => handleRetireList(res, cleanRepo.root));
assert.equal(emptyServed.captured.status, 200);
const emptyDoc = emptyServed.data as ServedRetireDoc;

// The paint scope: the same region chain and stand-in injection test/gui-client-settings.test.ts's
// settingsScope uses, narrowed to the Disabled-roles card's fetcher. The getJson stand-in
// records the paths it was asked for and dispatches on them to the served document — a
// fetchRetirable requesting a renamed path misses the dispatch and the card never paints. The
// $ stub is keyed per card id, so the painted innerHTML is readable on its own element.
function retireScope(servedDoc: ServedRetireDoc): {
  fetchRetirable(): Promise<void>;
  retirecard: CardEl;
  paths: string[];
} {
  const els: Record<string, CardEl> = { "settings-view": cardEl(), retirecard: cardEl() };
  const paths: string[] = [];
  const servedDocs: Record<string, unknown> = { "/api/retire": servedDoc };
  const { fetchRetirable } = clientScope<{ fetchRetirable(): Promise<void> }>(
    ["panel-build", "err-message", "settings-view", "settings-cards", "format"],
    ["fetchRetirable"],
    {
      $: (id: string) => els[id],
      getJson: async (p: string) => { paths.push(p); return servedDocs[p]; },
      errorPanel: (title: string) => title,
      confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
    },
  );
  return { fetchRetirable, retirecard: els.retirecard!, paths };
}

const scope = retireScope(doc);
const emptyScope = retireScope(emptyDoc);
await scope.fetchRetirable();
await emptyScope.fetchRetirable();

// One painted settings-row: the card concatenates `<div class='settings-row'>…</div>` blocks
// with no nested divs, so each chunk between markers is one row's content.
const rowsOf = (html: string): string[] =>
  html.split("<div class='settings-row'>").slice(1).map((chunk) => chunk.slice(0, chunk.indexOf("</div>")));

// The row a served role paints at, or undefined when the card carries no row for it.
const rowFor = (html: string, role: string): string | undefined =>
  rowsOf(html).find((row) => row.includes("<strong>" + escHtml(role) + "</strong>"));

test("the served /api/retire document carries the row shapes the card reads", () => {
  // The contract the endpoint tests document, read from the handler's own output — the join's
  // inputs, never from the renderer. A renamed sendJson key reddens here and in the row
  // assertions below (each test runs on its own, so both surfaces show the drift).
  assert.ok(Array.isArray(doc.roles), "the served document carries the roles array");
  const improve = doc.roles.find((r) => r.role === "improve");
  assert.ok(improve, "the disabled leftover role is served");
  assert.ok(Array.isArray(improve!.wouldRemove), "the served row carries wouldRemove");
  assert.ok(improve!.wouldRemove.includes("worktree"), "the served wouldRemove names the worktree");
  assert.ok(improve!.wouldRemove.includes("branch"), "the served wouldRemove names the branch");
  assert.ok(Array.isArray(improve!.phrases), "the served row carries phrases");
  assert.ok(improve!.phrases.includes("the branch (tumwater/improve)"), "the served phrases name the branch");
  assert.deepEqual(improve!.objections, [], "the fixture role draws no objections");
  const selfcheck = doc.roles.find((r) => r.role === "selfcheck");
  assert.ok(selfcheck, "the default-disabled clean role is served");
  assert.deepEqual(selfcheck!.wouldRemove, [], "the clean role serves no leftovers");
  assert.deepEqual(selfcheck!.phrases, [], "the clean role serves no phrases");
  assert.deepEqual(selfcheck!.objections, [], "the clean role draws no objections");
  assert.deepEqual(emptyDoc, { roles: [] }, "the nothing-disabled repo serves an empty roles list");
});

test("the leftover role's served row paints its phrases, Enable and two-click Retire", () => {
  const html = scope.retirecard.innerHTML;
  assert.ok(html.includes("<strong>Disabled roles</strong>"), "the Disabled-roles header row paints");
  // The seed's role names are the lookup keys; the expected content comes from the served
  // document. Under a one-sided rename the card falls back to its empty state and this row
  // assertion reddens — the join's point.
  const improveRow = rowFor(html, "improve");
  assert.ok(improveRow, "improve's served row paints at its slot, not the empty-state fallback");
  const improve = (Array.isArray(doc.roles) ? doc.roles : []).find((r) => r.role === "improve");
  assert.ok(improve, "the served document carries improve's row");
  assert.ok(
    improveRow!.includes("<span>would remove " + improve!.phrases.map(escHtml).join(", ") + "</span>"),
    "the served phrases paint joined \", \" inside the would-remove span",
  );
  assert.ok(
    improveRow!.includes("data-action='enable' data-role='" + escHtml(improve!.role) + "'>Enable</button>"),
    "improve's row carries its Enable button",
  );
  assert.ok(
    improveRow!.includes("data-action='retire' data-role='" + escHtml(improve!.role) + "'>Retire</button>"),
    "improve's row carries the two-click Retire button",
  );
});

test("the clean served rows paint the no-leftovers span with Enable and no Retire", () => {
  const html = scope.retirecard.innerHTML;
  const selfcheckRow = rowFor(html, "selfcheck");
  assert.ok(selfcheckRow, "selfcheck's served row paints at its slot, not the empty-state fallback");
  assert.ok(
    selfcheckRow!.includes("<span>no leftovers to remove</span>"),
    "selfcheck's row carries the no-leftovers span",
  );
  assert.ok(
    selfcheckRow!.includes("data-action='enable' data-role='selfcheck'>Enable</button>"),
    "selfcheck's row carries its Enable button",
  );
  assert.equal(selfcheckRow!.includes("data-action='retire'"), false, "selfcheck's row carries no Retire button");
  // Every clean row the served document carries (the fixture's two opt-in roles) paints the
  // same way — read from the served document, not hardcoded.
  const clean = (Array.isArray(doc.roles) ? doc.roles : []).filter((r) => r.wouldRemove.length === 0);
  assert.ok(clean.length >= 1, "the served document carries a clean row");
  for (const r of clean) {
    const row = rowFor(html, r.role);
    assert.ok(row, `${r.role}'s served row paints at its slot`);
    assert.ok(row!.includes("<span>no leftovers to remove</span>"), `${r.role}'s row carries the no-leftovers span`);
    assert.ok(
      row!.includes("data-action='enable' data-role='" + escHtml(r.role) + "'>Enable</button>"),
      `${r.role}'s row carries its Enable button`,
    );
    assert.equal(row!.includes("data-action='retire'"), false, `${r.role}'s row carries no Retire button`);
  }
});

test("the view asks the retire endpoint's path and nothing else", () => {
  assert.deepEqual(scope.paths, ["/api/retire"], "fetchRetirable asks /api/retire");
  assert.deepEqual(emptyScope.paths, ["/api/retire"], "the nothing-disabled fetch asks /api/retire");
});

test("the nothing-disabled repo paints the card's empty state", () => {
  const html = emptyScope.retirecard.innerHTML;
  assert.ok(html.includes("<strong>Disabled roles</strong>"), "the header row still paints");
  assert.ok(html.includes("<div class='empty'>No role is disabled.</div>"), "the empty state paints");
  assert.equal(rowsOf(html).length, 1, "only the header row paints");
  assert.equal(html.includes("<button"), false, "the empty state carries no buttons");
});
