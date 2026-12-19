import { sleep } from "./helpers/wait.js";
import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_COMPOSER_JS } from "../src/ui/gui/gui-client-composer.js";
import { promptImageExtensionProblem, promptImageSizeProblem, PROMPT_IMAGE_MAX_BYTES } from "../src/inbox/inbox-attachments.js";
import { clientRegion, ESC_LINE } from "./helpers/gui-client-scope.js";

// The dashboard's composer, browser-side (src/ui/gui/gui-client-composer.ts): the target selector
// with its per-target unsent drafts, the hint and character counter, the image attachments
// (dropped or pasted onto the box, rendered as removable chips, capped), and the submit that
// reads the bytes and queues the prompt through the same endpoints the CLI's "prompt" and
// "prompt --role" use. The pattern test/gui-client.test.ts uses: the script's own esc() and the
// real format region, plus the composer blob, run in one function scope with stand-ins for the
// DOM and the server.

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

/** The composer functions the tests drive, as the blob declares them. */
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
 * it inherits from the concatenation, and the server. `failRead` makes the FileReader stand-in
 * error, to drive the unreadable-attachment path. */
function composerScope(opts: { activeView?: string; innerWidth?: number; failRead?: boolean; storage?: Map<string, string>; storageThrow?: boolean; throwValue?: unknown } = {}) {
  const { el, input, form, images, fire } = composerEls();
  const storage = (opts.storage as Map<string, string> | undefined) ?? new Map();
  const posts: Array<{ path: string; body: unknown }> = [];
  const flashes: string[] = [];
  let refreshes = 0;
  let fail = false;
  // A one-shot gate: holdNextPost() arms it, the next postJson awaits it, releaseHold() lets
  // the post through — how a test holds a submit mid-flight to exercise the sending guard.
  let gate: Promise<void> | null = null;
  let openGate: (() => void) | null = null;
  const closeDrawerCalls: string[] = [];
  const location = { hash: "" };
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
        if (opts.failRead) { this.onerror?.(); return; }
        this.result = "data:image/png;base64,QUJD";
        this.onload?.();
      });
    }
  }
  const code = [ESC_LINE, clientRegion("format"), clientRegion("labels"), clientRegion("err-message"), GUI_CLIENT_COMPOSER_JS,
    `return { renderComposer, setTarget, draftForDirector, focusComposer, addPromptImages, isImageFile, fmtImageSize };`]
    .join("\n");
  // The real store/recall wrap the underlying localStorage in try/catch: a storage whose
  // getItem/setItem throw is swallowed, never surfaced to the caller. Emulate that with the
  // same shape: the underlying accessors throw, the wrappers swallow.
  const raw = opts.storageThrow
    ? { get: () => { throw new Error("storage unavailable"); }, set: () => { throw new Error("storage unavailable"); } }
    : { get: (k: string) => storage.get(k), set: (k: string, v: string) => storage.set(k, v) };
  const store = (k: string, v: string) => { try { raw.set("tumwater-" + k, v); } catch { /* swallowed */ } };
  const recall = (k: string) => { try { const v = raw.get("tumwater-" + k); return v === undefined ? null : v; } catch { return null; } };
  const keys = ["$", "window", "location", "activeView", "drawer", "closeDrawer", "showFlash", "refresh", "postJson", "Element", "clickClosest", "FileReader", "store", "recall"];
  const run = new Function(...keys, code) as (...args: unknown[]) => ComposerFns;
  const scope = run(
    el,
    { innerHeight: 800, innerWidth: opts.innerWidth ?? 1280 },
    location,
    opts.activeView ?? "team",
    "open",
    () => { closeDrawerCalls.push("close"); },
    (msg: string) => { flashes.push(msg); },
    () => { refreshes++; },
    async (path: string, body: unknown) => {
      if (gate) { const g = gate; gate = null; await g; }
      posts.push({ path, body });
      if (opts.throwValue !== undefined) throw opts.throwValue;
      if (fail) throw new Error(path + " failed: HTTP 400 — the prompt is 5000 chars");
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
    scope, el, input, form, images, fire, posts, flashes, refreshes: () => refreshes, closeDrawerCalls, location, storage,
    setFail: (v: boolean) => { fail = v; },
    holdNextPost: () => { gate = new Promise<void>((r) => { openGate = r; }); },
    releaseHold: () => { openGate?.(); openGate = null; },
    ElementCtor: Element,
    flush,
  };
}

const IMG = { name: "a.png", type: "image/png", size: 1048576 };
const STATUS = { roles: [{ role: "qa" }, { role: "bugfix" }], inbox: 2, roleInbox: { qa: 1 } };
const SUBMIT = { preventDefault: () => {} };

test("the target picker rebuilds only when the team's roles change, and a vanished target falls back to the director", () => {
  const s = composerScope();
  s.scope.renderComposer(STATUS);
  const select = s.el("prompttarget");
  assert.match(select.innerHTML, /<option value='director'>Director<\/option>/);
  assert.match(select.innerHTML, /<optgroup label='One role, at its next run'>/);
  assert.match(select.innerHTML, /<option value='qa'>qa<\/option>/);
  assert.match(select.innerHTML, /<option value='bugfix'>bugfix<\/option>/);
  const link = s.el("queuelink");
  assert.equal(link.hidden, false);
  assert.equal(link.dataset.act, "queued");
  assert.equal(link.textContent, "3 messages in the inbox");

  // Same roles: no rebuild — the picker keeps whatever is in it.
  select.innerHTML = "SENTINEL";
  s.scope.renderComposer(STATUS);
  assert.equal(select.innerHTML, "SENTINEL");

  // A team without qa: rebuilt without qa, and a composer aimed at qa falls back to the
  // director (its placeholder switches back with the target).
  s.scope.setTarget("qa");
  s.scope.renderComposer({ roles: [{ role: "bugfix" }], inbox: 0, roleInbox: {} });
  assert.doesNotMatch(select.innerHTML, /value='qa'/);
  assert.equal(s.input().placeholder, "Tell the team what to do next…");
  const link2 = s.el("queuelink");
  assert.equal(link2.hidden, true, "an empty queue hides the link");
  assert.equal(link2.textContent, "0 messages in the inbox");
});

test("the composer keeps one unsent draft per target and swaps hint and placeholder with it", () => {
  const s = composerScope();
  s.scope.renderComposer(STATUS);
  const input = s.input();
  input.value = "fix the flake";
  s.scope.setTarget("qa");
  assert.equal(input.value, "", "a fresh target starts from its own (empty) draft");
  assert.equal(input.placeholder, "Tell the qa role what to do on its next run…");
  assert.match(s.el("prompthint").innerHTML, /Goes to the qa inbox for its next run; the role wakes right away\./);
  assert.match(s.el("prompthint").innerHTML, /<kbd>Enter<\/kbd> sends/);
  input.value = "retest --watch";
  s.scope.setTarget("bugfix");
  assert.equal(input.value, "");
  s.scope.setTarget("qa");
  assert.equal(input.value, "retest --watch", "each target keeps its own unsent draft");
  s.scope.setTarget("director");
  assert.equal(input.value, "fix the flake");
  assert.equal(input.placeholder, "Tell the team what to do next…");
});

// The picker's change listener is the only path from the dropdown to setTarget: every test
// above calls setTarget directly, so without these the registration at gui-client-composer.ts
// could be deleted and the whole suite stay green while target switching went dead in the
// browser.
test("picking a role in the target picker switches the composer through the change listener", () => {
  const s = composerScope();
  s.scope.renderComposer(STATUS);
  const select = s.el("prompttarget");
  const input = s.input();
  select.value = "qa";
  s.fire(select, "change");
  assert.equal(input.placeholder, "Tell the qa role what to do on its next run…");
  assert.match(s.el("prompthint").innerHTML, /Goes to the qa inbox for its next run; the role wakes right away\./);
  // The handler reads the picker's live value on every event: a second pick switches again.
  select.value = "bugfix";
  s.fire(select, "change");
  assert.equal(input.placeholder, "Tell the bugfix role what to do on its next run…");
});

test("a target switched from the picker keeps each target's unsent draft", () => {
  const s = composerScope();
  s.scope.renderComposer(STATUS);
  const select = s.el("prompttarget");
  const input = s.input();
  input.value = "fix the flake";
  s.fire(input, "input");
  select.value = "qa";
  s.fire(select, "change");
  assert.equal(input.value, "", "the role target starts from its own empty draft");
  select.value = "director";
  s.fire(select, "change");
  assert.equal(input.value, "fix the flake", "switching back through the picker restores the draft");
});

test("the character counter appears past 80% of the cap and turns red past it, and the box autosizes", () => {
  const s = composerScope();
  const input = s.input();
  const count = s.el("promptcount");
  const type = (n: number) => { input.value = "x".repeat(n); s.fire(input, "input"); };
  type(100);
  assert.equal(count.textContent, "", "a short draft shows no counter");
  type(3500);
  assert.match(count.textContent!, /3,500 \/ 4,096/);
  assert.equal(count.className, "");
  type(5000);
  assert.match(count.textContent!, /5,000 \/ 4,096/);
  assert.equal(count.className, "res t-red", "past the cap the counter turns red");
  assert.equal(input.style.height, "320px", "autosize caps the box at 40% of the window height");
});

test("draftForDirector puts text in the box and leaves the cursor at its end", () => {
  const s = composerScope();
  s.scope.renderComposer(STATUS);
  s.scope.setTarget("qa");
  s.scope.draftForDirector("prefer the stdlib");
  const input = s.input();
  assert.equal(input.value, "prefer the stdlib");
  assert.deepEqual(input.selections, [[17, 17]], "the cursor lands at the end of the text");
  assert.deepEqual(input.focusCalls, [{ preventScroll: true }]);
  assert.equal(input.placeholder, "Tell the team what to do next…");
  assert.equal(s.location.hash, "", "already on the team view, no hash change");
});

test("focusComposer routes to the team view from anywhere and closes the drawer on a narrow window", () => {
  const s = composerScope({ activeView: "history", innerWidth: 1000 });
  s.scope.focusComposer();
  assert.equal(s.location.hash, "team", "a composer off the team view is brought into sight by hash");
  assert.deepEqual(s.closeDrawerCalls, ["close"], "narrow windows keep the composer clear of the drawer");
  assert.deepEqual(s.form().scrollCalls, [{ behavior: "smooth", block: "center" }]);
  assert.deepEqual(s.input().focusCalls, [{ preventScroll: true }]);

  const wide = composerScope({ activeView: "team", innerWidth: 1280 });
  wide.scope.focusComposer();
  assert.equal(wide.location.hash, "");
  assert.deepEqual(wide.closeDrawerCalls, []);
});

test("image attachments: only the server's extensions are kept, four at most, as removable chips sized for humans", () => {
  const s = composerScope();
  const added = s.scope.addPromptImages([
    IMG,
    { name: "notes.txt", type: "text/plain", size: 10 },
    { name: "shot.webp", type: "", size: 1536 },
    { name: "icon.svg", type: "image/svg+xml", size: 10 },
  ]);
  assert.equal(added, 2, "a non-image file is ignored; an accepted extension alone is enough");
  assert.match(s.flashes[0] ?? "", /Did not attach 2 files/, "the files left behind are named, not dropped silently");
  assert.match(s.flashes[0] ?? "", /images only/, "the flash names the rule that refused them");
  assert.doesNotMatch(s.images().innerHTML, /icon\.svg/, "a MIME type the server does not accept is refused at drop time");
  const box = s.images();
  assert.equal(box.hidden, false);
  assert.match(box.innerHTML, /<span class='mono'>a\.png<\/span><span class='dim'>1\.0 MB<\/span>/);
  assert.match(box.innerHTML, /shot\.webp<\/span><span class='dim'>2 KB<\/span>/);
  assert.match(box.innerHTML, /data-idx='0'/);
  assert.match(box.innerHTML, /aria-label='Remove a\.png'/);
  assert.equal(s.scope.fmtImageSize(999), "999 B");

  // The cap: only the two free slots of four are filled, the rest are dropped and flashed.
  const more = s.scope.addPromptImages([IMG, IMG, IMG, IMG]);
  assert.equal(more, 2);
  assert.equal((box.innerHTML.match(/data-idx=/g) ?? []).length, 4);
  assert.match(s.flashes[1] ?? "", /Did not attach 2 files/);
  assert.match(s.flashes[1] ?? "", /at most 4 per prompt/);

  // Clicking a chip's × removes that one image and re-renders the chips.
  const button = new s.ElementCtor();
  button.dataset.idx = "1";
  s.fire(box, "click", { target: button });
  assert.doesNotMatch(box.innerHTML, /data-idx='3'/, "the chips renumber after a removal");
  assert.equal((box.innerHTML.match(/data-idx=/g) ?? []).length, 3);

  // A click that is not on a chip button (bubbled from elsewhere) removes nothing.
  s.fire(box, "click", { target: {} });
  assert.equal((box.innerHTML.match(/data-idx=/g) ?? []).length, 3);
});

test("the composer accepts exactly the image names the server's validator accepts", () => {
  const s = composerScope();
  // Leading-dot names are the trap: path.extname('.png') is "", so the server refuses a file
  // named ".png" even though it ends in an accepted extension; the client must too.
  for (const name of [
    ".png", ".PNG", "..png", "...png", ".a.png", "a.png", "a.PNG", "a", "a.", "a..png",
    ".gitignore", "x.svg", "a.tar.gz", "shot.webp", "p.jpg", "p.jpeg", "p.gif", "p.bmp", "noext",
  ]) {
    const clientAccepts = s.scope.isImageFile({ name });
    const serverAccepts = promptImageExtensionProblem(name) === null;
    assert.equal(clientAccepts, serverAccepts, `client and server disagree on ${JSON.stringify(name)}`);
  }
});

test("the composer accepts exactly the image sizes the server's size rule accepts", () => {
  // One file per fresh scope so the four-image cap cannot mask the size rule. The server
  // compares the decoded base64 byte length; a File's size is that same decoded byte count.
  for (const size of [0, 1, 1024, PROMPT_IMAGE_MAX_BYTES - 1, PROMPT_IMAGE_MAX_BYTES, PROMPT_IMAGE_MAX_BYTES + 1, 50 * 1024 * 1024]) {
    const s = composerScope();
    const added = s.scope.addPromptImages([{ name: "a.png", type: "image/png", size }]);
    const serverAccepts = promptImageSizeProblem("a.png", size) === null;
    assert.equal(added === 1, serverAccepts, `client and server disagree on a ${size}-byte image`);
    if (!serverAccepts) assert.match(s.flashes[0] ?? "", /at most 5 MiB each/);
  }
});

test("dropping or pasting files onto the composer attaches the images and ignores the rest", () => {
  const s = composerScope();
  const form = s.form();
  const prevented: string[] = [];
  const ev = { preventDefault: () => { prevented.push("pd"); } };
  s.fire(form, "dragover", ev);
  assert.deepEqual(form.classes, ["dragover"], "the dragover style marks the drop target");
  s.fire(form, "dragleave");
  assert.deepEqual(form.classes, []);
  s.fire(form, "dragover", ev);
  s.fire(form, "drop", { ...ev, dataTransfer: { files: [IMG, { name: "x.txt", type: "text/plain", size: 1 }] } });
  assert.deepEqual(form.classes, [], "a drop clears the dragover style");
  assert.match(s.images().innerHTML, /a\.png/, "the dropped image attached; the text file did not");
  s.fire(form, "drop", { ...ev, dataTransfer: { files: [] } });
  assert.equal((s.images().innerHTML.match(/data-idx=/g) ?? []).length, 1, "an empty drop adds nothing");
  assert.deepEqual(prevented, ["pd", "pd", "pd", "pd"], "every drop is prevented — the browser must not navigate to the file");

  const input = s.input();
  const paste = (files: unknown[]) => s.fire(input, "paste", { clipboardData: { files }, preventDefault: () => { prevented.push("pd"); } });
  const before = (s.images().innerHTML.match(/data-idx=/g) ?? []).length;
  paste([IMG]);
  assert.equal((s.images().innerHTML.match(/data-idx=/g) ?? []).length, before + 1, "a pasted image attaches");
  assert.equal(prevented.length, 5, "a paste that attached something is prevented");
  paste([]);
  assert.equal(prevented.length, 5, "a paste with no files is left alone");
});

test("the composer's submit queues for the director or one role through the CLI's endpoints", async () => {
  const s = composerScope();
  const input = s.input();
  s.scope.renderComposer(STATUS);
  s.scope.setTarget("qa");
  input.value = "retest --watch";
  await s.fire(s.form(), "submit", SUBMIT);
  await s.flush();
  assert.deepEqual(s.posts, [{ path: "/api/prompt-role", body: { role: "qa", text: "retest --watch" } }]);
  assert.deepEqual(s.flashes, ["Added to the qa inbox for its next run — it wakes now"]);
  assert.equal(input.value, "", "a queued prompt clears the box");
  assert.equal(input.placeholder, "Tell the team what to do next…", "the target fell back to the director");
  assert.equal(s.refreshes(), 1);

  // Whitespace-only text is a no-op, not a queued empty prompt.
  const before = s.posts.length;
  input.value = "   ";
  await s.fire(s.form(), "submit", SUBMIT);
  await s.flush();
  assert.equal(s.posts.length, before);

  // A refused submit keeps the text so it can be fixed and resent.
  s.setFail(true);
  input.value = "too long";
  await s.fire(s.form(), "submit", SUBMIT);
  await s.flush();
  assert.match(String(s.flashes.at(-1)), /^error: \/api\/prompt failed: HTTP 400/);
  assert.equal(input.value, "too long", "the draft survives a refusal");
  assert.equal(s.el("promptsend").disabled, false, "the send button is re-enabled for the retry");
  s.setFail(false);
  await s.fire(s.form(), "submit", SUBMIT);
  await s.flush();
  assert.deepEqual(s.posts.at(-1), { path: "/api/prompt", body: { text: "too long" } });
  assert.equal(input.value, "");
});

test("a send whose post throws a non-Error flashes the thrown text, never undefined", async () => {
  const s = composerScope({ throwValue: "weird failure" });
  const input = s.input();
  input.value = "try again";
  await s.fire(s.form(), "submit", SUBMIT);
  await s.flush();
  // The sendPrompt catch reads the flash through errMessage with String(err) as the fallback,
  // so a thrown non-Error (or an Error with no message) still names itself.
  assert.equal(s.flashes.at(-1), "error: weird failure");
  assert.equal(input.value, "try again", "the draft survives a refusal");
});

test("a submit while one is already in flight is ignored, and pending images ride along as base64", async () => {
  const s = composerScope();
  const input = s.input();
  s.scope.addPromptImages([{ name: "p.png", type: "image/png", size: 100 }]);
  input.value = "see screenshot";
  s.holdNextPost();
  const first = s.fire(s.form(), "submit", SUBMIT) as Promise<void>;
  await s.flush();
  const second = s.fire(s.form(), "submit", SUBMIT) as Promise<void>;
  s.releaseHold();
  await Promise.all([first, second]);
  await s.flush();
  assert.equal(s.posts.length, 1, "the second press found the composer already sending and bailed");
  assert.deepEqual(s.posts[0]?.body, { text: "see screenshot", images: [{ name: "p.png", dataBase64: "QUJD" }] });
  assert.match(s.flashes[0] ?? "", /Added to the director's inbox — it runs next with 1 image/);
  assert.equal(s.images().hidden, true, "a queued prompt clears the image chips too");
  assert.equal(s.el("promptsend").disabled, false);

  // An unreadable attachment refuses the whole submit and keeps text and images.
  const bad = composerScope({ failRead: true });
  bad.scope.addPromptImages([{ name: "p.png", type: "image/png", size: 100 }]);
  bad.input().value = "see screenshot";
  await bad.fire(bad.form(), "submit", SUBMIT);
  await bad.flush();
  assert.match(bad.flashes[0] ?? "", /^error: could not read p\.png/);
  assert.equal(bad.posts.length, 0, "nothing was queued — the message would have gone out imageless");
  assert.equal(bad.input().value, "see screenshot");
  assert.equal(bad.images().hidden, false, "the chips stay for a retry");
});

test("Enter submits, Shift+Enter adds a line, Escape blurs", () => {
  const s = composerScope();
  const input = s.input();
  const form = s.form();
  const requested: string[] = [];
  (form as unknown as { requestSubmit: () => void }).requestSubmit = () => { requested.push("submit"); };
  s.fire(input, "keydown", { key: "Enter", shiftKey: false, isComposing: false, preventDefault: () => {} });
  assert.deepEqual(requested, ["submit"]);
  s.fire(input, "keydown", { key: "Enter", shiftKey: true, isComposing: false, preventDefault: () => {} });
  assert.deepEqual(requested, ["submit"], "Shift+Enter inserts a newline instead of sending");
  s.fire(input, "keydown", { key: "Enter", shiftKey: false, isComposing: true, preventDefault: () => {} });
  assert.deepEqual(requested, ["submit"], "an IME composition is not a send");
  let blurred = false;
  (input as unknown as { blur: () => void }).blur = () => { blurred = true; };
  s.fire(input, "keydown", { key: "Escape", preventDefault: () => {} });
  assert.equal(blurred, true);
});

test("the composer recalls sent prompts with Up and Down and restores the live draft", async () => {
  const s = composerScope();
  const input = s.input();
  const prevented: string[] = [];
  const pd = () => { prevented.push("pd"); };
  const submit = async (text: string) => {
    input.value = text;
    await s.fire(s.form(), "submit", SUBMIT);
    await s.flush();
  };
  const up = () => s.fire(input, "keydown", { key: "ArrowUp", isComposing: false, preventDefault: pd });
  const down = () => s.fire(input, "keydown", { key: "ArrowDown", isComposing: false, preventDefault: pd });
  await submit("first");
  await submit("second");
  input.value = "draft in progress";
  up();
  assert.equal(input.value, "second");
  up();
  assert.equal(input.value, "first");
  up();
  assert.equal(input.value, "first", "the oldest end holds");
  down();
  assert.equal(input.value, "second");
  down();
  assert.equal(input.value, "draft in progress", "Down past the newest restores the live draft");
  down();
  assert.equal(input.value, "draft in progress", "Down while already live is a no-op");
  assert.equal(prevented.length, 4, "each recall that changed the box was prevented");

  // A multi-line draft keeps the textarea's own Up/Down line movement.
  input.value = "line one\nline two";
  const before = prevented.length;
  up();
  down();
  assert.equal(input.value, "line one\nline two", "arrows on a multi-line draft are left to the textarea");
  assert.equal(prevented.length, before, "no preventDefault for a multi-line draft");

  // Submitting the same text twice in a row records one history entry.
  await submit("again");
  await submit("again");
  await submit("last");
  input.value = "x";
  up();
  assert.equal(input.value, "last");
  up();
  assert.equal(input.value, "again", "the consecutive duplicate is recorded once");
  up();
  assert.equal(input.value, "second");

  // A multi-line history entry is still browsable: once recall has left the live draft the
  // guard is on that state, not on the recalled text's newlines, so Down can always walk
  // back and hand the saved draft over (a recalled multi-line prompt never strands the user).
  await submit("multi\nline");
  input.value = "live draft";
  up();
  assert.equal(input.value, "multi\nline");
  const beforeMulti = prevented.length;
  down();
  assert.equal(input.value, "live draft", "Down out of a multi-line entry restores the draft");
  assert.equal(prevented.length, beforeMulti + 1, "recall out of a multi-line entry is prevented");
});

test("switching target mid-recall keeps the unsent draft, not the recalled entry", async () => {
  const s = composerScope();
  s.scope.renderComposer(STATUS);
  const input = s.input();
  const submit = async (text: string) => {
    input.value = text;
    await s.fire(s.form(), "submit", SUBMIT);
    await s.flush();
  };
  await submit("recalled one");
  input.value = "my real draft";
  s.fire(input, "keydown", { key: "ArrowUp", isComposing: false, preventDefault: () => {} });
  assert.equal(input.value, "recalled one", "Up browsed into the history");
  s.scope.setTarget("qa");
  assert.equal(input.value, "", "qa starts from its own empty draft");
  s.scope.setTarget("director");
  assert.equal(input.value, "my real draft", "the old target's slot kept the unsent draft, not the recalled entry");
});

// Image input, part 5/5 (plans/image-input.md "Surfaces"): the composer shows, under the image
// chips, where an image prompt to a text-only role will run (read from the status payload's
// per-role imageInput/imageReroute), and hides it for a vision role.
test("the image note under the chips names where a text-only role's image prompt runs", () => {
  const s = composerScope();
  const status = {
    roles: [
      { role: "qa", imageInput: false, imageReroute: "strong (claude-opus-5-5)" },
      { role: "bugfix", imageInput: true, imageReroute: null },
    ],
    inbox: 0,
    roleInbox: {},
  };
  s.scope.renderComposer(status);
  s.scope.setTarget("qa");
  const note = s.el("promptimagenote");
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /qa's model can't read images; image prompts run on strong \(claude-opus-5-5\)/);

  // A vision role shows no note; a text-only role with no target shows none either (the
  // submit gate will refuse on the server, which the flash reports).
  s.scope.setTarget("bugfix");
  assert.equal(s.el("promptimagenote").hidden, true);
  s.scope.renderComposer({ roles: [{ role: "qa", imageInput: false, imageReroute: null }, { role: "bugfix", imageInput: true, imageReroute: null }], inbox: 0, roleInbox: {} });
  s.scope.setTarget("qa");
  assert.equal(s.el("promptimagenote").hidden, true);
});

// Draft persistence across reloads: one unsent draft per target, kept in localStorage under
// `tumwater-draft-<target>`, hydrated at script load so a fresh scope paints the stored draft
// before any target switch.
test("a fresh scope over shared storage paints the director's stored draft, and switches targets restore each target's draft", () => {
  const shared = new Map<string, string>();
  const s1 = composerScope({ storage: shared });
  const input = s1.input();
  s1.scope.renderComposer(STATUS);
  input.value = "fix the flake";
  s1.fire(input, "input");
  s1.scope.setTarget("qa");
  input.value = "retest --watch";
  s1.fire(input, "input");

  const s2 = composerScope({ storage: shared });
  assert.equal(s2.input().value, "fix the flake", "a fresh scope paints the director's stored draft before any target switch");
  s2.scope.setTarget("qa");
  assert.equal(s2.input().value, "retest --watch", "switching targets restores the other target's stored draft");
});

test("an accepted send clears only that target's stored draft; a refused send leaves box and draft intact", async () => {
  const shared = new Map<string, string>();
  const type = (s: ReturnType<typeof composerScope>, text: string) => {
    s.input().value = text;
    s.fire(s.input(), "input");
  };
  const submit = async (s: ReturnType<typeof composerScope>) => {
    await s.fire(s.form(), "submit", SUBMIT);
    await s.flush();
  };
  const s1 = composerScope({ storage: shared });
  s1.scope.renderComposer(STATUS);
  type(s1, "queued message");
  await submit(s1);
  assert.equal(s1.input().value, "", "the sent draft is cleared from the box");
  assert.equal(shared.get("tumwater-draft-director"), "", "the sent target's stored draft is cleared");

  const s2 = composerScope({ storage: shared });
  assert.equal(s2.input().value, "", "a sent draft does not come back on reload");

  // A send clears only its own target's stored draft: keep a director draft while sending qa's.
  const s3 = composerScope({ storage: shared });
  s3.scope.renderComposer(STATUS);
  type(s3, "director draft");
  s3.scope.setTarget("qa");
  type(s3, "qa message");
  await submit(s3);
  assert.equal(s3.input().value, "director draft", "the box returns to the director's kept draft");
  const s4 = composerScope({ storage: shared });
  assert.equal(s4.input().value, "director draft", "the other target's stored draft survives the send");
  s4.scope.setTarget("qa");
  assert.equal(s4.input().value, "", "the sent target's stored draft is cleared");

  // A refused send keeps the box text and the stored draft.
  const s5 = composerScope({ storage: shared });
  s5.scope.renderComposer(STATUS);
  const input = s5.input();
  type(s5, "keep me");
  s5.setFail(true);
  await submit(s5);
  assert.equal(input.value, "keep me", "a refused send leaves the box in place");
  const s6 = composerScope({ storage: shared });
  assert.equal(s6.input().value, "keep me", "a refused send leaves the stored draft intact");
});

test("browsing sent-prompt recall then reloading restores the unsent draft, not the recalled entry", async () => {
  const shared = new Map<string, string>();
  const s1 = composerScope({ storage: shared });
  s1.scope.renderComposer(STATUS);
  const input = s1.input();
  input.value = "sent one";
  await s1.fire(s1.form(), "submit", SUBMIT);
  await s1.flush();
  input.value = "draft in progress";
  s1.fire(input, "input");
  s1.fire(input, "keydown", { key: "ArrowUp", isComposing: false, preventDefault: () => {} });
  assert.equal(input.value, "sent one", "Up browses into the history");
  // Editing the recalled entry is not the live draft: it must not overwrite the stored slot.
  input.value = "edited while browsing";
  s1.fire(input, "input");
  assert.equal(shared.get("tumwater-draft-director"), "draft in progress", "editing a recalled entry leaves the stored live draft alone");

  const s2 = composerScope({ storage: shared });
  assert.equal(s2.input().value, "draft in progress", "reload restores the unsent draft, not the recalled entry");
});

test("a throwing storage leaves the composer working with drafts kept in memory for the session", async () => {
  const s = composerScope({ storageThrow: true });
  s.scope.renderComposer(STATUS);
  const input = s.input();
  input.value = "hello";
  s.fire(input, "input");
  s.scope.setTarget("qa");
  input.value = "qa draft";
  s.fire(input, "input");
  s.scope.setTarget("director");
  assert.equal(input.value, "hello", "the in-memory draft survives a throwing storage");
  await s.fire(s.form(), "submit", SUBMIT);
  await s.flush();
  assert.equal(input.value, "", "send still clears the box");
  assert.equal(s.posts.length, 1, "the prompt was posted");
});
