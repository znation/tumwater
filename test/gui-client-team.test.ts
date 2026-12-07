import test from "node:test";
import assert from "node:assert/strict";
import { clientRegion, clientScope, ESC_LINE, iconStub, noopMarkActive, noopStore } from "./helpers/gui-client-scope.js";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";
import { GUI_CLIENT_FEED_JS } from "../src/ui/gui/gui-client-feed.js";
import { GUI_PAGE } from "../src/ui/gui/gui-page.js";
import { sleep } from "./helpers/wait.js";
import { LOGS_SINCE_MAX_MS } from "../src/events/event-window.js";

// The dashboard's team-view backlog panel (src/ui/gui/gui-client-backlog.ts's marked backlog
// region), exercised the way the page runs it: the shared view-model region supplies
// queuedPrompts/splitTitle, the format region supplies fmtAgo, and a recording paintPanel
// stands in for the DOM.

function backlogScope(backlogTab = "queued", extra: Record<string, unknown> = {}) {
  const panels: Record<string, string> = {};
  const getJsonPaths: string[] = [];
  // The Ready-only toggle's DOM stub: renderBacklog writes hidden/checked to it (and reads the
  // shared element record), so the assertions can observe both with no real DOM.
  const els: Record<string, { checked?: boolean; hidden?: boolean; value?: string; innerHTML?: string; addEventListener?: () => void }> = {};
  const scope = clientScope<{
    renderBacklog(d: object): void;
    beginQueuedEdit(role: string, file: string, text: string): void;
    endQueuedEdit(): void;
    setBacklogTab(tab: string): void;
    setBacklogGrep(text: string): void;
    setBacklogRole(role: string): void;
    setBacklogReady(on: boolean): void;
    setBacklogHeld(on: boolean): void;
    beginBacklogNew(kind: string): void;
    toggleBacklogSeries(name: string): void;
  }>(["format", "labels", "view-model", "backlog"], ["renderBacklog", "beginQueuedEdit", "endQueuedEdit", "setBacklogTab", "setBacklogGrep", "setBacklogRole", "setBacklogReady", "setBacklogHeld", "beginBacklogNew", "toggleBacklogSeries"], {
    backlogTab,
    backlogGrep: "",
    backlogRole: "",
    backlogReady: false,
    backlogHeld: false,
    backlogBodyHits: null,
    getJson: async (path: string) => { getJsonPaths.push(path); return {}; },
    paintPanel: (id: string, html: string) => { panels[id] = html; },
    icon: iconStub,
    openEntryKey: () => null,
    store: noopStore,
    lastStatus: undefined,
    $: (id: string) => (els[id] ||= { addEventListener: () => {} }),
    ...extra,
  });
  return { scope, panels, getJsonPaths, els };
}

test("the Queued tab shows how long each prompt has waited, and unstamped ones as today", () => {
  const { scope, panels } = backlogScope();
  scope.renderBacklog({
    questions: [],
    plans: [],
    bugs: [],
    inboxPrompts: ["docs pass", "unstampable"],
    inboxFiles: ["a.md", "b.md"],
    // One real stamp (five minutes ago) and one null — a hand-placed queue file.
    inboxQueuedAt: [Date.now() - 5 * 60_000, null],
    roleInboxPrompts: { qa: [{ file: "q.md", preview: "run the qa suite", queuedAtMs: Date.now() - 7_200_000 }] },
  });
  const html = panels["backlog"] ?? "";
  // A stamped prompt carries its age in the meta line (fmtAgo's relative phrasing).
  assert.match(html, />for the director · queued 5m ago</);
  assert.match(html, />for the qa role · queued 2h ago</);
  // A null stamp renders exactly today's meta text — the age is omitted, not an error.
  assert.match(html, />for the director<\/span>/, "the unstamped director prompt keeps the bare meta");
  // The cancel affordance is unchanged for both rows: the queue-file address and the role,
  // never a list position.
  assert.match(html, /data-action='promptcancel' data-file='a\.md' data-role='director'/);
  assert.match(html, /data-action='promptcancel' data-file='b\.md' data-role='director'/);
  assert.match(html, /data-action='promptcancel' data-file='q\.md' data-role='qa'/);
});

// Each role's queue head carries no Move to top (a no-op there); every later row of that
// role does, addressed by the same queue-file basename and role as Cancel and Edit — so a
// stale poll can never reorder the wrong prompt.
test("the Queued tab paints a Move to top button on every row except its role's first", () => {
  const { scope, panels } = backlogScope();
  scope.renderBacklog({
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["first", "second"],
    inboxFiles: ["a.md", "b.md"],
    inboxQueuedAt: [null, null],
    roleInboxPrompts: {
      qa: [
        { file: "q1.md", preview: "qa one", queuedAtMs: null },
        { file: "q2.md", preview: "qa two", queuedAtMs: null },
      ],
    },
  });
  const html = panels["backlog"] ?? "";
  // The second row of each role group carries the button, addressed like Cancel/Edit.
  assert.match(html, /data-action='prompttop' data-file='b\.md' data-role='director'/);
  assert.match(html, /data-action='prompttop' data-file='q2\.md' data-role='qa'/);
  // Neither role's first row (its queue head) carries one.
  assert.doesNotMatch(html, /data-action='prompttop' data-file='a\.md'/);
  assert.doesNotMatch(html, /data-action='prompttop' data-file='q1\.md'/);
  assert.equal((html.match(/data-action='prompttop'/g) || []).length, 2);
});

test("the Queued tab edits a prompt in place, and the poll cannot clobber the editor", () => {
  const { scope, panels } = backlogScope();
  const status = {
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["docs pass"], inboxFiles: ["a.md"], inboxQueuedAt: [null],
    roleInboxPrompts: { qa: [{ file: "q.md", preview: "run the qa suite", queuedAtMs: null }] },
  };
  scope.renderBacklog(status);
  let html = panels["backlog"] ?? "";
  // Each queued row carries an Edit button beside Cancel, addressed by queue file and role.
  assert.match(html, /data-action='promptedit' data-file='a\.md' data-role='director'/);
  assert.match(html, /data-action='promptedit' data-file='q\.md' data-role='qa'/);
  // Opening the editor swaps the matched row for a textarea loaded with the body.
  scope.beginQueuedEdit("qa", "q.md", "new body");
  html = panels["backlog"] ?? "";
  assert.match(html, /<textarea id='queuedit' class='queuedit'>new body<\/textarea>/);
  assert.match(html, /data-action='prompteditsave' data-file='q\.md' data-role='qa'/);
  assert.match(html, /data-action='prompteditcancel' data-file='q\.md' data-role='qa'/);
  // The standing 1s poll repaints from the same payload; an open editor must survive it.
  const painted = panels["backlog"];
  scope.renderBacklog(status);
  assert.equal(panels["backlog"], painted, "no second paint while the editor is open");
  // Ending the edit paints the plain list again.
  scope.endQueuedEdit();
  html = panels["backlog"] ?? "";
  assert.doesNotMatch(html, /<textarea/);
  assert.match(html, /data-action='promptedit' data-file='q\.md' data-role='qa'/);
  assert.match(html, /data-action='promptcancel' data-file='q\.md' data-role='qa'/);
});

test("switching tabs abandons an open Queued editor", () => {
  const status = {
    questions: [], plans: ["Ready (planned 2026-10-01)"], bugs: [],
    inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [],
    roleInboxPrompts: { qa: [{ file: "q.md", preview: "run the qa suite", queuedAtMs: null }] },
  };
  const { scope, panels } = backlogScope("queued", { lastStatus: status });
  scope.renderBacklog(status);
  scope.beginQueuedEdit("qa", "q.md", "new body");
  assert.match(panels["backlog"] ?? "", /<textarea/);
  scope.setBacklogTab("plans");
  const html = panels["backlog"] ?? "";
  assert.doesNotMatch(html, /<textarea/);
  assert.match(html, /li-title'>Ready/);
});

// Each role's last queued row carries no Move to back (a no-op there); every earlier row of that
// role does, addressed by the same queue-file basename and role as Move to top.
test("the Queued tab paints a Move to back button on every row except its role's last", () => {
  const { scope, panels } = backlogScope();
  scope.renderBacklog({
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["first", "second"],
    inboxFiles: ["a.md", "b.md"],
    inboxQueuedAt: [null, null],
    roleInboxPrompts: {
      qa: [
        { file: "q1.md", preview: "qa one", queuedAtMs: null },
        { file: "q2.md", preview: "qa two", queuedAtMs: null },
      ],
    },
  });
  const html = panels["backlog"] ?? "";
  // The first row of each role group carries the button, addressed like Move to top.
  assert.match(html, /data-action='promptbottom' data-file='a\.md' data-role='director'/);
  assert.match(html, /data-action='promptbottom' data-file='q1\.md' data-role='qa'/);
  // Neither role's last row (its queue tail) carries one.
  assert.doesNotMatch(html, /data-action='promptbottom' data-file='b\.md'/);
  assert.doesNotMatch(html, /data-action='promptbottom' data-file='q2\.md'/);
  assert.equal((html.match(/data-action='promptbottom'/g) || []).length, 2);
});

test("the Queued tab paints a View button before Cancel/Edit, and the handler opens the prompt drawer", () => {
  const { scope, panels } = backlogScope();
  scope.renderBacklog({
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["docs pass"],
    inboxFiles: ["a.md"],
    inboxQueuedAt: [null],
    roleInboxPrompts: { qa: [{ file: "q.md", preview: "run the qa suite", queuedAtMs: null }] },
  });
  const html = panels["backlog"] ?? "";
  assert.match(html, /data-action='promptview' data-file='a\.md' data-role='director'/);
  assert.match(html, /data-action='promptview' data-file='q\.md' data-role='qa'/);
  const viewIdx = html.indexOf("promptview");
  const cancelIdx = html.indexOf("promptcancel");
  const editIdx = html.indexOf("promptedit");
  assert.ok(viewIdx < cancelIdx && viewIdx < editIdx, "View precedes Cancel/Edit");
  assert.match(GUI_CLIENT_BACKLOG_JS, /button\.rowaction\[data-action='promptview'\]/);
  assert.match(GUI_CLIENT_BACKLOG_JS, /openPrompt\(view\.dataset\.role, view\.dataset\.file\)/);
});

test("the queued row's delegated handler carries the edit arms", () => {
  assert.match(GUI_CLIENT_BACKLOG_JS, /button\.rowaction\[data-action='promptedit'\]/);
  assert.match(GUI_CLIENT_BACKLOG_JS, /button\.rowaction\[data-action='prompteditsave'\]/);
  assert.match(GUI_CLIENT_BACKLOG_JS, /button\.rowaction\[data-action='prompteditcancel'\]/);
  assert.match(GUI_CLIENT_BACKLOG_JS, /button\.rowaction\[data-action='prompttop'\]/);
  assert.match(GUI_CLIENT_BACKLOG_JS, /"\/api\/prompt-text\?role="/);
  assert.match(GUI_CLIENT_BACKLOG_JS, /"\/api\/prompt-edit"/);
  assert.match(GUI_CLIENT_BACKLOG_JS, /"\/api\/prompt-top"/);
  assert.match(GUI_CLIENT_BACKLOG_JS, /button\.rowaction\[data-action='promptbottom'\]/);
  assert.match(GUI_CLIENT_BACKLOG_JS, /"\/api\/prompt-bottom"/);
});

test("the queued row's Edit fetch catch flashes a non-Error throw's text, never undefined", async () => {
  // The backlog panel's delegated click handler, driven for real: the Edit arm's getJson throws
  // a non-Error, and the catch reads the flash through errMessage with String(err) as the
  // fallback — so a thrown non-Error still names itself instead of "error: undefined". The whole
  // GUI_CLIENT_BACKLOG_JS blob runs (the click registrations sit past the marked region's end,
  // so clientScope's extract would never see them), with stand-ins for what the blob reaches.
  const flashes: string[] = [];
  // The registered handler is async; type it so awaiting the fired listener is a thenable.
  const captured: { fn?: (ev: unknown) => Promise<void> } = {};
  class ElementStub {}
  const els: Record<string, { value?: string; checked?: boolean; addEventListener: (type: string, fn: (ev: unknown) => void) => void }> = {};
  const $ = (id: string) => (els[id] ||= { addEventListener: (_type: string, fn: (ev: unknown) => void) => { if (id === "backlog") captured.fn = fn as (ev: unknown) => Promise<void>; } });
  const code = [ESC_LINE, clientRegion("click-delegate"), clientRegion("err-message"), GUI_CLIENT_BACKLOG_JS, "return {};"].join("\n");
  const run = new Function("$", "Element", "recall", "getJson", "showFlash", code) as (
    $: unknown, Element: unknown, recall: unknown, getJson: unknown, showFlash: unknown) => Record<string, never>;
  run($, ElementStub, () => null, async () => { throw "server said boom"; }, (m: string) => { flashes.push(m); });
  assert.ok(captured.fn, "the backlog panel registered its click listener");
  const target = new ElementStub();
  Object.assign(target, {
    closest: (sel: string) =>
      sel === "button.rowaction[data-action='promptedit']" ? { dataset: { role: "qa", file: "q.md" } } : null,
  });
  await captured.fn?.({ target });
  assert.equal(flashes.at(-1), "error: server said boom");
});

test("the other backlog tabs render unchanged alongside the queued age", () => {
  const { scope, panels } = backlogScope("questions");
  scope.renderBacklog({
    questions: ["Which backend? (asked 2026-10-01)"],
    plans: [],
    bugs: [],
    inboxPrompts: [],
    inboxFiles: [],
    inboxQueuedAt: [],
    roleInboxPrompts: {},
  });
  // With an empty queue the default tab falls back to questions and the queued age logic
  // never runs.
  const html = panels["backlog"] ?? "";
  assert.match(html, /Which backend?/);
  assert.match(html, /<i:question>/);
  assert.doesNotMatch(html, /· queued/);
});

// Every tab's rows carry the same markup as before when an entry is eligible: the hold tag
// (the eligibility holds the GUI backlog lists show) rides
// beside the title only when the payload's parallel planHolds/bugHolds names one.

test("the Plans and Bugs tabs append each held entry's eligibility tag beside its title", () => {
  const base = { questions: [], plans: [], bugs: [], planHolds: [], bugHolds: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} };
  const plans = backlogScope("plans");
  plans.scope.renderBacklog({
    ...base,
    plans: ["Worktree pool, part 3/5: second step (planned 2026-10-01)"],
    planHolds: [" [blocked: requires Worktree pool 2/5]"],
  });
  const plansHtml = plans.panels["backlog"] ?? "";
  assert.match(
    plansHtml,
    /li-title'>Worktree pool, part 3\/5: second step<\/span><span class='li-meta'>planned 2026-10-01<\/span><span class='li-meta'>\[blocked: requires Worktree pool 2\/5\]<\/span>/,
    "the tag rides beside the title/meta",
  );
  // The click still addresses the entry by tab and index, not by the mark.
  assert.match(plansHtml, /data-file='plans' data-index='0'/);

  const bugs = backlogScope("bugs");
  bugs.scope.renderBacklog({ ...base, bugs: ["A dead bug (reported 2026-10-01)"], bugHolds: [" [blocked: refused]"] });
  const bugsHtml = bugs.panels["backlog"] ?? "";
  assert.match(bugsHtml, /li-title'>A dead bug<\/span><span class='li-meta'>reported 2026-10-01<\/span><span class='li-meta'>\[blocked: refused\]<\/span>/);
});

test("an eligible Plans row is byte-identical whether or not the payload carries holds", () => {
  const payload = { questions: [], plans: ["Ready (planned 2026-10-01)"], bugs: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} };
  const withHolds = backlogScope("plans");
  withHolds.scope.renderBacklog({ ...payload, planHolds: [""] });
  const without = backlogScope("plans");
  without.scope.renderBacklog(payload);
  assert.equal(withHolds.panels["backlog"], without.panels["backlog"]);
  const unblocked = backlogScope("plans");
  unblocked.scope.renderBacklog({ ...payload, planHolds: [""], planBlocked: [false] });
  assert.equal(unblocked.panels["backlog"], without.panels["backlog"]);
});

test("the Plans tab lists pickable rows first and blocked rows under a Blocked divider", () => {
  const base = { questions: [], plans: [], bugs: [], planHolds: [], bugHolds: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} };
  const plans = backlogScope("plans");
  plans.scope.renderBacklog({
    ...base,
    plans: ["Alpha", "Bravo", "Charlie", "Delta"],
    planHolds: [" [blocked: refused]", "", " [blocked: refused]", ""],
    planBlocked: [true, false, true, false],
  });
  const html = plans.panels["backlog"] ?? "";
  const at = (s: string) => html.indexOf(s);
  assert.ok(at("Bravo") > 0 && at("Bravo") < at("Delta"));
  assert.ok(at("Delta") < at("Blocked (2)"));
  assert.ok(at("Blocked (2)") < at("Alpha"));
  assert.ok(at("Alpha") < at("Charlie"));
  assert.match(html, /data-file='plans' data-index='0'><span class='li-title'>Alpha/);
  assert.match(html, /data-file='plans' data-index='2'><span class='li-title'>Charlie/);

  const bugs = backlogScope("bugs");
  bugs.scope.renderBacklog({ ...base, bugs: ["Dead", "Live"], bugHolds: [" [blocked: refused]", ""], bugBlocked: [true, false] });
  const bugsHtml = bugs.panels["backlog"] ?? "";
  assert.ok(bugsHtml.indexOf("Live") < bugsHtml.indexOf("Blocked (1)"));
  assert.ok(bugsHtml.indexOf("Blocked (1)") < bugsHtml.indexOf("Dead"));
});

test("the Ready only toggle hides the Blocked section and stays off the Questions tab", () => {
  const { scope, panels, els } = backlogScope("plans");
  const payload = {
    questions: [], bugs: [], bugHolds: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {},
    plans: ["Pick me (planned 2026-10-01)", "Hold me (planned 2026-10-02)"],
    planHolds: ["", " [blocked: refused]"],
    planBlocked: [false, true],
  };
  scope.renderBacklog(payload);
  let html = panels["backlog"] ?? "";
  assert.equal(els["backlogreadywrap"]?.hidden, false, "the toggle label is visible on the Plans tab");
  assert.ok(html.includes("Blocked (1)"), "the Blocked divider renders before toggling");
  assert.ok(html.includes("Hold me"), "the held row renders before toggling");
  scope.setBacklogReady(true);
  html = panels["backlog"] ?? "";
  assert.ok(!html.includes("Hold me"), "the held row is gone with Ready only on");
  assert.ok(!html.includes("Blocked ("), "the Blocked divider is gone with Ready only on");
  assert.ok(html.includes("Pick me"), "the pickable row remains");

  const q = backlogScope("questions");
  q.scope.renderBacklog({ ...payload, plans: [], questions: ["Which one? (asked 2026-10-01)"] });
  assert.equal(q.els["backlogreadywrap"]?.hidden, true, "the toggle label is hidden on the Questions tab");
  const qhtml = q.panels["backlog"] ?? "";
  assert.ok(qhtml.includes("Which one?"), "the Questions rows render unchanged");
  assert.ok(!qhtml.includes("Blocked ("), "questions carry no Blocked divider");
});

test("the Held only toggle paints the held rows, hides the pickable ones, and suppresses the recent sections", () => {
  const { scope, panels, els } = backlogScope("plans");
  const payload = {
    questions: [], bugs: [], bugHolds: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {},
    plans: ["Pick me (planned 2026-10-01)", "Hold me (planned 2026-10-02)"],
    planHolds: ["", " [blocked: refused]"],
    planBlocked: [false, true],
    donePlans: [{ title: "Done plan", completedOn: "2026-10-05" }],
  };
  scope.renderBacklog(payload);
  let html = panels["backlog"] ?? "";
  assert.equal(els["backlogheldwrap"]?.hidden, false, "the Held only label is visible on the Plans tab");
  assert.ok(html.includes("Pick me"), "the plain view paints the pickable row");
  assert.ok(html.includes("Done recently"), "the plain view paints the Done recently section");
  assert.ok(!html.includes("No held plans"), "no held empty message while held is off");
  scope.setBacklogHeld(true);
  html = panels["backlog"] ?? "";
  assert.ok(html.includes("Blocked (1)"), "the held row paints under the Blocked divider");
  assert.match(html, /data-index='1'/, "the held row keeps its whole-file data-index");
  assert.ok(!html.includes("Pick me"), "the pickable row is hidden under Held only");
  assert.ok(!html.includes("Done recently"), "the Done recently section is suppressed under Held only");

  const q = backlogScope("plans");
  q.scope.setBacklogHeld(true);
  q.scope.renderBacklog({ ...payload, plans: ["Only pickable (planned 2026-10-01)"], planHolds: [""], planBlocked: [false], donePlans: [] });
  const qhtml = q.panels["backlog"] ?? "";
  assert.ok(qhtml.includes("No held plans"), "no held plan paints the held empty message");
  assert.ok(!qhtml.includes("Blocked ("), "no Blocked divider when nothing is held");
  assert.ok(!qhtml.includes("Done recently"), "the Done section stays suppressed");
  assert.ok(qhtml.includes("New plan"), "the New plan control stays");

  // An empty tab still gets the held empty state, not the plain "Nothing planned" one.
  q.scope.renderBacklog({ ...payload, plans: [], planHolds: [], planBlocked: [], donePlans: [{ title: "Done plan", completedOn: "2026-10-05" }] });
  const emptyHtml = q.panels["backlog"] ?? "";
  assert.ok(emptyHtml.includes("No held plans"), "an empty Plans tab paints the held empty message");
  assert.ok(!emptyHtml.includes("Nothing planned"), "the plain empty message stays off the held view");
  assert.ok(!emptyHtml.includes("Done recently"), "the Done section stays suppressed on an empty held tab");
});

test("the Held only tab paints a blocked series and expands its held parts", () => {
  const { scope, panels } = backlogScope("plans");
  const slot = { name: "S", label: "S, 2 blocked parts (2/3-3/3)" };
  const status = {
    questions: [], bugs: [], bugHolds: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {},
    plans: ["Ready", "S1", "S2", "Other"],
    planHolds: ["", " [blocked: requires S]", " [blocked: requires S]", ""],
    planBlocked: [false, true, true, false],
    planSeries: [null, slot, slot, null],
  };
  scope.renderBacklog(status);
  assert.ok((panels["backlog"] ?? "").includes("Ready"), "the plain view paints the eligible row");
  scope.setBacklogHeld(true);
  let html = panels["backlog"] ?? "";
  assert.ok(html.includes("Blocked (2)"), "the held parts count under the Blocked divider");
  assert.match(html, /S, 2 blocked parts/, "the blocked series renders its divider row");
  assert.ok(!html.includes("data-index='1'"), "the series parts are collapsed by default");
  assert.ok(!html.includes("Ready"), "the eligible row is hidden under Held only");
  scope.toggleBacklogSeries("S");
  html = panels["backlog"] ?? "";
  const at = (s: string) => html.indexOf(s);
  assert.ok(at("data-index='1'") > at("seriestoggle"), "the held parts expand under the series row");
  assert.ok(at("data-index='1'") < at("data-index='2"));
  assert.ok(!html.includes("Ready"), "the eligible row stays hidden");
});

test("a search that matches only the rows Held only drops paints Nothing matches this search", () => {
  const { scope, panels } = backlogScope("plans");
  const payload = {
    questions: [], bugs: [], bugHolds: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {},
    plans: ["Budget plan (planned 2026-10-01)", "Hold me (planned 2026-10-02)"],
    planHolds: ["", " [blocked: refused]"],
    planBlocked: [false, true],
  };
  scope.setBacklogHeld(true);
  scope.renderBacklog(payload);
  assert.ok((panels["backlog"] ?? "").includes("Hold me"), "the held row renders before the search");
  scope.setBacklogGrep("budget"); // the test's getJson stub returns {}, so no body match; only the shown-text match holds
  let html = panels["backlog"] ?? "";
  assert.ok(html.includes("Nothing matches this search"), "the only match is the eligible row, which Held only drops");
  assert.ok(!html.includes("Budget plan"), "the eligible row is not painted");
  assert.ok(!html.includes("Hold me"), "the held row does not match the search");
  scope.setBacklogGrep("hold"); // a search matching the held row paints it under the Blocked divider
  html = panels["backlog"] ?? "";
  assert.ok(html.includes("Blocked (1)"), "the held row paints under the Blocked divider");
  assert.ok(html.includes("Hold me"), "the held row is the search match");
  assert.ok(!html.includes("Nothing matches this search"));
});

test("the Ready only and Held only toggles are mutually exclusive, hidden off Plans/Bugs, and each is remembered", () => {
  const stores: Record<string, string> = {};
  const { scope, els } = backlogScope("plans", {
    store: (k: string, v: string) => { stores[k] = v; },
  });
  const payload = {
    questions: [], bugs: [], bugHolds: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {},
    plans: ["Pick me (planned 2026-10-01)", "Hold me (planned 2026-10-02)"],
    planHolds: ["", " [blocked: refused]"],
    planBlocked: [false, true],
  };
  scope.renderBacklog(payload);
  scope.setBacklogReady(true);
  assert.equal(els["backlogready"]?.checked, true, "Ready only is checked when set");
  assert.equal(els["backlogheld"]?.checked, false, "Held only is unchecked once Ready only is on");
  assert.equal(stores["backlog-ready"], "1", "the Ready only choice is stored");
  assert.equal(stores["backlog-held"], "", "the cleared Held only choice is un-remembered");
  scope.setBacklogHeld(true);
  assert.equal(els["backlogheld"]?.checked, true, "Held only is checked when set");
  assert.equal(els["backlogready"]?.checked, false, "Ready only is unchecked once Held only is on");
  assert.equal(stores["backlog-ready"], "", "the cleared Ready only choice is un-remembered");

  const q = backlogScope("questions");
  q.scope.renderBacklog({ ...payload, plans: [], questions: ["Which one? (asked 2026-10-01)"] });
  assert.equal(q.els["backlogheldwrap"]?.hidden, true, "the Held only label is hidden on the Questions tab");
  assert.equal(q.els["backlogreadywrap"]?.hidden, true, "the Ready only label is hidden on the Questions tab");

  const remembered = backlogScope("plans", { backlogHeld: true });
  remembered.scope.renderBacklog(payload);
  assert.equal(remembered.els["backlogheld"]?.checked, true, "Held only is recalled and checked on load");
  assert.ok((remembered.panels["backlog"] ?? "").includes("Hold me"), "the remembered held view repaints the held row");
});

test("the Plans tab shows a blocked series as one row that expands on click", () => {
  const { scope, panels } = backlogScope("plans");
  const slot = { name: "S", label: "S, 2 blocked parts (2/3–3/3)" };
  const status = {
    questions: [], bugs: [], bugHolds: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {},
    plans: ["Ready", "S1", "S2", "S3", "Other"],
    planHolds: ["", "", " [blocked: requires S]", " [blocked: requires S]", " [refused]"],
    planBlocked: [false, false, true, true, true],
    planSeries: [null, null, slot, slot, null],
  };
  scope.renderBacklog(status);
  let html = panels["backlog"] ?? "";
  assert.match(html, /Blocked \(3\)/);
  assert.equal(html.split("data-action='seriestoggle'").length - 1, 1);
  assert.match(html, /S, 2 blocked parts \(2\/3–3\/3\)/);
  assert.ok(html.includes("Other"));
  assert.ok(!html.includes("data-index='2'") && !html.includes("data-index='3'"));
  scope.toggleBacklogSeries("S");
  html = panels["backlog"] ?? "";
  const at = (s: string) => html.indexOf(s);
  assert.ok(at("seriestoggle") < at("data-index='2'"));
  assert.ok(at("data-index='2'") < at("data-index='3'"));
  assert.ok(at("data-index='3'") < at("data-index='4'"));
  scope.toggleBacklogSeries("S");
  assert.ok(!(panels["backlog"] ?? "").includes("data-index='2'"));
});

// The "In flight" stat tile counts the running set, not just the permit holders: a running
// director is genuinely in flight though it holds no maxConcurrent permit, so the tile must
// not read 0 beside a live Director row (BUGS.md 2026-10-06).
function statsScope(today: unknown = null) {
  const panels: Record<string, string> = {};
  const scope = clientScope<{ renderStats(d: object): void }>(["format", "view-model", "stats"], ["renderStats"], {
    today,
    paintPanel: (id: string, html: string) => { panels[id] = html; },
    icon: iconStub,
  });
  return { scope, panels };
}

test("the In flight tile counts a running director even though it holds no permit", () => {
  const { scope, panels } = statsScope();
  scope.renderStats({
    running: true,
    roles: [
      { role: "director", phase: "director working 1m", inFlight: false },
      { role: "feature", phase: "working 5s", inFlight: true },
    ],
  });
  const html = panels["stats"] ?? "";
  assert.match(html, /In flight<\/span><span class='stat-value'>2 <small>of 2 roles<\/small>/, "the tile counts both live roles");
  assert.match(html, />2 working</, "the subtitle names both as working");
});

test("the Merged today tile shows the work/maintenance commit split", () => {
  const { scope, panels } = statsScope({
    totals: { commits: 5, featuresDone: 4, bugsFixed: 2, workCommits: 2, maintenanceCommits: 3, runs: 0, tokensOut: 0, costUsd: 0 },
  });
  scope.renderStats({ running: true, roles: [] });
  const html = panels["stats"] ?? "";
  assert.match(html, /4 features done · 2 bugs fixed · 2 work \/ 3 maintenance/, "the sub-line names the work vs upkeep split");
});

test("the Merged today tile names the day's merge failures beside the split", () => {
  const { scope, panels } = statsScope({
    totals: { commits: 5, featuresDone: 4, bugsFixed: 2, workCommits: 2, maintenanceCommits: 3, runs: 0, tokensOut: 0, costUsd: 0, mergeFailed: 2 },
  });
  scope.renderStats({ running: true, roles: [] });
  const html = panels["stats"] ?? "";
  assert.match(html, /5 <small>commits<\/small>/, "value");
  assert.match(html, /4 features done · 2 bugs fixed · 2 work \/ 3 maintenance · 2 merge failures/, "sub-line names the merge failures");
});

test("the Merged today tile keeps the sub-line unchanged with no merge failures", () => {
  const absent = statsScope({ totals: { commits: 5, featuresDone: 4, bugsFixed: 2, workCommits: 2, maintenanceCommits: 3, runs: 0, tokensOut: 0, costUsd: 0 } });
  absent.scope.renderStats({ running: true, roles: [] });
  assert.match(absent.panels["stats"] ?? "", /4 features done · 2 bugs fixed · 2 work \/ 3 maintenance/, "absent mergeFailed");
  assert.doesNotMatch(absent.panels["stats"] ?? "", /merge failures?/, "no merge failure text when absent");
  const zero = statsScope({ totals: { commits: 5, featuresDone: 4, bugsFixed: 2, workCommits: 2, maintenanceCommits: 3, runs: 0, tokensOut: 0, costUsd: 0, mergeFailed: 0 } });
  zero.scope.renderStats({ running: true, roles: [] });
  assert.match(zero.panels["stats"] ?? "", /4 features done · 2 bugs fixed · 2 work \/ 3 maintenance/, "zero mergeFailed");
  assert.doesNotMatch(zero.panels["stats"] ?? "", /merge failures?/, "no merge failure text when zero");
});

test("merge failures are not counted as failed runs", () => {
  const { scope, panels } = statsScope({ totals: { commits: 5, featuresDone: 4, bugsFixed: 2, workCommits: 2, maintenanceCommits: 3, runs: 2, failedRuns: 0, tokensOut: 0, costUsd: 0, mergeFailed: 2 } });
  scope.renderStats({ running: true, roles: [] });
  const html = panels["stats"] ?? "";
  assert.match(html, /Failed today<\/span><span class='stat-value'>0 <small>failed runs<\/small>/, "failed runs stays 0");
});

test("the Runs today tile names the prompt-token side and its cache share", () => {
  const { scope, panels } = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 1500, promptTokens: 12000, cacheReadTokens: 9000, costUsd: 0.75 },
  });
  scope.renderStats({ running: true, roles: [] });
  const html = panels["stats"] ?? "";
  assert.match(html, /1500 output tokens · 12\.0k prompt tokens \(75% cached\) · \$0\.75/, "output and prompt sides with cache share");
});

test("the Runs today tile names the prompt side with cache and pre-edit shares", () => {
  const { scope, panels } = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 1500, promptTokens: 12000, cacheReadTokens: 9000, preEditPromptTokens: 3000, costUsd: 0.75 },
  });
  scope.renderStats({ running: true, roles: [] });
  assert.match(panels["stats"] ?? "", /1500 output tokens · 12\.0k prompt tokens \(75% cached · 25% pre-edit\) · \$0\.75/, "cache-then-pre-edit order");
});

test("the Runs today tile names a pre-edit-only share and clamps it above the prompt total", () => {
  const { scope, panels } = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 1500, promptTokens: 12000, preEditPromptTokens: 3000, costUsd: 0.75 },
  });
  scope.renderStats({ running: true, roles: [] });
  assert.match(panels["stats"] ?? "", /1500 output tokens · 12\.0k prompt tokens \(25% pre-edit\) · \$0\.75/, "pre-edit-only share");
  const over = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 100, promptTokens: 100, preEditPromptTokens: 130, costUsd: 0 },
  });
  over.scope.renderStats({ running: true, roles: [] });
  assert.match(over.panels["stats"] ?? "", /100 output tokens · 100 prompt tokens \(100% pre-edit\)/, "pre-edit reading above prompt total clamps to 100%");
});

test("the Runs today tile keeps the cache-only parenthetical when no pre-edit reading is present", () => {
  const { scope, panels } = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 1500, promptTokens: 12000, cacheReadTokens: 9000, costUsd: 0.75 },
  });
  scope.renderStats({ running: true, roles: [] });
  assert.match(panels["stats"] ?? "", /1500 output tokens · 12\.0k prompt tokens \(75% cached\) · \$0\.75/, "cache-only stays today's form");
});

test("the Runs today tile omits prompt clause when promptTokens is absent or zero", () => {
  const { scope, panels } = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 1500, costUsd: 0.75 },
  });
  scope.renderStats({ running: true, roles: [] });
  assert.match(panels["stats"] ?? "", /1500 output tokens · \$0\.75/, "prompt-free day renders today byte-identical");
  const zero = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 1500, promptTokens: 0, cacheReadTokens: 0, costUsd: 0.75 },
  });
  zero.scope.renderStats({ running: true, roles: [] });
  assert.match(zero.panels["stats"] ?? "", /1500 output tokens · \$0\.75/, "zero prompt total renders today byte-identical");
});

test("the Runs today tile clamps the cache share and clips a missing costUsd", () => {
  const { scope, panels } = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 100, promptTokens: 100, cacheReadTokens: 130, costUsd: 0 },
  });
  scope.renderStats({ running: true, roles: [] });
  const html = panels["stats"] ?? "";
  assert.match(html, /100 output tokens · 100 prompt tokens \(100% cached\)/, "cache reading above prompt total clamps to 100%");
  assert.match(html, /100 output tokens · 100 prompt tokens \(100% cached\)<\/span>/, "no spend clause when costUsd is zero");
});

test("the Runs today tile reads the prompt side without a parenthetical when cache is absent", () => {
  const { scope, panels } = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 1500, promptTokens: 12000, costUsd: 0 },
  });
  scope.renderStats({ running: true, roles: [] });
  assert.match(panels["stats"] ?? "", /1500 output tokens · 12\.0k prompt tokens<\/span>/, "no parenthetical without a cache reading");
});

test("the Runs today tile names the estimated subscription spend beside the real cost", () => {
  const { scope, panels } = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 1500, costUsd: 0, notionalCostUsd: 0.42 },
  });
  scope.renderStats({ running: true, roles: [] });
  assert.match(panels["stats"] ?? "", /1500 output tokens · \$0\.42 estimated/, "notional-only day");
  const both = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 1500, promptTokens: 12000, cacheReadTokens: 9000, costUsd: 0.75, notionalCostUsd: 0.42 },
  });
  both.scope.renderStats({ running: true, roles: [] });
  assert.match(both.panels["stats"] ?? "", /1500 output tokens · 12\.0k prompt tokens \(75% cached\) · \$0\.75 · \$0\.42 estimated/, "real then estimated");
  const zero = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 1500, costUsd: 0.75, notionalCostUsd: 0 },
  });
  zero.scope.renderStats({ running: true, roles: [] });
  assert.match(zero.panels["stats"] ?? "", /1500 output tokens · \$0\.75<\/span>/, "zero notional omitted");
  const absent = statsScope({
    totals: { commits: 0, featuresDone: 0, bugsFixed: 0, runs: 3, tokensOut: 1500, costUsd: 0.75 },
  });
  absent.scope.renderStats({ running: true, roles: [] });
  assert.match(absent.panels["stats"] ?? "", /1500 output tokens · \$0\.75<\/span>/, "absent notional omitted");
});

test("the Backlog tile names ready and held counts", () => {
  const { scope, panels } = statsScope();
  scope.renderStats({
    running: true,
    roles: [],
    plans: ["A", "B", "C"],
    planBlocked: [false, true, false],
    bugs: ["D", "E"],
    bugBlocked: [true, false],
    questions: ["Q"],
  });
  const html = panels["stats"] ?? "";
  assert.match(html, /5 <small>open<\/small>/, "the value counts every open entry");
  assert.match(html, /3 ready · 3 plans · 2 bugs · 2 held · 1 question/, "the sub names ready, held and questions");
});

test("the Backlog tile drops the held segment when nothing is held and starts at 0 ready when all are", () => {
  const { scope, panels } = statsScope();
  scope.renderStats({ running: true, roles: [], plans: ["A"], planBlocked: [false], bugs: ["B"], bugBlocked: [false], questions: [] });
  assert.match(panels["stats"] ?? "", /2 ready · 1 plan · 1 bug[^<]*</, "no held segment");
  scope.renderStats({ running: true, roles: [], plans: ["A"], planBlocked: [true], bugs: ["B"], bugBlocked: [true], questions: [] });
  assert.match(panels["stats"] ?? "", /0 ready · 1 plan · 1 bug · 2 held/, "all held");
});

test("the Backlog tile tolerates a missing or short blocked arrays", () => {
  const { scope, panels } = statsScope();
  scope.renderStats({ running: true, roles: [], plans: ["A"], bugs: ["B"], questions: [] });
  assert.match(panels["stats"] ?? "", /2 ready · 1 plan · 1 bug/, "missing arrays count rows ready");
  scope.renderStats({ running: true, roles: [], plans: ["A", "B"], bugs: [], planBlocked: [true], questions: [] });
  assert.match(panels["stats"] ?? "", /1 ready · 2 plans · 0 bugs · 1 held/, "short arrays count the rest ready");
  scope.renderStats({ running: true, roles: [], questions: [] });
  assert.match(panels["stats"] ?? "", /0 <small>open<\/small>/, "empty backlog");
  assert.match(panels["stats"] ?? "", /0 ready · 0 plans · 0 bugs/, "empty sub starts at 0 ready");
});

test("the Failed today tile names the count, its share and routes to Failures", () => {
  const { scope, panels } = statsScope({ totals: { runs: 12, failedRuns: 3, tokensOut: 0, costUsd: 0 } });
  scope.renderStats({ running: true, roles: [] });
  const html = panels["stats"] ?? "";
  assert.match(html, /Failed today<\/span><span class='stat-value'>3 <small>failed runs<\/small>/, "value");
  assert.match(html, /25% of runs/, "share");
  assert.ok(html.indexOf("Runs today") < html.indexOf("Failed today") && html.indexOf("Failed today") < html.indexOf("Backlog"), "order");
  assert.match(html, /data-act='view' data-arg='failures'/, "routes to failures");
  assert.ok(html.indexOf("In flight") < html.indexOf("Failed today"), "after Runs today");
});

test("the Failed today tile handles zero failures, zero runs and no totals", () => {
  const zero = statsScope({ totals: { runs: 12, failedRuns: 0, tokensOut: 0, costUsd: 0 } });
  zero.scope.renderStats({ running: true, roles: [] });
  assert.match(zero.panels["stats"] ?? "", /0 <small>failed runs<\/small>/, "zero failures paint the tile");
  assert.match(zero.panels["stats"] ?? "", /0% of runs/, "zero failures share");
  const absent = statsScope({ totals: { runs: 12, tokensOut: 0, costUsd: 0 } });
  absent.scope.renderStats({ running: true, roles: [] });
  assert.match(absent.panels["stats"] ?? "", /0 <small>failed runs<\/small>/, "absent failedRuns reads 0");
  const noRuns = statsScope({ totals: { runs: 0, failedRuns: 0, tokensOut: 0, costUsd: 0 } });
  noRuns.scope.renderStats({ running: true, roles: [] });
  assert.match(noRuns.panels["stats"] ?? "", /no runs yet/, "zero runs");
  const none = statsScope();
  none.scope.renderStats({ running: true, roles: [] });
  assert.match(none.panels["stats"] ?? "", /Failed today<\/span><span class='stat-value'>—<\/span>/, "no today: em dash");
  assert.match(none.panels["stats"] ?? "", /counting…/, "no today: counting");
});

test("the Failed today tile keeps the other tiles' text unchanged", () => {
  const { scope, panels } = statsScope({ totals: { commits: 2, featuresDone: 1, bugsFixed: 1, runs: 12, tokensOut: 1500, promptTokens: 100, costUsd: 0.5 } });
  scope.renderStats({ running: true, roles: [], plans: ["A"], bugs: [], questions: [] });
  const html = panels["stats"] ?? "";
  assert.match(html, /In flight<\/span>/, "In flight");
  assert.match(html, /Merged today<\/span>/, "Merged today");
  assert.match(html, /Runs today<\/span>/, "Runs today");
  assert.match(html, /Backlog<\/span>/, "Backlog");
  assert.ok(html.indexOf("In flight") < html.indexOf("Merged today") && html.indexOf("Merged today") < html.indexOf("Runs today") && html.indexOf("Runs today") < html.indexOf("Failed today"));
});

test("GUI_PAGE carries stats five for five tiles", () => {
  assert.match(GUI_PAGE, /<div id="stats" class="stats five"><\/div>/);
});

// The Activity card's narrowing (src/ui/gui/gui-client-feed.ts's marked activity region): the
// Role picker and Search box narrow the event window the card already carries, exactly as the
// History view's do. The scope runs the shared format/view-model/panel/role regions renderFeed
// reaches, with the DOM, persistence, and panel paint stubbed.
function feedScope(recalled: Record<string, string> = {}, extra: Record<string, unknown> = {}) {
  const panels: Record<string, string> = {};
  const stores: Record<string, string> = {};
  const listeners: Record<string, ((ev: unknown) => void)[]> = {};
  const els: Record<string, { value: string; innerHTML: string; children: unknown[]; style: { display: string }; disabled: boolean; addEventListener: (type: string, fn: (ev: unknown) => void) => void }> = {};
  const $ = (id: string) => (els[id] ||= {
    value: "", innerHTML: "", children: [], style: { display: "" }, disabled: false,
    addEventListener: (type: string, fn: (ev: unknown) => void) => { (listeners[id + ":" + type] ||= []).push(fn); },
  });
  const scope = clientScope<{ renderFeed(d: object): void; clearFeedFilter(): void; setFeedType(type: string): void; FEED_MAX_MS: number }>(
    ["format", "labels", "view-model", "click-delegate", "activity", "report-role", "err-message"],
    ["renderFeed", "clearFeedFilter", "setFeedType", "FEED_MAX_MS"],
    {
      recall: (key: string) => recalled[key] ?? null,
      store: (key: string, value: string) => { stores[key] = String(value); },
      paintPanel: (id: string, html: string) => { panels[id] = html; },
      markActive: noopMarkActive,
      icon: iconStub,
      lastStatus: undefined,
      // The debounced /api/logs fetch needs these free variables bound; the default answers an
      // empty slice so the unfiltered tests never touch the network or throw a stray timer.
      getJson: async () => ({ events: [] }),
      pollSignal: () => ({}),
      $,
      ...extra,
    },
  );
  return {
    scope,
    panels,
    stores,
    els,
    fire: (id: string, type: string, ev: unknown) => (listeners[id + ":" + type] || []).forEach((f) => f(ev)),
  };
}

// The 250 ms debounce plus a margin: enough for the searchFeed timer to fire and its fetch to
// settle before the assertions run.
const feedSettle = () => sleep(320);

test("the Activity feed narrows to one role when its Role picker is set", () => {
  const { scope, panels } = feedScope({ "feed-role": "feature" });
  scope.renderFeed({
    roles: [{ role: "feature" }, { role: "bugfix" }],
    eventItems: [
      { ts: Date.now(), source: "feature", type: "merged", message: "did a feature thing" },
      { ts: Date.now(), source: "bugfix", type: "question_posted", message: "did a bugfix thing" },
    ],
  });
  const html = panels["feed"] ?? "";
  assert.match(html, /did a feature thing/);
  assert.doesNotMatch(html, /did a bugfix thing/, "the other role's event is filtered out");
});

test("the Activity feed's Search matches role, type, and message case-insensitively", () => {
  const items = [
    { ts: Date.now(), source: "qa", type: "merged", message: "the suite FAILED" },
    { ts: Date.now(), source: "qa", type: "question_posted", message: "all green" },
  ];
  const lower = feedScope({ "feed-grep": "failed" });
  lower.scope.renderFeed({ roles: [], eventItems: items });
  assert.match(lower.panels["feed"] ?? "", /the suite FAILED/, "a lower-cased needle matches an upper-cased message");
  assert.doesNotMatch(lower.panels["feed"] ?? "", /all green/);
  const upper = feedScope({ "feed-grep": "GREEN" });
  upper.scope.renderFeed({ roles: [], eventItems: items });
  assert.match(upper.panels["feed"] ?? "", /all green/, "an upper-cased needle matches a lower-cased message");
  assert.doesNotMatch(upper.panels["feed"] ?? "", /the suite FAILED/);
});

test("a filter that removes every carried event paints the clearable empty state", () => {
  const carried = { ts: Date.now(), source: "qa", type: "merged", message: "boom" };
  const filtered = feedScope({ "feed-grep": "no-such-text" });
  filtered.scope.renderFeed({ roles: [], eventItems: [carried] });
  const html = filtered.panels["feed"] ?? "";
  assert.match(html, /No recent events match this filter/);
  assert.match(html, /data-action='feedclear'/);
  // An event window that is empty to begin with keeps today's wording, filter or not.
  const empty = feedScope({ "feed-grep": "no-such-text" });
  empty.scope.renderFeed({ roles: [], eventItems: [] });
  const emptyHtml = empty.panels["feed"] ?? "";
  assert.match(emptyHtml, /No events yet/);
  assert.doesNotMatch(emptyHtml, /No recent events match this filter/);
});

test("an in-progress Search value survives a status poll", () => {
  const { scope, els } = feedScope();
  const box = els.feedgrep!;
  box.value = "half-typed";
  scope.renderFeed({
    roles: [],
    eventItems: [{ ts: Date.now(), source: "qa", type: "merged", message: "landed one" }],
  });
  assert.equal(box.value, "half-typed", "renderFeed leaves the box's live value alone");
});

test("a Notable-only cull keeps the notable wording, not the filter empty state", () => {
  const { scope, panels } = feedScope({ "feed-role": "qa" });
  scope.renderFeed({
    roles: [{ role: "qa" }],
    eventItems: [{ ts: Date.now(), source: "qa", type: "run_start", message: "working" }],
  });
  const html = panels["feed"] ?? "";
  assert.match(html, /Nothing notable lately/, "the Notable choice, not the Role picker, emptied the feed");
  assert.doesNotMatch(html, /No recent events match this filter/);
});

test("with neither filter set the Activity feed paints the unfiltered rows byte-for-byte", () => {
  const payload = {
    roles: [{ role: "qa" }],
    eventItems: [
      { ts: Date.now(), source: "qa", type: "merged", message: "landed one" },
      { ts: Date.now(), source: "qa", type: "question_posted", message: "needs you" },
    ],
  };
  const plain = feedScope();
  plain.scope.renderFeed(payload);
  const empty = feedScope({ "feed-role": "", "feed-grep": "" });
  empty.scope.renderFeed(payload);
  assert.equal(empty.panels["feed"], plain.panels["feed"], "empty filters are a no-op, not a markup change");
  assert.match(plain.panels["feed"] ?? "", /landed one/);
  assert.match(plain.panels["feed"] ?? "", /needs you/);
});

test("an active Search fetches /api/logs and paints a slice beyond the carried window", async () => {
  const payload = { roles: [], eventItems: [{ ts: Date.now(), source: "qa", type: "merged", message: "carried row" }] };
  const calls: string[] = [];
  const getJson = async (path: string) => {
    calls.push(path);
    return { events: [{ ts: 1, source: "feature", type: "merge_failed", result: "rejected", message: "old failure" }] };
  };
  const { scope, panels } = feedScope({ "feed-grep": "failure" }, { getJson, lastStatus: payload });
  scope.renderFeed(payload);
  // The carried window narrows at once, before the debounce fires: the far event is not there yet.
  assert.doesNotMatch(panels["feed"] ?? "", /old failure/);
  await feedSettle();
  assert.deepEqual(calls, ["/api/logs?grep=failure"]);
  assert.match(panels["feed"] ?? "", /old failure/, "the server's slice replaces the carried window");
  assert.doesNotMatch(panels["feed"] ?? "", /carried row/);
});

test("the search query carries only the non-empty Role and Search filters", async () => {
  const calls: string[] = [];
  const payload = { roles: [{ role: "qa" }], eventItems: [] };
  const { scope } = feedScope({ "feed-role": "qa", "feed-grep": "boom" }, {
    getJson: async (path: string) => { calls.push(path); return { events: [] }; },
    lastStatus: payload,
  });
  scope.renderFeed(payload);
  await feedSettle();
  assert.deepEqual(calls, ["/api/logs?grep=boom&role=qa"]);
});

test("a server search with no matches names the searched slice, not the carried window", async () => {
  const payload = { roles: [], eventItems: [{ ts: Date.now(), source: "qa", type: "merged", message: "carried row" }] };
  const { scope, panels } = feedScope({ "feed-grep": "carried" }, {
    getJson: async () => ({ events: [] }),
    lastStatus: payload,
  });
  scope.renderFeed(payload);
  await feedSettle();
  const html = panels["feed"] ?? "";
  assert.match(html, /No events match this filter in the log's recent slice/);
  assert.doesNotMatch(html, /No recent events match this filter/);
});

test("a stale search response never paints over a newer filter", async () => {
  const payload = { roles: [], eventItems: [] };
  const calls: string[] = [];
  const resolvers: ((v: unknown) => void)[] = [];
  const getJson = (path: string) => new Promise((resolve) => { calls.push(path); resolvers.push(resolve); });
  const { scope, panels, fire } = feedScope({ "feed-grep": "first" }, { getJson, lastStatus: payload });
  scope.renderFeed(payload);
  await feedSettle();
  assert.deepEqual(calls, ["/api/logs?grep=first"]);
  // A newer keystroke issues a newer request while the first is still in flight.
  fire("feedgrep", "input", { target: { value: "second" } });
  await feedSettle();
  assert.deepEqual(calls, ["/api/logs?grep=first", "/api/logs?grep=second"]);
  // The newer answer lands, then the stale one — which must not repaint.
  resolvers[1]!({ events: [{ ts: 2, source: "qa", type: "merged", message: "second match" }] });
  await sleep(10);
  resolvers[0]!({ events: [{ ts: 1, source: "qa", type: "merge_failed", message: "first match" }] });
  await sleep(10);
  assert.match(panels["feed"] ?? "", /second match/);
  assert.doesNotMatch(panels["feed"] ?? "", /first match/);
});

test("a failed search paints the endpoint-version note", async () => {
  const payload = { roles: [], eventItems: [] };
  const { scope, panels } = feedScope({ "feed-grep": "x" }, {
    getJson: async () => { throw new Error("HTTP 404 — not found"); },
    lastStatus: payload,
  });
  scope.renderFeed(payload);
  await feedSettle();
  const html = panels["feed"] ?? "";
  assert.match(html, /Search unavailable/);
  assert.match(html, /may predate the \/api\/logs endpoint/);
});

test("clearing the filter restores the windowed feed byte-for-byte", async () => {
  const payload = {
    roles: [{ role: "qa" }],
    eventItems: [
      { ts: Date.now(), source: "qa", type: "merged", message: "landed one" },
      { ts: Date.now(), source: "qa", type: "question_posted", message: "needs you" },
    ],
  };
  const { scope, panels } = feedScope({ "feed-grep": "one" }, {
    getJson: async () => ({ events: [{ ts: 1, source: "qa", type: "merge_failed", message: "server row" }] }),
    lastStatus: payload,
  });
  scope.renderFeed(payload);
  await feedSettle();
  assert.match(panels["feed"] ?? "", /server row/);
  scope.clearFeedFilter();
  const plain = feedScope();
  plain.scope.renderFeed(payload);
  assert.equal(panels["feed"], plain.panels["feed"], "no-filter markup is byte-identical after clearing");
});

test("the Activity feed tallies its present event types like logs --count", () => {
  // Default feed filter is Notable, so carry the routine run rows too via the All choice.
  const { scope, panels } = feedScope({ feed: "all" });
  scope.renderFeed({
    roles: [],
    eventItems: [
      { ts: 1, source: "qa", type: "run_end", message: "a" },
      { ts: 2, source: "qa", type: "run_end", message: "b" },
      { ts: 3, source: "qa", type: "run_end", message: "c" },
      { ts: 4, source: "qa", type: "question_posted", message: "d" },
      { ts: 5, source: "qa", type: "question_posted", message: "e" },
      { ts: 6, source: "qa", type: "run_start", message: "f" },
      { ts: 7, source: "qa", type: "run_start", message: "g" },
      { ts: 8, source: "qa", type: "merged", message: "h" },
    ],
  });
  const html = panels["feed"] ?? "";
  // One N × <type> chip per present type, count-descending then type-name ascending.
  assert.match(html, /3 × run finished/);
  assert.match(html, /2 × question posted/);
  assert.match(html, /2 × run started/);
  assert.match(html, /1 × merged/);
  // Order: the 3-count first, then the tied 2-counts alphabetically, then the 1-count.
  assert.equal(html.indexOf("3 × run finished") < html.indexOf("2 × question posted"), true, "most frequent first");
  assert.equal(html.indexOf("2 × question posted") < html.indexOf("2 × run started"), true, "a count tie breaks by type name ascending");
  assert.equal(html.indexOf("2 × run started") < html.indexOf("1 × merged"), true, "count-descending holds past the tie");
  assert.doesNotMatch(html, /0 ×/);
  // The chip shows the label; the raw type stays reachable as its title.
  assert.match(html, /title='run_end'>3 × run finished/);
});

test("the Notable cull tallies only the notable rows", () => {
  const { scope, panels } = feedScope(); // default Notable filter
  scope.renderFeed({
    roles: [],
    eventItems: [
      { ts: 1, source: "qa", type: "run_end", message: "a" },
      { ts: 2, source: "qa", type: "run_end", message: "b" },
      { ts: 3, source: "qa", type: "merged", message: "c" },
      { ts: 4, source: "qa", type: "question_posted", message: "d" },
    ],
  });
  const html = panels["feed"] ?? "";
  assert.match(html, /1 × merged/);
  assert.match(html, /1 × question posted/);
  assert.doesNotMatch(html, /run_end/, "routine rows the Notable view hides are not tallied");
});

test("a filter that removes every row and an empty feed paint no tally", () => {
  const carried = { ts: 1, source: "qa", type: "merged", message: "boom" };
  const filtered = feedScope({ "feed-grep": "no-such-text" });
  filtered.scope.renderFeed({ roles: [], eventItems: [carried] });
  assert.doesNotMatch(filtered.panels["feed"] ?? "", /feed-tally/, "a filter that empties the feed paints no chips");
  const empty = feedScope();
  empty.scope.renderFeed({ roles: [], eventItems: [] });
  assert.doesNotMatch(empty.panels["feed"] ?? "", /feed-tally/, "an empty window paints no chips");
});

test("the Activity feed tallies the server-backed /api/logs slice it displays", async () => {
  const payload = { roles: [{ role: "qa" }], eventItems: [] };
  const { scope, panels } = feedScope({ feed: "all", "feed-grep": "needle" }, {
    getJson: async () => ({
      events: [
        { ts: 1, source: "qa", type: "merged", message: "needle one" },
        { ts: 2, source: "qa", type: "merge_failed", message: "needle two" },
        { ts: 3, source: "qa", type: "merged", message: "needle three" },
        { ts: 4, source: "qa", type: "run_end", result: "failed", message: "needle four" },
      ],
    }),
    lastStatus: payload,
  });
  scope.renderFeed(payload);
  await feedSettle();
  const html = panels["feed"] ?? "";
  // The server slice folds the same rows the <li> list paints (older merged x2, then a
  // merge_failed and a failed run_end): two merged, one merge_failed, one run_end.
  assert.match(html, /2 × merged/);
  assert.match(html, /1 × merge failed/);
  assert.match(html, /1 × run finished/);
  assert.doesNotMatch(html, /0 ×/);
});

test("the activity feed's type chip narrows to that exact event type", () => {
  const { scope, panels } = feedScope({ feed: "all", "feed-type": "run_end" });
  scope.renderFeed({
    roles: [],
    eventItems: [
      { ts: 1, source: "qa", type: "run_end", message: "run row" },
      { ts: 2, source: "qa", type: "run_start", message: "start row" },
      { ts: 3, source: "qa", type: "merged", message: "merge row" },
    ],
  });
  const html = panels["feed"] ?? "";
  assert.match(html, /run row/);
  assert.doesNotMatch(html, /start row/);
  assert.doesNotMatch(html, /merge row/);
  assert.match(html, /data-type='run_end'[^>]*aria-pressed='true'/, "the selected type's chip is active");
});

test("the tally chips are buttons carrying data-type, marked active when selected", () => {
  const payload = {
    roles: [],
    eventItems: [
      { ts: 1, source: "qa", type: "run_end", message: "run row" },
      { ts: 2, source: "qa", type: "run_start", message: "start row" },
    ],
  };
  const { scope, panels } = feedScope({ feed: "all" }, { lastStatus: payload });
  scope.renderFeed(payload);
  let html = panels["feed"] ?? "";
  assert.match(html, /<button type='button' class='chip mono' data-type='run_end'/);
  assert.match(html, /<button type='button' class='chip mono' data-type='run_start'/);
  assert.doesNotMatch(html, /<span class='chip mono'/, "chips are buttons, not spans");
  // Select a type: only its rows show and its chip carries active + aria-pressed.
  scope.setFeedType("run_end");
  html = panels["feed"] ?? "";
  assert.match(html, /class='chip mono active' data-type='run_end' title='run_end' aria-pressed='true'/);
  assert.doesNotMatch(html, /data-type='run_start'[^>]*active/, "the other chip is not marked active");
  assert.match(html, /run row/);
  assert.doesNotMatch(html, /start row/);
});

test("the type chip composes with the Role and Search filters", () => {
  const roleFiltered = feedScope({ feed: "all", "feed-role": "qa", "feed-type": "run_end" });
  roleFiltered.scope.renderFeed({
    roles: [{ role: "qa" }],
    eventItems: [
      { ts: 1, source: "qa", type: "run_end", message: "keep me" },
      { ts: 2, source: "feature", type: "run_end", message: "other role" },
      { ts: 3, source: "qa", type: "merged", message: "other type" },
    ],
  });
  let html = roleFiltered.panels["feed"] ?? "";
  assert.match(html, /keep me/);
  assert.doesNotMatch(html, /other role/, "the Role picker still culls first");
  assert.doesNotMatch(html, /other type/, "the type chip narrows after the role");
  // A Search that already narrowed one type still narrows to the selected type.
  const grepFiltered = feedScope({ feed: "all", "feed-grep": "alpha", "feed-type": "run_end" });
  grepFiltered.scope.renderFeed({
    roles: [],
    eventItems: [
      { ts: 1, source: "qa", type: "run_end", message: "alpha run" },
      { ts: 2, source: "qa", type: "run_end", message: "beta run" },
      { ts: 3, source: "qa", type: "merged", message: "alpha merge" },
    ],
  });
  html = grepFiltered.panels["feed"] ?? "";
  assert.match(html, /alpha run/);
  assert.doesNotMatch(html, /beta run/);
  assert.doesNotMatch(html, /alpha merge/);
});

test("the type chip narrows the server-backed slice too", async () => {
  const payload = { roles: [{ role: "qa" }], eventItems: [] };
  const { scope, panels } = feedScope({ feed: "all", "feed-role": "qa", "feed-grep": "needle" }, {
    getJson: async () => ({
      events: [
        { ts: 1, source: "qa", type: "merged", message: "needle one" },
        { ts: 2, source: "qa", type: "merge_failed", message: "needle two" },
        { ts: 3, source: "qa", type: "merged", message: "needle three" },
      ],
    }),
    lastStatus: payload,
  });
  scope.renderFeed(payload);
  await feedSettle();
  let html = panels["feed"] ?? "";
  assert.match(html, /needle one/);
  assert.match(html, /needle two/);
  scope.setFeedType("merged");
  html = panels["feed"] ?? "";
  assert.match(html, /needle one/);
  assert.match(html, /needle three/);
  assert.doesNotMatch(html, /needle two/, "the type narrows the server rows the card displays");
  assert.match(html, /data-type='merged'[^>]*aria-pressed='true'/, "the selected type's chip is active");
  assert.match(html, /data-type='merge_failed'/, "both present types stay one click away in the chips");
});

test("a type naming no present event still paints the chips and the clearable empty state", () => {
  const { scope, panels } = feedScope({ feed: "all", "feed-type": "run_end" });
  scope.renderFeed({
    roles: [],
    eventItems: [
      { ts: 1, source: "qa", type: "merged", message: "a merge" },
      { ts: 2, source: "qa", type: "question_posted", message: "a question" },
    ],
  });
  const html = panels["feed"] ?? "";
  assert.match(html, /No recent events match this filter/);
  assert.match(html, /data-action='feedclear'/);
  // The chip set is built from the pre-type rows, so present types stay listed, not an empty row.
  assert.match(html, /data-type='merged'/);
  assert.match(html, /data-type='question_posted'/);
  assert.doesNotMatch(html, /data-type='run_end' title='run_end'>/, "no chip for the absent type");
});

test("clearing the filter resets the type chip too", () => {
  const payload = {
    roles: [{ role: "qa" }],
    eventItems: [
      { ts: 1, source: "qa", type: "run_end", message: "run row" },
      { ts: 2, source: "qa", type: "merged", message: "merge row" },
    ],
  };
  const { scope, panels, stores } = feedScope({ feed: "all", "feed-type": "run_end" }, { lastStatus: payload });
  scope.renderFeed(payload);
  assert.match(panels["feed"] ?? "", /run row/);
  assert.doesNotMatch(panels["feed"] ?? "", /merge row/);
  scope.clearFeedFilter();
  assert.equal(stores["feed-type"], "", "the type is persisted as cleared");
  assert.equal(stores["feed-role"], "", "the role is persisted as cleared");
  assert.equal(stores["feed-grep"], "", "the search is persisted as cleared");
  assert.match(panels["feed"] ?? "", /merge row/, "the feed repaints unfiltered");
});

test("clicking a type chip selects it and clicking the active chip clears it", () => {
  const payload = {
    roles: [],
    eventItems: [
      { ts: 1, source: "qa", type: "run_end", message: "run row" },
      { ts: 2, source: "qa", type: "merged", message: "merge row" },
    ],
  };
  const El = class Element {};
  const hit = (sel: string, dataset: Record<string, string>) => {
    const t = new El();
    (t as unknown as { closest: (q: string) => unknown }).closest = (q: string) => (q === sel ? { dataset } : null);
    return t;
  };
  const { scope, panels, stores, fire } = feedScope({ feed: "all" }, { lastStatus: payload, Element: El });
  scope.renderFeed(payload);
  assert.match(panels["feed"] ?? "", /run row/);
  assert.match(panels["feed"] ?? "", /merge row/);
  // Click the merged chip: it is not the current type (none), so it gets selected.
  fire("feed", "click", { target: hit("button[data-type]", { type: "merged" }) });
  assert.equal(stores["feed-type"], "merged");
  assert.match(panels["feed"] ?? "", /merge row/);
  assert.doesNotMatch(panels["feed"] ?? "", /run row/);
  // Click the now-active merged chip again: it clears the type, re-showing everything.
  fire("feed", "click", { target: hit("button[data-type]", { type: "merged" }) });
  assert.equal(stores["feed-type"], "", "clicking the active chip lifts the filter");
  assert.match(panels["feed"] ?? "", /run row/);
  assert.match(panels["feed"] ?? "", /merge row/);
});

test("the Activity filter persists its choices and the page ships the controls in the card head", () => {
  assert.match(GUI_CLIENT_FEED_JS, /store\("feed-role"/);
  assert.match(GUI_CLIENT_FEED_JS, /store\("feed-grep"/);
  assert.match(GUI_CLIENT_FEED_JS, /store\("feed-type"/);
  assert.match(GUI_CLIENT_FEED_JS, /store\("feed-window"/);
  const card = GUI_PAGE.slice(GUI_PAGE.indexOf('aria-labelledby="activity-title"'));
  const head = card.slice(0, card.indexOf("</header>"));
  assert.match(head, /id="feedrole"/);
  assert.match(head, /id="feedgrep"/);
  assert.match(head, /id="feedwindow"/);
  assert.match(head, /id="feedearlier"/);
  assert.match(head, /id="feedlater"/);
  assert.doesNotMatch(GUI_CLIENT_FEED_JS, /store\("feed-step"/);
});

// The step-button tests: getJson records each path and answers an empty slice.
function stepScope(recalled: Record<string, string>, answer: object = { events: [] }) {
  const paths: string[] = [];
  const payload = { roles: [{ role: "qa" }], eventItems: [{ ts: 10, source: "qa", type: "merged", message: "carried" }] };
  const made = feedScope(recalled, { getJson: async (path: string) => { paths.push(path); return answer; }, lastStatus: payload });
  made.scope.renderFeed(payload);
  return { ...made, paths, payload, click: async (id: string) => { made.fire(id, "click", {}); await feedSettle(); } };
}

test("the Activity step buttons walk a window back with untilMs and Later returns", async () => {
  const { panels, els, paths, click } = stepScope({ "feed-window": "3600000" }, { events: [{ ts: 1, source: "qa", type: "merged", message: "old" }] });
  await feedSettle();
  assert.deepEqual(paths, ["/api/logs?sinceMs=3600000"]);
  assert.equal(els["feedstep"]?.style.display, "");
  assert.equal(els["feedlater"]?.disabled, true);
  assert.equal(els["feedearlier"]?.disabled, false);
  await click("feedearlier");
  assert.equal(paths[paths.length - 1], "/api/logs?sinceMs=7200000&untilMs=3600000");
  assert.equal(els["feedlater"]?.disabled, false);
  assert.match(panels["feed"] ?? "", /Showing events between 2 hours and 1 hour ago/);
  await click("feedlater");
  assert.equal(paths[paths.length - 1], "/api/logs?sinceMs=3600000");
});

test("a stepped window composes with Role and Search", async () => {
  const { paths, click } = stepScope({ "feed-window": "86400000", "feed-role": "qa", "feed-grep": "boom" });
  await feedSettle();
  await click("feedearlier");
  assert.equal(paths[paths.length - 1], "/api/logs?sinceMs=172800000&untilMs=86400000&grep=boom&role=qa");
});

test("a stepped window never refetches on a new event", async () => {
  const { scope, paths, click } = stepScope({ "feed-window": "3600000" });
  await feedSettle();
  await click("feedearlier");
  const n = paths.length;
  scope.renderFeed({ roles: [], eventItems: [{ ts: 99, source: "qa", type: "merged", message: "newer" }] });
  await sleep(10);
  assert.equal(paths.length, n);
});

test("a window change and Clear filter reset the step", async () => {
  const { scope, els, paths, click, fire } = stepScope({ "feed-window": "3600000" });
  await feedSettle();
  await click("feedearlier");
  fire("feedwindow", "change", { target: { value: "21600000" } });
  await feedSettle();
  assert.equal(paths[paths.length - 1], "/api/logs?sinceMs=21600000");
  await click("feedearlier");
  const n = paths.length;
  scope.clearFeedFilter();
  assert.equal(els["feedstep"]?.style.display, "none");
  await click("feedearlier");
  assert.equal(paths.length, n);
});

test("Earlier stops at the server's logs cap", async () => {
  const { scope, els, paths, click } = stepScope({ "feed-window": "86400000" });
  assert.equal(scope.FEED_MAX_MS, LOGS_SINCE_MAX_MS);
  await feedSettle();
  for (let i = 0; i < 6; i++) await click("feedearlier");
  assert.equal(paths[paths.length - 1], "/api/logs?sinceMs=604800000&untilMs=518400000");
  assert.equal(els["feedearlier"]?.disabled, true);
  const n = paths.length;
  await click("feedearlier");
  assert.equal(paths.length, n);
});

test("a stepped empty window names its bounds", async () => {
  const { panels, click } = stepScope({ "feed-window": "3600000" }, { events: [], covered: true, note: "" });
  await feedSettle();
  await click("feedearlier");
  assert.match(panels["feed"] ?? "", /No events between 2 hours and 1 hour ago/);
});

test("the Plans and Bugs tabs offer a New form that survives polls and drops on a tab switch", () => {
  const status = { questions: ["Q (asked 2026-10-01)"], plans: [], bugs: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} };
  for (const [tab, kind, label] of [["plans", "plan", "New plan"], ["bugs", "bug", "File a bug"]] as const) {
    const { scope, panels } = backlogScope(tab, { lastStatus: status });
    scope.renderBacklog(status);
    assert.match(panels["backlog"] ?? "", new RegExp(`data-action='backlognew' data-kind='${kind}'>${label}<`));
    scope.beginBacklogNew(kind);
    const html = panels["backlog"] ?? "";
    assert.match(html, /<input id='backlognew'/);
    assert.match(html, /<textarea id='backlognewbody'/);
    assert.match(GUI_CLIENT_BACKLOG_JS, /body: bodyBox \? bodyBox\.value : ""/);
    assert.match(html, new RegExp(`data-action='backlognewsave' data-kind='${kind}'`));
    assert.match(html, /data-action='backlognewcancel'/);
    scope.renderBacklog(status);
    assert.equal(panels["backlog"], html, "a poll keeps the open form");
    scope.setBacklogTab(tab === "plans" ? "bugs" : "plans");
    assert.doesNotMatch(panels["backlog"] ?? "", /<input id='backlognew'/);
  }
  for (const tab of ["questions", "queued"]) {
    const { scope, panels } = backlogScope(tab, { lastStatus: status });
    scope.renderBacklog(status);
    assert.doesNotMatch(panels["backlog"] ?? "", /backlognew/);
  }
});

test("the Questions tab's Answer button opens the entry drawer instead of drafting", () => {
  const { scope, panels } = backlogScope("questions");
  scope.renderBacklog({ questions: ["Which backend?"], plans: [], bugs: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} });
  const html = panels["backlog"] ?? "";
  assert.match(html, /backloglink' data-file='questions' data-index='0'>Answer</);
  assert.doesNotMatch(html, /data-act='answer'/);
});

test("the stat tile sub line wraps and reserves two lines instead of truncating", () => {
  const rule = /\.stat-sub \{([^}]*)\}/.exec(GUI_PAGE)?.[1] ?? "";
  assert.ok(rule, "page carries a .stat-sub rule");
  assert.doesNotMatch(rule, /nowrap|ellipsis/);
  assert.match(rule, /min-height: calc\(2 \* 1\.4em\)/);
  assert.match(rule, /line-height: 1\.4/);
});

test("the Questions tab lists answered questions under the open ones", () => {
  const base = { questions: [], plans: ["P (planned 2026-10-01)"], bugs: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} };
  const answeredQuestions = [{ title: "Which <b>?", decision: "Answered 2026-10-02: A" }, { title: "Second", decision: "" }];
  const q = backlogScope("questions");
  q.scope.renderBacklog({ ...base, answeredQuestions });
  const html = q.panels["backlog"] ?? "";
  assert.ok(html.indexOf("No open questions") < html.indexOf("Answered recently"));
  assert.ok(html.indexOf("Answered recently") < html.indexOf("Which &lt;b&gt;?"));
  assert.match(html, /Answered 2026-10-02: A/);
  assert.match(html, /Second/);
  assert.match(html, /data-file='answered' data-index='0'/);
  assert.match(html, /data-file='answered' data-index='1'/);
  assert.doesNotMatch(html, /Answer<\/button>/);
  const act = backlogScope("questions", { openEntryKey: () => "answered:1" });
  act.scope.renderBacklog({ ...base, answeredQuestions });
  const rows = (act.panels["backlog"] ?? "").split("list-item t-gray");
  assert.doesNotMatch(rows[1] ?? "", /^ active/);
  assert.match(rows[2] ?? "", /^ active/);
  for (const extra of [{}, { answeredQuestions: [] }]) {
    const old = backlogScope("questions");
    old.scope.renderBacklog({ ...base, ...extra });
    assert.doesNotMatch(old.panels["backlog"] ?? "", /Answered recently/);
  }
  const plans = backlogScope("plans");
  plans.scope.renderBacklog({ ...base, answeredQuestions });
  assert.doesNotMatch(plans.panels["backlog"] ?? "", /Answered recently/);
});

test("the Plans and Bugs tabs list finished entries under the open ones", () => {
  const base = { questions: [], plans: ["P (planned 2026-10-01)"], bugs: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} };
  const donePlans = [{ title: "A <b>x</b>", completedOn: "2026-10-05" }, { title: "Old (split 2026-10-01 from W)", completedOn: null }];
  const fixedBugs = [{ title: "Bug one", completedOn: "2026-10-06" }];
  const plans = backlogScope("plans");
  plans.scope.renderBacklog({ ...base, donePlans, fixedBugs });
  const html = plans.panels["backlog"] ?? "";
  assert.ok(html.indexOf(">P") < html.indexOf("Done recently"));
  assert.ok(html.indexOf("Done recently") < html.indexOf("A &lt;b&gt;x&lt;/b&gt;"));
  assert.match(html, /done 2026-10-05/);
  assert.match(html, /Old \(split 2026-10-01 from W\)<\/span><\/button><\/div>/);
  const rows = html.slice(html.indexOf("Done recently"));
  assert.match(rows, /data-file='done' data-index='0'/);
  assert.match(rows, /data-file='done' data-index='1'/);
  assert.doesNotMatch(html, /Fixed recently|Bug one/);
  const bugs = backlogScope("bugs");
  bugs.scope.renderBacklog({ ...base, donePlans, fixedBugs });
  const bhtml = bugs.panels["backlog"] ?? "";
  assert.match(bhtml, /Fixed recently/);
  assert.match(bhtml, /fixed 2026-10-06/);
  assert.match(bhtml, /data-file='fixed' data-index='0'/);
  assert.doesNotMatch(bhtml, /Done recently|A &lt;b&gt;/);
  for (const extra of [{}, { donePlans: [], fixedBugs: [] }]) {
    for (const key of ["plans", "bugs"]) {
      const t = backlogScope(key);
      t.scope.renderBacklog({ ...base, ...extra });
      assert.doesNotMatch(t.panels["backlog"] ?? "", /Done recently|Fixed recently/);
    }
  }
  const q = backlogScope("questions");
  q.scope.renderBacklog({ ...base, donePlans, fixedBugs });
  assert.doesNotMatch(q.panels["backlog"] ?? "", /Done recently|Fixed recently/);
});

const grepBase = { questions: [], bugs: [], bugHolds: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} };

test("the Backlog Search keeps only matching rows under their original indexes", () => {
  const { scope, panels } = backlogScope("plans", { backlogGrep: "budget" });
  scope.renderBacklog({ ...grepBase, plans: ["Alpha budget", "Bravo", "Charlie BUDGET"] });
  const html = panels["backlog"] ?? "";
  assert.match(html, /data-index='0'/);
  assert.match(html, /data-index='2'/);
  assert.doesNotMatch(html, /Bravo/);
  assert.doesNotMatch(html, /data-index='1'/);
  assert.match(panels["backlogtabs"] ?? "", /Plans<span class='badge'>3</);
});

test("a Backlog Search hit inside a collapsed blocked series paints without expanding it", () => {
  const { scope, panels } = backlogScope("plans", { backlogGrep: "S2" });
  const slot = { name: "S", label: "S, 2 blocked parts (2/3–3/3)" };
  scope.renderBacklog({
    ...grepBase,
    plans: ["Ready", "S1", "S2", "S3", "Other"],
    planHolds: ["", "", " [blocked: requires S]", " [blocked: requires S]", " [refused]"],
    planBlocked: [false, false, true, true, true],
    planSeries: [null, null, slot, slot, null],
  });
  const html = panels["backlog"] ?? "";
  assert.match(html, /data-index='2'/);
  assert.doesNotMatch(html, /seriestoggle/);
  assert.match(html, /Blocked \(1\)/);
});

test("the Backlog Search filters the Inbox, Answered and Done sections too", () => {
  const inbox = backlogScope("queued", { backlogGrep: "keep" });
  inbox.scope.renderBacklog({ ...grepBase, inboxPrompts: ["keep this", "drop this"], inboxFiles: ["a.md", "b.md"], inboxQueuedAt: [null, null] });
  assert.match(inbox.panels["backlog"] ?? "", /keep this/);
  assert.doesNotMatch(inbox.panels["backlog"] ?? "", /drop this/);
  const q = backlogScope("questions", { backlogGrep: "keep" });
  q.scope.renderBacklog({ ...grepBase, answeredQuestions: [{ title: "One", decision: "keep it" }, { title: "Two", decision: "other" }] });
  assert.match(q.panels["backlog"] ?? "", /keep it/);
  assert.doesNotMatch(q.panels["backlog"] ?? "", /other/);
  const p = backlogScope("plans", { backlogGrep: "keep" });
  p.scope.renderBacklog({ ...grepBase, plans: ["keep plan"], donePlans: [{ title: "keep done" }, { title: "drop done" }] });
  assert.match(p.panels["backlog"] ?? "", /keep done/);
  assert.doesNotMatch(p.panels["backlog"] ?? "", /drop done/);
});

test("an open Inbox editor survives a Search that matches no other row", () => {
  const { scope, panels } = backlogScope("queued", { backlogGrep: "zzz" });
  scope.renderBacklog({ ...grepBase, inboxPrompts: ["keep this"], inboxFiles: ["a.md"], inboxQueuedAt: [null] });
  assert.match(panels["backlog"] ?? "", /Nothing matches/);
  scope.beginQueuedEdit("director", "a.md", "keep this");
  assert.match(panels["backlog"] ?? "", /id='queuedit'/);
  assert.doesNotMatch(panels["backlog"] ?? "", /Nothing matches/);
});

test("a Backlog Search with no match paints its own empty state", () => {
  const plans = backlogScope("plans", { backlogGrep: "zzz" });
  plans.scope.renderBacklog({ ...grepBase, plans: ["Alpha"] });
  assert.match(plans.panels["backlog"] ?? "", /Nothing matches this search/);
  const bugs = backlogScope("bugs", { backlogGrep: "zzz" });
  bugs.scope.renderBacklog({ ...grepBase, plans: ["Alpha"] });
  assert.match(bugs.panels["backlog"] ?? "", /No open bugs/);
});

test("Ready only + Search that matches only a held row still paints the empty state", () => {
  // A search whose only match is a held/Blocked row would, under Ready only, render no rows;
  // the empty state must appear rather than leave just the New plan button. (regression for the
  // revision objection: `shown` used to count blocked matches before Ready only dropped them.)
  const { scope, panels } = backlogScope("plans", { backlogGrep: "Hold", backlogReady: true });
  scope.renderBacklog({
    ...grepBase,
    plans: ["Alpha", "Hold me (planned 2026-10-02)"],
    planHolds: ["", " [blocked: refused]"],
    planBlocked: [false, true],
  });
  assert.match(panels["backlog"] ?? "", /Nothing matches this search/, "only-matched held rows under Ready only get the empty state");
  assert.ok(!(panels["backlog"] ?? "").includes("Hold me"), "the held row stays dropped under Ready only");
});

test("setBacklogGrep repaints and an empty search restores the tab byte-for-byte", () => {
  const status = { ...grepBase, plans: ["Alpha", "Bravo"] };
  const plain = backlogScope("plans", { backlogGrep: "" });
  plain.scope.renderBacklog(status);
  const { scope, panels } = backlogScope("plans", { backlogGrep: "", lastStatus: status });
  scope.renderBacklog(status);
  scope.setBacklogGrep("alpha");
  assert.doesNotMatch(panels["backlog"] ?? "", /Bravo/);
  scope.setBacklogGrep("");
  assert.equal(panels["backlog"], plain.panels["backlog"]);
});

const noHits = { plans: [], bugs: [], questions: [], done: [], fixed: [], answered: [], queued: [] };

test("a Backlog Search keeps a row whose body matched on the server", () => {
  const { scope, panels } = backlogScope("plans", { backlogGrep: "zebra", backlogBodyHits: { needle: "zebra", ...noHits, plans: [1] } });
  scope.renderBacklog({ ...grepBase, plans: ["Alpha", "Bravo", "Charlie"] });
  const html = panels["backlog"] ?? "";
  assert.match(html, /data-index='1'/);
  assert.doesNotMatch(html, /data-index='0'/);
  assert.doesNotMatch(html, /data-index='2'/);
});

test("a Backlog Search keeps an Inbox row whose full text matched on the server", () => {
  const status = { ...grepBase, inboxPrompts: ["short preview"], inboxFiles: ["a.md"], inboxQueuedAt: [null] };
  const hits = (needle: string) => ({ backlogGrep: "zebra", backlogBodyHits: { needle, ...noHits, queued: [{ role: "director", file: "a.md" }] } });
  const hit = backlogScope("queued", hits("zebra"));
  hit.scope.renderBacklog(status);
  assert.match(hit.panels["backlog"] ?? "", /short preview/);
  const stale = backlogScope("queued", hits("zeb"));
  stale.scope.renderBacklog(status);
  assert.match(stale.panels["backlog"] ?? "", /Nothing matches this search/);
});

test("body hits for an older needle are ignored", () => {
  const { scope, panels } = backlogScope("plans", { backlogGrep: "zebra", backlogBodyHits: { needle: "zeb", ...noHits, plans: [1] } });
  scope.renderBacklog({ ...grepBase, plans: ["Alpha", "Bravo", "Charlie"] });
  assert.match(panels["backlog"] ?? "", /Nothing matches this search/);
});

test("setBacklogGrep asks /api/backlog-match for the trimmed text", () => {
  const { scope, getJsonPaths } = backlogScope("plans");
  scope.setBacklogGrep("  zebra ");
  assert.deepEqual(getJsonPaths, ["/api/backlog-match?grep=zebra"]);
  scope.setBacklogGrep("");
  assert.equal(getJsonPaths.length, 1);
});

test("a chosen window fetches /api/logs?sinceMs= even with no filter", async () => {
  const payload = { roles: [], eventItems: [{ ts: Date.now(), source: "qa", type: "merged", message: "carried row" }] };
  const calls: string[] = [];
  const { scope, panels } = feedScope({ "feed-window": "3600000" }, {
    getJson: async (path: string) => {
      calls.push(path);
      return { events: [{ ts: 1, source: "qa", type: "merged", message: "window row" }], covered: true, note: "" };
    },
    lastStatus: payload,
  });
  scope.renderFeed(payload);
  await feedSettle();
  assert.deepEqual(calls, ["/api/logs?sinceMs=3600000"]);
  assert.match(panels["feed"] ?? "", /window row/);
  assert.doesNotMatch(panels["feed"] ?? "", /carried row/);
});

test("the window composes with Role and Search in the query", async () => {
  const calls: string[] = [];
  const payload = { roles: [{ role: "qa" }], eventItems: [] };
  const { scope } = feedScope({ "feed-window": "21600000", "feed-role": "qa", "feed-grep": "boom" }, {
    getJson: async (path: string) => { calls.push(path); return { events: [] }; },
    lastStatus: payload,
  });
  scope.renderFeed(payload);
  await feedSettle();
  assert.deepEqual(calls, ["/api/logs?sinceMs=21600000&grep=boom&role=qa"]);
});

test("a recalled unknown window falls back to Recent", async () => {
  const calls: string[] = [];
  const payload = { roles: [], eventItems: [] };
  const { scope, els } = feedScope({ "feed-window": "999" }, {
    getJson: async (path: string) => { calls.push(path); return { events: [] }; },
    lastStatus: payload,
  });
  scope.renderFeed(payload);
  await feedSettle();
  assert.deepEqual(calls, []);
  assert.equal(els["feedwindow"]?.value, "");
});

test("a windowed feed refetches only when a new event arrives", async () => {
  const mk = (ts: number) => ({ roles: [], eventItems: [{ ts, source: "qa", type: "merged", message: "carried " + ts }] });
  let calls = 0;
  let release: () => void = () => {};
  const { scope, panels } = feedScope({ "feed-window": "3600000" }, {
    getJson: async () => {
      calls++;
      if (calls === 2) await new Promise<void>((r) => { release = r; });
      return { events: [{ ts: 1, source: "qa", type: "merged", message: "slice " + Math.min(calls, 2) }] };
    },
    lastStatus: mk(10),
  });
  scope.renderFeed(mk(10));
  await feedSettle();
  assert.equal(calls, 1);
  scope.renderFeed(mk(10));
  await sleep(10);
  assert.equal(calls, 1, "a poll with no new event fetches nothing");
  scope.renderFeed(mk(11));
  await sleep(10);
  assert.equal(calls, 2);
  assert.match(panels["feed"] ?? "", /slice 1/, "the old slice stays painted until the answer lands");
  release();
  await sleep(10);
  assert.match(panels["feed"] ?? "", /slice 2/);
});

test("a sparse window names its note and an empty window names its span", async () => {
  const payload = { roles: [], eventItems: [] };
  const getJson = async () => ({ events: [], covered: false, note: "SPARSE" });
  const plain = feedScope({ "feed-window": "3600000" }, { getJson, lastStatus: payload });
  plain.scope.renderFeed(payload);
  await feedSettle();
  assert.match(plain.panels["feed"] ?? "", /SPARSE/);
  assert.match(plain.panels["feed"] ?? "", /No events in the last hour/);
  const filtered = feedScope({ "feed-window": "3600000", "feed-grep": "x" }, { getJson, lastStatus: payload });
  filtered.scope.renderFeed(payload);
  await feedSettle();
  assert.match(filtered.panels["feed"] ?? "", /No events match this filter in the last hour/);
});

test("the feed paints at most FEED_MAX_ROWS rows and says so", async () => {
  const payload = { roles: [], eventItems: [] };
  const events = Array.from({ length: 501 }, (_, i) => ({ ts: i, source: "qa", type: "merged", message: "row " + i }));
  const { scope, panels } = feedScope({ feed: "all", "feed-window": "86400000" }, {
    getJson: async () => ({ events, covered: true, note: "" }),
    lastStatus: payload,
  });
  scope.renderFeed(payload);
  await feedSettle();
  const html = panels["feed"] ?? "";
  assert.equal((html.match(/<li class='feed-item/g) ?? []).length, 500);
  assert.match(html, /Showing the newest 500 of 501 events/);
});

test("the Activity Outcome picker keeps only run_end events in the chosen history class", () => {
  const payload = {
    roles: [],
    eventItems: [
      { ts: 1, source: "qa", type: "run_end", result: "changed", message: "changed row" },
      { ts: 2, source: "qa", type: "run_end", result: "no_change", message: "no_change row" },
      { ts: 3, source: "qa", type: "run_end", result: "refused", message: "refused row" },
      { ts: 4, source: "qa", type: "run_end", result: "error", message: "error row" },
      { ts: 5, source: "qa", type: "merged", message: "merged row" },
      { ts: 6, source: "qa", type: "run_start", message: "run_start row" },
    ],
  };
  for (const [outcome, keep] of [["problems", "error row"], ["changes", "changed row"], ["none", "no_change row"], ["refused", "refused row"]] as const) {
    const { scope, panels } = feedScope({ feed: "all", "feed-outcome": outcome });
    scope.renderFeed(payload);
    const html = panels["feed"] ?? "";
    assert.match(html, new RegExp(keep), `${outcome} keeps ${keep}`);
    for (const other of ["changed row", "no_change row", "refused row", "error row", "merged row", "run_start row"]) {
      if (other !== keep) assert.doesNotMatch(html, new RegExp(other), `${outcome} drops ${other}`);
    }
    // The tally chips list only run_end while an outcome is set.
    assert.match(html, /1 × run finished/, `${outcome} lists only the surviving run_end chip`);
  }
});

test("the Activity Outcome picker change stores feed-outcome and repaints", () => {
  const payload = {
    roles: [],
    eventItems: [
      { ts: 1, source: "qa", type: "run_end", result: "error", message: "error row" },
      { ts: 2, source: "qa", type: "merged", message: "merged row" },
    ],
  };
  const { scope, panels, stores, fire, els } = feedScope({ feed: "all" }, { lastStatus: payload });
  scope.renderFeed(payload);
  assert.match(panels["feed"] ?? "", /merged row/);
  assert.match(panels["feed"] ?? "", /error row/);
  const box = els["feedoutcome"];
  assert.ok(box);
  box.value = "problems";
  fire("feedoutcome", "change", { target: { value: "problems" } });
  assert.equal(stores["feed-outcome"], "problems");
  assert.match(panels["feed"] ?? "", /error row/);
  assert.doesNotMatch(panels["feed"] ?? "", /merged row/);
});

test("Clear filter resets the Outcome picker to All outcomes", () => {
  const payload = { roles: [], eventItems: [] };
  const { scope, stores, els } = feedScope({ "feed-outcome": "problems" }, { lastStatus: payload });
  const box = els["feedoutcome"];
  assert.ok(box);
  box.value = "problems";
  scope.clearFeedFilter();
  assert.equal(stores["feed-outcome"], "");
  assert.equal(box.value, "");
});

test("the Activity card head ships #feedoutcome", () => {
  const card = GUI_PAGE.slice(GUI_PAGE.indexOf('aria-labelledby="activity-title"'));
  const head = card.slice(0, card.indexOf("</header>"));
  assert.match(head, /id="feedoutcome"/);
});

test("Clear filter resets the window", () => {
  const payload = { roles: [], eventItems: [] };
  const { scope, stores, els } = feedScope({ "feed-window": "3600000", "feed-grep": "x" }, { lastStatus: payload });
  const box = els["feedwindow"];
  assert.ok(box);
  box.value = "3600000";
  scope.clearFeedFilter();
  assert.equal(stores["feed-window"], "");
  assert.equal(box.value, "");
});

// ---- the alerts band's Doctor control ----
// renderAlerts (gui-client-team.ts's `alerts` region) keeps its count/navbadge/title and, while
// the feed has alerts, adds one doctor-band control that routes to the Settings view's Health
// check card through the existing view/hash path. An empty feed paints nothing.
function alertsScope() {
  interface FakeEl {
    children: FakeEl[];
    parent: FakeEl | null;
    dataset: Record<string, string>;
    className: string;
    innerHTML: string;
    textContent: string;
    hidden: boolean;
    title: string;
    _shell?: string;
    appendChild(c: FakeEl): void;
    insertBefore(c: FakeEl, ref: FakeEl | null): void;
    remove(): void;
    querySelector(sel: string): FakeEl | null;
  }
  const fakeEl = (): FakeEl => {
    const el = {
      children: [] as FakeEl[],
      parent: null as FakeEl | null,
      dataset: {} as Record<string, string>,
      className: "",
      innerHTML: "",
      textContent: "",
      hidden: false,
      title: "",
      appendChild(c: FakeEl) { c.parent = el; el.children.push(c); },
      insertBefore(c: FakeEl, ref: FakeEl | null) {
        c.parent = el;
        if (!ref) { el.children.push(c); return; }
        const i = el.children.indexOf(ref);
        if (i < 0) el.children.push(c); else el.children.splice(i, 0, c);
      },
      remove() { if (el.parent) { const i = el.parent.children.indexOf(el); if (i >= 0) el.parent.children.splice(i, 1); el.parent = null; } },
      querySelector(sel: string): FakeEl | null {
        const key = /^\[data-key='([^']+)'\]$/.exec(sel);
        if (key) return el.children.find((c) => c.dataset.key === key[1]) || null;
        if (sel.startsWith(".")) {
          // The alert row's .alert-title/.alert-detail live only in its innerHTML string, not
          // as real child nodes, so hand back a settable stub for those queries.
          const cls = sel.slice(1);
          return { ...fakeEl(), className: cls };
        }
        return null;
      },
    };
    return el;
  };
  const box = fakeEl();
  const badge = fakeEl();
  const els: Record<string, FakeEl> = { alerts: box, navbadge: badge };
  const doc = { title: "", createElement: () => fakeEl() };
  const renderAlerts = clientScope<{ renderAlerts: (d: unknown) => void }>(
    ["alerts"],
    ["renderAlerts"],
    {
      offline: false,
      icon: iconStub,
      pageAlerts: (d: { alerts?: unknown[] } | undefined, offline: boolean): unknown[] =>
        offline ? [{ key: "offline" }, ...((d?.alerts) || [])] : ((d?.alerts) || []),
      needsYou: (alerts: { tone: string }[]) =>
        alerts.filter((a) => a.tone === "red" || a.tone === "amber" || a.tone === "indigo").length,
      ALERT_ICONS: {},
      plural: (n: number, single: string, p: string) => (n === 1 ? single : p),
      $: (id: string) => els[id],
      document: doc,
    },
  ).renderAlerts;
  return { renderAlerts, box, badge, doc };
}

test("the alerts band keeps its count and adds one Doctor control opening the Settings Health card", () => {
  const { renderAlerts, box, badge, doc } = alertsScope();
  renderAlerts({
    project: "demo",
    alerts: [{ key: "failing", tone: "red", title: "A role failed", detail: "details" }],
  });
  const doctor = box.querySelector("[data-key='doctor-band']");
  assert.ok(doctor, "the band gains a doctor-band control when alerts exist");
  assert.match(doctor.innerHTML, /data-act='view'\s+data-arg='settings'/, "the control routes through the existing view/hash path");
  assert.match(doctor.innerHTML, /Open Health check/, "the control names the Health check card");
  assert.match(doctor.innerHTML, /Health check/, "the band's title names the Health check");
  assert.match(doctor.innerHTML, /tumwater doctor/, "the band's detail names the setup audit");
  assert.ok(!doctor.innerHTML.includes("Details in Doctor"), "the retired jargon title is gone");
  assert.ok(!doctor.innerHTML.includes("keeps each alert"), "the false detail claim is gone");
  assert.match(doctor.innerHTML, /title='Open the Health check card in Settings'/, "the button tooltip explains where it opens");
  assert.equal(box.children.length, 2, "the alert row plus the doctor-band control");
  assert.equal(badge.hidden, false, "the navbadge count stays visible");
  assert.equal(badge.textContent, "1", "the existing badge count is unchanged");
  assert.match(doc.title, /^\(1\) demo · tumwater$/, "the document title still carries the count");
});

test("an empty alerts feed paints no Doctor control and no banner", () => {
  const { renderAlerts, box, badge, doc } = alertsScope();
  renderAlerts({ project: "demo", alerts: [] });
  assert.equal(box.children.length, 0, "no banner, no doctor-band, no \"0 alerts\" copy");
  assert.equal(box.querySelector("[data-key='doctor-band']"), null);
  assert.ok(badge.hidden, "the navbadge hides with nothing needing you");
  assert.equal(doc.title, "demo · tumwater");
});

test("the doctor-band control disappears when the feed empties", () => {
  const { renderAlerts, box } = alertsScope();
  renderAlerts({ project: "demo", alerts: [{ key: "failing", tone: "red", title: "t", detail: "d" }] });
  assert.ok(box.querySelector("[data-key='doctor-band']"), "the control appears with alerts");
  renderAlerts({ project: "demo", alerts: [] });
  assert.equal(box.querySelector("[data-key='doctor-band']"), null, "the control leaves an empty feed");
  assert.equal(box.children.length, 0);
});

// The remote-CI row (plans/remote-ci.md "Surfaces"): the dashboard's team panel carries the
// hosted CI's verdict on the pushed main beside the ci parity row — the payload's
// preformatted remoteCiBadge/remoteCiTone, upcased for the row's label style, toned by the
// shared remoteCiTone map — so the panel cannot drift from the status header. Without a
// record or for an `unavailable` one the badge is empty and the panel stays byte-identical.
test("the team panel carries the remote-CI row after the ci parity row, absent without a record", () => {
  const panels: Record<string, string> = {};
  const { renderSidebar } = clientScope<{ renderSidebar: (d: unknown) => void }>(
    ["restart-button", "sidebar"],
    ["renderSidebar"],
    {
      offline: false,
      $: () => ({ textContent: "" }),
      plural: (n: number, word: string) => `${n} ${n === 1 ? word : word + "s"}`,
      capitalize: (s: string) => s.charAt(0).toUpperCase() + s.slice(1),
      icon: iconStub,
      shortSha: (s: string) => String(s).slice(0, 8),
      localizeInstants: (s: string) => s,
      fmtAgo: () => "1m ago",
      mergeTitle: () => "",
      paintPanel: (id: string, html: string) => { panels[id] = html; },
      renderBudgetBadge: () => {},
      renderPauseBadge: () => {},
      renderStopControl: () => {},
    },
  );
  const d = {
    running: true,
    pid: 1,
    ciParityBadge: " · CI: covered abcdef0 1m ago",
    ciParityTone: "blue",
    remoteCiBadge: " · github: failed at 3e450b0 1m ago",
    remoteCiTone: "red",
  };
  renderSidebar(d);
  const html = panels.statuschips!;
  // badgeLabel upcases only the first char: the ci parity badge's label is the already-capital
  // "CI" acronym (so it stays "CI: …"), while the remote-CI badge reads "Github: …".
  assert.match(html, /Github: failed at 3e450b0 1m ago/, "the row carries the badge's wording, upcased");
  assert.match(html, /t-red/, "the row is toned by the shared result-to-tone map");
  assert.ok(html.indexOf("Github: failed at 3e450b0") > html.indexOf("CI: covered abcdef0"), "the row rides after the ci parity row");

  // No record: no remote-CI row — the panel is byte-identical to before the badge existed.
  const bare: Record<string, unknown> = { ...d };
  delete bare.remoteCiBadge;
  delete bare.remoteCiTone;
  renderSidebar(bare);
  assert.doesNotMatch(panels.statuschips!, /Github:/, "no record: no remote-CI row");
  assert.match(panels.statuschips!, /CI: covered abcdef0 1m ago/, "the ci parity row is untouched");
});

// The qa coverage row: the dashboard's team panel carries the qa observer's flow-coverage glance
// verdict after the remote-CI row — the payload's preformatted qaCoverageBadge/qaCoverageTone,
// upcased for the row's label style, toned by the shared qaBadgeTone map (the header's yellow
// stale tone translated to amber, the sidebar palette having no .t-yellow) — so the panel cannot
// drift from the status header. Without a ledger the badge is empty and the panel stays
// byte-identical.
test("the team panel carries the QA row after the remote-CI row, amber when stale, absent without a ledger", () => {
  const panels: Record<string, string> = {};
  const { renderSidebar } = clientScope<{ renderSidebar: (d: unknown) => void }>(
    ["restart-button", "sidebar"],
    ["renderSidebar"],
    {
      offline: false,
      $: () => ({ textContent: "" }),
      plural: (n: number, word: string) => `${n} ${n === 1 ? word : word + "s"}`,
      capitalize: (s: string) => s.charAt(0).toUpperCase() + s.slice(1),
      icon: iconStub,
      shortSha: (s: string) => String(s).slice(0, 8),
      localizeInstants: (s: string) => s,
      fmtAgo: () => "1m ago",
      mergeTitle: () => "",
      paintPanel: (id: string, html: string) => { panels[id] = html; },
      renderBudgetBadge: () => {},
      renderPauseBadge: () => {},
      renderStopControl: () => {},
    },
  );
  const d = {
    running: true,
    pid: 1,
    ciParityBadge: " · CI: covered abcdef0 1m ago",
    ciParityTone: "blue",
    remoteCiBadge: " · github: failed at 3e450b0 1m ago",
    remoteCiTone: "red",
    qaCoverageBadge: " · QA: stale — login flow 4d ago",
    qaCoverageTone: "yellow",
  };
  renderSidebar(d);
  const html = panels.statuschips!;
  // badgeLabel upcases only the first char: the QA badge's label is the already-capital "QA"
  // acronym (so it stays "QA: …"), and the header's yellow stale tone is translated to the
  // sidebar's amber.
  assert.match(html, /QA: stale — login flow 4d ago/, "the row carries the badge's wording, upcased");
  // The exact row markup pins the tone: the header's yellow stale tone becomes the sidebar's
  // amber (gui-styles.ts has no .t-yellow), the way the disk row's held state does.
  assert.match(html, /<div class='row t-amber'[^>]*><i:check>QA: stale/, "the stale row rides in amber");
  assert.ok(
    html.indexOf("QA: stale") > html.indexOf("Github: failed at 3e450b0"),
    "the row rides after the remote-CI row",
  );

  // A fresh record rides blue — the tone the header gives it, unchanged by the translation.
  renderSidebar({ ...d, qaCoverageBadge: " · QA: fresh — login flow 1m ago", qaCoverageTone: "blue" });
  assert.match(
    panels.statuschips!,
    /<div class='row t-blue'[^>]*><i:check>QA: fresh — login flow 1m ago/,
    "a fresh row is blue",
  );

  // No ledger: no QA row — the panel is byte-identical to before the badge existed.
  const bare: Record<string, unknown> = { ...d };
  delete bare.qaCoverageBadge;
  delete bare.qaCoverageTone;
  renderSidebar(bare);
  assert.doesNotMatch(panels.statuschips!, /QA:/, "no ledger: no QA row");
  assert.match(panels.statuschips!, /Github: failed at 3e450b0 1m ago/, "the remote-CI row is untouched");
});

test("the Plans, Bugs and Questions tabs render each row's age span after the hold tag", () => {
  const base = { questions: [], plans: [], bugs: [], planHolds: [], bugHolds: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} };
  const plans = backlogScope("plans");
  plans.scope.renderBacklog({ ...base, plans: ["Dated plan (planned 2026-10-10)"], planHolds: [""], planAges: ["since 2026-10-10 (5d)"] });
  assert.match(plans.panels["backlog"] ?? "", /li-title'>Dated plan<\/span><span class='li-meta'>planned 2026-10-10<\/span><span class='li-meta'>since 2026-10-10 \(5d\)<\/span>/);
  const bugs = backlogScope("bugs");
  bugs.scope.renderBacklog({ ...base, bugs: ["A bug (reported 2026-10-12)"], bugHolds: [""], bugAges: ["since 2026-10-12 (3d)"] });
  assert.match(bugs.panels["backlog"] ?? "", /li-title'>A bug<\/span><span class='li-meta'>reported 2026-10-12<\/span><span class='li-meta'>since 2026-10-12 \(3d\)<\/span>/);
  const questions = backlogScope("questions");
  questions.scope.renderBacklog({ ...base, questions: ["Which one? (asked by director 2026-10-14)"], questionAges: ["since 2026-10-14 (1d)"] });
  assert.match(questions.panels["backlog"] ?? "", /li-title'>Which one\?<\/span><span class='li-meta'>asked by director 2026-10-14<\/span><span class='li-meta'>since 2026-10-14 \(1d\)<\/span>/);
});

test("a row whose age slot is empty renders exactly the markup it renders today", () => {
  const base = { questions: [], plans: [], bugs: [], planHolds: [], bugHolds: [], planAges: [""], bugAges: [""], questionAges: [""], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} };
  const plans = backlogScope("plans");
  plans.scope.renderBacklog({ ...base, plans: ["Dated plan (planned 2026-10-10)"], planHolds: [""] });
  assert.doesNotMatch(plans.panels["backlog"] ?? "", /since 2026-10-10/);
});

// The Inbox Role picker: one option per present base role (feature-2 shares Feature), labeled by
// roleLabel, valued by the base id; the remembered selection narrows rows; it falls back to All
// roles when the queue emptied for that role.
test("the Inbox Role picker narrows the queued rows to one base role", () => {
  const status = {
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["director one"],
    inboxFiles: ["a.md"],
    inboxQueuedAt: [null],
    roleInboxPrompts: {
      qa: [{ file: "q1.md", preview: "qa one", queuedAtMs: null }, { file: "q2.md", preview: "qa two", queuedAtMs: null }],
      "feature-2": [{ file: "f.md", preview: "feature two", queuedAtMs: null }],
    },
  };
  const { scope, panels, els } = backlogScope("queued", { backlogRole: "qa" });
  scope.renderBacklog(status);
  const html = panels["backlog"] ?? "";
  // Options: All roles, Director, Qa, Feature — feature-2 shares the Feature option.
  const opts = els["backlogrole"]?.innerHTML ?? "";
  assert.match(opts, /value="">All roles<\/option>/);
  assert.match(opts, /value='director'>director<\/option>/);
  assert.match(opts, /value='qa'>qa<\/option>/);
  assert.match(opts, /value='feature'>feature<\/option>/);
  assert.equal(els["backlogrole"]?.value, "qa", "the kept selection is painted onto the select");
  // Only qa's rows paint.
  assert.match(html, /qa one/);
  assert.match(html, /qa two/);
  assert.doesNotMatch(html, /director one/);
  assert.doesNotMatch(html, /feature two/);
  // Picking Feature paints feature-2's row only.
  const feat = backlogScope("queued", { backlogRole: "feature" });
  feat.scope.renderBacklog(status);
  assert.match(feat.panels["backlog"] ?? "", /feature two/);
  assert.doesNotMatch(feat.panels["backlog"] ?? "", /qa one/);
  assert.doesNotMatch(feat.panels["backlog"] ?? "", /director one/);
});

test("the Inbox Role picker keeps the whole-queue Move to top / Move to back bookkeeping", () => {
  const status = {
    questions: [], plans: [], bugs: [],
    inboxPrompts: [],
    inboxFiles: [],
    inboxQueuedAt: [],
    roleInboxPrompts: {
      qa: [{ file: "q1.md", preview: "qa one", queuedAtMs: null }, { file: "q2.md", preview: "qa two", queuedAtMs: null }],
      "feature-2": [{ file: "f.md", preview: "feature two", queuedAtMs: null }],
    },
  };
  const { scope, panels } = backlogScope("queued", { backlogRole: "qa" });
  scope.renderBacklog(status);
  const html = panels["backlog"] ?? "";
  assert.doesNotMatch(html, /prompttop[^>]*data-file='q1\.md'/);
  assert.match(html, /prompttop[^>]*data-file='q2\.md'/);
  assert.match(html, /promptbottom[^>]*data-file='q1\.md'/);
  assert.doesNotMatch(html, /promptbottom[^>]*data-file='q2\.md'/);
  // A feature-2 row keeps its own last-row rule even while qa is selected, and is filtered out.
  // Flip to feature and the same rules hold for the single row.
  const feat = backlogScope("queued", { backlogRole: "feature" });
  feat.scope.renderBacklog(status);
  const fhtml = feat.panels["backlog"] ?? "";
  assert.doesNotMatch(fhtml, /prompttop/);
  assert.doesNotMatch(fhtml, /promptbottom/);
});

test("the Inbox Role picker falls back to All roles when the selected role's queue emptied", () => {
  const status = {
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["director one"],
    inboxFiles: ["a.md"],
    inboxQueuedAt: [null],
    roleInboxPrompts: { qa: [] },
  };
  const { scope, panels, els } = backlogScope("queued", { backlogRole: "qa" });
  scope.renderBacklog(status);
  assert.match(panels["backlog"] ?? "", /director one/);
  assert.equal(els["backlogrole"]?.value, "", "the stale selection does not leave an empty filtered list");
});

test("the Inbox Role picker composes with the search box", () => {
  const status = {
    questions: [], plans: [], bugs: [],
    inboxPrompts: [],
    inboxFiles: [],
    inboxQueuedAt: [],
    roleInboxPrompts: { qa: [{ file: "q1.md", preview: "qa one", queuedAtMs: null }, { file: "q2.md", preview: "qa two", queuedAtMs: null }] },
  };
  const { scope, panels } = backlogScope("queued", { backlogRole: "qa", backlogGrep: "zzz" });
  scope.renderBacklog(status);
  const html = panels["backlog"] ?? "";
  assert.match(html, /Nothing matches this search and role/);
  assert.match(html, /Clear the search box or pick All roles/);
  // No role chosen: the existing wording is unchanged.
  const plain = backlogScope("queued", { backlogGrep: "zzz" });
  plain.scope.renderBacklog(status);
  assert.match(plain.panels["backlog"] ?? "", /Nothing matches this search/);
  assert.doesNotMatch(plain.panels["backlog"] ?? "", /and role/);
});

test("setBacklogRole trims, stores and repaints; the picker is hidden off the Inbox tab", () => {
  const status = {
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["director one"], inboxFiles: ["a.md"], inboxQueuedAt: [null],
    roleInboxPrompts: { qa: [{ file: "q.md", preview: "qa one", queuedAtMs: null }] },
  };
  const { scope, els } = backlogScope("queued", { backlogRole: "", lastStatus: status });
  scope.renderBacklog(status);
  assert.equal(els["backlogrolewrap"]?.hidden, false, "the wrapper is visible on the Inbox tab");
  scope.setBacklogRole(" qa ");
  assert.match((els["backlogrole"]?.innerHTML ?? ""), /value='qa'>qa<\/option>/);
  const plans = backlogScope("plans", { backlogRole: "qa" });
  plans.scope.renderBacklog({ questions: [], plans: ["A"], bugs: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} });
  assert.equal(plans.els["backlogrolewrap"]?.hidden, true, "the wrapper is hidden on the Plans tab");
  const q = backlogScope("questions");
  q.scope.renderBacklog({ questions: [], plans: [], bugs: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {} });
  assert.equal(q.els["backlogrolewrap"]?.hidden, false, "the wrapper is visible on the Questions tab");
});

test("the Inbox Role picker paints the All-roles option with the current selection hidden", () => {
  const status = {
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["director one"], inboxFiles: ["a.md"], inboxQueuedAt: [null],
    roleInboxPrompts: {},
  };
  const { scope, els } = backlogScope("queued", { lastStatus: status });
  scope.renderBacklog(status);
  const opts = els["backlogrole"]?.innerHTML ?? "";
  assert.match(opts, /value="">All roles<\/option>/);
  assert.match(opts, /value='director'>director<\/option>/);
  assert.match(opts, /value='director'>director<\/option>/);
  // Director is the only role present, so the option list is All roles + Director.
  assert.equal(els["backlogrole"]?.value, "");
});

// The Questions tab shares the Inbox Role picker: options are the base ids present in the
// open + answered roles, in first-appearance order; the remembered selection narrows rows;
// a question with no asker clause survives All roles but is dropped under any role.
test("the Questions tab Role picker narrows open and answered rows to one base role", () => {
  const status = {
    questions: ["Director q (asked by director 2026-10-14)", "Feature-2 q (asked by feature-2 2026-10-15)", "No clause q"],
    questionRoles: ["director", "feature-2", null],
    answeredQuestions: [{ title: "Plan a? (asked by plan 2026-10-15)", decision: "d" }],
    answeredQuestionRoles: ["plan"],
    plans: [], bugs: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {},
  };
  const { scope, panels, els } = backlogScope("questions", { backlogRole: "feature" });
  scope.renderBacklog(status);
  const opts = els["backlogrole"]?.innerHTML ?? "";
  assert.match(opts, /value="">All roles<\/option>/);
  assert.match(opts, /value='director'>director<\/option>/);
  assert.match(opts, /value='feature'>feature<\/option>/);
  assert.match(opts, /value='plan'>plan<\/option>/);
  assert.equal(els["backlogrole"]?.value, "feature");
  const html = panels["backlog"] ?? "";
  assert.match(html, /Feature-2 q/);
  assert.doesNotMatch(html, /Director q/);
  assert.doesNotMatch(html, /No clause q/);
  assert.doesNotMatch(html, /Plan a\?/);
  // All roles restores everything.
  const all = backlogScope("questions");
  all.scope.renderBacklog(status);
  const ahtml = all.panels["backlog"] ?? "";
  assert.match(ahtml, /Director q/);
  assert.match(ahtml, /Feature-2 q/);
  assert.match(ahtml, /No clause q/);
  assert.match(ahtml, /Plan a\?/);
  // Director keeps only the director question and drops the feature and plan-scoped rows.
  const dir = backlogScope("questions", { backlogRole: "director" });
  dir.scope.renderBacklog(status);
  const dhtml = dir.panels["backlog"] ?? "";
  assert.match(dhtml, /Director q/);
  assert.doesNotMatch(dhtml, /Feature-2 q/);
  assert.doesNotMatch(dhtml, /Plan a\?/);
  // Plan keeps only the answered row.
  const plan = backlogScope("questions", { backlogRole: "plan" });
  plan.scope.renderBacklog(status);
  const ph = plan.panels["backlog"] ?? "";
  assert.match(ph, /Plan a\?/);
  assert.doesNotMatch(ph, /Director q/);
});

test("the Questions tab Role picker keeps unfiltered indexes and Answer buttons", () => {
  const status = {
    questions: ["Director q (asked by director 2026-10-14)", "Feature q (asked by feature 2026-10-15)"],
    questionRoles: ["director", "feature"],
    answeredQuestions: [],
    answeredQuestionRoles: [],
    plans: [], bugs: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {},
  };
  const { scope, panels } = backlogScope("questions", { backlogRole: "director" });
  scope.renderBacklog(status);
  const html = panels["backlog"] ?? "";
  assert.match(html, /data-file='questions' data-index='0'>Answer<\/button>/);
  assert.doesNotMatch(html, /data-index='1'/);
  // A kept row whose original position is nonzero must still address that position once an
  // earlier row is filtered out, so the Answer button cannot shift to another question.
  const feature = backlogScope("questions", { backlogRole: "feature" });
  feature.scope.renderBacklog(status);
  const featureHtml = feature.panels["backlog"] ?? "";
  assert.match(featureHtml, /data-file='questions' data-index='1'>Answer<\/button>/);
  assert.doesNotMatch(featureHtml, /data-index='0'/);
});

test("the Questions tab Role picker composes with the search box", () => {
  const status = {
    questions: ["Director q (asked by director 2026-10-14)", "Other q (asked by director 2026-10-15)"],
    questionRoles: ["director", "director"],
    answeredQuestions: [],
    answeredQuestionRoles: [],
    plans: [], bugs: [], inboxPrompts: [], inboxFiles: [], inboxQueuedAt: [], roleInboxPrompts: {},
  };
  const { scope, panels } = backlogScope("questions", { backlogRole: "director", backlogGrep: "zzz" });
  scope.renderBacklog(status);
  const html = panels["backlog"] ?? "";
  assert.match(html, /Nothing matches this search and role/);
  assert.match(html, /Clear the search box or pick All roles/);
});

test("the Queued tab names each prompt's length against the 4096-character cap", () => {
  const { scope, panels } = backlogScope();
  scope.renderBacklog({
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["docs pass"], inboxFiles: ["a.md"], inboxQueuedAt: [null], inboxChars: [5],
    roleInboxPrompts: { qa: [{ file: "q.md", preview: "run the qa suite", queuedAtMs: null, chars: 4 }] },
  });
  const html = panels["backlog"] ?? "";
  // The director row's meta ends with the length against the cap, after the role text.
  assert.match(html, /for the director · 5 of 4096 chars/);
  // A role row's meta ends with its own length.
  assert.match(html, /for the qa role · 4 of 4096 chars/);
  // A row with no chars renders exactly today's meta text — no suffix.
  const { scope: scope2, panels: panels2 } = backlogScope();
  scope2.renderBacklog({
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["docs pass"], inboxFiles: ["a.md"], inboxQueuedAt: [null],
    roleInboxPrompts: { qa: [{ file: "q.md", preview: "run the qa suite", queuedAtMs: null }] },
  });
  const html2 = panels2["backlog"] ?? "";
  assert.match(html2, /for the director<\/span>/);
  assert.match(html2, /for the qa role<\/span>/);
});

test("the Queued tab appends the length suffix after a deferred countdown", () => {
  const { scope, panels } = backlogScope();
  const inABit = Date.now() + 60_000;
  scope.renderBacklog({
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["deferred"], inboxFiles: ["a.md"], inboxQueuedAt: [null], inboxNotBefore: [inABit], inboxChars: [3],
    roleInboxPrompts: {},
  });
  const html = panels["backlog"] ?? "";
  assert.match(html, /for the director · delivers in \S+ · 3 of 4096 chars/);
});

test("the Inbox Role picker leaves its options alone when the present roles do not change", () => {
  const status = {
    questions: [], plans: [], bugs: [],
    inboxPrompts: ["director one"], inboxFiles: ["a.md"], inboxQueuedAt: [null],
    roleInboxPrompts: { qa: [{ file: "q.md", preview: "qa one", queuedAtMs: null }] },
  };
  const { scope, els } = backlogScope("queued");
  scope.renderBacklog(status);
  const select = els["backlogrole"];
  assert.ok(select, "the picker element exists");
  // An identical next poll must not rewrite the options or the value: that would close an open
  // dropdown and reset a selection the operator is still making.
  select.innerHTML = "untouched";
  scope.renderBacklog(status);
  assert.equal(select.innerHTML, "untouched", "an unchanged roster does not repaint the options");
  // A base role joining the queue does repaint them.
  scope.renderBacklog({ ...status, roleInboxPrompts: { ...status.roleInboxPrompts, bugfix: [{ file: "b.md", preview: "bug one", queuedAtMs: null }] } });
  assert.match(select.innerHTML ?? "", /value='bugfix'>bugfix<\/option>/);
  assert.match(select.innerHTML ?? "", /value='qa'>qa<\/option>/);
});
