import test from "node:test";
import assert from "node:assert/strict";
import { GUI_STYLES } from "../src/ui/gui/gui-styles.js";

test("every @keyframes block animates only transform and opacity", () => {
  const blocks = [...GUI_STYLES.matchAll(/@keyframes\s+(\w+)\s*\{([^}]*)\}/g)];
  assert.ok(blocks.length >= 3, "found keyframes blocks");
  for (const [, name, body] of blocks) {
    const props = [...(body ?? "").matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
    for (const p of props) {
      assert.ok(p === "transform" || p === "opacity", `@keyframes ${name} animates ${p}`);
    }
  }
});

test("reduced-motion rule covers the live-dot ring", () => {
  const m = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n  \}/.exec(GUI_STYLES);
  assert.ok(m, "reduced-motion media block exists");
  assert.match(m[1] ?? "", /\.dot\.live::after/);
});

test("live dot no longer animates box-shadow", () => {
  assert.doesNotMatch(GUI_STYLES, /@keyframes\s+pulse/);
  assert.match(GUI_STYLES, /\.dot\.live::after/);
});
