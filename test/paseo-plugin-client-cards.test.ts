/** The timeline card renderers executed: `client/cards.tsx` (paseo-plugin) is the plugin
 * client's last untested surface — its schemas (shared/cards.ts) are pinned as text by
 * test/paseo-plugin.test.ts's drift check, its label helpers by
 * test/paseo-plugin-client-logic.test.ts, but nothing invoked the components. This file drives
 * them through the compile-and-fake rig in test/helpers/plugin-client-source.ts and pins what
 * the components promise: each card's kind label and body lines, the question card's answer
 * flow (the agent's workspace directory, the question number and the trimmed decision reach the
 * `tumwater.answer` contract; the button reads Sending… while the call is in flight; the reply
 * or the failure sentence shows after it settles; an empty decision or a null workspace sends
 * nothing), and the tone routing of the status colors.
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

const DIRECTORY = "/work/checkout";
const AGENT_ID = "agent-1";
const WORKSPACE_ID = "ws-1";

/** The theme colors the cards read: the frame's surfaces, the text colors, the accent, and the
 * three status tones (logic.ts's toneColor contract). */
const THEME = {
  colors: {
    border: "#border",
    surface0: "#surface0",
    surface1: "#surface1",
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
 * the walk expands the card file's own inner components (CardFrame, Line, Detail — plain
 * functions over props) by calling them, and stops at the fake module markers (View, Text,
 * Pressable, …), which are leaves. */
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

function questionData(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { number: 7, title: "Ship the merge?", asker: "director", answered: false, ...overrides };
}

/** Renders the question card with the fixture seeded, and returns its output. */
function render(seeded: {
  data?: Record<string, unknown>;
  workspace?: { directory: string | null } | null;
  rpcResult?: unknown;
}): unknown {
  resetClientFixture();
  clientFixture.agents.set(AGENT_ID, { workspaceId: WORKSPACE_ID });
  clientFixture.workspaces.set(
    WORKSPACE_ID,
    seeded.workspace === undefined ? { directory: DIRECTORY } : seeded.workspace,
  );
  if (seeded.rpcResult !== undefined) clientFixture.rpcResult = seeded.rpcResult;
  assert.ok(modules, "the plugin client modules load");
  beginClientRender();
  return modules.cards.QuestionCard({
    agentId: AGENT_ID,
    theme: THEME,
    item: { data: seeded.data ?? questionData() },
  });
}

/** Re-invokes the question card on the same seeded data, reading the state slots the previous
 * render's handlers wrote. */
function rerender(data: Record<string, unknown>): unknown {
  assert.ok(modules, "the plugin client modules load");
  beginClientRender();
  return modules.cards.QuestionCard({ agentId: AGENT_ID, theme: THEME, item: { data } });
}

/** Lets the fired onPress's async submit() run to its settle point. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

test.after(() => {
  fs.rmSync(clientScratchDir, { recursive: true, force: true });
});

test(
  "the open question card draws its kind, title, an Open status, and an enabled answer field",
  { skip: pluginSchemaSkip },
  () => {
    const out = render({});
    const open = texts(out);
    assert.ok(open.includes("Question #7 from director"), `kind labels the question: ${open}`);
    assert.ok(open.includes("Ship the merge?"), "the title is the card's line");
    assert.ok(open.includes("Open"), "an unanswered question reads Open");
    const statusEl = elements(out).find(
      (el) => el.type === clientFixture.markers.text && el.props.children === "Open",
    );
    assert.ok(statusEl, "the Open status is a Text");
    assert.equal(
      (statusEl.props.style as { color: string }).color,
      THEME.colors.statusWarning,
      "the Open status reads the warning tone",
    );
    const field = firstOfType(out, clientFixture.markers.textInput);
    assert.ok(field, "the open card draws the answer field");
    assert.equal(field.props.placeholder, "Your decision");
    assert.equal(field.props.value, "", "the field starts empty");
    assert.equal(field.props.editable, true);
    const button = firstOfType(out, clientFixture.markers.pressable);
    assert.ok(button, "the open card draws the Answer button");
    assert.equal(button.props.accessibilityRole, "button");
    assert.equal(button.props.accessibilityLabel, "Answer question 7");
    assert.equal(button.props.disabled, false);
    assert.deepEqual(clientFixture.agentLookups, [AGENT_ID], "the card reads its agent");
    assert.deepEqual(clientFixture.workspaceLookups, [WORKSPACE_ID], "and the agent's workspace");
    assert.deepEqual(
      clientFixture.contracts,
      [modules?.cardsShared.tumwaterAnswerContract],
      "the Answer button is bound to the tumwater.answer contract",
    );
  },
);

test(
  "the answered card shows Answered in the success tone and draws no answer field",
  { skip: pluginSchemaSkip },
  () => {
    const out = render({ data: questionData({ answered: true, asker: null }) });
    const all = texts(out);
    assert.ok(all.includes("Question #7"), `no asker names no one: ${all}`);
    assert.ok(all.includes("Answered"), "an answered question reads Answered");
    const statusEl = elements(out).find(
      (el) => el.type === clientFixture.markers.text && el.props.children === "Answered",
    );
    assert.ok(statusEl, "the Answered status is a Text");
    assert.equal(
      (statusEl.props.style as { color: string }).color,
      THEME.colors.statusSuccess,
      "the Answered status reads the success tone",
    );
    assert.equal(firstOfType(out, clientFixture.markers.textInput), undefined);
    assert.equal(firstOfType(out, clientFixture.markers.pressable), undefined);
  },
);

test(
  "answering sends the workspace directory, the question number, the trimmed decision, and the title",
  { skip: pluginSchemaSkip },
  async () => {
    const data = questionData();
    const out = render({ data, rpcResult: { ok: true, message: "Recorded." } });
    const field = firstOfType(out, clientFixture.markers.textInput);
    assert.ok(field, "the answer field renders");
    (field.props.onChangeText as (text: string) => void)("  yes, merge it  ");
    // The press must come from a render whose closure holds the typed decision, as in React:
    // the same tree's onPress would still see the empty initial state.
    const button = firstOfType(rerender(data), clientFixture.markers.pressable);
    assert.ok(button, "the Answer button renders");
    (button.props.onPress as () => void)();
    assert.deepEqual(clientFixture.rpcCalls, [
      { cwd: DIRECTORY, question: 7, decision: "yes, merge it", title: "Ship the merge?" },
    ], "the request carries the workspace directory, the number, the trimmed decision, and the card's title");
    await settle();
    const after = texts(rerender(data));
    assert.ok(after.includes("Recorded."), `the reply shows after the RPC resolves: ${after}`);
    assert.ok(after.includes("Answer"), "the button is free again once the reply is in");
  },
);

test(
  "while the answer call is in flight the button reads Sending… and the field is not editable",
  { skip: pluginSchemaSkip },
  async () => {
    const data = questionData();
    let resolveCall: (value: unknown) => void = () => {};
    const pending = new Promise((resolve) => {
      resolveCall = resolve;
    });
    const out = render({ data, rpcResult: pending });
    const field = firstOfType(out, clientFixture.markers.textInput);
    assert.ok(field, "the answer field renders");
    (field.props.onChangeText as (text: string) => void)("yes");
    const button = firstOfType(rerender(data), clientFixture.markers.pressable);
    assert.ok(button, "the Answer button renders");
    (button.props.onPress as () => void)();
    const busy = rerender(data);
    assert.ok(texts(busy).includes("Sending…"), "the button reads Sending… while busy");
    const busyField = firstOfType(busy, clientFixture.markers.textInput);
    assert.ok(busyField, "the field is still drawn while busy");
    assert.equal(busyField.props.editable, false, "the field locks while the call is in flight");
    resolveCall({ ok: true, message: "Done." });
    await settle();
    const after = texts(rerender(data));
    assert.ok(after.includes("Done."), `the reply shows once the call settles: ${after}`);
  },
);

test(
  "a rejected answer call replies with the failure sentence",
  { skip: pluginSchemaSkip },
  async () => {
    const data = questionData();
    const out = render({ data, rpcResult: Promise.reject(new Error("rpc down")) });
    const field = firstOfType(out, clientFixture.markers.textInput);
    assert.ok(field, "the answer field renders");
    (field.props.onChangeText as (text: string) => void)("yes");
    const button = firstOfType(rerender(data), clientFixture.markers.pressable);
    assert.ok(button, "the Answer button renders");
    (button.props.onPress as () => void)();
    await settle();
    const after = texts(rerender(data));
    assert.ok(
      after.includes("The answer call failed. See the plugin's logs."),
      `the failure sentence is the reply: ${after}`,
    );
  },
);

test(
  "an empty or whitespace decision sends nothing, and a null workspace disables the field",
  { skip: pluginSchemaSkip },
  async () => {
    const data = questionData();
    const out = render({ data });
    const field = firstOfType(out, clientFixture.markers.textInput);
    assert.ok(field, "the answer field renders");
    (field.props.onChangeText as (text: string) => void)("");
    (firstOfType(rerender(data), clientFixture.markers.pressable)?.props
      .onPress as () => void)();
    (field.props.onChangeText as (text: string) => void)("   ");
    (firstOfType(rerender(data), clientFixture.markers.pressable)?.props
      .onPress as () => void)();
    assert.deepEqual(clientFixture.rpcCalls, [], "an empty decision never reaches the RPC");
    resetClientFixture();
    clientFixture.agents.set(AGENT_ID, { workspaceId: WORKSPACE_ID });
    clientFixture.workspaces.set(WORKSPACE_ID, null);
    assert.ok(modules, "the plugin client modules load");
    beginClientRender();
    const locked1 = modules.cards.QuestionCard({
      agentId: AGENT_ID,
      theme: THEME,
      item: { data },
    });
    const lockedField = firstOfType(locked1, clientFixture.markers.textInput);
    assert.ok(lockedField, "the null workspace still draws the field");
    (lockedField.props.onChangeText as (text: string) => void)("yes");
    beginClientRender();
    const noWorkspace = modules.cards.QuestionCard({
      agentId: AGENT_ID,
      theme: THEME,
      item: { data },
    });
    const lockedButton = firstOfType(noWorkspace, clientFixture.markers.pressable);
    assert.ok(lockedButton, "the null workspace still draws the button");
    assert.equal(lockedButton.props.disabled, true, "with no workspace the button is disabled");
    const lockedAgain = firstOfType(noWorkspace, clientFixture.markers.textInput);
    assert.ok(lockedAgain, "the field is still drawn");
    assert.equal(lockedAgain.props.editable, false, "with no workspace the field is locked");
    (lockedButton.props.onPress as () => void)();
    assert.deepEqual(clientFixture.rpcCalls, [], "a null workspace sends no answer");
  },
);

test(
  "the five static cards draw their kind, status, and body lines",
  { skip: pluginSchemaSkip },
  () => {
    assert.ok(modules, "the plugin client modules load");
    const draw = (name: keyof NonNullable<typeof modules>["cards"], data: unknown): string[] => {
      resetClientFixture();
      beginClientRender();
      const card = modules?.cards[name] as
        | ((props: { theme: unknown; item: { data: unknown } }) => unknown)
        | undefined;
      assert.ok(card, `the ${name} renderer loads`);
      return texts(card({ theme: THEME, item: { data } }));
    };
    const prompt = draw("PromptCard", {
      state: "taken",
      position: 3,
      role: "feature",
      source: "bugfix",
      run: 12,
    });
    assert.ok(
      prompt.includes("Prompt to feature"),
      `the prompt card names its role: ${prompt}`,
    );
    assert.ok(
      prompt.includes("Picked up by bugfix run #12"),
      `the taken prompt names its run: ${prompt}`,
    );
    const queued = draw("PromptCard", { state: "queued", position: 1, role: "feature" });
    assert.ok(!queued.some((line) => line.startsWith("Picked up")), "a queued prompt shows no pickup");
    const run = draw("RunCard", {
      source: "dedupe",
      run: 4,
      state: "completed",
      summary: "Factored the two shas.",
      costUsd: 0.5,
      error: "the tail failed",
    });
    assert.ok(run.includes("dedupe run #4"), `the run card names source and run: ${run}`);
    assert.ok(run.includes("Factored the two shas."), "the summary is the run's line");
    assert.ok(run.includes("Cost $0.50"), `the cost reads two decimals: ${run}`);
    assert.ok(run.includes("the tail failed"), "the error shows as a detail");
    const review = draw("ReviewCard", { verdict: "approve", reasons: ["clean", "tested"] });
    assert.ok(review.includes("Review"), `the review card is kinded Review: ${review}`);
    assert.ok(review.includes("clean") && review.includes("tested"), "each reason is a detail");
    const merge = draw("MergeCard", {
      sha: "9291a0605f1e2d3c4b5a69788899aabbccddeeff",
      role: "clean",
      summary: "Swept the temp dirs.",
    });
    assert.ok(merge.includes("Merged by clean"), `the merge card names the merger: ${merge}`);
    assert.ok(merge.includes("Swept the temp dirs."), "the summary is the merge's line");
    const team = draw("TeamCard", { state: "paused", sentence: "The team is paused." });
    assert.ok(team.includes("Team"), `the team card is kinded Team: ${team}`);
    assert.ok(team.includes("The team is paused."), "the sentence is the team's line");
  },
);
