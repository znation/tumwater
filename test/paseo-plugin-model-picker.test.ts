/** The pure half of the Paseo model picker, part 2b/3 (paseo-plugin/shared/model-picker.ts): the
 * backend mapping, the labels and values, the thinking levels kept, and the merge with the
 * current model. Every expected value is written out from the contract (Paseo's list in, the
 * `<backend>:<model>` value and the label out), never from running the module under test. The
 * plugin's copy of the thinking levels is pinned equal to src/config/config-schema.ts's set. */

import test from "node:test";
import assert from "node:assert/strict";
import {
  PICKER_THINKING_LEVELS,
  mergePickerModels,
  readPaseoModels,
  type PaseoModel,
} from "../paseo-plugin/shared/model-picker.js";
import { THINKING_LEVELS } from "../src/config/config-schema.js";

/** A Paseo model with the given id and label and the thinking levels it lists. */
function model(id: string, label: string, thinking: string[] = []): PaseoModel {
  return { id, label, thinkingOptions: thinking.map((t) => ({ id: t, label: t })) };
}

test("the plugin's thinking levels equal the config schema's THINKING_LEVELS", () => {
  assert.deepEqual([...PICKER_THINKING_LEVELS].sort(), [...THINKING_LEVELS].sort());
});

test("the four providers map to their backends, and omp and a custom provider add nothing", () => {
  const listings = [
    { provider: "pi", models: [model("p1", "P One")] },
    { provider: "claude", models: [model("c1", "C One")] },
    { provider: "codex", models: [model("x1", "X One")] },
    { provider: "opencode", models: [model("o1", "O One")] },
    { provider: "omp", models: [model("m1", "M One")] },
    { provider: "my-custom", models: [model("u1", "U One")] },
  ];
  const values = mergePickerModels(listings).map((m) => m.value);
  assert.deepEqual(values, ["pi:p1", "claude:c1", "codex:x1", "opencode:o1"]);
  assert.deepEqual(mergePickerModels([{ provider: "omp", models: [model("m1", "M One")] }]), []);
  assert.deepEqual(mergePickerModels([{ provider: "my-custom", models: [model("u1", "U One")] }]), []);
});

test("a value is the backend, a colon, then the model id, and a model id keeps its slash", () => {
  const [entry] = mergePickerModels([{ provider: "pi", models: [model("anthropic/claude-x", "Claude X")] }]);
  assert.equal(entry?.value, "pi:anthropic/claude-x");
});

test("a label is the backend's name, a middle dot, then Paseo's model label", () => {
  const [entry] = mergePickerModels([{ provider: "claude", models: [model("opus-5-6", "Opus 5.6")] }]);
  assert.equal(entry?.label, "Claude · Opus 5.6");
  const [codex] = mergePickerModels([{ provider: "codex", models: [model("gpt", "GPT")] }]);
  assert.equal(codex?.label, "Codex · GPT");
});

test("a failed or empty provider list leaves the others in place", () => {
  const listings = [
    { provider: "pi", models: [] },
    { provider: "claude", models: [model("c1", "C One")] },
  ];
  assert.deepEqual(mergePickerModels(listings).map((m) => m.value), ["claude:c1"]);
  assert.deepEqual(mergePickerModels([]), []);
});

test("a current model Paseo does not list stays in the result, last, with no thinking levels", () => {
  const listings = [{ provider: "pi", models: [model("p1", "P One", ["low"])] }];
  const merged = mergePickerModels(listings, "claude:custom-id");
  assert.deepEqual(merged.map((m) => m.value), ["pi:p1", "claude:custom-id"]);
  assert.equal(merged[1]?.label, "Claude · custom-id");
  assert.deepEqual(merged[1]?.thinkingOptions, []);
});

test("a current model Paseo does list is not repeated", () => {
  const listings = [{ provider: "pi", models: [model("p1", "P One")] }];
  assert.deepEqual(mergePickerModels(listings, "pi:p1").map((m) => m.value), ["pi:p1"]);
});

test("thinking levels outside tumwater's set are dropped, and the rest keep Paseo's order", () => {
  const listings = [
    { provider: "pi", models: [model("p1", "P One", ["high", "turbo", "off", "bogus"])] },
  ];
  const [entry] = mergePickerModels(listings);
  assert.deepEqual(entry?.thinkingOptions.map((o) => o.id), ["high", "off"]);
});

test("a listed value keeps its first entry when Paseo lists it twice", () => {
  const listings = [
    { provider: "pi", models: [model("p1", "First")] },
    { provider: "pi", models: [model("p1", "Second")] },
  ];
  assert.deepEqual(mergePickerModels(listings).map((m) => m.label), ["pi · First"]);
});

test("a model Paseo marks unselectable is not listed", () => {
  const listings = [
    { provider: "pi", models: [{ ...model("p1", "P One"), isSelectable: false }, model("p2", "P Two")] },
  ];
  assert.deepEqual(mergePickerModels(listings).map((m) => m.value), ["pi:p2"]);
});

test("readPaseoModels reads a list or a models object and drops malformed entries", () => {
  assert.deepEqual(readPaseoModels(undefined), []);
  assert.deepEqual(readPaseoModels("models"), []);
  const answer = {
    models: [
      { id: "a", label: "A", thinkingOptions: [{ id: "low", label: "Low" }, { label: "no id" }] },
      { id: 7, label: "numeric id" },
      null,
      { id: "b", label: "B", isSelectable: false },
    ],
  };
  assert.deepEqual(readPaseoModels(answer), [
    { id: "a", label: "A", thinkingOptions: [{ id: "low", label: "Low" }] },
  ]);
  assert.deepEqual(readPaseoModels([{ id: "c", label: "C" }]), [{ id: "c", label: "C", thinkingOptions: [] }]);
});
