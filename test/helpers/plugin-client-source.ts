/** The rig that executes the plugin's client JSX under the main suite: `client/badges.tsx`,
 * `client/cards.tsx` and `client/team-panel.tsx` and their chains import react,
 * react-jsx-runtime, react-native,
 * @tanstack/react-query and the SDK's client hooks — none of which the root package holds
 * (Budgets), and none of which node's type stripping can read (JSX). So this helper compiles
 * the chain with the typescript API (the pattern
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
 * Readers: test/paseo-plugin-client-badges.test.ts, test/paseo-plugin-client-cards.test.ts
 * and test/paseo-plugin-client-team-panel.test.ts.
 * The fakes are not a React runtime: `useState` keeps its slots on the fixture across a test's
 * re-invocations of one component (the `beginClientRender` pass), so a fired handler's writes are
 * what the next call reads — the rig proves the flow, not reconciliation. */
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

/** The chain the client components need, keyed by plugin-relative source path. `logic.ts` is
 * pure (no imports); `shared/status.ts`, `shared/cards.ts` and `shared/control.ts` import zod
 * and the real SDK — all resolved by the schema-source hook's rules once compiled next to them. */
const CHAIN: ReadonlyArray<[string, string]> = [
  ["client/badges.tsx", "client/badges.js"],
  ["client/cards.tsx", "client/cards.js"],
  ["client/team-panel.tsx", "client/team-panel.js"],
  ["client/logic.ts", "client/logic.js"],
  ["shared/status.ts", "shared/status.js"],
  ["shared/cards.ts", "shared/cards.js"],
  ["shared/control.ts", "shared/control.js"],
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
  /** What the fake useWorkspace answers, by workspaceId — null is the SDK's not-found. */
  workspaces: Map<string, { directory: string | null } | null | undefined>;
  /** Every agentId the fake useAgent was asked for, in call order. */
  agentLookups: string[];
  /** What the fake useAgent answers, by agentId — null is the SDK's not-found. */
  agents: Map<string, { workspaceId: string } | null | undefined>;
  /** Every toast the fake useToast fired, in call order: show carries its options. */
  toasts: Array<{ kind: "show" | "error"; message: string; options?: unknown }>;
  /** How many times the fake useQuery's refetch was called. */
  refetchCount: number;
  /** The `useState` slots of the render in flight, by hook index. */
  stateSlots: Record<number, unknown>;
  /** The `useState` hook index of the render in flight; `beginClientRender` restarts it at 0. */
  stateIndex: number;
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
  agentLookups: [],
  agents: new Map(),
  toasts: [],
  refetchCount: 0,
  stateSlots: {},
  stateIndex: 0,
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
  clientFixture.agentLookups.length = 0;
  clientFixture.agents = new Map();
  clientFixture.toasts.length = 0;
  clientFixture.refetchCount = 0;
  clientFixture.stateSlots = {};
  clientFixture.stateIndex = 0;
  clientFixture.statusData = undefined;
  clientFixture.rpcResult = undefined;
}

(globalThis as Record<string, unknown>).__tumwaterClientFixture = clientFixture;

/** Starts a fresh hook-index pass for the next direct component call: the fake `useState` hands
 * out slots 0.. again, keeping what the previous call's handlers wrote, so a re-invocation reads
 * the state a fired handler left. Tests call it before each render and each re-render. */
export function beginClientRender(): void {
  clientFixture.stateIndex = 0;
}

/** The fake modules, each a plain script exposing its names through a trailing `export { … }`
 * list (the shape the plugin's exports scan expects of template-literal module sources). The
 * fakes are plain functions: useMemo runs its factory, useQuery answers from the fixture's
 * seeded `statusData` without running the queryFn (tests await the captured queryFn themselves),
 * the UI components are identity markers recorded on the fixture, and useToast records its calls
 * on the fixture. */
const FAKES: ReadonlyMap<string, string> = new Map([
  [
    "react",
    `function useMemo(factory) { return factory(); }
const fixture = globalThis.__tumwaterClientFixture;
function useState(initial) {
  const slot = fixture.stateIndex++;
  if (!(slot in fixture.stateSlots))
    fixture.stateSlots[slot] = typeof initial === "function" ? initial() : initial;
  function setState(value) {
    fixture.stateSlots[slot] =
      typeof value === "function" ? value(fixture.stateSlots[slot]) : value;
  }
  return [fixture.stateSlots[slot], setState];
}
export { useMemo, useState };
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
  return {
    data: fixture.statusData,
    isLoading: fixture.statusData === undefined,
    isPending: fixture.statusData === undefined,
    error: undefined,
    refetch: function () { fixture.refetchCount++; },
  };
}
export { useQuery };
`,
  ],
  [
    "react-native",
    `const fixture = globalThis.__tumwaterClientFixture;
function View(props) { return props; }
function Text(props) { return props; }
function Pressable(props) { return props; }
fixture.markers.view = View;
fixture.markers.text = Text;
fixture.markers.pressable = Pressable;
export { View, Text, Pressable };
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
function useAgent(agentId) {
  const fixture = globalThis.__tumwaterClientFixture;
  fixture.agentLookups.push(agentId);
  return fixture.agents.get(agentId);
}
export { useRpc, useWorkspace, useAgent };
`,
  ],
  [
    "@getpaseo/plugin/client/ui",
    `const fixture = globalThis.__tumwaterClientFixture;
function WorkspaceRowBadge(props) { return props; }
function Icon(props) { return props; }
function TextInput(props) { return props; }
function Loading(props) { return props; }
function ScrollView(props) { return props; }
function SettingsAction(props) { return props; }
function SettingsCard(props) { return props; }
function SettingsSection(props) { return props; }
function Modal(props) { return props; }
Modal.Content = function ModalContent(props) { return props; };
function useToast() {
  return {
    show: function (message, options) { fixture.toasts.push({ kind: "show", message, options }); },
    error: function (message) { fixture.toasts.push({ kind: "error", message }); },
  };
}
fixture.markers.workspaceRowBadge = WorkspaceRowBadge;
fixture.markers.icon = Icon;
fixture.markers.textInput = TextInput;
fixture.markers.loading = Loading;
fixture.markers.scrollView = ScrollView;
fixture.markers.settingsAction = SettingsAction;
fixture.markers.settingsCard = SettingsCard;
fixture.markers.settingsSection = SettingsSection;
fixture.markers.modal = Modal;
fixture.markers.modalContent = Modal.Content;
export { WorkspaceRowBadge, Icon, TextInput, Loading, Modal, ScrollView, SettingsAction, SettingsCard, SettingsSection, useToast };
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
  cards: {
    PromptCard: (props: CardProps) => unknown;
    RunCard: (props: CardProps) => unknown;
    ReviewCard: (props: CardProps) => unknown;
    MergeCard: (props: CardProps) => unknown;
    TeamCard: (props: CardProps) => unknown;
    QuestionCard: (props: CardProps & { agentId: string }) => unknown;
  };
  teamPanel: {
    TumwaterTeamPanel: (props: Record<string, unknown>) => unknown;
  };
  status: { tumwaterStatusContract: unknown };
  cardsShared: { tumwaterAnswerContract: unknown };
}

/** The props every timeline card renderer reads: the theme and the item whose data the schema
 * describes; the question card also reads `agentId` (typed at its own signature). */
interface CardProps {
  theme: unknown;
  item: { data: unknown };
}

/** Loads the compiled client chain, or undefined when the plugin's deps are absent (the
 * condition `pluginSchemaSkip` names). Call `resetClientFixture` between tests. */
export async function loadClientModules(): Promise<ClientModules | undefined> {
  if (pluginSchemaSkip) return undefined;
  const badge = (await import(
    pathToFileURL(path.join(SCRATCH, "client", "badges.js")).href
  )) as ClientModules["badge"];
  const cards = (await import(
    pathToFileURL(path.join(SCRATCH, "client", "cards.js")).href
  )) as ClientModules["cards"];
  const teamPanel = (await import(
    pathToFileURL(path.join(SCRATCH, "client", "team-panel.js")).href
  )) as ClientModules["teamPanel"];
  const status = (await import(
    pathToFileURL(path.join(SCRATCH, "shared", "status.js")).href
  )) as ClientModules["status"];
  const cardsShared = (await import(
    pathToFileURL(path.join(SCRATCH, "shared", "cards.js")).href
  )) as ClientModules["cardsShared"];
  return { badge, cards, teamPanel, status, cardsShared };
}

/** The scratch dir, for the tests' `after` hook to remove. */
export const clientScratchDir = SCRATCH;
