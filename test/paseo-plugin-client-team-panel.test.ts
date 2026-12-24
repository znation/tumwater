/** The team panel executed: `client/team-panel.tsx` (paseo-plugin) was the plugin client's
 * last surface the rig had not invoked — its decisions live in logic.ts (pinned by
 * test/paseo-plugin-client-logic.test.ts), its RPC contracts and the row schema are pinned as
 * text by test/paseo-plugin.test.ts, but nothing drew the panel itself. This file drives it
 * through the compile-and-fake rig in test/helpers/plugin-client-source.ts and pins what the
 * panel promises: the loading and retry states, the status card's headline, branch chip and
 * stats row, the state-routed control rows and their Working… busy arm, the toast arms of a
 * fired control, the Stop confirmation modal, and the dashboard row's openBrowser call.
 *
 * Where the plugin's deps are absent — the check's checkouts — the tests skip, as every
 * plugin-source check does (the rig helper's doc explains the gate). */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { pluginSchemaSkip } from "./helpers/plugin-schema-source.js";
import {
  beginClientRender,
  clientFixture,
  clientScratchDir,
  loadClientModules,
  resetClientFixture,
} from "./helpers/plugin-client-source.js";

const modules = await loadClientModules();

/** One element of the fake jsx runtime's output: the type, the props, and the key. */
interface FakeElement {
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
  key?: unknown;
}

/** The style fields the tests read off an element's style prop. */
interface FakeStyle {
  width?: string;
  color?: string;
  fontSize?: number;
  fontWeight?: string;
}

const DIRECTORY = "/work/checkout";
const WORKSPACE_ID = "ws-1";
const DASHBOARD = "http://127.0.0.1:7180/";

/** The theme colors the panel reads: the card surfaces, the text colors, the accent, and the
 * three status tones (logic.ts's toneColor contract). */
const THEME = {
  colors: {
    border: "#border",
    surface0: "#surface0",
    surface1: "#surface1",
    surface2: "#surface2",
    foreground: "#foreground",
    foregroundMuted: "#muted",
    accent: "#accent",
    accentForeground: "#accent-foreground",
    statusSuccess: "#success",
    statusWarning: "#warning",
    statusDanger: "#danger",
  },
};

/** Every element of a rendered tree, in order. The fake jsx runtime does not run components, so
 * the walk expands the panel file's own inner components (Stat, StatusCard — plain functions
 * over props) by calling them, and stops at the fake module markers (View, Text,
 * SettingsAction, …), which are leaves. */
function elements(root: unknown): FakeElement[] {
  const out: FakeElement[] = [];
  const markers = new Set(Object.values(clientFixture.markers));
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (node === null || typeof node !== "object") return;
    const el = node as FakeElement;
    out.push(el);
    if (typeof el.type === "function" && !markers.has(el.type)) {
      visit((el.type as (props: Record<string, unknown>) => unknown)(el.props));
      return;
    }
    visit(el.props?.children);
  };
  visit(root);
  return out;
}

/** The strings the tree's Text elements carry, in order: each Text's children — a string, a
 * number, or a JSX mix of both as an array — joined into the one line it draws. */
function texts(root: unknown): string[] {
  const out: string[] = [];
  const collect = (node: unknown, parts: string[]): void => {
    if (typeof node === "string" || typeof node === "number") parts.push(String(node));
    else if (Array.isArray(node)) for (const child of node) collect(child, parts);
  };
  for (const el of elements(root)) {
    if (el.type === clientFixture.markers.text) {
      const parts: string[] = [];
      collect(el.props.children, parts);
      out.push(parts.join(""));
    }
  }
  return out;
}

function firstOfType(root: unknown, marker: unknown): FakeElement | undefined {
  return elements(root).find((el) => el.type === marker);
}

function allOfType(root: unknown, marker: unknown): FakeElement[] {
  return elements(root).filter((el) => el.type === marker);
}

/** The list's element at the index, with the test's own failure message when it is absent. */
function at<T>(list: readonly T[], index: number, what: string): T {
  const el = list[index];
  assert.ok(el !== undefined, what);
  return el as T;
}

/** An element's style prop, cast to the fields the tests read. */
function styleOf(el: FakeElement): FakeStyle {
  return (el.props.style ?? {}) as FakeStyle;
}

/** Fires an element's onPress, failing with the test's own message when it carries none. */
function fire(el: FakeElement, what: string): void {
  const onPress = el.props.onPress as (() => void) | undefined;
  assert.ok(typeof onPress === "function", `${what} carries a handler`);
  onPress?.();
}

/** A status row as shared/status.ts's schema describes it, overridden per test. */
function statusRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    cwd: DIRECTORY,
    toplevel: null,
    state: "running",
    branch: "main",
    paused: false,
    questions: 2,
    mainRed: false,
    budget: { spentUsd: 12.5, capUsd: 100, resetsAt: 0 },
    dashboardUrl: DASHBOARD,
    badges: [],
    usage: { windows: [], balances: [], details: [] },
    ...overrides,
  };
}

/** What a render seeds: the workspace answer (null is the SDK's not-found), the status query's
 * data (null leaves it pending), the RPC result the control calls answer with, and the
 * navigation's openBrowser. */
interface PanelSeed {
  workspace?: { directory: string | null } | null;
  data?: { rows: unknown[] } | null;
  rpcResult?: unknown;
  openBrowser?: (args: { url: string; workspaceId: string }) => void;
}

/** The props every render hands the panel: the workspace id, the theme, the layout, and the
 * navigation only when the test seeded an openBrowser. */
function panelProps(seed: PanelSeed): Record<string, unknown> {
  const props: Record<string, unknown> = {
    workspaceId: WORKSPACE_ID,
    theme: THEME,
    layout: { compact: false },
  };
  if (seed.openBrowser !== undefined) props.navigation = { openBrowser: seed.openBrowser };
  return props;
}

/** Renders the panel with the fixture seeded; returns the tree and the props a re-render must
 * reuse (a fired handler's closure reads them). */
function renderPanel(seed: PanelSeed = {}): { root: unknown; props: Record<string, unknown> } {
  resetClientFixture();
  clientFixture.workspaces.set(
    WORKSPACE_ID,
    seed.workspace === undefined ? { directory: DIRECTORY } : seed.workspace,
  );
  if (seed.data !== null) clientFixture.statusData = seed.data ?? { rows: [statusRow()] };
  if (seed.rpcResult !== undefined) clientFixture.rpcResult = seed.rpcResult;
  assert.ok(modules, "the plugin client modules load");
  const props = panelProps(seed);
  beginClientRender();
  return { root: modules.teamPanel.TumwaterTeamPanel(props), props };
}

/** Re-invokes the panel on the same fixture, reading the state slots the previous render's
 * handlers wrote. */
function rerender(props: Record<string, unknown>): unknown {
  assert.ok(modules, "the plugin client modules load");
  beginClientRender();
  return modules.teamPanel.TumwaterTeamPanel(props);
}

/** Lets a fired onPress's async runAction() run to its settle point. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

test.after(() => {
  fs.rmSync(clientScratchDir, { recursive: true, force: true });
});

test("the panel loads while the workspace or the status answer is missing", { skip: pluginSchemaSkip }, () => {
  const noWorkspace = renderPanel({ workspace: null }).root;
  assert.ok(
    firstOfType(noWorkspace, clientFixture.markers.loading),
    "a null workspace renders Loading",
  );
  assert.ok(!texts(noWorkspace).includes("Can't read this team's status"), "no error card while loading");

  const pending = renderPanel({ data: null }).root;
  assert.ok(firstOfType(pending, clientFixture.markers.loading), "a pending status query renders Loading");
  assert.equal(allOfType(pending, clientFixture.markers.settingsAction).length, 0, "no controls while loading");
});

test("the status query carries the workspace directory and the design's refetch period", { skip: pluginSchemaSkip }, async () => {
  const answer = { rows: [statusRow()] };
  renderPanel({ rpcResult: answer });
  const query = at(clientFixture.queries, 0, "the status query");
  assert.deepEqual(query.queryKey, ["tumwater", "status", [DIRECTORY]], "the key names the checkout");
  assert.equal(query.refetchInterval, 10_000, "the badges' 10 s refetch");
  assert.equal(await query.queryFn(), answer, "the queryFn answers the status RPC");
  assert.deepEqual(clientFixture.rpcCalls[0], { cwds: [DIRECTORY] }, "one cwd per panel");
});

test("a workspace with no directory queries nothing and draws the retry card", { skip: pluginSchemaSkip }, async () => {
  const { root } = renderPanel({ workspace: { directory: null }, data: { rows: [] } });
  const lines = texts(root);
  assert.ok(lines.includes("Can't read this team's status"), "the retry card's headline");
  assert.ok(
    lines.some((line) => line.includes("tumwater did not answer for this workspace.")),
    "the retry card's sentence",
  );
  const icon = firstOfType(root, clientFixture.markers.icon);
  assert.ok(icon, "the retry card's icon");
  assert.equal(icon.props.name, "CloudOff", "the retry card's icon");
  const query = at(clientFixture.queries, 0, "the status query");
  assert.deepEqual(query.queryKey, ["tumwater", "status", []], "an empty cwd list");
  assert.deepEqual(await query.queryFn(), { rows: [] }, "the empty-directory queryFn answers no rows");
  assert.equal(clientFixture.rpcCalls.length, 0, "the status RPC is never called");
  const retry = at(allOfType(root, clientFixture.markers.pressable), 0, "the Try again button");
  assert.ok(texts(retry.props.children as unknown).includes("Try again"), "the button's label");
  fire(retry, "Try again");
  assert.equal(clientFixture.refetchCount, 1, "Try again refetches the status");
});

test("a running row draws the headline, the branch chip and the three stats", { skip: pluginSchemaSkip }, () => {
  const { root } = renderPanel();
  const lines = texts(root);
  assert.ok(lines.includes("Team running"), "the running headline");
  assert.ok(lines.includes("Roles are picking up work on this checkout."), "the headline's detail");
  const icon = firstOfType(root, clientFixture.markers.icon);
  assert.ok(icon, "the headline's icon");
  assert.equal(icon.props.name, "Activity", "the running headline's icon");
  assert.ok(lines.includes("main"), "the branch chip");
  assert.ok(lines.includes("Open questions"), "the questions stat's label");
  assert.ok(lines.includes("2"), "the questions stat's value");
  assert.ok(lines.includes("Main"), "the main stat's label");
  assert.ok(lines.includes("Passing"), "the main stat's value");
  assert.ok(lines.includes("Spend today"), "the spend stat's label");
  assert.ok(lines.includes("$12.50 of $100"), "spend against the cap, each side formatted");
  const meter = elements(root).find((el) => typeof styleOf(el).width === "string");
  assert.ok(meter, "the meter bar");
  assert.equal(styleOf(meter).width, "12.5%", "the meter's share of the cap");
});

test("the questions and main stats take their warning and danger tones", { skip: pluginSchemaSkip }, () => {
  const { root } = renderPanel({ data: { rows: [statusRow({ questions: 0, mainRed: true })] } });
  const lines = texts(root);
  assert.ok(lines.includes("None"), "zero questions read as None");
  assert.ok(lines.includes("Failing checks"), "a red main reads as Failing checks");
  const values = allOfType(root, clientFixture.markers.text).filter((el) => {
    const style = styleOf(el);
    return style.fontWeight === "600" && style.fontSize === 15;
  });
  assert.equal(values.length, 3, "the three stat values");
  assert.equal(styleOf(at(values, 0, "the questions value")).color, "#foreground", "None takes no status tone");
  assert.equal(styleOf(at(values, 1, "the main value")).color, "#danger", "Failing checks takes danger");
});

test("the meter keeps a sliver for any spend and prints no meter without a cap", { skip: pluginSchemaSkip }, () => {
  const sliverRow = statusRow({ budget: { spentUsd: 0.5, capUsd: 100, resetsAt: 0 } });
  const sliver = renderPanel({ data: { rows: [sliverRow] } }).root;
  const sliverMeter = elements(sliver).find((el) => typeof styleOf(el).width === "string");
  assert.ok(sliverMeter, "the sliver meter");
  assert.equal(styleOf(sliverMeter).width, "2%", "a spend share under 2% still draws a sliver");

  const noCapRow = statusRow({ budget: { spentUsd: 0.5, capUsd: 0, resetsAt: 0 } });
  const noCap = renderPanel({ data: { rows: [noCapRow] } }).root;
  const lines = texts(noCap);
  assert.ok(lines.includes("$0.50"), "spend alone without a cap");
  assert.ok(!lines.some((line) => line.includes(" of ")), "no cap means no cap wording");
  assert.equal(
    elements(noCap).some((el) => typeof styleOf(el).width === "string"),
    false,
    "no meter without a cap",
  );
});

test("the control rows follow the row's state", { skip: pluginSchemaSkip }, () => {
  const running = renderPanel().root;
  const runningRows = allOfType(running, clientFixture.markers.settingsAction).map((el) => el.props.label);
  assert.deepEqual(
    runningRows,
    ["Pause the team", "Wake all roles", "Stop the team", "Abort the team's runs", "Test notification"],
    "a running team's controls in menu order",
  );
  const pause = at(allOfType(running, clientFixture.markers.settingsAction), 0, "the pause row");
  assert.equal(pause.props.hint, "Roles finish their current run, then wait.", "the pause hint");
  assert.equal(pause.props.actionLabel, "Pause", "the pause button");

  const paused = renderPanel({ data: { rows: [statusRow({ paused: true })] } }).root;
  assert.deepEqual(
    allOfType(paused, clientFixture.markers.settingsAction).map((el) => el.props.label),
    ["Resume the team", "Wake all roles", "Stop the team", "Abort the team's runs", "Test notification"],
    "a paused team offers Resume in Pause's place",
  );

  const down = renderPanel({ data: { rows: [statusRow({ state: "down", branch: null })] } }).root;
  const downLines = texts(down);
  assert.ok(downLines.includes("Team stopped"), "the stopped headline");
  assert.ok(!downLines.includes("Team running"), "no running headline");
  assert.deepEqual(
    allOfType(down, clientFixture.markers.settingsAction).map((el) => el.props.label),
    ["Test notification"],
    "a stopped team can still take a test notification",
  );
  assert.ok(!downLines.includes("main"), "a null branch draws no chip");
  assert.ok(!downLines.includes("Open questions"), "a stopped team draws no stats row");

  const none = renderPanel({ data: { rows: [statusRow({ state: "none", branch: null, dashboardUrl: null })] } }).root;
  const noneLines = texts(none);
  assert.ok(noneLines.includes("No team here"), "the no-team headline");
  assert.equal(allOfType(none, clientFixture.markers.settingsAction).length, 0, "no team offers no controls");
  assert.equal(allOfType(none, clientFixture.markers.settingsSection).length, 0, "no sections at all");
});

test("a fired control shows Working… and disables the rows until the call settles", { skip: pluginSchemaSkip }, async () => {
  let resolveCall: (value: unknown) => void = () => {};
  const pending = new Promise((resolve) => {
    resolveCall = resolve;
  });
  const { root, props } = renderPanel({ rpcResult: pending });
  fire(at(allOfType(root, clientFixture.markers.settingsAction), 0, "the pause row"), "Pause");
  await settle();
  const busy = rerender(props);
  const busyRows = allOfType(busy, clientFixture.markers.settingsAction);
  assert.equal(at(busyRows, 0, "the pause row").props.actionLabel, "Working…", "the fired row's button reads Working…");
  assert.ok(
    busyRows.every((el) => el.props.disabled === true),
    "every control row is disabled while a call is in flight",
  );
  assert.deepEqual(clientFixture.rpcCalls[0], { cwd: DIRECTORY, action: "pause" }, "the pause call's arguments");
  assert.equal(clientFixture.toasts.length, 0, "no toast while the call is in flight");

  resolveCall({ ok: true, message: "Team paused." });
  await settle();
  const done = rerender(props);
  assert.equal(
    at(allOfType(done, clientFixture.markers.settingsAction), 0, "the pause row").props.actionLabel,
    "Pause",
    "the button is back once the call settles",
  );
  assert.deepEqual(clientFixture.toasts, [
    { kind: "show", message: "Team paused.", options: { variant: "success" } },
  ], "the success toast carries the CLI's sentence");
  assert.ok(clientFixture.refetchCount >= 1, "the status refetches after the action");
});

test("a refused control shows its sentence and a failed call shows the failure line", { skip: pluginSchemaSkip }, async () => {
  const refused = renderPanel({ rpcResult: { ok: false, message: "The team is already paused." } });
  fire(at(allOfType(refused.root, clientFixture.markers.settingsAction), 0, "the pause row"), "Pause");
  await settle();
  assert.deepEqual(clientFixture.toasts, [
    { kind: "error", message: "The team is already paused." },
  ], "a refusal comes back as data and shows as an error toast");

  resetClientFixture();
  clientFixture.workspaces.set(WORKSPACE_ID, { directory: DIRECTORY });
  clientFixture.statusData = { rows: [statusRow()] };
  clientFixture.rpcResult = Promise.reject(new Error("boom"));
  assert.ok(modules, "the plugin client modules load");
  beginClientRender();
  const throwing = modules.teamPanel.TumwaterTeamPanel(panelProps({}));
  fire(at(allOfType(throwing, clientFixture.markers.settingsAction), 0, "the pause row"), "Pause");
  await settle();
  assert.deepEqual(clientFixture.toasts, [
    { kind: "error", message: "The team control call failed. See the plugin's logs." },
  ], "a thrown call shows the panel's own failure sentence");
});

test("Stop opens the confirm modal; Cancel closes it; Stop team runs the stop action", { skip: pluginSchemaSkip }, async () => {
  const { root, props } = renderPanel();
  const stopRow = allOfType(root, clientFixture.markers.settingsAction).find(
    (el) => el.props.label === "Stop the team",
  );
  assert.ok(stopRow, "the Stop row");
  fire(stopRow, "Stop");
  await settle();
  let modal = firstOfType(rerender(props), clientFixture.markers.modal);
  assert.ok(modal, "the confirm modal");
  assert.equal(modal.props.title, "Stop the team?", "the modal's title");
  assert.equal(modal.props.open, true, "Stop opens the modal");
  assert.equal(clientFixture.rpcCalls.length, 0, "Stop only confirms — nothing runs yet");

  const cancel = allOfType(modal.props.children as unknown, clientFixture.markers.pressable).find(
    (el) => texts(el.props.children as unknown).includes("Cancel"),
  );
  assert.ok(cancel, "the Cancel button");
  fire(cancel, "Cancel");
  modal = firstOfType(rerender(props), clientFixture.markers.modal);
  assert.ok(modal, "the confirm modal");
  assert.equal(modal.props.open, false, "Cancel closes the modal");

  fire(stopRow, "Stop");
  await settle();
  modal = firstOfType(rerender(props), clientFixture.markers.modal);
  assert.ok(modal, "the confirm modal");
  const modalLines = texts(modal.props.children as unknown);
  assert.ok(
    modalLines.some((line) => line.includes("Every role finishes its current run")),
    "the modal explains what stopping does",
  );
  const confirm = allOfType(modal.props.children as unknown, clientFixture.markers.pressable).find(
    (el) => texts(el.props.children as unknown).includes("Stop team"),
  );
  assert.ok(confirm, "the Stop team button");
  fire(confirm, "Stop team");
  await settle();
  assert.deepEqual(clientFixture.rpcCalls[0], { cwd: DIRECTORY, action: "stop" }, "the confirmed stop runs");
  modal = firstOfType(rerender(props), clientFixture.markers.modal);
  assert.ok(modal, "the confirm modal");
  assert.equal(modal.props.open, false, "the modal closes when the stop runs");
});

test("the dashboard row opens the URL, and is absent without one or a browser", { skip: pluginSchemaSkip }, () => {
  const opened: Array<{ url: string; workspaceId: string }> = [];
  const { root } = renderPanel({ openBrowser: (args) => opened.push(args) });
  const dash = allOfType(root, clientFixture.markers.settingsAction).find(
    (el) => el.props.label === "Open the dashboard",
  );
  assert.ok(dash, "the dashboard row");
  assert.equal(
    dash.props.hint,
    `Runs, reviews, questions and spend in full, at ${DASHBOARD}`,
    "the dashboard hint names the URL",
  );
  assert.equal(dash.props.actionLabel, "Open", "the dashboard button");
  fire(dash, "The dashboard row");
  assert.deepEqual(opened, [{ url: DASHBOARD, workspaceId: WORKSPACE_ID }], "openBrowser gets the URL and workspace");

  const noUrl = renderPanel({ data: { rows: [statusRow({ dashboardUrl: null })] } }).root;
  assert.ok(
    !allOfType(noUrl, clientFixture.markers.settingsAction).some((el) => el.props.label === "Open the dashboard"),
    "no dashboard row without a URL",
  );

  const noBrowser = renderPanel().root;
  assert.ok(
    !allOfType(noBrowser, clientFixture.markers.settingsAction).some((el) => el.props.label === "Open the dashboard"),
    "no dashboard row without a browser",
  );
});
