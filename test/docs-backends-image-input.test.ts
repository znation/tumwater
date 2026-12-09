// Pins docs/backends.md's "## Image input (claims, reroute)" section to the code it cites, so
// the operator guide cannot quote a dead fact: a retune of the capability rule (seamImageInput's
// models.json read plus its saved `pi --list-models` fallback), the reroute borrow order, a
// renamed doctor row, a flipped claude hook, or a changed submit-gate message fails the matching
// case here. The behavior itself is tested in test/inbox-submit.test.ts, test/role-view.test.ts
// and the doctor suites; this file only pins the doc against the cited code.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { seamImageInput } from "../src/agent/image-input.js";
import { piModelImageInput, type PiModelDef } from "../src/pi/pi-models.js";
import { claudeBackend } from "../src/agent/claude/claude-backend.js";
import { BORROW_ORDER } from "../src/config/config-fallbacks.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { rolePayload } from "../src/roles/role-view.js";
import { renderRoleMarkdown } from "../src/roles/role-render.js";
import { imagePromptGuidance } from "../src/inbox/inbox-submit.js";
import { readmeTemplate } from "../src/brief/brief.js";
import { tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { writeModelsFile } from "./fixtures/models-fixtures.js";
import { setEnv } from "./helpers/env.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));

/** The "## Image input" section of docs/backends.md flattened to one line (all runs of
 * whitespace collapsed to single spaces), so the section's line wraps near column 100 never
 * interfere with a claim's wording. */
function imageSection(): string {
  const lines = fs.readFileSync(path.join(ROOT, "docs/backends.md"), "utf8").split("\n");
  const start = lines.findIndex((l) => l.startsWith("## Image input"));
  assert.ok(start >= 0, "docs/backends.md must contain the ## Image input section");
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if ((lines[i] ?? "").startsWith("## ")) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join(" ").replace(/\s+/g, " ");
}

/** A provider map with one text-only model and one vision model, the shape pi's models.json
 * declares: `input` present with "image" means capable, absent means text-only. */
function providers(): Map<string, PiModelDef[]> {
  return new Map([["local", [{ id: "text" }, { id: "vision", input: ["text", "image"] }]]]);
}

test("docs-backends-image-input: the section names seamImageInput and src/agent/image-input.ts, and the module exports it", () => {
  const text = imageSection();
  assert.match(text, /`seamImageInput` \(`src\/agent\/image-input\.ts`\)/);
  assert.equal(typeof seamImageInput, "function");
});

test("docs-backends-image-input: the claude claim — claudeBackend.imageInput answers true for any model", () => {
  const text = imageSection();
  assert.match(text, /can always read images \(every Claude model does\)/);
  assert.match(text, /answers `true` for any model/);
  assert.equal(claudeBackend.imageInput?.("claude-sonnet"), true);
  assert.equal(claudeBackend.imageInput?.(undefined), true);
});

test("docs-backends-image-input: the pi claim — piModelImageInput reads the def's input list", () => {
  const text = imageSection();
  assert.match(text, /read the model's `input` list in pi's `models\.json`/);
  assert.match(text, /`"image"` present means capable, and \*absent\* means text-only/);
  assert.equal(piModelImageInput(providers(), "local", "vision"), true);
  assert.equal(piModelImageInput(providers(), "local", "text"), false);
  assert.equal(piModelImageInput(providers(), "local", "ghost"), null, "a missing def is null, not false");
  assert.equal(piModelImageInput(null, "local", "vision"), null);
});

test("docs-backends-image-input: the fallback claim — an undefined pair reads the saved listing, then unknown", () => {
  const listed = { checkedAt: 0, images: { "local/listed-only": true } };
  // A pair models.json does not define falls back to the images column of the saved listing.
  assert.equal(seamImageInput({ provider: "local", model: "listed-only" }, providers(), listed), true);
  // A pair in neither source is unknown — never assumed capable.
  assert.equal(seamImageInput({ provider: "local", model: "nowhere" }, providers(), listed), null);
  const text = imageSection();
  assert.match(
    text,
    /A pair `models\.json` does not define reads the images column of the saved `pi --list-models` listing/,
  );
  assert.match(text, /a pair in neither source is \*unknown\*, not assumed capable/);
  assert.doesNotMatch(text, /reads `models\.json` only/);
});

test("docs-backends-image-input: the doctor rows the section names exist, and the dead team alert is gone", () => {
  const text = imageSection();
  assert.ok(
    DOCTOR_CHECK_NAMES.includes("models for each tier"),
    "the section's `models for each tier` clause must name a real doctor row",
  );
  assert.ok(
    DOCTOR_CHECK_NAMES.includes("image input"),
    "the section's team verdict must name the doctor's `image input` row",
  );
  assert.match(text, /the `models for each tier` doctor check flags a pair/);
  assert.match(text, /the `image input` row warns when a text-only role has no reroute target/);
  assert.match(text, /and is otherwise ok, naming the tier image prompts rerun on/);
  assert.doesNotMatch(text, /team alert/, "no images team alert exists; the section must not claim one");
});

test("docs-backends-image-input: the reroute borrow order matches BORROW_ORDER", () => {
  assert.deepEqual(
    BORROW_ORDER.small.filter((t) => t !== "small"),
    ["default", "strong"],
    "small's order after itself is default then strong",
  );
  assert.ok(!BORROW_ORDER.strong.includes("small"), "a strong job never drops to small");
  const text = imageSection();
  assert.match(text, /small → default → strong from the role's own tier/);
  assert.match(text, /a strong job never drops to small/);
});

test("docs-backends-image-input: the role page's Images line matches the doc's reruns-on quote", () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "README.md"), readmeTemplate("proj", "Build a tiny thing.\n"));
  const models = writeModelsFile(
    tmpdir("backends-image-models-"),
    JSON.stringify({
      providers: { local: { models: [{ id: "text" }, { id: "vision", input: ["text", "image"] }] } },
    }),
  );
  writeConfig(dir, { model: { default: "local/text", strong: "local/vision" } });
  // The text-only default-tier role names its vision strong target on the role page.
  const feature = rolePayload(dir, "feature", models);
  assert.equal(feature.imageInput, false);
  assert.equal(feature.imageReroute, "strong (local/vision)");
  assert.match(renderRoleMarkdown(feature), /- Images: no — reruns on strong \(local\/vision\)/);
  const text = imageSection();
  assert.match(text, /`tumwater role <id>` and `status --json` show the role's `imageInput`/);
  assert.match(text, /its reroute target \("reruns on …"\)/);
});

test("docs-backends-image-input: the submit gate refuses or reroutes per imagePromptGuidance", () => {
  const dir = tmpdir();
  const modelsDir = tmpdir("backends-image-guidance-");
  writeModelsFile(
    modelsDir,
    JSON.stringify({
      providers: { local: { models: [{ id: "text" }, { id: "vision", input: ["text", "image"] }] } },
    }),
  );
  // imagePromptGuidance reads pi's models catalog from the default path — point it at our temp one.
  const restoreAgentDir = setEnv("PI_CODING_AGENT_DIR", modelsDir);
  try {
    // No configured model can read images: feature has no reroute target, so the gate refuses.
    writeConfig(dir, { model: { default: "local/text", strong: "local/text" } });
    const refusal = imagePromptGuidance(dir, "feature").refusal;
    assert.match(refusal ?? "", /feature's model can't read images and no configured model reads images/);
    assert.match(
      refusal ?? "",
      /declare image input on a vision model in pi's models\.json, or point a tier at one/,
    );
    // A vision strong tier reroutes a blind read: the notice says where the prompt runs.
    writeConfig(dir, { model: { default: "local/text", strong: "local/vision" } });
    const notice = imagePromptGuidance(dir, "feature").notice;
    assert.match(notice ?? "", /feature's model can't read images; this prompt runs on strong \(local\/vision\)/);
    const text = imageSection();
    assert.match(text, /refuse an image when the target role reads none and no tier can/);
    assert.match(text, /the command says where it will run/);
  } finally {
    restoreAgentDir();
  }
});
