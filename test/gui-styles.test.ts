import test from "node:test";
import assert from "node:assert/strict";
import { GUI_STYLES } from "../src/ui/gui/gui-styles.js";

// Returns each @keyframes block's full body (balanced braces), so every step
// (`from`, `to`, percentages) is scanned, not just the first one.
function keyframeBlocks(css: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const m of css.matchAll(/@keyframes\s+(\w+)\s*\{/g)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    let depth = 0;
    let end = css.length - 1;
    for (let i = open; i < css.length; i++) {
      const ch = css.charAt(i);
      if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) { end = i; break; }
    }
    out.push([m[1] ?? "", css.slice(open + 1, end)]);
  }
  return out;
}

test("every @keyframes block animates only transform and opacity", () => {
  const blocks = keyframeBlocks(GUI_STYLES);
  assert.ok(blocks.length >= 3, "found keyframes blocks");
  for (const [name, body] of blocks) {
    const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
    for (const p of props) {
      assert.ok(p === "transform" || p === "opacity", `@keyframes ${name} animates ${p}`);
    }
  }
});

test("keyframe scanner reads every step, not just the first", () => {
  const blocks = keyframeBlocks(
    "@keyframes probe { from { transform: scale(1); } to { box-shadow: 0 0 4px red; } }",
  );
  assert.deepEqual(blocks.map(([name]) => name), ["probe"]);
  assert.match(blocks[0]?.[1] ?? "", /box-shadow:/);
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
