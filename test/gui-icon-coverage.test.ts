/** Drift guard for the dashboard's browser-side icon lookups. The browser script builds icons
 * through `icon(name)` inside template-literal JS, where TypeScript checks nothing: an unknown
 * name renders an empty `<svg class='i'>` silently (gui-client.ts DOM_JS falls back to ""). The
 * server-side `iconSvg` is typed `keyof typeof ICON_PATHS`, so this test is the only net for the
 * dynamic side. It extracts every `icon("name")` literal — and every `ALERT_ICONS` map value,
 * which is also passed to `icon()` indirectly — from the browser-script sources and asserts each
 * name is an `ICON_PATHS` key. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ICON_PATHS } from "../src/ui/gui/gui-icons.js";
import { repoRoot } from "./helpers/repo-root.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC_GUI = path.join(repoRoot(HERE), "src", "ui", "gui");

/** The browser-script sources: gui-client.ts itself (which defines icon() and DOM_JS) plus every
 * gui-client-*.ts chunk it composes. */
function browserScriptSources(): string[] {
  return fs.readdirSync(SRC_GUI)
    .filter((name) => /^gui-client.*\.ts$/.test(name))
    .sort()
    .map((name) => path.join(SRC_GUI, name));
}

const ICON_LITERAL = /icon\("([a-z-]+)"\)/g;
const ALERT_ICONS_BLOCK = /const ALERT_ICONS = \{([\s\S]*?)\};/;
const ALERT_ICON_VALUE = /:\s*"([a-z-]+)"/g;

test("every icon() literal in the browser scripts names an ICON_PATHS key", () => {
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const file of browserScriptSources()) {
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(ICON_LITERAL)) {
      const name = match[1];
      assert.ok(name, "icon(\"…\") literal without a captured name");
      seen.add(name);
      if (!(name in ICON_PATHS)) missing.push(`${path.basename(file)}: icon("${name}")`);
    }
  }
  // A guard that scans nothing is no guard: the sources must hold real call sites.
  assert.ok(seen.size >= 10, `expected many icon() literals across the browser scripts, saw ${seen.size}`);
  assert.deepEqual(missing, [], `icon() names missing from ICON_PATHS:\n${missing.join("\n")}`);
});

test("every ALERT_ICONS value names an ICON_PATHS key", () => {
  const text = fs.readFileSync(path.join(SRC_GUI, "gui-client-model.ts"), "utf8");
  const block = ALERT_ICONS_BLOCK.exec(text);
  assert.ok(block?.[1] !== undefined, "gui-client-model.ts no longer defines an ALERT_ICONS map");
  const values = [...block[1].matchAll(ALERT_ICON_VALUE)]
    .map((m) => m[1])
    .filter((name): name is string => name !== undefined);
  assert.ok(values.length >= 8, `expected the ALERT_ICONS map to hold several values, saw ${values.length}`);
  const missing = values.filter((name) => !(name in ICON_PATHS));
  assert.deepEqual(missing, [], `ALERT_ICONS values missing from ICON_PATHS: ${missing.join(", ")}`);
});
