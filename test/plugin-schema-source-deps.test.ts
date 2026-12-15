import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { pluginDepsInstalled } from "./helpers/plugin-schema-source.js";

// The gate the plugin's source-schema tests skip on (test/helpers/plugin-schema-source.ts):
// the plugin's source chain imports exactly `zod` and `@getpaseo/plugin` as values from the
// plugin package's own node_modules — the helper's resolve hook re-resolves both from there —
// so the tree reads as installed only when every one of them is present. (Type-only `import
// type` lines are stripped by node's type stripping and never resolve, so they are not gate
// inputs.) A half-populated tree
// (an interrupted `npm ci --prefix paseo-plugin` leaves exactly that) must read as NOT
// installed: the schema tests then skip, instead of loading the source and crashing on the
// missing package with ERR_MODULE_NOT_FOUND. The gate used to check only `zod`, so that
// partial tree passed the gate — the first case below is the regression pin for that.

function withTempRoot(run: (root: string) => void): void {
  const root = tmpdir("plugin-deps-gate-");
  try {
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("a tree with no plugin node_modules reads as not installed", () => {
  withTempRoot((root) => {
    assert.equal(pluginDepsInstalled(root), false);
  });
});

test("a tree holding only zod reads as not installed — the missing SDK import would crash the load", () => {
  withTempRoot((root) => {
    fs.mkdirSync(path.join(root, "paseo-plugin", "node_modules", "zod"), { recursive: true });
    // The regression pin: the zod-only gate read this half-populated tree as installed, and
    // the schema tests then failed with ERR_MODULE_NOT_FOUND instead of skipping.
    assert.equal(pluginDepsInstalled(root), false);
  });
});

test("a tree holding only the SDK reads as not installed — the chain imports zod too", () => {
  withTempRoot((root) => {
    fs.mkdirSync(path.join(root, "paseo-plugin", "node_modules", "@getpaseo", "plugin"), {
      recursive: true,
    });
    assert.equal(pluginDepsInstalled(root), false);
  });
});

test("a tree holding both packages the source chain imports reads as installed", () => {
  withTempRoot((root) => {
    fs.mkdirSync(path.join(root, "paseo-plugin", "node_modules", "zod"), { recursive: true });
    fs.mkdirSync(path.join(root, "paseo-plugin", "node_modules", "@getpaseo", "plugin"), {
      recursive: true,
    });
    assert.equal(pluginDepsInstalled(root), true);
  });
});
