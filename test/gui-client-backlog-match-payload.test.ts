// The dashboard's payload-to-render seam for the Backlog card's Search: the real status document
// statusPayload builds (src/ui/status-payload.ts — the document GET /api/status sends) and the
// real /api/backlog-match document handleBacklogMatch serves (src/gui/gui-backlog-endpoints.ts)
// fed into the backlog render region (src/ui/gui/gui-client-backlog.ts) through the same
// clientScope rig shape test/gui-client-team.test.ts and test/gui-client-payload.test.ts build.
// Every assertion reads a value off the two served documents — the match document's own plans
// indexes and queued rows, the status document's own title list and inbox previews — never a
// literal copied from the seed or recomputed through the code under test: renaming a key in
// handleBacklogMatch's sendJson, reordering statusPayload's plans titles away from the readers'
// file order, or renaming the ask fetchBacklogMatch builds reddens this file, where today each
// suite stays green over its own half (the served side self-referentially in test/gui.test.ts,
// the narrowing against hand-built backlogBodyHits literals in test/gui-client-team.test.ts).

import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { clientScope, iconStub, noopStore } from "./helpers/gui-client-scope.js";
import { handleBacklogMatch } from "../src/gui/gui-backlog-endpoints.js";
import { statusPayload } from "../src/ui/status-payload.js";
import { initProject } from "../src/init/init.js";
import { enqueueRolePrompt } from "../src/inbox/inbox.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { makeRepo, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { captureJson } from "./fakes/fake-res.js";
import { flushImmediate } from "./helpers/wait.js";

// The seed's three planned entries, in the file order plannedPlanEntries lists them: the first
// title-matches the needle, the second matches only in its body, the third matches nothing.
const ZEBRA_TITLE = "Zebra titled plan (planned 2026-12-16 by the plan role)";
const ALPHA_TITLE = "Alpha budget (planned 2026-12-16 by the plan role)";
const CHARLIE_TITLE = "Charlie";
// A director message whose needle rides past the 80-character preview, so only the served
// queued key's full-text match can keep its Inbox row.
const QUEUE_PAD = "x".repeat(90);
const QUEUE_TEXT = `${QUEUE_PAD} zebra past the preview window`;
const NEEDLE = "zebra";

// splitTitle's documented contract (the view-model region's own note): a trailing stamp note is
// split off as the meta line. The test-side mirror derives each served title's two parts from
// the served string itself, so the row assertions compare the paint against the served document.
const STAMP_TAIL = /\s*\(((?:planned|reported|found|refined|asked|posted|filed|opened|done|retired)\b[^)]*)\)\s*$/;
const titlePart = (s: string): string => s.replace(STAMP_TAIL, "");
const metaPart = (s: string): string => STAMP_TAIL.exec(s)?.[1] ?? "";

interface MatchDoc {
  plans: number[];
  bugs: number[];
  questions: number[];
  done: number[];
  fixed: number[];
  answered: number[];
  queued: Array<{ role: string; file: string }>;
}
interface StatusDoc {
  plans: string[];
  inboxPrompts: string[];
  inboxFiles: string[];
}

/** Serve one GET /api/backlog-match document over the repo exactly as the route does: the
 * handler parses the query, answers 200 through sendJson, and captureJson hands back the
 * parsed document. */
async function serveMatch(root: string, query: string): Promise<{ status?: number; doc: MatchDoc }> {
  const { captured, data } = await captureJson((res) => handleBacklogMatch(new URLSearchParams(query), res, root));
  return { status: captured.status, doc: data as MatchDoc };
}

// The sibling backlog scope's stand-ins (test/gui-client-team.test.ts's backlogScope), copied:
// the tab's state variables bound as free variables, a recording paintPanel, the element record
// the Ready/Held toggles and Role picker write to — with the getJson stand-in dispatching the
// exact URLs fetchBacklogMatch builds to the served documents instead of answering {}.
function matchScope(docs: { zebra: MatchDoc; qqz: MatchDoc }, lastStatus: unknown = undefined) {
  const panels: Record<string, string> = {};
  const getJsonPaths: string[] = [];
  const els: Record<string, { checked?: boolean; hidden?: boolean; value?: string; innerHTML?: string; addEventListener?: () => void }> = {};
  const scope = clientScope<{
    renderBacklog(d: object): void;
    setBacklogTab(tab: string): void;
    setBacklogGrep(text: string): void;
  }>(["format", "labels", "view-model", "backlog"], ["renderBacklog", "setBacklogTab", "setBacklogGrep"], {
    backlogTab: "plans",
    backlogGrep: "",
    backlogRole: "",
    backlogReady: false,
    backlogHeld: false,
    backlogBodyHits: null,
    getJson: async (p: string) => {
      getJsonPaths.push(p);
      if (p === "/api/backlog-match?grep=zebra") return docs.zebra;
      if (p === "/api/backlog-match?grep=qqz") return docs.qqz;
      return {};
    },
    paintPanel: (id: string, html: string) => { panels[id] = html; },
    icon: iconStub,
    openEntryKey: () => null,
    store: noopStore,
    lastStatus,
    $: (id: string) => (els[id] ||= { addEventListener: () => {} }),
  });
  return { scope, panels, getJsonPaths, els };
}

/** The backloglink rows' data-index values the painted panel carries, in paint order. */
const paintedIndexes = (html: string): string[] =>
  [...html.matchAll(/class='li-open backloglink' data-file='plans' data-index='(\d+)'/g)].map((m) => m[1]!);

/** One entry's painted row: the li-open button whose data-index is `index`. */
const rowAt = (html: string, index: number): string => {
  const at = html.indexOf(`data-file='plans' data-index='${index}'`);
  assert.notEqual(at, -1, `a row paints at data-index='${index}'`);
  const end = html.indexOf("</button>", at);
  return html.slice(at, end);
};

test("the Backlog card's Search paints the served /api/backlog-match document into the status document's rows", async () => {
  // --- Seed: three planned entries and one queued director message past its preview.
  const root = makeRepo();
  await initProject(root, "backlog match payload seam");
  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Planned",
      body: [
        `### ${ZEBRA_TITLE}\n\nA plain body without the needle.`,
        `### ${ALPHA_TITLE}\n\n**Approach.** Feed the ${NEEDLE} through this body.`,
        `### ${CHARLIE_TITLE}\n\nAnother plain body.`,
      ].join("\n\n"),
    },
  ]);
  const dirFile = enqueueRolePrompt(root, DIRECTOR_ROLE, QUEUE_TEXT);

  // --- Serve both documents over the same repo: the status document GET /api/status sends and
  // the match document handleBacklogMatch answers for the needle (and for a no-match needle).
  const statusDoc = (await statusPayload(root)) as unknown as StatusDoc;
  const zebraServed = await serveMatch(root, `grep=${NEEDLE}`);
  assert.equal(zebraServed.status, 200, "the served match document answers 200");
  const zebra = zebraServed.doc;
  const qqzServed = await serveMatch(root, "grep=qqz");
  assert.equal(qqzServed.status, 200, "the no-match document answers 200");
  const qqz = qqzServed.doc;

  // The seed's premise, read off the served documents: the queued message's served preview
  // alone lacks the needle, so only the served queued key's full-text match can keep its row.
  assert.equal(statusDoc.inboxPrompts.length, 1, "the status document carries the one queued preview");
  assert.ok(!statusDoc.inboxPrompts[0]!.toLowerCase().includes(NEEDLE), "the preview alone lacks the needle");
  assert.equal(statusDoc.inboxFiles[0], path.basename(dirFile), "the preview's served address is the queue file");

  // The order contract handleBacklog's doc comment states — the match document's indexes address
  // the Nth entry of the section in the same order statusPayload lists its titles — anchored on
  // the seed's own file order: the served status document's titles are the three seeded entries,
  // in the order the seed filed them. Without this anchor a reorder of the status document's
  // titles away from plannedPlanEntries' file order leaves the derived pairing internally
  // consistent and the drift green.
  assert.deepEqual(statusDoc.plans, [ZEBRA_TITLE, ALPHA_TITLE, CHARLIE_TITLE], "the served titles carry the seed's file order");

  // --- The two documents' own agreement, read off both: the match document's plans indexes
  // address the status document's title list in the readers' file order, so exactly one named
  // index carries the needle in its title (the title match) and exactly one does not (the
  // body-only match), and the non-match entry's index is named by neither.
  assert.equal(statusDoc.plans.length, 3, "the status document carries the three seeded titles");
  const titleIdx = zebra.plans.filter((i) => statusDoc.plans[i]!.toLowerCase().includes(NEEDLE));
  const bodyIdx = zebra.plans.filter((i) => !statusDoc.plans[i]!.toLowerCase().includes(NEEDLE));
  assert.equal(titleIdx.length, 1, "exactly one served index matches on the title");
  assert.equal(bodyIdx.length, 1, "exactly one served index matches on the body alone");
  const titleAt = titleIdx[0]!;
  const bodyAt = bodyIdx[0]!;
  const charlieIdx = statusDoc.plans.findIndex((t) => titlePart(t) === CHARLIE_TITLE);
  assert.notEqual(charlieIdx, -1, "the non-match entry's title is in the served status document");
  assert.ok(!zebra.plans.includes(charlieIdx), "the served match document does not name the non-match entry");
  assert.ok(zebra.plans.includes(titleAt) && zebra.plans.includes(bodyAt), "both matches are named");

  // --- Paint the Backlog card through its real fetch path: lastStatus carries the served
  // status document the way the page's own last poll does, so setBacklogTab's repaint reads
  // it exactly like the live card.
  const { scope, panels, getJsonPaths } = matchScope({ zebra, qqz }, statusDoc);
  scope.setBacklogTab("plans");
  // Before the search, every served title paints under its own data-index.
  const plain = panels["backlog"] ?? "";
  assert.deepEqual(paintedIndexes(plain), statusDoc.plans.map((_, i) => String(i)), "the plain tab paints every served row");

  // The search: setBacklogGrep stores the needle, repaints through shown-text matching, and
  // fires fetchBacklogMatch — the awaited getJson lands on flushImmediate and renderBacklog
  // repaints through the served hits.
  scope.setBacklogGrep(NEEDLE);
  await flushImmediate();
  const html = panels["backlog"] ?? "";

  // Every ask was exactly the URL fetchBacklogMatch builds for the needle.
  assert.ok(getJsonPaths.length >= 1, "the search fetched the match document");
  assert.ok(getJsonPaths.every((p) => p === `/api/backlog-match?grep=${NEEDLE}`), "every ask is the exact served URL");

  // The painted plans tab keeps exactly the rows the served match document's plans array names,
  // each under its own data-index — the title-match row under the served status document's own
  // title and stamp meta, the body-only-match row under the served match document's own index
  // for that entry, and the non-match row gone.
  assert.deepEqual(paintedIndexes(html), zebra.plans.map(String), "the search keeps exactly the served match document's rows");
  const titleRow = rowAt(html, titleAt);
  assert.ok(titleRow.includes(`<span class='li-title'>${titlePart(statusDoc.plans[titleAt]!)}</span>`), "the title-match row carries the served title");
  assert.ok(titleRow.includes(`<span class='li-meta'>${metaPart(statusDoc.plans[titleAt]!)}</span>`), "the title-match row carries the served stamp meta");
  const bodyRow = rowAt(html, bodyAt);
  assert.ok(bodyRow.includes(`<span class='li-title'>${titlePart(statusDoc.plans[bodyAt]!)}</span>`), "the body-only-match row carries the served title");
  assert.ok(!html.includes(titlePart(statusDoc.plans[charlieIdx]!)), "the non-match row is gone");

  // --- The Inbox tab keeps the served queued message whose preview alone lacks the word: only
  // the served queued key's { role, file } match can keep it. The tab switch repaints through
  // the landed hits.
  assert.equal(zebra.queued.length, 1, "the served match document names the one queued message");
  scope.setBacklogTab("queued");
  const inbox = panels["backlog"] ?? "";
  const preview = statusDoc.inboxPrompts[0]!;
  assert.ok(inbox.includes(`<span class='li-title'>${preview}</span>`), "the Inbox tab keeps the served queued row's preview");
  const servedQueued = zebra.queued[0]!;
  assert.ok(inbox.includes(`data-file='${servedQueued.file}' data-role='${servedQueued.role}'`), "the kept row carries the served queued row's address");
  assert.ok(!inbox.includes("Nothing matches"), "the served queued match keeps the tab from emptying");

  // --- A no-match needle's served empty document paints the tab's empty state: a fresh rig
  // through the same real fetch path.
  const fresh = matchScope({ zebra, qqz }, statusDoc);
  fresh.scope.setBacklogTab("plans");
  fresh.scope.setBacklogGrep("qqz");
  await flushImmediate();
  const none = fresh.panels["backlog"] ?? "";
  assert.ok(none.includes("Nothing matches this search"), "the served empty document paints the empty state");
  assert.ok(fresh.getJsonPaths.length >= 1, "the fresh rig fetched the match document");
  assert.ok(fresh.getJsonPaths.every((p) => p === "/api/backlog-match?grep=qqz"), "the fresh rig's every ask is the no-match URL");
  for (const t of statusDoc.plans) assert.ok(!none.includes(titlePart(t)), "no served title paints under the no-match needle");
});
