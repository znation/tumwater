import { sleep } from "./helpers/wait.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleTranscript, handlePromptShow } from "../src/gui/gui-endpoints.js";
import { GUI_CLIENT_DRAWER_JS } from "../src/ui/gui/gui-client-drawer.js";
import { GUI_CLIENT_DRAWER_CONFIG_JS } from "../src/ui/gui/gui-client-drawer-config.js";
import { GUI_CLIENT_DRAWER_ENTRY_JS } from "../src/ui/gui/gui-client-drawer-entry.js";
import { clientRegion, ESC_LINE, iconStub, noopClickClosest } from "./helpers/gui-client-scope.js";
import { captureJson } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";
import { piLogPath, roleInboxDir } from "../src/paths.js";
import { writeLogLines } from "./fixtures/log-fixtures.js";
import { agentStart, userLine, assistantBlocks } from "./fixtures/pi-events.js";

// The GUI payload-seam family's drawer-text member: the documents handleTranscript and
// handlePromptShow serve run through the role drawer's two read-only text viewers — the Live
// transcript panel and the queued-prompt drawer — over the drawerScope rig of
// test/gui-client-drawer-payload.test.ts, with the getJson stand-in dispatching on the full
// query to the served documents. test/gui.test.ts and test/gui-endpoints.test.ts pin the served
// side; test/gui-client-drawer.test.ts pins the client against hand-built literals; this file
// joins the halves, so a field renamed on either side reddens it instead of the live drawer
// degrading silently. Every assertion reads a value the served document carries, never a literal
// copied from the fixture.

interface TranscriptDoc {
  lines: string[];
}

interface PromptRow {
  role: string;
  position: number;
  file: string;
  text: string;
  chars: number;
}

interface PromptShowDoc {
  ok: boolean;
  prompt?: PromptRow;
  status?: string;
}

/** Serve one /api/transcript query through the real handler — the serveDiff pattern of
 * test/gui-client-drawer-payload.test.ts — and hand back the parsed document. */
async function serveTranscript(root: string, query: string): Promise<TranscriptDoc> {
  const { captured, data } = await captureJson(
    (res) => handleTranscript(new URLSearchParams(query), res, root),
  );
  assert.equal(captured.status, 200, `the ${query} ask must serve 200`);
  return data as TranscriptDoc;
}

/** Serve one /api/prompt-show query through the real handler and hand back the parsed document. */
async function servePromptShow(root: string, query: string): Promise<PromptShowDoc> {
  const { captured, data } = await captureJson(
    (res) => handlePromptShow(new URLSearchParams(query), res, root),
  );
  assert.equal(captured.status, 200, `the ${query} ask must serve 200`);
  return data as PromptShowDoc;
}

/** A ready fixture: an initialized repo whose feature role's pi log carries two runs — the first
 * an assistant reply whose text carries the grep word beside a tool call, the second a run the
 * grep must drop — plus a clean role's one queue file, the seed shapes of the served-side pins
 * (test/gui.test.ts's /api/transcript test, test/gui-endpoints.test.ts's seedPromptFile). */
async function textRoot(): Promise<{ root: string; promptFileText: string }> {
  const root = makeRepo();
  await initProject(root, "gui drawer text payload");
  writeLogLines(piLogPath(root, "feature"), [
    agentStart(),
    userLine("the run prompt"),
    assistantBlocks([
      { type: "text", text: "did the <b>thing</b>" },
      { type: "toolCall", id: "t1", name: "grep", arguments: { pattern: "thing", path: "." } },
    ]),
    agentStart(),
    userLine("a second prompt"),
    assistantBlocks([
      { type: "text", text: "the tests all pass here" },
      { type: "toolCall", id: "t2", name: "read", arguments: { path: "notes.txt" } },
    ]),
  ]);
  // The seedPromptFile pattern: the queue file at its exact basename, its text carrying markup
  // so the viewer's escaping is observable.
  const promptFileText = "the queued <b>thing</b> body\n";
  const dir = roleInboxDir(root, "clean");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "c.md"), promptFileText);
  return { root, promptFileText };
}

interface FakeEl {
  innerHTML: string;
  textContent: string;
  hidden: boolean;
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  listeners: Record<string, (ev?: unknown) => void>;
  addEventListener(type: string, fn: (ev?: unknown) => void): void;
}

interface TextScope {
  openRole(role: string): void;
  openRoleId(): string | null;
  openPrompt(role: string, file: string): void;
  refreshTranscript(initial: boolean): Promise<void>;
  toggleTranscriptPrompts(): void;
  setTranscriptGrep(value: string): void;
  refreshPrompt(): Promise<void>;
  transcriptHtml(lines: string[]): string;
  roleLabel(id: string): string;
  esc(s: unknown): string;
}

/** The drawerScope of test/gui-client-drawer-payload.test.ts: the script's esc(), the real
 * format, labels, view-model and pending-table regions, and the three drawer blobs in one
 * function scope, with `inject` bound as free variables and the named declarations handed back. */
function drawerScope(names: string[], inject: Record<string, unknown>): TextScope {
  const keys = Object.keys(inject);
  const code = [ESC_LINE, clientRegion("format"), clientRegion("labels"), clientRegion("view-model"), clientRegion("pending-table"), GUI_CLIENT_DRAWER_JS, GUI_CLIENT_DRAWER_ENTRY_JS, GUI_CLIENT_DRAWER_CONFIG_JS,
    `return { ${names.join(", ")} };`].join("\n");
  const run = new Function(...keys, code) as (...args: unknown[]) => TextScope;
  return run(...keys.map((k) => inject[k]));
}

/** Let the blob's fire-and-forget async loads settle. */
const flush = async () => {
  await sleep(0);
  await sleep(0);
};

/** The DOM stand-ins, paint recorder, hash log, and fetch recorder — the drawerEnv of
 * test/gui-client-drawer-payload.test.ts, with getJson answering from `responses` (the served
 * documents, keyed by the exact URL the drawer fetches) and inert defaults for the rest. */
function drawerEnv(opts: { status?: object | null; responses?: Record<string, unknown> } = {}) {
  const els = new Map<string, FakeEl>();
  const el = (id: string): FakeEl => {
    let node = els.get(id);
    if (!node) {
      node = {
        innerHTML: "", textContent: "", hidden: true, scrollTop: 0, clientHeight: 100, scrollHeight: 100,
        listeners: {},
        addEventListener(type, fn) { node!.listeners[type] = fn; },
      };
      els.set(id, node);
    }
    return node;
  };
  const painted: Array<[string, string]> = [];
  const lastPaint: Record<string, string> = {};
  const historyLog: string[] = [];
  const jsonCalls: string[] = [];
  const responses = opts.responses ?? {};
  const location = { hash: "" };
  const env: Record<string, unknown> = {
    $: el,
    lastPaint,
    paintPanel: (id: string, html: string): boolean => {
      if (lastPaint[id] === html) return false;
      lastPaint[id] = html;
      painted.push([id, html]);
      el(id).innerHTML = html;
      return true;
    },
    lastStatus: opts.status ?? null,
    renderTeam: () => {},
    location,
    history: {
      replaceState(_s: unknown, _t: string, hash: string) { historyLog.push(hash); location.hash = hash; },
    },
    activeView: "team",
    pill: (info: { tone: string; label: string }) => `<pill ${info.tone}:${info.label}>`,
    icon: iconStub,
    abortConfirming: () => false,
    disableConfirming: () => false,
    confirmSlot: (_repaint: unknown) => ({ armed: () => false, disarm: () => {}, arm: () => {} }),
    editSlot: (repaint: () => void) => {
      let draft: { role: string } | null = null;
      return {
        get: () => draft,
        roleIs: (role: string) => Boolean(draft?.role === role),
        start(fields: { role: string }) { draft = fields; repaint(); },
        stop() { draft = null; repaint(); },
        close() { draft = null; },
      };
    },
    rolePauseMenuOpen: () => false,
    ROLE_PAUSE_CHOICES: [[3600, "1h"]],
    roleWakeMenuOpen: () => false,
    ROLE_WAKE_CHOICES: [[1800, "30m"], [3600, "1h"]],
    phaseDetail: () => "phase detail",
    scheduledWakesFor: (l: { role: string; instanceOf?: string }, d: { scheduledWake?: { atMs: number; roles: string[] }; scheduledWakes?: Array<{ atMs: number; roles: string[] }> }) =>
      (d.scheduledWakes ?? (d.scheduledWake ? [d.scheduledWake] : [])).filter(
        (w) => w.atMs > Date.now() && (w.roles.includes(l.role) || (l.instanceOf && w.roles.includes(l.instanceOf))),
      ),
    clickClosest: noopClickClosest,
    rowAction: () => {},
    renderMarkdown: (md: string) => `<md>${md}</md>`,
    errorPanel: (title: string) => `<err>${title}</err>`,
    getJson: (url: string) => {
      jsonCalls.push(url);
      const d = responses[url];
      return Promise.resolve(d ?? (url.includes("/api/transcript") ? { lines: [] } : url.includes("/api/history") ? { rows: [] } : {}));
    },
    pollSignal: () => null,
  };
  const paintedFor = (id: string): string => [...painted].reverse().find(([i]) => i === id)?.[1] ?? "";
  return { env, painted, paintedFor, historyLog, jsonCalls, el };
}

/** A scope over the drawer with the given names, plus its env. */
function openDrawer(names: string[], opts: Parameters<typeof drawerEnv>[0] = {}): { scope: TextScope } & ReturnType<typeof drawerEnv> {
  const env = drawerEnv(opts);
  return { scope: drawerScope(names, env.env), ...env };
}

const SCOPE_NAMES = ["openRole", "openRoleId", "openPrompt", "refreshTranscript", "toggleTranscriptPrompts",
  "setTranscriptGrep", "refreshPrompt", "transcriptHtml", "roleLabel", "esc"];

test("the drawer's transcript viewer paints the served /api/transcript documents' own lines", async () => {
  const { root } = await textRoot();
  // The four asks the client builds for a logged role, plus a no-log role's bare ask.
  const bare = await serveTranscript(root, "?role=feature&n=200");
  const withPrompt = await serveTranscript(root, "?role=feature&n=200&prompt=1");
  const narrowed = await serveTranscript(root, "?role=feature&n=200&grep=thing");
  const noMatch = await serveTranscript(root, "?role=feature&n=200&grep=zzz");
  const emptyDoc = await serveTranscript(root, "?role=qa&n=200");
  // The served document's own lines: a run separator, a tool call, and the assistant text.
  const sep = bare.lines.find((l) => l.startsWith("── "));
  const tool = bare.lines.find((l) => l.startsWith("→ "));
  const assistant = bare.lines.find((l) => l.startsWith("  did the"));
  assert.ok(sep, "the served document carries a run separator line");
  assert.ok(tool, "the served document carries a tool-call line");
  assert.ok(assistant, "the served document carries the assistant's text line");
  // The prompt document carries a line the bare document does not: the run prompt itself.
  const promptLine = withPrompt.lines.find((l) => !bare.lines.includes(l));
  assert.ok(promptLine, "the prompt document carries a prompt-carrying line");
  // The grep keeps one run and drops the other: the narrowed document is a strict subset, and
  // the dropped lines are exactly the bare document's lines the narrowed document does not carry.
  assert.ok(narrowed.lines.length > 0 && narrowed.lines.length < bare.lines.length,
    "the grep document must narrow the served lines");
  const dropped = bare.lines.filter((l) => !narrowed.lines.includes(l));
  assert.ok(dropped.length > 0, "the narrowing must drop at least one served line");
  assert.deepEqual(noMatch.lines, [], "the no-match grep serves an empty document");
  assert.deepEqual(emptyDoc.lines, [], "the no-log role serves an empty document");

  const t = openDrawer(SCOPE_NAMES, {
    responses: {
      "/api/transcript?role=feature&n=200": bare,
      "/api/transcript?role=feature&n=200&prompt=1": withPrompt,
      "/api/transcript?role=feature&n=200&grep=thing": narrowed,
      "/api/transcript?role=feature&n=200&grep=zzz": noMatch,
      "/api/transcript?role=qa&n=200": emptyDoc,
    },
  });
  t.scope.openRole("feature");
  assert.equal(t.scope.openRoleId(), "feature");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/transcript?role=feature&n=200"),
    "the drawer fetched the bare transcript document");
  const html = t.paintedFor("transcript");
  // The served separator and tool lines inside their classification spans, the served assistant
  // line escaped and plain — each asserted against the served document's own line.
  assert.ok(html.includes("<span class='l-sep'>" + t.scope.esc(sep!) + "</span>"),
    `the served separator line does not paint in its l-sep span: ${html}`);
  assert.ok(html.includes("<span class='l-tool'>" + t.scope.esc(tool!) + "</span>"),
    `the served tool line does not paint in its l-tool span: ${html}`);
  assert.ok(html.includes(t.scope.esc(assistant!)), "the served assistant line does not paint");
  assert.ok(!html.includes(">" + t.scope.esc(assistant!) + "</span>"),
    "the assistant line must paint plain, outside any classification span");
  assert.ok(!html.includes("<b>"), "the served text must paint escaped");

  // The Show-prompts toggle refetches the &prompt=1 form and paints the prompt-carrying line.
  t.scope.toggleTranscriptPrompts();
  await flush();
  assert.ok(t.jsonCalls.includes("/api/transcript?role=feature&n=200&prompt=1"),
    "the toggle fetched the prompt document");
  const htmlPrompts = t.paintedFor("transcript");
  assert.ok(htmlPrompts.includes(t.scope.esc(promptLine!)),
    `the served prompt line does not paint: ${htmlPrompts}`);
  t.scope.toggleTranscriptPrompts(); // back to plain, so the grep ask carries no &prompt=1
  await flush();

  // The search box refetches the &grep= form and repaints the narrowed document's lines: every
  // kept line paints, every dropped line is gone.
  t.scope.setTranscriptGrep("thing");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/transcript?role=feature&n=200&grep=thing"),
    "the search fetched the grep document");
  const htmlGrep = t.paintedFor("transcript");
  for (const line of narrowed.lines) {
    assert.ok(htmlGrep.includes(t.scope.esc(line)), `the narrowed line does not paint: ${line}`);
  }
  for (const line of dropped) {
    assert.ok(!htmlGrep.includes(t.scope.esc(line)), `the dropped line still paints: ${line}`);
  }

  // A grep the served document narrows to nothing paints the section's no-match sentence,
  // naming the search text.
  t.scope.setTranscriptGrep("zzz");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/transcript?role=feature&n=200&grep=zzz"),
    "the search fetched the no-match document");
  const htmlNoMatch = t.paintedFor("transcript");
  assert.ok(htmlNoMatch.includes("No transcript entries match") && htmlNoMatch.includes("\u201czzz\u201d"),
    `the no-match sentence is missing: ${htmlNoMatch}`);

  // A role with no log paints the empty section's sentence over the empty document.
  t.scope.openRole("qa");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/transcript?role=qa&n=200"),
    "the drawer fetched the no-log role's document");
  const htmlEmpty = t.paintedFor("transcript");
  assert.ok(htmlEmpty.includes("No transcript yet — it fills in once this role's next run starts."),
    `the empty sentence is missing: ${htmlEmpty}`);
});

test("the queued-prompt viewer paints the served /api/prompt-show documents", async () => {
  const { root, promptFileText } = await textRoot();
  const shown = await servePromptShow(root, "?role=clean&file=c.md");
  const gone = await servePromptShow(root, "?role=clean&file=missing.md");
  // The served row's own fields: the requested role, the queue file, position 1, and text that
  // agrees with the file the handler read (chars counts the served text itself).
  assert.equal(shown.ok, true);
  assert.ok(shown.prompt, "the served document carries the prompt row");
  const row = shown.prompt!;
  assert.equal(row.role, "clean");
  assert.equal(row.file, "c.md");
  assert.equal(row.position, 1);
  assert.equal(row.text, promptFileText, "the served text is the queue file's body");
  assert.equal(row.chars, row.text.length);
  assert.deepEqual(gone, { ok: true, status: "gone" }, "the shared gone document");

  const t = openDrawer(SCOPE_NAMES, {
    responses: {
      "/api/prompt-show?role=clean&file=c.md": shown,
      "/api/prompt-show?role=clean&file=missing.md": gone,
    },
  });
  t.scope.openPrompt("clean", "c.md");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/prompt-show?role=clean&file=c.md"),
    "the viewer fetched the exact prompt-show query");
  const head = t.paintedFor("drawerhead");
  // The served role's label and its served position, both read from the served row.
  assert.ok(head.includes(t.scope.esc(t.scope.roleLabel(row.role)) + " #" + row.position),
    `the head does not carry the served role#position: ${head}`);
  const body = t.paintedFor("entrybody");
  assert.ok(body.includes("<pre class='mono'>" + t.scope.esc(row.text) + "</pre>"),
    `the served prompt text does not paint in the entry pre: ${body}`);
  assert.ok(!body.includes("<b>"), "the served text must paint escaped");

  // The gone document paints the viewer's gone state: the role's "already took it" line, no
  // position in the head.
  t.scope.openPrompt("clean", "missing.md");
  await flush();
  assert.ok(t.jsonCalls.includes("/api/prompt-show?role=clean&file=missing.md"),
    "the viewer refetched for the missing file");
  const goneHead = t.paintedFor("drawerhead");
  const goneBody = t.paintedFor("entrybody");
  assert.ok(!goneHead.includes("#"), `the gone head must carry no position: ${goneHead}`);
  assert.ok(goneBody.includes("No longer in the inbox"), `the gone state is missing: ${goneBody}`);
  assert.ok(goneBody.includes(t.scope.esc(t.scope.roleLabel("clean")) + " already took it."),
    `the gone state does not name the role: ${goneBody}`);
});
