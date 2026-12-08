/** The ACP image bridge (plans/paseo-acp.md "The prompt turn", part 8/10): ACP `image` blocks
 * become the inbox's image input and ride a prompt turn to the queue — attached under the
 * prompt when the role's model reads images, refused with the inbox's own sentence (the count,
 * size, type and blind-role rules) when it does not, and the reroute notice passed on when a
 * vision tier takes the blind read. The unit half pins the block-to-input mapping; the turn half
 * drives startPromptTurn over a real temp checkout with the models catalog pointed at a temp
 * dir (PI_CODING_AGENT_DIR), so every refusal wording is the inbox's own, not a copy. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { imageDataBlocks, imageDataToInputs } from "../src/acp/acp-images.js";
import { startPromptTurn } from "../src/acp/acp-turn.js";
import { queuedRolePrompts } from "../src/inbox/inbox.js";
import { PROMPT_IMAGE_MAX_BYTES, PROMPT_IMAGES_MAX_COUNT } from "../src/inbox/inbox-attachments.js";
import { roleInboxDir } from "../src/paths.js";
import { tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { writeModelsFile } from "./fixtures/models-fixtures.js";
import { setEnv } from "./helpers/env.js";

const b64 = (s: string): string => Buffer.from(s).toString("base64");

test("imageDataBlocks keeps data-carrying image blocks in order and skips the rest", () => {
  const prompt = [
    null,
    { type: "text", text: "look" },
    { type: "image" }, // No data: not an attachment.
    { type: "image", data: b64("a"), mimeType: "image/png" },
    { type: "image", data: 42 }, // Data of the wrong shape: not an attachment.
    { type: "image", data: b64("b"), mimeType: "image/jpeg" },
  ];
  assert.deepEqual(imageDataBlocks(prompt).map((b) => b.mimeType), ["image/png", "image/jpeg"]);
  assert.deepEqual(imageDataBlocks("not an array"), []);
});

test("imageDataToInputs names each block from its mime type's extension", () => {
  const inputs = imageDataToInputs(imageDataBlocks([
    { type: "image", data: b64("a"), mimeType: "image/png" },
    { type: "image", data: b64("b"), mimeType: "image/jpeg" },
    { type: "image", data: b64("c"), mimeType: "IMAGE/JPG" },
    { type: "image", data: b64("d"), mimeType: "image/webp" },
    { type: "image", data: b64("e"), mimeType: "image/tiff" }, // Unread: subtype kept.
    { type: "image", data: b64("f") }, // No mime: named "image" whole.
    { type: "image", data: b64("g"), mimeType: "application/pdf" }, // Not an image mime: "image" whole.
  ]));
  assert.deepEqual(inputs.map((i) => i.name), [
    "image.png", "image.jpg", "image.jpg", "image.webp", "image.tiff", "image", "image",
  ]);
  assert.equal(inputs[0]!.dataBase64, b64("a"));
});

// The turn half. Each scenario points PI_CODING_AGENT_DIR at a temp models catalog and seeds
// the checkout's config, so imagePromptGuidance reads the fixtures, never the host's pi install.

interface ImageRig {
  root: string;
  updates: Record<string, unknown>[];
  done: Promise<{ stopReason: string }>;
}

/** A turn rig over one prepared checkout (config already seeded, models catalog already
 * pointed at the fixture). */
function imageTurnRig(root: string, images: { name: string; dataBase64: string }[], role = "director"): ImageRig {
  const updates: Record<string, unknown>[] = [];
  const turn = startPromptTurn({
    root,
    role,
    text: "look at this",
    images,
    send: (update) => { updates.push(update as Record<string, unknown>); },
    readLiveness: () => ({ state: "running" }),
    intervalMs: 5,
  });
  return { root, updates, done: turn.done };
}

const chunkTexts = (rig: ImageRig): string[] =>
  rig.updates
    .filter((u) => u.sessionUpdate === "agent_message_chunk")
    .map((u) => (u.content as { text?: string } | undefined)?.text ?? "");

/** The models fixture's shape: a text-only and a vision model under one provider. */
const MODELS = JSON.stringify({
  providers: {
    local: { models: [{ id: "text" }, { id: "vision", input: ["text", "image"] }] },
  },
});

const png = { name: "shot.png", dataBase64: b64("x") };
const jpeg = { name: "photo.jpeg", dataBase64: b64("y") };

/** Run one scenario under the temp models catalog, restoring the env after. */
async function withModelsDir(fn: () => Promise<void> | void): Promise<void> {
  const modelsDir = tmpdir("acp-images-models-");
  writeModelsFile(modelsDir, MODELS);
  const restore = setEnv("PI_CODING_AGENT_DIR", modelsDir);
  try {
    await fn();
  } finally {
    restore();
  }
}

const queuedFiles = (root: string, role: string): string[] => {
  const dir = roleInboxDir(root, role);
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};

test("png and jpeg blocks ride the queued prompt as attached images", async () => {
  await withModelsDir(() => {
    const root = tmpdir();
    writeConfig(root, { model: { default: "local/vision", strong: "local/vision" } });
    const rig = imageTurnRig(root, [png, jpeg]);
    // A vision role says nothing: the card is the only pre-queue message.
    assert.equal(rig.updates[0]!.sessionUpdate, "tool_call");
    assert.equal(rig.updates[0]!.status, "pending");
    const queued = queuedRolePrompts(root, "director");
    assert.equal(queued.length, 1);
    assert.equal((queued[0]!.match(/\[image attached: /g) ?? []).length, 2, "one reference line per image");
    // The saved files carry the images' extensions (the queue file's stem is the name).
    assert.match(queued[0]!, /\[image attached: .+\.png\]/);
    assert.match(queued[0]!, /\[image attached: .+\.jpeg\]/);
    // The saved images sit beside the queue file.
    assert.equal(queuedFiles(root, "director").filter((f) => /\.(png|jpeg)$/.test(f)).length, 2);
    void rig.done;
  });
});

test("a fifth image, an oversize image, an unsupported type and a blind role each refuse with the inbox's sentence and queue nothing", async () => {
  await withModelsDir(async () => {
    // A vision config for the first three (their refusals are shape rules, not capability).
    const five = Array.from({ length: PROMPT_IMAGES_MAX_COUNT + 1 }, (_, i) => ({
      name: `shot${i}.png`, dataBase64: b64("x"),
    }));
    const first = imageTurnRig(tmpdir(), five);
    assert.match(chunkTexts(first)[0] ?? "", new RegExp(`at most ${PROMPT_IMAGES_MAX_COUNT} images per prompt \\(got ${five.length}\\)`));
    assert.deepEqual(queuedRolePrompts(first.root, "director"), []);
    assert.equal((await first.done).stopReason, "end_turn");

    const oversize = { name: "big.png", dataBase64: Buffer.alloc(PROMPT_IMAGE_MAX_BYTES + 1).toString("base64") };
    const second = imageTurnRig(tmpdir(), [oversize]);
    assert.match(chunkTexts(second)[0] ?? "", /big\.png" is \d+ bytes — at most \d+ \(\d+ MiB\) per image/);
    assert.deepEqual(queuedRolePrompts(second.root, "director"), []);
    assert.equal((await second.done).stopReason, "end_turn");

    // An unsupported mime keeps its subtype; a missing one names the block "image".
    const root3 = tmpdir();
    writeConfig(root3, { model: { default: "local/vision", strong: "local/vision" } });
    const tiff = imageTurnRig(root3, [{ name: "scan.tiff", dataBase64: b64("z") }]);
    assert.match(chunkTexts(tiff)[0] ?? "", /unsupported image type "\*\.tiff"/);
    assert.deepEqual(queuedRolePrompts(root3, "director"), []);
    const noMime = imageTurnRig(root3, [{ name: "data", dataBase64: b64("z") }]);
    assert.match(chunkTexts(noMime)[0] ?? "", /unsupported image type "data"/);
    assert.equal((await tiff.done).stopReason, "end_turn");
    assert.equal((await noMime.done).stopReason, "end_turn");

    // A blind role with no reroute: the guide's refusal, nothing queued.
    const root4 = tmpdir();
    writeConfig(root4, { model: { default: "local/text", strong: "local/text" } });
    const blind = imageTurnRig(root4, [png]);
    assert.match(chunkTexts(blind)[0] ?? "", /director's model can't read images and no configured model reads images for it/);
    assert.deepEqual(queuedRolePrompts(root4, "director"), []);
    assert.equal((await blind.done).stopReason, "end_turn");
  });
});

test("a reroute notice is passed on and the prompt queues", async () => {
  await withModelsDir(() => {
    const root = tmpdir();
    // A text default with a vision strong tier reroutes the blind read: notice, not refusal.
    // (The director's own seam needs no reroute, so the prompted role is feature.)
    writeConfig(root, { model: { default: "local/text", strong: "local/vision" } });
    const rig = imageTurnRig(root, [png], "feature");
    assert.equal(rig.updates[0]!.sessionUpdate, "tool_call", "the queued card comes first");
    assert.ok(
      chunkTexts(rig).some((t) =>
        t.includes("feature's model can't read images; this prompt runs on strong (local/vision)"),
      ),
      "the reroute notice",
    );
    assert.equal(queuedRolePrompts(root, "feature").length, 1, "and the prompt is queued");
    void rig.done;
  });
});
