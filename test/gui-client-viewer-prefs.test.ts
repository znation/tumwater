// The dashboard's per-viewer preference wrappers — store and recall in src/ui/gui/gui-client.ts's
// DOM_JS, between the // viewer-prefs:start and // viewer-prefs:end markers this change adds —
// pinned to the best-effort contract they implement. Every per-viewer setting the page remembers
// across reloads passes through them (the theme, the backlog card's tab and filters, the feed's
// filters, the composer's drafts), and two behaviors are the whole contract: the "tumwater-" key
// prefix that namespaces every key on the origin — the page's inline pre-paint head script
// (src/ui/gui/gui-page.ts) reads localStorage.getItem("tumwater-theme") verbatim, so a bare key
// would write a preference the reload never reads back — and best-effort storage: a storage that
// throws (private mode, disabled, quota) never reaches the caller, store returning normally and
// recall returning null (the backlog region's scope-build `recall("backlog") || ""` runs while
// the dashboard builds, so an escaping throw would kill the whole build). No test pinned the real
// bodies: the composer rig injects its own store/recall re-implementation, the themetoggle and
// boot rigs inject a store recorder, and the report/team/history seams inject noopStore/noopRecall.
// The rig runs clientScope over the viewer-prefs region with a recording localStorage stand-in
// (the injected name shadows the global the bodies reach for) and fires the four arms: store,
// recall, a setItem that throws, and a getItem that throws. Expected values are the contract's
// own literals — the prefixed keys, the stored value, strict null — never computed by calling it.

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope } from "./helpers/gui-client-scope.js";

interface PrefsScope {
  store(key: string, value: string): void;
  recall(key: string): string | null;
}

/** The viewer-prefs rig: clientScope(["viewer-prefs"], ["store", "recall"], inject) with
 * localStorage as a recording stand-in. setItem pushes the [key, value] pair, then throws when
 * throwSet is set; getItem pushes the key, then throws when throwGet is set, else answers
 * getAnswer (default null). The scope hands back the region's own declarations. */
function prefsRig(opts: { throwSet?: boolean; throwGet?: boolean; getAnswer?: string | null } = {}): {
  sets: [string, string][];
  gets: string[];
  scope: PrefsScope;
} {
  const sets: [string, string][] = [];
  const gets: string[] = [];
  const scope = clientScope<PrefsScope>(
    ["viewer-prefs"],
    ["store", "recall"],
    {
      localStorage: {
        setItem: (key: string, value: string) => {
          sets.push([key, value]);
          if (opts.throwSet) throw new Error("storage unavailable");
        },
        getItem: (key: string): string | null => {
          gets.push(key);
          if (opts.throwGet) throw new Error("storage unavailable");
          return opts.getAnswer ?? null;
        },
      },
    },
  );
  return { sets, gets, scope };
}

test("viewer-prefs: store writes the tumwater- prefixed pair and returns without throwing", () => {
  const rig = prefsRig();
  assert.equal(rig.scope.store("theme", "dark"), undefined);
  assert.equal(rig.sets.length, 1);
  assert.deepEqual(rig.sets[0], ["tumwater-theme", "dark"]);
});

test("viewer-prefs: recall reads the tumwater- prefixed key and returns the stored value", () => {
  const rig = prefsRig({ getAnswer: "plans" });
  assert.equal(rig.scope.recall("backlog"), "plans");
  assert.equal(rig.gets.length, 1);
  assert.equal(rig.gets[0], "tumwater-backlog");
});

test("viewer-prefs: a setItem that throws leaves store returning normally", () => {
  const rig = prefsRig({ throwSet: true });
  assert.equal(rig.scope.store("theme", "light"), undefined);
  assert.equal(rig.sets.length, 1);
  assert.deepEqual(rig.sets[0], ["tumwater-theme", "light"]);
});

test("viewer-prefs: a getItem that throws returns strict null", () => {
  const rig = prefsRig({ throwGet: true });
  assert.equal(rig.scope.recall("theme"), null);
  assert.equal(rig.gets.length, 1);
  assert.equal(rig.gets[0], "tumwater-theme");
});
