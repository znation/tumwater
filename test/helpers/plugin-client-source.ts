/** The rig that executes the plugin's client JSX under the main suite: `client/badges.tsx` and
 * its chain import react, react-jsx-runtime, @tanstack/react-query and the SDK's client hooks —
 * none of which the root package holds (Budgets), and none of which node's type stripping can
 * read (JSX). So this helper compiles the chain with the typescript API (the pattern
 * test/vocabulary.test.ts and friends already use) into a scratch dir under the OS temp dir,
 * mirroring the plugin's `client/` and `shared/` layout so the emitted relative `.js` specifiers
 * resolve between the compiled files, and registers a resolve hook that maps the bare client
 * specifiers to data:-URL fakes reading a shared fixture on globalThis. The fakes are functions,
 * not renders: the component is invoked directly and its returned element tree (plain objects
 * from the fake jsx runtime) is what the tests assert.
 *
 * Inertness and ordering: the hook is registered after test/helpers/plugin-schema-source.ts's
 * (last-registered runs first) and only intercepts when the importer sits inside this helper's
 * scratch dir, so no other test's resolutions change. `zod` and the real `@getpaseo/plugin`
 * (which the compiled `shared/status.ts` imports as values) fall through to that helper's hook,
 * which re-resolves them under paseo-plugin/node_modules; where those deps are absent — the
 * check's checkouts — `pluginSchemaSkip` reads as the skip reason and `loadClientModules` as
 * undefined, so the checks skip instead of failing. The scratch dir is removed by the tests'
 * `after` hook; nothing is written inside the repo.
 * Readers: test/paseo-plugin-client-badges.test.ts. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { registerHooks } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import ts from "typescript";
import { pluginSchemaSkip } from "./plugin-schema-source.js";
import { repoRoot } from "./repo-root.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
/** The scratch dir the compiled chain loads from, realpath'd so the hook's parentURL gate
 * matches what node reports for macOS temp paths (/var is a symlink of /private/var). */
const SCRATCH = fs.realpathSync(
  fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "tumwater-plugin-client-")),
);

/** The chain the row-badge component needs, keyed by plugin-relative source path. `logic.ts` is
 * pure (no imports) and `shared/status.ts` imports zod and the real SDK — both resolved by the
 * schema-source hook's rules once compiled next to them. */
const CHAIN: ReadonlyArray<[string, string]> = [
  ["client/badges.tsx", "client/badges.js"],
  ["client/logic.ts", "client/logic.js"],
  ["shared/status.ts", "shared/status.js"],
];

for (const [from, to] of CHAIN) {
  const source = fs.readFileSync(path.join(ROOT, "paseo-plugin", from), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const dest = path.join(SCRATCH, to);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, outputText);
}

/** What the tests seed and observe: the fake hooks read and write this one object. */
interface ClientFixture {
  /** Every options object the fake useQuery was called with, in call order. */
  queries: Array<{
    queryKey: unknown[];
    queryFn: () => Promise<unknown>;
    refetchInterval?: number;
  }>;
  /** Every contract handed to the fake useRpc, in call order. */
  contracts: unknown[];
  /** Every params object the fake RPC invoke received, in call order. */
  rpcCalls: unknown[];
  /** Every workspaceId the fake useWorkspace was asked for, in call order. */
  workspaceLookups: string[];
  /** What the fake useWorkspace answers, by workspaceId. */
  workspaces: Map<string, { directory: string | null } | undefined>;
  /** What the fake useQuery reports as `data` — undefined is the loading state. */
  statusData: unknown;
  /** What the fake RPC invoke resolves to. */
  rpcResult: unknown;
  /** The fake modules' component functions, so tests can pin element types by identity. */
  markers: Record<string, unknown>;
}

export const clientFixture: ClientFixture = {
  queries: [],
  contracts: [],
  rpcCalls: [],
  workspaceLookups: [],
  workspaces: new Map(),
  statusData: undefined,
  rpcResult: undefined,
  markers: {},
};

/** Clears the fixture between tests: fresh arrays and map, no seeded data. */
export function resetClientFixture(): void {
  clientFixture.queries.length = 0;
  clientFixture.contracts.length = 0;
  clientFixture.rpcCalls.length = 0;
  clientFixture.workspaceLookups.length = 0;
  clientFixture.workspaces = new Map();
  clientFixture.statusData = undefined;
  clientFixture.rpcResult = undefined;
}

(globalThis as Record<string, unknown>).__tumwaterClientFixture = clientFixture;

/** The fake modules, each a plain script exposing its names through a trailing `export { … }`
 * list (the shape the plugin's exports scan expects of template-literal module sources). The
 * fakes are plain functions: useMemo runs its factory, useQuery answers from the fixture's
 * seeded `statusData` without running the queryFn (tests await the captured queryFn themselves),
 * and the UI components are identity markers recorded on the fixture. */
const FAKES: ReadonlyMap<string, string> = new Map([
  [
    "react",
    `function useMemo(factory) { return factory(); }
export { useMemo };
`,
  ],
  [
    "react/jsx-runtime",
    `const fixture = globalThis.__tumwaterClientFixture;
const Fragment = Symbol("fragment");
fixture.markers.fragment = Fragment;
function jsx(type, props, key) { return { type, props, key }; }
function jsxs(type, props, key) { return { type, props, key }; }
function jsxDEV(type, props, key) { return { type, props, key }; }
export { Fragment, jsx, jsxs, jsxDEV };
`,
  ],
  [
    "@tanstack/react-query",
    `function useQuery(options) {
  const fixture = globalThis.__tumwaterClientFixture;
  fixture.queries.push(options);
  return { data: fixture.statusData, isLoading: fixture.statusData === undefined, error: undefined, refetch: function () {} };
}
export { useQuery };
`,
  ],
  [
    "@getpaseo/plugin/client",
    `function useRpc(contract) {
  const fixture = globalThis.__tumwaterClientFixture;
  fixture.contracts.push(contract);
  return function invoke(params) {
    fixture.rpcCalls.push(params);
    return fixture.rpcResult;
  };
}
function useWorkspace(workspaceId) {
  const fixture = globalThis.__tumwaterClientFixture;
  fixture.workspaceLookups.push(workspaceId);
  return fixture.workspaces.get(workspaceId);
}
export { useRpc, useWorkspace };
`,
  ],
  [
    "@getpaseo/plugin/client/ui",
    `const fixture = globalThis.__tumwaterClientFixture;
function WorkspaceRowBadge(props) { return props; }
fixture.markers.workspaceRowBadge = WorkspaceRowBadge;
export { WorkspaceRowBadge };
`,
  ],
]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL;
    if (
      typeof parent === "string" &&
      parent.startsWith("file:") &&
      fileURLToPath(parent).startsWith(SCRATCH + path.sep)
    ) {
      const fake = FAKES.get(specifier);
      if (fake !== undefined)
        return { url: `data:text/javascript,${encodeURIComponent(fake)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

/** The compiled client modules' shapes, pinned by hand: the import specifiers are computed, so
 * tsc types them `any`. */
interface ClientModules {
  badge: {
    TumwaterRowBadge: (props: { workspaceId: string }) => unknown;
  };
  status: { tumwaterStatusContract: unknown };
}

/** Loads the compiled row-badge chain, or undefined when the plugin's deps are absent (the
 * condition `pluginSchemaSkip` names). Call `resetClientFixture` between tests. */
export async function loadClientModules(): Promise<ClientModules | undefined> {
  if (pluginSchemaSkip) return undefined;
  const badge = (await import(
    pathToFileURL(path.join(SCRATCH, "client", "badges.js")).href
  )) as ClientModules["badge"];
  const status = (await import(
    pathToFileURL(path.join(SCRATCH, "shared", "status.js")).href
  )) as ClientModules["status"];
  return { badge, status };
}

/** The scratch dir, for the tests' `after` hook to remove. */
export const clientScratchDir = SCRATCH;
