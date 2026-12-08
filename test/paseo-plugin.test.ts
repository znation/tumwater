/** Static checks of the `paseo-plugin/` package (plans/paseo-plugin.md part 2, "Building it in
 * this repository"): the suite reads the plugin's files as text — no Paseo SDK needed — and pins
 * the manifest, the package `files`, the client/server import boundaries, the cross-platform
 * client audit (kept in step with scripts/paseo-plugin-check.mjs), the contract version the
 * plugin speaks against `PASEO_CONTRACT` in src/paseo, and the `tumwater.status` row schema's
 * keys against the row src/paseo/paseo-status.ts builds (part 4/13). Each checker returns a list
 * of problems so the same logic runs against planted-fixture roots and must find each one. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PASEO_CONTRACT } from "../src/paseo/paseo-contract.js";
import { buildStatusRow, type PaseoStatusFacts } from "../src/paseo/paseo-status.js";
import { PASEO_AGENT_TOOLS } from "../src/paseo/paseo-tools.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PLUGIN = path.join(ROOT, "paseo-plugin");

/** The two entry modules a package root may hold; every other code module lives in a directory. */
const ROOT_ENTRIES = ["index.server.ts", "index.client.tsx"];
/** Directories the entry says the package's `files` must cover. */
const COVERED_DIRS = ["client/", "server/", "shared/", "assets/"];
/** The audit patterns, kept in step with scripts/paseo-plugin-check.mjs's DOM_AUDITS. */
const DOM_AUDITS: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: "document.", re: /document\./u },
  { name: "window.", re: /window\./u },
  { name: "localStorage", re: /\blocalStorage\b/u },
  { name: "navigator.", re: /navigator\./u },
  { name: "an HTML tag", re: /<\/?[a-z][a-z0-9]*(?=[\s/>])/u },
  { name: "className=", re: /className=/u },
  { name: "onClick=", re: /onClick=/u },
];

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
}

/** Every file under `dir`, recursively, as absolute paths. */
function walk(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

/** Every module specifier a file imports or exports from (static and dynamic). */
function specifiers(file: string): string[] {
  const text = fs.readFileSync(file, "utf8");
  const found: string[] = [];
  for (const m of text.matchAll(/from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gu)) {
    found.push(m[1] ?? m[2] ?? "");
  }
  return found;
}

/** The manifest: id "tumwater" and the Paseo version floor the design targets. */
function manifestProblems(root: string): string[] {
  const manifest = readJson(path.join(root, "paseo-plugin.json"));
  const problems: string[] = [];
  if (manifest["id"] !== "tumwater") problems.push(`manifest id is ${JSON.stringify(manifest["id"])}, want "tumwater"`);
  const requirements = manifest["requirements"] as { paseo?: unknown } | undefined;
  if (requirements?.["paseo"] !== ">=0.18.2") {
    problems.push(`manifest requirements.paseo is ${JSON.stringify(requirements?.["paseo"])}, want ">=0.18.2"`);
  }
  return problems;
}

/** `package.json`: no runtime dependencies, and `files` covers every entry and covered
 * directory of the package. */
function packageProblems(root: string): string[] {
  const pkg = readJson(path.join(root, "package.json"));
  const problems: string[] = [];
  if (pkg["dependencies"] !== undefined) problems.push("package.json declares runtime dependencies");
  const files = Array.isArray(pkg["files"]) ? (pkg["files"] as string[]) : [];
  for (const entry of ["paseo-plugin.json", ...ROOT_ENTRIES]) {
    if (!files.includes(entry)) problems.push(`package.json files does not cover ${entry}`);
  }
  for (const dir of COVERED_DIRS) {
    if (!files.includes(dir)) problems.push(`package.json files does not cover ${dir}`);
  }
  return problems;
}

/** No code module at the package root outside the two entry modules. */
function strayModuleProblems(root: string): string[] {
  const problems: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/u.test(entry.name)) continue;
    if (!ROOT_ENTRIES.includes(entry.name)) problems.push(`code module at the package root: ${entry.name}`);
  }
  return problems;
}

/** Import boundaries: server code imports no client, react or react-native; client code imports
 * no server and no `node:` built-ins. */
function importProblems(root: string): string[] {
  const problems: string[] = [];
  const serverFiles = [...walk(path.join(root, "server")), path.join(root, "index.server.ts")].filter((f) =>
    fs.existsSync(f),
  );
  for (const file of serverFiles) {
    for (const spec of specifiers(file)) {
      if (/(^|\/)(react|react-native)$/u.test(spec) || /(^|\/)client(\/|$)/u.test(spec)) {
        problems.push(`${path.relative(root, file)} imports ${spec} — server code cannot`);
      }
    }
  }
  const clientFiles = [...walk(path.join(root, "client")), path.join(root, "index.client.tsx")].filter((f) =>
    fs.existsSync(f),
  );
  for (const file of clientFiles) {
    for (const spec of specifiers(file)) {
      if (spec.startsWith("node:") || /(^|\/)server(\/|$)/u.test(spec)) {
        problems.push(`${path.relative(root, file)} imports ${spec} — client code cannot`);
      }
    }
  }
  return problems;
}

/** The cross-platform audit: no DOM or HTML in client code (client/web.ts is the exception). */
function domAuditProblems(root: string): string[] {
  const problems: string[] = [];
  const web = path.join(root, "client", "web.ts");
  const files = [
    ...walk(path.join(root, "client")),
    ...ROOT_ENTRIES.filter((name) => name.startsWith("index.client")).map((name) => path.join(root, name)),
  ].filter((f) => fs.existsSync(f) && f !== web);
  for (const file of files) {
    const lines = fs.readFileSync(file, "utf8").split("\n");
    lines.forEach((line, index) => {
      for (const audit of DOM_AUDITS) {
        if (audit.re.test(line)) problems.push(`${path.relative(root, file)}:${index + 1}: ${audit.name}`);
      }
    });
  }
  return problems;
}

/** The contract `shared/contract.ts` declares, or null when it declares none. */
function contractNumber(root: string): number | null {
  const file = path.join(root, "shared", "contract.ts");
  if (!fs.existsSync(file)) return null;
  const m = /export const TUMWATER_CONTRACT = (\d+)/u.exec(fs.readFileSync(file, "utf8"));
  return m === null ? null : Number(m[1]);
}

/** The fabricated facts a status row builds from — the same shape test/paseo-status.test.ts
 * uses, enough for buildStatusRow's pure builder. */
function statusFacts(over: Partial<PaseoStatusFacts> = {}): PaseoStatusFacts {
  return {
    cwd: "/repo",
    toplevel: "/repo",
    state: "down",
    liveness: null,
    branch: "main",
    paused: false,
    questions: 0,
    mainRed: false,
    spentUsd: 0,
    capUsd: 0,
    subscriptionWindows: [],
    now: new Date(2026, 11, 7, 12, 0, 0),
    ...over,
  };
}

/** The keys src/paseo/paseo-status.ts emits on a row: the union over a plain row and an
 * `elsewhere` row, the builder's only conditional key. */
function emittedStatusRowKeys(): string[] {
  const plain = buildStatusRow(statusFacts());
  const elsewhere = buildStatusRow(
    statusFacts({ state: "elsewhere", liveness: { state: "elsewhere", root: "/work", branch: "main" } }),
  );
  return [...new Set([...Object.keys(plain), ...Object.keys(elsewhere)])].sort();
}

/** The top-level keys the row schema in `shared/status.ts` declares, read as text: the file's
 * header pins the convention (one key per line, two spaces of indent) that makes the read
 * exact. Null when the file or the schema is missing. */
function statusRowSchemaKeys(root: string): string[] | null {
  const file = path.join(root, "shared", "status.ts");
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, "utf8");
  const start = text.indexOf("export const statusRowSchema = z.object({");
  if (start === -1) return null;
  const end = text.indexOf("\n})", start);
  if (end === -1) return null;
  const block = text.slice(start, end);
  return [...block.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1] ?? "").sort();
}

/** Schema-vs-row key drift: every key the schema declares that src/paseo does not emit, and
 * every key src/paseo emits that the schema does not declare. */
function statusRowDriftProblems(root: string): string[] {
  const schemaKeys = statusRowSchemaKeys(root);
  if (schemaKeys === null) return [];
  const emitted = emittedStatusRowKeys();
  const problems: string[] = [];
  for (const key of schemaKeys)
    if (!emitted.includes(key)) problems.push(`statusRowSchema declares ${key}, which src/paseo does not emit`);
  for (const key of emitted)
    if (!schemaKeys.includes(key)) problems.push(`src/paseo emits ${key}, which statusRowSchema does not declare`);
  return problems;
}

/** Build a minimal plugin root for a fixture case; every checker tolerates missing files. */
function fixtureRoot(files: Record<string, string>): string {
  const dir = tmpdir("paseo-plugin-fixture-");
  for (const [name, text] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return dir;
}

const MANIFEST = JSON.stringify({
  id: "tumwater",
  name: "Tumwater",
  media: [],
  requirements: { paseo: ">=0.18.2" },
});
const PKG = JSON.stringify({
  name: "tumwater-paseo",
  files: ["paseo-plugin.json", "index.client.tsx", "index.server.ts", ...COVERED_DIRS],
});

test("the plugin manifest pins its id and Paseo floor", () => {
  assert.deepEqual(manifestProblems(PLUGIN), []);
});

test("the plugin package has no runtime dependencies and files covers every entry", () => {
  assert.deepEqual(packageProblems(PLUGIN), []);
});

test("no code module sits at the plugin package root outside the two entries", () => {
  assert.deepEqual(strayModuleProblems(PLUGIN), []);
});

test("server code imports no client, react or react-native, and client code no server or node:", () => {
  assert.deepEqual(importProblems(PLUGIN), []);
});

test("client code passes the cross-platform DOM audit", () => {
  assert.deepEqual(domAuditProblems(PLUGIN), []);
});

test("the plugin's contract is the contract src/paseo answers", () => {
  assert.equal(contractNumber(PLUGIN), PASEO_CONTRACT);
});

test("the status RPC row schema's keys equal the keys src/paseo emits", () => {
  assert.deepEqual(statusRowDriftProblems(PLUGIN), []);
});

test("the plugin's agent tool names equal PASEO_AGENT_TOOLS", () => {
  const text = fs.readFileSync(path.join(PLUGIN, "server", "agent-tools.ts"), "utf8");
  const found = [...text.matchAll(/^\s*name: "([a-z_]+)",$/gmu)].map((m) => m[1] ?? "");
  assert.deepEqual(found, [...PASEO_AGENT_TOOLS]);
});

test("a plugin tool name outside PASEO_AGENT_TOOLS fails the names check", () => {
  const text = 'defineAgentTool({\n  name: "tumwater_rename",\n});\n';
  const found = [...text.matchAll(/^\s*name: "([a-z_]+)",$/gmu)].map((m) => m[1] ?? "");
  assert.notDeepEqual(found, [...PASEO_AGENT_TOOLS]);
});

test("a schema key src/paseo does not emit, or one it misses, fails the drift check", () => {
  const root = fixtureRoot({
    "shared/status.ts":
      "export const statusRowSchema = z.object({\n  cwd: z.string(),\n  spend: z.number(),\n})\nexport const x = 1;\n",
  });
  const problems = statusRowDriftProblems(root);
  const emitted = emittedStatusRowKeys();
  assert.equal(problems.length, 1 + (emitted.length - 1));
  assert.ok(problems.some((p) => p === "statusRowSchema declares spend, which src/paseo does not emit"));
  assert.ok(
    problems.some((p) => p === "src/paseo emits mainRed, which statusRowSchema does not declare"),
  );
});

test("a client file importing node:fs fails the import boundary", () => {
  const root = fixtureRoot({ "client/badge.ts": 'import fs from "node:fs";\nexport const x = fs;\n' });
  const problems = importProblems(root);
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /client\/badge\.ts imports node:fs/);
});

test("a server file importing react fails the import boundary", () => {
  const root = fixtureRoot({ "server/provider.ts": 'import React from "react";\nexport const x = React;\n' });
  const problems = importProblems(root);
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /server\/provider\.ts imports react/);
});

test("a code module at the package root fails the stray-module check", () => {
  const root = fixtureRoot({ "helpers.ts": "export const x = 1;\n" });
  const problems = strayModuleProblems(root);
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /helpers\.ts/);
});

test("a planted document.title in a client file fails the DOM audit", () => {
  const root = fixtureRoot({ "client/panel.ts": "export function t(): void {\n  document.title = \"x\";\n}\n" });
  const problems = domAuditProblems(root);
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /client\/panel\.ts:2: document\./);
});

test("a contract mismatch against src/paseo fails", () => {
  const root = fixtureRoot({ "shared/contract.ts": "export const TUMWATER_CONTRACT = 2;\n" });
  assert.notEqual(contractNumber(root), PASEO_CONTRACT);
});

test("the fixture manifest and package checks pass on a minimal valid fixture", () => {
  const root = fixtureRoot({ "paseo-plugin.json": MANIFEST, "package.json": PKG });
  assert.deepEqual(manifestProblems(root), []);
  assert.deepEqual(packageProblems(root), []);
});
