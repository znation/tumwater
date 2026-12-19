// The dashboard client's ask paths joined to the route table's METHOD-path lookup keys they
// implement — one static set-check over the served script's text and buildGuiRoutes' keys.
// The client asks by path — getJson(path) for a GET, postJson/postSetting/postAction for a
// POST — and startGui dispatches on the `${req.method} ${pathname}` lookup key, answering a
// miss with a plain-text 404. The two sides agree by hand today: 75 of the table's 80 path
// names carry a client ask literal, and the two open-prefix builders — `"/api/" + resource`
// (reportEndpoint) and `"/api/salvage-" + action` (salvageClick) — build the three API keys
// no literal names. No test compared the client's ask set with the table's key set: a rename
// of any ask the piecemeal pins miss — a composer or settings rig's recorded deep-equal, or
// a server fire — shipped green while the dashboard's control 404ed at runtime, because the
// client's payload rigs inject postJson/getJson and never see the table. This file extracts,
// over GUI_CLIENT_JS (the served script) and buildGuiRoutes' keys: every quoted `"/api/…"`
// literal (query stripped), both builders' concatenation shapes with their token call sites,
// and every direct getJson/postJson/postSetting/postAction call site with a quoted path —
// then asserts each resolves to a table key under the method its call shape uses. Static
// analysis in-process: no server, no DOM, no directory read — the table is closures over a
// root string that no criterion runs a handler on. It edits no src and no existing test file.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_JS } from "../src/ui/gui/gui-client.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";

/** The quoted-literal shape: a `"` then /api/ then path characters. The character class
 * stops at `?` and anything else, so query-carrying literals like "/api/run?role=" extract
 * as their bare path — the query is already stripped at extraction time. */
const LITERAL_RE = /"\/api\/[A-Za-z0-9/_-]*/g;

/** The two open prefixes the literal set holds but no key names: reportEndpoint's
 * `"/api/" + resource` and salvageClick's `"/api/salvage-" + action`. Criterion 2 resolves
 * the tokens they build; criteria 1 and 3 except them. */
const OPEN_PREFIXES = new Set(["/api/", "/api/salvage-"]);

function countOccurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

/** Every distinct quoted "/api/…" literal in the served script, quotes stripped. */
function quotedLiterals(): string[] {
  const seen = new Set<string>();
  for (const m of GUI_CLIENT_JS.matchAll(LITERAL_RE)) seen.add(m[0].slice(1));
  return [...seen];
}

/** The route table's keys. The root is a string no handler ever runs on — every handler is
 * a closure over it, and building the table reads nothing from the directory. */
function routeKeys(): string[] {
  return Object.keys(buildGuiRoutes("/tmp/tumwater-routes-contract-root", null));
}

test("every quoted ask literal in the served script resolves to a route-table key", () => {
  const paths = new Set(routeKeys().map((key) => key.slice(key.indexOf(" ") + 1)));
  const literals = quotedLiterals().filter((lit) => !OPEN_PREFIXES.has(lit));
  assert.ok(literals.length > 0, "the served script quotes no \"/api/…\" ask literal at all");
  for (const lit of literals) {
    assert.ok(
      paths.has(lit),
      `quoted ask literal "${lit}" names no path of any route-table key`
    );
  }
});

test("the two open-prefix builders still build real keys", () => {
  // The served text still holds both concatenation shapes — exactly where reportEndpoint's
  // two branches and salvageClick's one post build a path from a token.
  assert.equal(
    countOccurrences(GUI_CLIENT_JS, '"/api/" + resource'),
    2,
    'reportEndpoint\'s `"/api/" + resource` shape is gone or duplicated'
  );
  assert.equal(
    countOccurrences(GUI_CLIENT_JS, '"/api/salvage-" + action'),
    1,
    'salvageClick\'s `"/api/salvage-" + action` shape is gone or duplicated'
  );
  // Their token call sites: the tokens the script passes name real table keys.
  const reportTokens = [...GUI_CLIENT_JS.matchAll(/reportEndpoint\("([A-Za-z0-9_-]+)"/g)].map(
    (m) => m[1]
  );
  const salvageTokens = [...GUI_CLIENT_JS.matchAll(/salvageClick\("([A-Za-z0-9_-]+)"/g)].map(
    (m) => m[1]
  );
  assert.deepEqual(
    [...reportTokens].sort(),
    ["failures", "report"],
    "reportEndpoint's token call sites changed"
  );
  assert.deepEqual(
    [...salvageTokens].sort(),
    ["apply", "drop"],
    "salvageClick's token call sites changed"
  );
  const keys = new Set(routeKeys());
  for (const token of reportTokens) {
    assert.ok(
      keys.has(`GET /api/${token}`),
      `reportEndpoint("${token}") builds GET /api/${token}, which the table lacks`
    );
  }
  for (const token of salvageTokens) {
    assert.ok(
      keys.has(`POST /api/salvage-${token}`),
      `salvageClick("${token}") builds POST /api/salvage-${token}, which the table lacks`
    );
  }
});

test("direct-literal asks carry the method the table registered", () => {
  const keys = routeKeys();
  const getPaths = new Set(
    keys.filter((k) => k.startsWith("GET ")).map((k) => k.slice("GET ".length))
  );
  const postPaths = new Set(
    keys.filter((k) => k.startsWith("POST ")).map((k) => k.slice("POST ".length))
  );
  const calls = [...GUI_CLIENT_JS.matchAll(
    /(getJson|postJson|postSetting|postAction)\(\s*"(\/api\/[A-Za-z0-9/_-]*)/g
  )].map((m) => ({ fn: m[1]!, path: m[2]! }));
  assert.ok(calls.length > 0, "the served script holds no direct-literal ask call site");
  let checked = 0;
  for (const call of calls) {
    if (OPEN_PREFIXES.has(call.path)) continue; // the salvageClick builder's own postSetting
    checked++;
    const method = call.fn === "getJson" ? "GET" : "POST";
    const want = call.fn === "getJson" ? getPaths : postPaths;
    assert.ok(
      want.has(call.path),
      `${call.fn}("${call.path}") asks ${method} but the table holds no "${method} ${call.path}"`
    );
  }
  assert.ok(checked > 0, "every direct-literal call site was an open-prefix builder");
});
