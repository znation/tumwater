/** The row badge's join to the SDK contracts: `TumwaterRowBadge` (paseo-plugin/client/badges.tsx)
 * is the only untested surface of the plugin client left — its pure half (client/logic.ts) is
 * pinned by test/paseo-plugin-client-logic.test.ts, but nothing executed the component itself.
 * This file drives the component directly through the compile-and-fake rig in
 * test/helpers/plugin-client-source.ts and pins what the component promises its callers and the
 * design (plans/paseo-plugin.md "Status at a glance"): the workspaceId reaches useWorkspace, the
 * status query is keyed on the workspace directory and polls every 10 s, the RPC goes to the
 * `tumwater.status` contract with that directory among the cwds, and the rendered tree is the
 * SDK's WorkspaceRowBadge per badge — Lucide PascalCase icons (the logic.ts contract, pinned by
 * its own tests; the join here is that the component routes badge.icon through it), the badge's
 * own label/tone/accessibilityLabel passed through untouched, and each line keyed by icon and
 * index. The null arms — no workspace, no data yet, a `none` row, no matching row — render
 * nothing, and the empty-cwds queryFn answers `{ rows: [] }` without an RPC.
 *
 * Where the plugin's deps are absent — the check's checkouts — the tests skip, as every
 * plugin-source check does (the rig helper's doc explains the gate). */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { pluginSchemaSkip } from "./helpers/plugin-schema-source.js";
import {
  clientFixture,
  clientScratchDir,
  loadClientModules,
  resetClientFixture,
} from "./helpers/plugin-client-source.js";

const modules = await loadClientModules();

/** One element of the fake jsx runtime's output: the type, the props, and the key the transform
 * passes as jsx()'s third argument (React keeps it on the element, not in props). */
interface FakeElement {
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
  key?: unknown;
}

const DIRECTORY = "/work/checkout";
const WORKSPACE_ID = "ws-1";

/** The two badges a running row carries, as src/paseo's status sends them: kebab-case Lucide
 * names, the tone vocabulary the row schema allows. */
const AHEAD_BADGE = {
  icon: "git-branch",
  label: "2 ahead",
  tone: "info",
  accessibilityLabel: "main is 2 commits ahead",
};
const SPEND_BADGE = {
  icon: "dollar-sign",
  label: "$0.42 today",
  tone: "success",
  accessibilityLabel: "spent 0.42 US dollars today",
};

/** A full status row in the shape statusRowSchema describes, for the directory above. */
function seedRow(overrides: { state?: string; cwd?: string } = {}): Record<string, unknown> {
  return {
    cwd: overrides.cwd ?? DIRECTORY,
    toplevel: null,
    state: overrides.state ?? "running",
    branch: "main",
    paused: false,
    questions: 0,
    mainRed: false,
    budget: { spentUsd: 0.42, capUsd: 5, resetsAt: 0 },
    dashboardUrl: "http://127.0.0.1:7180",
    badges: [AHEAD_BADGE, SPEND_BADGE],
    usage: { windows: [], balances: [], details: [] },
    ...overrides,
  };
}

/** Renders the component with the fixture seeded, and returns its output. */
function render(seeded: {
  workspace?: { directory: string | null };
  statusData?: unknown;
  rpcResult?: unknown;
}): unknown {
  resetClientFixture();
  if (seeded.workspace !== undefined) clientFixture.workspaces.set(WORKSPACE_ID, seeded.workspace);
  if (seeded.statusData !== undefined) clientFixture.statusData = seeded.statusData;
  if (seeded.rpcResult !== undefined) clientFixture.rpcResult = seeded.rpcResult;
  assert.ok(modules, "the plugin client modules load");
  return modules.badge.TumwaterRowBadge({ workspaceId: WORKSPACE_ID });
}

test.after(() => {
  fs.rmSync(clientScratchDir, { recursive: true, force: true });
});

test(
  "the row's badges render as WorkspaceRowBadge lines, icons in Lucide PascalCase, keyed by icon and index",
  { skip: pluginSchemaSkip },
  () => {
    assert.ok(modules, "the plugin client modules load");
    const row = seedRow();
    const out = render({ workspace: { directory: DIRECTORY }, statusData: { rows: [row] } }) as {
      type: unknown;
      props: { children: FakeElement[] };
    } | null;
    assert.ok(out !== null, "a running row with badges draws");
    assert.equal(
      out.type,
      clientFixture.markers.fragment,
      "the lines sit in one fragment",
    );
    assert.equal(out.props.children.length, 2);
    const [first, second] = out.props.children;
    assert.ok(first, "the first badge line renders");
    assert.ok(second, "the second badge line renders");
    assert.equal(first.type, clientFixture.markers.workspaceRowBadge);
    // The icon mapping is logic.ts's contract (kebab-case in, PascalCase out); the join is that
    // the component routes badge.icon through it and passes the badge's own words untouched.
    assert.deepEqual(first.props, {
      icon: "GitBranch",
      label: AHEAD_BADGE.label,
      tone: AHEAD_BADGE.tone,
      accessibilityLabel: AHEAD_BADGE.accessibilityLabel,
    });
    assert.equal(first.key, "git-branch:0", "each line is keyed by icon and index");
    assert.equal(second.props.icon, "DollarSign");
    assert.equal(second.props.label, SPEND_BADGE.label);
    assert.equal(second.key, "dollar-sign:1");
    assert.deepEqual(clientFixture.workspaceLookups, [WORKSPACE_ID]);
  },
);

test(
  "the status query is keyed on the workspace directory, polls every 10 s, and asks the status contract for that directory",
  { skip: pluginSchemaSkip },
  async () => {
    assert.ok(modules, "the plugin client modules load");
    const row = seedRow();
    const rpcResult = { rows: [row] };
    render({
      workspace: { directory: DIRECTORY },
      statusData: { rows: [row] },
      rpcResult,
    });
    assert.equal(clientFixture.queries.length, 1, "one query per row");
    const query = clientFixture.queries[0];
    assert.ok(query, "the row's query was captured");
    assert.deepEqual(query.queryKey, ["tumwater", "status", [DIRECTORY]]);
    assert.equal(query.refetchInterval, 10_000, "the design's 10 s refetch");
    assert.deepEqual(clientFixture.contracts, [
      modules.status.tumwaterStatusContract,
    ]);
    const result = await query.queryFn();
    assert.deepEqual(clientFixture.rpcCalls, [{ cwds: [DIRECTORY] }]);
    assert.equal(result, rpcResult, "the query answers with the RPC's rows");
  },
);

test(
  "a workspace with no directory renders nothing and the query asks the RPC for nothing",
  { skip: pluginSchemaSkip },
  async () => {
    const out = render({ workspace: undefined });
    assert.equal(out, null, "no checkout to poll draws no badges");
    const query = clientFixture.queries[0];
    assert.ok(query, "the row's query was captured");
    assert.deepEqual(query.queryKey, ["tumwater", "status", []]);
    const result = await query.queryFn();
    assert.deepEqual(result, { rows: [] }, "the empty-cwds answer needs no RPC");
    assert.deepEqual(clientFixture.rpcCalls, []);
  },
);

test("while the status query has no data yet, nothing renders", { skip: pluginSchemaSkip }, () => {
  const out = render({ workspace: { directory: DIRECTORY } });
  assert.equal(out, null, "loading draws nothing, not empty badges");
});

test("a none row renders no badges", { skip: pluginSchemaSkip }, () => {
  const row = seedRow({ state: "none" });
  const out = render({ workspace: { directory: DIRECTORY }, statusData: { rows: [row] } });
  assert.equal(out, null, "a none row draws nothing");
});

test("a workspace whose directory matches no status row renders no badges", { skip: pluginSchemaSkip }, () => {
  const row = seedRow({ cwd: "/work/somewhere-else" });
  const out = render({ workspace: { directory: DIRECTORY }, statusData: { rows: [row] } });
  assert.equal(out, null, "an unmatched directory draws nothing");
});
