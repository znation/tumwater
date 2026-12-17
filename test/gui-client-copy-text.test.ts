// The dashboard's one clipboard act — copyText in src/ui/gui/gui-client.ts's DOM_JS, between
// the // copy-text:start and // copy-text:end markers this change adds — pinned to the two
// flash messages it implements. The act arrives from the stopped-team banner's "Copy the
// command" button (src/ui/team-alert-tail.ts emits { label: "Copy the command", act: "copy",
// arg: "tumwater start" }) through the run-act region's act === "copy" branch, which delegates
// to copyText(arg). The body had no pin: a renamed flash string or a dropped catch reached
// every dashboard viewer with every suite green, and the fallback arm is the common one for a
// LAN viewer — a non-localhost origin under gui --all-interfaces, where navigator.clipboard
// does not exist. The rig runs clientScope(["copy-text"], ["copyText"], …) over a showFlash
// recorder and a navigator stand-in — copyText's body reaches only those two — and fires all
// three arms: a resolving write, a rejecting write, and the missing-clipboard case. Each fire
// records exactly one flash: "Copied: <text>" when the write resolves, "The command is:
// <text>" when it fails, with the write receiving the exact fired text. The src change is the
// two marker-comment lines; no logic change.

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope } from "./helpers/gui-client-scope.js";

/** The copy-text rig: clientScope(["copy-text"], ["copyText"], inject) with showFlash as a
 * message recorder and navigator as the stand-in each arm varies. copyText's body reaches
 * only navigator and showFlash, so the two injections are the function's whole reach: a grown
 * flash string, a second showFlash call, or a dropped catch lands in the recorder here or
 * throws on the undeclared identifier. */
function copyRig(nav: unknown): { flashes: string[]; copy(text: string): Promise<void> } {
  const flashes: string[] = [];
  const scope = clientScope<{ copyText: (text: string) => Promise<void> }>(
    ["copy-text"],
    ["copyText"],
    { showFlash: (msg: string) => { flashes.push(msg); }, navigator: nav },
  );
  return { flashes, copy: (text) => scope.copyText(text) };
}

test("copy-text: a resolving clipboard write flashes the copied text once", async () => {
  const writes: string[] = [];
  const rig = copyRig({ clipboard: { writeText: (t: string) => { writes.push(t); return Promise.resolve(); } } });
  await rig.copy("tumwater start");
  assert.deepStrictEqual(rig.flashes, ["Copied: tumwater start"]);
  assert.deepStrictEqual(writes, ["tumwater start"]);
});

test("copy-text: a rejecting clipboard write is swallowed and falls back to the command wording", async () => {
  const rig = copyRig({ clipboard: { writeText: () => Promise.reject(new Error("not allowed")) } });
  // The awaited fire resolves without throwing — the catch swallows the rejection.
  await rig.copy("tumwater start");
  assert.deepStrictEqual(rig.flashes, ["The command is: tumwater start"]);
});

test("copy-text: a navigator without clipboard surfaces the fallback wording, not a rejection", async () => {
  const rig = copyRig({});
  // navigator.clipboard is undefined, so the writeText read throws a TypeError inside the
  // async function's try — the absent API reaches the operator as the fallback wording.
  await rig.copy("tumwater start");
  assert.deepStrictEqual(rig.flashes, ["The command is: tumwater start"]);
});
