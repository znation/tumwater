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
import { repoRoot } from "./helpers/repo-root.js";
import { PASEO_CONTRACT } from "../src/paseo/paseo-contract.js";
import { buildStatusRow } from "../src/paseo/paseo-status.js";
import { statusFacts } from "./helpers/paseo-status-facts.js";
import { PASEO_AGENT_TOOLS } from "../src/paseo/paseo-tools.js";
import { PASEO_CONTROL_ACTIONS } from "../src/paseo/paseo-control.js";
import { TEST_NOTIFY_SENT, runTeamControl } from "../paseo-plugin/server/control.js";
import {
  ATTACHMENT_SEARCH_MAX_ITEMS,
  searchAttachments,
  type SearchAttachmentItem,
} from "../paseo-plugin/server/attachments.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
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

/** OVERVIEW.md — the registry listing: it exists, `files` covers it, and it carries none of the
 * install commands the registry validator rejects. */
function overviewProblems(root: string): string[] {
  const problems: string[] = [];
  const file = path.join(root, "OVERVIEW.md");
  if (!fs.existsSync(file)) {
    problems.push("OVERVIEW.md is missing");
    return problems;
  }
  const pkg = readJson(path.join(root, "package.json"));
  const files = Array.isArray(pkg["files"]) ? (pkg["files"] as string[]) : [];
  if (!files.includes("OVERVIEW.md")) problems.push("package.json files does not cover OVERVIEW.md");
  const text = fs.readFileSync(file, "utf8").toLowerCase();
  for (const banned of ["paseo plugin add", "npm install", "npm i "]) {
    if (text.includes(banned)) problems.push(`OVERVIEW.md contains ${JSON.stringify(banned)}`);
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
 * no server and no `node:` built-ins; shared code imports neither side nor a `node:` built-in. */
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
  // shared/ is bundled into both sides, and Paseo refuses a Node module there at install time.
  for (const file of walk(path.join(root, "shared"))) {
    for (const spec of specifiers(file)) {
      if (spec.startsWith("node:") || /(^|\/)(server|client)(\/|$)/u.test(spec)) {
        problems.push(`${path.relative(root, file)} imports ${spec} — shared code cannot`);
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

/** The top-level keys the item schema in `shared/attachments.ts` declares, read as text under
 * the file's pinned convention (one key per line, two spaces of indent). Null when missing. */
function searchItemSchemaKeys(root: string): string[] | null {
  const file = path.join(root, "shared", "attachments.ts");
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, "utf8");
  const start = text.indexOf("export const searchItemSchema = z.object({");
  if (start === -1) return null;
  const end = text.indexOf("\n})", start);
  if (end === -1) return null;
  return [...text.slice(start, end).matchAll(/^ {2}(\w+):/gmu)].map((m) => m[1] ?? "").sort();
}

/** The fields src/paseo/paseo-search.ts's `SearchItem` declares, read as text — the plugin's
 * item schema and the CLI's search answer must not drift. */
function emittedSearchItemKeys(): string[] {
  const text = fs.readFileSync(path.join(ROOT, "src", "paseo", "paseo-search.ts"), "utf8");
  const start = text.indexOf("interface SearchItem {");
  if (start === -1) return [];
  const end = text.indexOf("\n}", start);
  if (end === -1) return [];
  return [...text.slice(start, end).matchAll(/^ {2}(\w+):/gmu)].map((m) => m[1] ?? "").sort();
}

/** Schema-vs-answer key drift for the attachment item schema. */
function searchItemDriftProblems(root: string): string[] {
  const schemaKeys = searchItemSchemaKeys(root);
  if (schemaKeys === null) return [];
  const emitted = emittedSearchItemKeys();
  const problems: string[] = [];
  for (const key of schemaKeys)
    if (!emitted.includes(key)) problems.push(`searchItemSchema declares ${key}, which src/paseo does not emit`);
  for (const key of emitted)
    if (!schemaKeys.includes(key)) problems.push(`src/paseo emits ${key}, which searchItemSchema does not declare`);
  return problems;
}

/** The attachment-source wiring problems: the client registers the descriptor, the descriptor
 * is id `tumwater` and its search names `tumwater.search`, and the server handles that RPC. */
function attachmentWiringProblems(root: string): string[] {
  const problems: string[] = [];
  const client = fs.readFileSync(path.join(root, "index.client.tsx"), "utf8");
  if (!client.includes("addAttachmentSource(attachmentSourceDescriptor)"))
    problems.push("index.client.tsx does not register the attachment source descriptor");
  const shared = fs.readFileSync(path.join(root, "shared", "attachments.ts"), "utf8");
  if (!shared.includes('id: "tumwater"')) problems.push("the attachment source's id is not tumwater");
  if (!shared.includes('name: "tumwater.search"')) problems.push("the search RPC is not named tumwater.search");
  const server = fs.readFileSync(path.join(root, "index.server.ts"), "utf8");
  if (!server.includes("server.handle(tumwaterSearchContract"))
    problems.push("index.server.ts does not handle the tumwater.search contract");
  return problems;
}

/** The action list `shared/control.ts` declares, read as text under the file's pinned convention
 * (one action per line, two spaces of indent). Null when the file or the list is missing. */
function controlActionList(root: string): string[] | null {
  const file = path.join(root, "shared", "control.ts");
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, "utf8");
  const start = text.indexOf("export const TEAM_CONTROL_ACTIONS = [");
  if (start === -1) return null;
  const end = text.indexOf("] as const", start);
  if (end === -1) return null;
  return [...text.slice(start, end).matchAll(/^ {2}"([a-z-]+)",$/gmu)].map((m) => m[1] ?? "");
}

/** Action-list drift (part 5b/13): the panel's actions must equal the CLI's control actions
 * minus `"answer"` — the question cards' own control, not a panel row — plus `"test-notify"`,
 * the panel's own subcommand. A CLI action rename fails this the way a tool rename fails the
 * names check below. */
function controlActionDriftProblems(root: string): string[] {
  const found = controlActionList(root);
  if (found === null) return [];
  const expected = [...PASEO_CONTROL_ACTIONS.filter((action) => action !== "answer"), "test-notify"];
  const matches = found.length === expected.length && found.every((action, i) => action === expected[i]);
  return matches ? [] : [`the control contract's actions are [${found.join(", ")}] — expected [${expected.join(", ")}]`];
}

/** The card schema drift check: each kind's data fields in `shared/cards.ts` must match the
 * fields the corresponding interface in `src/acp/acp-cards.ts` declares. */
function cardSchemaDriftProblems(root: string): string[] {
  const problems: string[] = [];
  const schemaFile = path.join(root, "shared", "cards.ts");
  const acpFile = path.join(ROOT, "src", "acp", "acp-cards.ts");
  if (!fs.existsSync(schemaFile)) return [];
  const schemaText = fs.readFileSync(schemaFile, "utf8");
  const acpText = fs.readFileSync(acpFile, "utf8");

  // Extract schema field names for each kind
  const schemaKinds = [
    { name: "promptCardDataSchema", acpInterface: "PromptCard" },
    { name: "runCardDataSchema", acpInterface: "RunCard" },
    { name: "reviewCardDataSchema", acpInterface: "ReviewCard" },
    { name: "mergeCardDataSchema", acpInterface: "MergeCard" },
    { name: "teamCardDataSchema", acpInterface: "TeamCard" },
    { name: "questionCardDataSchema", acpInterface: "QuestionCard" },
  ];

  for (const { name, acpInterface } of schemaKinds) {
    // Extract schema fields
    const schemaStart = schemaText.indexOf(`export const ${name} = z.object({`);
    if (schemaStart === -1) {
      problems.push(`${name} not found in shared/cards.ts`);
      continue;
    }
    const schemaEnd = schemaText.indexOf("\n});", schemaStart);
    if (schemaEnd === -1) {
      problems.push(`${name} schema block not closed in shared/cards.ts`);
      continue;
    }
    const schemaFields = [...schemaText.slice(schemaStart, schemaEnd).matchAll(/^ {2}(\w+):/gmu)].map((m) => m[1] ?? "").sort();

    // Extract ACP interface data fields
    const interfaceStart = acpText.indexOf(`interface ${acpInterface} {`);
    if (interfaceStart === -1) {
      problems.push(`${acpInterface} interface not found in src/acp/acp-cards.ts`);
      continue;
    }
    const dataStart = acpText.indexOf("data: {", interfaceStart);
    if (dataStart === -1) {
      problems.push(`${acpInterface} has no data field in src/acp/acp-cards.ts`);
      continue;
    }
    // The data block may be single-line (`data: { a: T; b: T };`) or multi-line
    // (`data: {\n    a: T;\n    b: T;\n  };`). Find the matching closing brace.
    let braceCount = 0;
    let dataEnd = -1;
    for (let i = dataStart + 6; i < acpText.length; i++) {
      if (acpText[i] === "{") braceCount++;
      else if (acpText[i] === "}") { braceCount--; if (braceCount === 0) { dataEnd = i; break; } }
    }
    if (dataEnd === -1) {
      problems.push(`${acpInterface} data block not closed in src/acp/acp-cards.ts`);
      continue;
    }
    // `data: {...} & Extras` mixes in another exported interface: its fields count as data too.
    const mixin = /^\s*&\s*(\w+)/u.exec(acpText.slice(dataEnd + 1, acpText.indexOf(";", dataEnd)))?.[1];
    const mixinStart = mixin === undefined ? -1 : acpText.indexOf(`interface ${mixin} {`);
    const mixinBlock =
      mixinStart === -1 ? "" : acpText.slice(mixinStart, acpText.indexOf("\n}", mixinStart));
    const dataBlock = acpText.slice(dataStart + 6, dataEnd) + mixinBlock.slice(mixinBlock.indexOf("{"));
    // Extract field names: match `word:` or `word?:` where the word starts lowercase (field names,
    // not type names like `PromptCardState` or `number`).
    const acpFields = [...dataBlock.matchAll(/(\w+)[?:]/gmu)].map((m) => m[1] ?? "").filter((f) => /^[a-z]/.test(f)).sort();

    // Compare
    for (const field of schemaFields) {
      if (!acpFields.includes(field)) {
        problems.push(`${name} declares ${field}, which ${acpInterface} does not have`);
      }
    }
    for (const field of acpFields) {
      if (!schemaFields.includes(field)) {
        problems.push(`${acpInterface} has ${field}, which ${name} does not declare`);
      }
    }
  }

  return problems;
}

/** The team panel's wiring problems: the server handles the control contract, and the client
 * registers the `tumwater-team` workspace panel and a Command Center item that opens it. */
function teamPanelWiringProblems(root: string): string[] {
  const problems: string[] = [];
  const server = fs.readFileSync(path.join(root, "index.server.ts"), "utf8");
  if (!server.includes("server.handle(tumwaterControlContract"))
    problems.push("index.server.ts does not handle the tumwater.control contract");
  const client = fs.readFileSync(path.join(root, "index.client.tsx"), "utf8");
  if (!client.includes('TEAM_PANEL_ID = "tumwater-team"') || !client.includes("addWorkspacePanel("))
    problems.push("index.client.tsx does not register the tumwater-team workspace panel");
  if (!client.includes("addCommandCenterItem("))
    problems.push("index.client.tsx does not register the Command Center item");
  if (!client.includes("openPanel(TEAM_PANEL_ID)"))
    problems.push("the Command Center item does not open the team panel");
  return problems;
}

/** One well-formed search item with the given id. */
function searchItem(id: string): SearchAttachmentItem {
  return { id, identifier: id, title: id, subtitle: "", url: "file:///repo", text: "body", resourceType: "run" };
}

/** A successful search answer of `count` items numbered from `prefix`. */
function searchAnswer(prefix: string, count: number): { ok: true; value: unknown } {
  return {
    ok: true,
    value: { contract: 1, items: Array.from({ length: count }, (_, i) => searchItem(`${prefix}${i}`)) },
  };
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

test("OVERVIEW.md exists, is in files, and carries no install commands", () => {
  assert.deepEqual(overviewProblems(PLUGIN), []);
});

test("an OVERVIEW.md quoting an install command fails the listing check", () => {
  const root = fixtureRoot({
    "OVERVIEW.md": "Install with npm install -g tumwater, run npm i for deps, or paseo plugin add owner/slug.",
    "package.json": JSON.stringify({ name: "tumwater-paseo", files: ["OVERVIEW.md"] }),
  });
  assert.deepEqual(overviewProblems(root), [
    "OVERVIEW.md contains \"paseo plugin add\"",
    "OVERVIEW.md contains \"npm install\"",
    "OVERVIEW.md contains \"npm i \"",
  ]);
});

test("a missing OVERVIEW.md or one files does not cover fails the listing check", () => {
  const missing = fixtureRoot({ "package.json": JSON.stringify({ files: [] }) });
  assert.deepEqual(overviewProblems(missing), ["OVERVIEW.md is missing"]);
  const uncovered = fixtureRoot({ "OVERVIEW.md": "Runs a tumwater team.", "package.json": JSON.stringify({ files: [] }) });
  assert.deepEqual(overviewProblems(uncovered), ["package.json files does not cover OVERVIEW.md"]);
});

test("no code module sits at the plugin package root outside the two entries", () => {
  assert.deepEqual(strayModuleProblems(PLUGIN), []);
});

test("server code imports no client, react or react-native, and client code no server or node:", () => {
  assert.deepEqual(importProblems(PLUGIN), []);
});

test("every contribution registers synchronously: no RPC handler or hook sits after an await", () => {
  // Paseo snapshots a plugin's contributions when contribute() returns; 0.1.0/0.1.1 registered the
  // RPCs after the async start handshake and the app got "does not contribute RPC tumwater.status".
  // (The usage source is the exception: Paseo 0.18.2 rejects it during contribute.)
  const source = fs.readFileSync(path.join(PLUGIN, "index.server.ts"), "utf8");
  const handshakeAt = source.indexOf("async function handshake");
  assert.ok(handshakeAt > 0, "the handshake function exists");
  const handshakeBody = source.slice(handshakeAt);
  for (const call of ["server.handle(", "server.addHook(", "registerWorktreeCopyHook("]) {
    assert.ok(!handshakeBody.includes(call), `${call} must not be called from the async handshake`);
  }
  const contributeBody = source.slice(source.indexOf("export default function contribute"), source.indexOf("function buildCheckoutEnv"));
  assert.ok(
    contributeBody.indexOf("registerContributions(") < contributeBody.indexOf("void handshake("),
    "contributions register before the handshake starts",
  );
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

test("the attachment item schema's keys equal the fields src/paseo's SearchItem declares", () => {
  assert.deepEqual(searchItemDriftProblems(PLUGIN), []);
});

test("the plugin registers the tumwater attachment source and handles its search RPC", () => {
  assert.deepEqual(attachmentWiringProblems(PLUGIN), []);
});

test("an attachment source without id tumwater fails the wiring check", () => {
  const root = fixtureRoot({
    "index.client.tsx": "client.addAttachmentSource(attachmentSourceDescriptor);\n",
    "shared/attachments.ts": 'export const d = { id: "other", search: { name: "tumwater.search" } };\n',
    "index.server.ts": "server.handle(tumwaterSearchContract, handler);\n",
  });
  const problems = attachmentWiringProblems(root);
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /id is not tumwater/);
});

test("the search handler merges every checkout's items under the ten-item cap", async () => {
  const asked: string[][] = [];
  const result = await searchAttachments({ query: "bugfix 812" }, {
    run: async (args) => {
      asked.push([...args]);
      return args[5] === "/repo-a" ? searchAnswer("a", 6) : searchAnswer("b", 6);
    },
    cwds: () => ["/repo-a", "/repo-b"],
  });
  assert.equal(result.items.length, ATTACHMENT_SEARCH_MAX_ITEMS);
  assert.equal(result.items[0]?.id, "a0");
  assert.equal(result.items[9]?.id, "b3");
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[0], ["paseo", "search", "--query", "bugfix 812", "--cwd", "/repo-a"]);
});

test("a checkout whose search fails contributes no items and the search still answers", async () => {
  const result = await searchAttachments({ query: "question 3" }, {
    run: async (args) =>
      args[5] === "/repo-a" ? { ok: false, message: "search failed" } : searchAnswer("ok", 3),
    cwds: () => ["/repo-a", "/repo-b"],
  });
  assert.deepEqual(
    result.items.map((item) => item.id),
    ["ok0", "ok1", "ok2"],
  );
});

test("the search handler drops malformed answers and items without a throw", async () => {
  const result = await searchAttachments({ query: "q" }, {
    run: async (args) => {
      if (args[5] === "/bad-shape") return { ok: true, value: { contract: 1, items: "nope" } };
      if (args[5] === "/bad-item") return { ok: true, value: { contract: 1, items: [{ id: "x", text: "t" }] } };
      return searchAnswer("good", 2);
    },
    cwds: () => ["/bad-shape", "/bad-item", "/good"],
  });
  assert.deepEqual(
    result.items.map((item) => item.id),
    ["good0", "good1"],
  );
});

test("the search stops querying checkouts once the ten-item cap is full", async () => {
  const asked: string[][] = [];
  const result = await searchAttachments({ query: "q" }, {
    run: async (args) => {
      asked.push([...args]);
      return searchAnswer(args[5] === "/repo-a" ? "a" : "b", 6);
    },
    cwds: () => ["/repo-a", "/repo-b", "/repo-c"],
  });
  assert.equal(result.items.length, ATTACHMENT_SEARCH_MAX_ITEMS);
  assert.equal(result.items[9]?.id, "b3");
  // The third checkout is never asked: the cap is checked before each query, not only inside one.
  assert.deepEqual(
    asked.map((args) => args[5]),
    ["/repo-a", "/repo-b"],
  );
});

test("an answer whose value is null or not an object contributes nothing", async () => {
  const result = await searchAttachments({ query: "q" }, {
    run: async (args) => {
      if (args[5] === "/null") return { ok: true, value: null };
      if (args[5] === "/text") return { ok: true, value: "not a document" };
      return searchAnswer("good", 1);
    },
    cwds: () => ["/null", "/text", "/good"],
  });
  assert.deepEqual(
    result.items.map((item) => item.id),
    ["good0"],
  );
});

test("null and non-object entries inside a search answer's items are skipped", async () => {
  const result = await searchAttachments({ query: "q" }, {
    run: async () => ({ ok: true, value: { contract: 1, items: [null, 7, "x", searchItem("good")] } }),
    cwds: () => ["/mixed"],
  });
  assert.deepEqual(
    result.items.map((item) => item.id),
    ["good"],
  );
});

test("a schema key src/paseo does not emit, or one it misses, fails the attachment drift check", () => {
  const root = fixtureRoot({
    "shared/attachments.ts":
      "export const searchItemSchema = z.object({\n  id: z.string(),\n  spend: z.number(),\n})\n",
  });
  const problems = searchItemDriftProblems(root);
  assert.equal(problems.length, 1 + (emittedSearchItemKeys().length - 1));
  assert.ok(problems.some((p) => p === "searchItemSchema declares spend, which src/paseo does not emit"));
  assert.ok(problems.some((p) => p === "src/paseo emits title, which searchItemSchema does not declare"));
});

test("the control contract's actions equal PASEO_CONTROL_ACTIONS plus test-notify", () => {
  assert.deepEqual(controlActionDriftProblems(PLUGIN), []);
});

test("a control action the CLI does not run fails the drift check", () => {
  const root = fixtureRoot({
    "shared/control.ts":
      'export const TEAM_CONTROL_ACTIONS = [\n  "pause",\n  "resume",\n  "halt",\n  "stop",\n  "test-notify",\n] as const;\n',
  });
  const problems = controlActionDriftProblems(root);
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /\[pause, resume, halt, stop, test-notify\]/);
});

test("each card schema's fields match the ACP card interface it mirrors", () => {
  assert.deepEqual(cardSchemaDriftProblems(PLUGIN), []);
});

test("a card schema field the ACP interface does not have fails the drift check", () => {
  const root = fixtureRoot({
    "shared/cards.ts":
      "import { z } from 'zod';\n" +
      "export const promptCardDataSchema = z.object({\n" +
      "  state: z.string(),\n" +
      "  bogusField: z.string(),\n" +
      "});\n" +
      "export const runCardDataSchema = z.object({\n" +
      "  source: z.string(),\n" +
      "  run: z.number(),\n" +
      "  state: z.string(),\n" +
      "});\n" +
      "export const reviewCardDataSchema = z.object({\n" +
      "  verdict: z.string(),\n" +
      "  reasons: z.array(z.string()),\n" +
      "});\n" +
      "export const mergeCardDataSchema = z.object({\n" +
      "  sha: z.string(),\n" +
      "  role: z.string(),\n" +
      "  ts: z.number(),\n" +
      "});\n" +
      "export const teamCardDataSchema = z.object({\n" +
      "  state: z.string(),\n" +
      "  sentence: z.string(),\n" +
      "});\n" +
      "export const questionCardDataSchema = z.object({\n" +
      "  number: z.number(),\n" +
      "  title: z.string(),\n" +
      "  asker: z.string(),\n" +
      "  answered: z.boolean(),\n" +
      "});\n",
  });
  const problems = cardSchemaDriftProblems(root);
  assert.ok(problems.length > 0);
  assert.ok(problems.some((p) => p.includes("bogusField")));
});

test("the plugin registers the team panel, its Command Center item and the control RPC", () => {
  assert.deepEqual(teamPanelWiringProblems(PLUGIN), []);
});

test("the control call runs `paseo control` and keeps the CLI's message", async () => {
  const asked: string[][] = [];
  const answer = await runTeamControl("pause", "/repo", async (args) => {
    asked.push([...args]);
    return { ok: true, value: { contract: 1, ok: true, message: "team paused — roles start no new runs" } };
  });
  assert.deepEqual(asked[0], ["paseo", "control", "--cwd", "/repo", "--action", "pause"]);
  assert.deepEqual(answer, { ok: true, message: "team paused — roles start no new runs" });
});

test("test-notify runs its own subcommand and the answer carries the panel's sentence", async () => {
  const asked: string[][] = [];
  const answer = await runTeamControl("test-notify", "/repo", async (args) => {
    asked.push([...args]);
    return { ok: true, value: { contract: 1, ok: true, ts: "2026-12-07T00:00:00.000Z" } };
  });
  assert.deepEqual(asked[0], ["paseo", "test-notify", "--cwd", "/repo"]);
  assert.deepEqual(answer, { ok: true, message: TEST_NOTIFY_SENT });
});

test("a failed control call maps to ok false with the CLI's message", async () => {
  const answer = await runTeamControl("stop", "/repo", async () => ({
    ok: false as const,
    message: "the orchestrator exited before the stop signal arrived — nothing is running",
  }));
  assert.equal(answer.ok, false);
  assert.match(answer.message, /nothing is running/);
});

test("a refusal and a malformed answer come back as ok false without a throw", async () => {
  const refused = await runTeamControl("stop", "/repo", async () => ({
    ok: true as const,
    value: { contract: 1, ok: false, message: "no team is running here" },
  }));
  assert.deepEqual(refused, { ok: false, message: "no team is running here" });
  const malformed = await runTeamControl("pause", "/repo", async () => ({ ok: true as const, value: "nope" }));
  assert.equal(malformed.ok, false);
  const messageless = await runTeamControl("pause", "/repo", async () => ({
    ok: true as const,
    value: { contract: 1, ok: true },
  }));
  assert.equal(messageless.ok, false);
});

test("an answer whose ok is neither true nor false-with-message reads as the plugin's disagreement", async () => {
  const missing = await runTeamControl("pause", "/repo", async () => ({
    ok: true as const,
    value: { contract: 1 },
  }));
  assert.equal(missing.ok, false);
  assert.match(missing.message, /does not understand/);
  const truthy = await runTeamControl("stop", "/repo", async () => ({
    ok: true as const,
    value: { contract: 1, ok: "yes" },
  }));
  assert.equal(truthy.ok, false);
  assert.match(truthy.message, /does not understand/);
  const messagelessRefusal = await runTeamControl("wake", "/repo", async () => ({
    ok: true as const,
    value: { contract: 1, ok: false },
  }));
  assert.equal(messagelessRefusal.ok, false);
  assert.match(messagelessRefusal.message, /does not understand/);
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

test("a shared file importing node:fs fails the import boundary (Paseo's shared bundle refuses it)", () => {
  const root = fixtureRoot({ "shared/doc.ts": 'import fs from "node:fs";\nexport const x = fs;\n' });
  const problems = importProblems(root);
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /shared\/doc\.ts imports node:fs/);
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
