import { sleep } from "./helpers/wait.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { GUI_CLIENT_COMPOSER_JS } from "../src/ui/gui/gui-client-composer.js";
import { clientRegion, ESC_LINE } from "./helpers/gui-client-scope.js";
import { handlePrompt, handlePromptRole } from "../src/gui/gui-endpoint-commands.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { initProject } from "../src/init/init.js";
import { queuedRolePrompts } from "../src/inbox/inbox.js";
import { roleInboxDir, wakeRequestPath } from "../src/paths.js";
import { readJson } from "./helpers/json-read.js";

// The dashboard composer's send path, joined end to end — the payload-to-render family's
// composer-send POST surface. The three asks src/ui/gui/gui-client-composer.ts's sendPrompt
// actually posts are driven through the composerScope rig's form submit — the director's
// { text }, the role's { role, text } and the images arm's { text, images: [{ name,
// dataBase64 }] } — each recorded ask's exact path and body deep-equalled, then each recorded
// body fed through fakeReq(JSON.stringify(body)) into the very handlePrompt and
// handlePromptRole src/gui/gui-routes.ts routes those paths to, and the disk they produce
// read back: the queue files carrying the trimmed text, the images arm's queue file carrying
// its [image attached: …] reference line beside the saved image sibling, the role arm's wake
// marker naming just that role, and the served 200 documents answered back ({ ok: true }, the
// role arm's carrying its wake message). A one-sided shape change — a renamed body field in
// requirePromptText/readRoleBody/promptImagesProblem, a renamed endpoint path — reddens this
// file instead of silently degrading the composer's send path with both half-suites green.
// The client half is pinned in isolation in test/gui-client-composer.test.ts and the served
// half self-referentially in test/gui.test.ts; this file is the join. The rig is the same
// composerScope test/gui-client-composer.test.ts builds over GUI_CLIENT_COMPOSER_JS; the
// in-process handler plus queue-file read-back pattern is test/gui-endpoints.test.ts's and
// test/gui-operator.test.ts's.

interface FakeEl {
  value: string;
  placeholder: string;
  innerHTML: string;
  textContent: string;
  hidden: boolean;
  className: string;
  disabled: boolean;
  scrollHeight: number;
  dataset: Record<string, string>;
  style: Record<string, string>;
  classes: string[];
  focusCalls: Array<Record<string, unknown> | undefined>;
  scrollCalls: Array<Record<string, unknown> | undefined>;
  selections: Array<[number, number]>;
  listeners: Record<string, (ev?: unknown) => unknown>;
  addEventListener(type: string, fn: (ev?: unknown) => unknown): void;
  classList: { add(c: string): void; remove(c: string): void };
  focus(opts?: Record<string, unknown>): void;
  scrollIntoView(opts?: Record<string, unknown>): void;
  setSelectionRange(a: number, b: number): void;
}

/** The composer functions the test drives, as the blob declares them. */
interface ComposerFns {
  renderComposer(d: unknown): void;
  setTarget(t: string): void;
  draftForDirector(text: string): void;
  focusComposer(): void;
  addPromptImages(files: Array<{ name: string; type: string; size: number }>): number;
  isImageFile(f: { name: unknown }): boolean;
  fmtImageSize(n: number): string;
}

/** The composer's DOM: one input, its picker and counter, the queued-prompts link, the hint,
 * the image chip box, and the form with its send button. */
function composerEls() {
  const els = new Map<string, FakeEl>();
  const el = (id: string): FakeEl => {
    let node = els.get(id);
    if (!node) {
      node = {
        value: "", placeholder: "", innerHTML: "", textContent: "", hidden: true,
        className: "", disabled: false, scrollHeight: 500, dataset: {}, style: {}, classes: [],
        focusCalls: [], scrollCalls: [], selections: [], listeners: {},
        addEventListener(type, fn) { node!.listeners[type] = fn; },
        classList: {
          add(c) { node!.classes.push(c); },
          remove(c) { const i = node!.classes.indexOf(c); if (i >= 0) node!.classes.splice(i, 1); },
        },
        focus(opts) { node!.focusCalls.push(opts); },
        scrollIntoView(opts) { node!.scrollCalls.push(opts); },
        setSelectionRange(a, b) { node!.selections.push([a, b]); },
      };
      els.set(id, node);
    }
    return node;
  };
  /** Fire one of the blob's registered listeners (submit lives on the form, paste on the input). */
  const fire = (target: FakeEl, type: string, ev?: unknown): unknown => target.listeners[type]?.(ev);
  return {
    el,
    input: () => el("prompt"),
    form: () => el("promptform"),
    images: () => el("promptimages"),
    fire,
  };
}

/** Everything the composer blob reaches beyond its own helpers: the DOM, the team view state
 * it inherits from the concatenation, and the server — the postJson stand-in recording each
 * ask's path and body, which is what this test feeds into the real handlers. */
function composerScope() {
  const { el, input, form, images, fire } = composerEls();
  const storage = new Map<string, string>();
  const posts: Array<{ path: string; body: unknown }> = [];
  const flashes: string[] = [];
  let refreshes = 0;
  class Element {
    dataset: Record<string, string> = {};
    closest(): this { return this; }
  }
  class FileReader {
    result: string | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    readAsDataURL(): void {
      queueMicrotask(() => {
        this.result = "data:image/png;base64,QUJD";
        this.onload?.();
      });
    }
  }
  const code = [ESC_LINE, clientRegion("format"), clientRegion("labels"), clientRegion("err-message"), GUI_CLIENT_COMPOSER_JS,
    `return { renderComposer, setTarget, draftForDirector, focusComposer, addPromptImages, isImageFile, fmtImageSize };`]
    .join("\n");
  const store = (k: string, v: string) => { storage.set("tumwater-" + k, v); };
  const recall = (k: string) => storage.get("tumwater-" + k) ?? null;
  const keys = ["$", "window", "location", "activeView", "drawer", "closeDrawer", "showFlash", "refresh", "postJson", "Element", "clickClosest", "FileReader", "store", "recall"];
  const run = new Function(...keys, code) as (...args: unknown[]) => ComposerFns;
  const scope = run(
    el,
    { innerHeight: 800, innerWidth: 1280 },
    { hash: "" },
    "team",
    "open",
    () => {},
    (msg: string) => { flashes.push(msg); },
    () => { refreshes++; },
    async (postPath: string, body: unknown) => {
      posts.push({ path: postPath, body });
      return { ok: true };
    },
    Element,
    (ev: { target?: unknown }, _sel: string) => (ev.target instanceof Element ? ev.target.closest() : null),
    FileReader,
    store,
    recall,
  );
  /** Let the submit handler's awaits (file reads, posts) settle. */
  const flush = async () => {
    for (let i = 0; i < 3; i++) await sleep(0);
  };
  return {
    scope, el, input, form, images, fire, posts, flashes, refreshes: () => refreshes, storage, flush,
  };
}

const STATUS = { roles: [{ role: "qa" }, { role: "bugfix" }], inbox: 2, roleInbox: { qa: 1 } };
const SUBMIT = { preventDefault: () => {} };

test("the composer's three prompt-send POSTs join handlePrompt and handlePromptRole end to end", async () => {
  const repo = makeRepo();
  await initProject(repo, "composer payload seam");
  const s = composerScope();
  const input = s.input();

  // The director's ask: { text } posted to /api/prompt, the client's own trim applied.
  input.value = "  fix the flake  ";
  await s.fire(s.form(), "submit", SUBMIT);
  await s.flush();
  assert.deepEqual(s.posts, [{ path: "/api/prompt", body: { text: "fix the flake" } }]);
  const directorAsk = await captureJson((res) => handlePrompt(fakeReq(JSON.stringify(s.posts[0]!.body)), res, repo));
  assert.equal(directorAsk.captured.status, 200);
  assert.deepEqual(directorAsk.data, { ok: true });
  assert.deepEqual(queuedRolePrompts(repo, "director"), ["fix the flake"],
    "the director's queue file carries the trimmed text");

  // The role's ask: { role, text } posted to /api/prompt-role, answered with the wake message.
  s.scope.renderComposer(STATUS);
  s.scope.setTarget("qa");
  input.value = "  retest --watch  ";
  await s.fire(s.form(), "submit", SUBMIT);
  await s.flush();
  assert.deepEqual(s.posts.at(-1), { path: "/api/prompt-role", body: { role: "qa", text: "retest --watch" } });
  const roleAsk = await captureJson((res) => handlePromptRole(fakeReq(JSON.stringify(s.posts.at(-1)!.body)), res, repo));
  assert.equal(roleAsk.captured.status, 200);
  const roleDoc = roleAsk.data as { ok: boolean; message: string };
  assert.equal(roleDoc.ok, true);
  assert.match(roleDoc.message, /wake requested for qa/,
    "the role arm's document carries its wake message");
  assert.deepEqual(queuedRolePrompts(repo, "qa"), ["retest --watch"],
    "the role's queue file carries the trimmed text");
  const wake = readJson(wakeRequestPath(repo)) as { roles: string[] };
  assert.deepEqual(wake.roles, ["qa"], "the wake marker names just that role");

  // The images arm: { text, images: [{ name, dataBase64 }] } posted to /api/prompt over the
  // rig's FileReader stand-in ("data:image/png;base64,QUJD" whose prefix readImageAsBase64
  // strips). The queue file gains the reference line beside the saved image sibling.
  const added = s.scope.addPromptImages([{ name: "p.png", type: "image/png", size: 100 }]);
  assert.equal(added, 1);
  input.value = "see screenshot";
  await s.fire(s.form(), "submit", SUBMIT);
  await s.flush();
  assert.deepEqual(s.posts.at(-1), {
    path: "/api/prompt",
    body: { text: "see screenshot", images: [{ name: "p.png", dataBase64: "QUJD" }] },
  });
  const imagesAsk = await captureJson((res) => handlePrompt(fakeReq(JSON.stringify(s.posts.at(-1)!.body)), res, repo));
  assert.equal(imagesAsk.captured.status, 200);
  assert.deepEqual(imagesAsk.data, { ok: true });

  const directorQueue = queuedRolePrompts(repo, "director");
  assert.equal(directorQueue.length, 2, "the images ask queued behind the director's first prompt");
  assert.equal(directorQueue[0], "fix the flake");
  const withImages = directorQueue[1]!;
  assert.equal(withImages.split("\n")[0], "see screenshot", "the body text leads the composed queue text");
  const refs = withImages.split("\n").filter((l) => l.startsWith("[image attached: "));
  assert.equal(refs.length, 1);
  const imagePath = refs[0]!.slice("[image attached: ".length, -1);
  assert.equal(refs[0], `[image attached: ${imagePath}]`, "the reference line is the writer's shape");
  assert.ok(path.isAbsolute(imagePath), "the reference is absolute");
  assert.ok(fs.existsSync(imagePath), "the referenced file exists");
  assert.deepEqual(fs.readFileSync(imagePath), Buffer.from("QUJD", "base64"),
    "the saved image is the ask's dataBase64 decoded");

  // The saved image sits beside its queue file under the same stem, in the director's inbox.
  const names = fs.readdirSync(roleInboxDir(repo, "director")).sort();
  const mdNames = names.filter((n) => n.endsWith(".md"));
  const imgNames = names.filter((n) => n.endsWith(".png"));
  assert.equal(mdNames.length, 2, "the two director prompts each own a queue file");
  assert.equal(imgNames.length, 1, "one attachment, one saved image");
  const imgStem = imgNames[0]!.replace(/\.png$/, "");
  assert.ok(mdNames.some((m) => m.replace(/\.md$/, "") === imgStem),
    "the image shares its queue file's stem");
  assert.equal(path.join(roleInboxDir(repo, "director"), `${imgStem}.png`), imagePath,
    "the reference names the saved sibling");
});
