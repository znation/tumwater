import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";

/** Guard: the removed model-failure fallback vocabulary must not reappear in docs or README. */

const ROOT = repoRoot(fileURLToPath(import.meta.url));

const RETIRED_PHRASES = [
  "Model failure fallback",
  "model_fallback_started",
  "model_fallback_ended",
  "on fallback model (primary failing)",
];

function docFiles(): string[] {
  const docs = fs
    .readdirSync(path.join(ROOT, "docs"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => `docs/${f}`);
  return ["README.md", ...docs];
}

test("docs/feature-model-fallback.md and docs/implementation-model-fallback.md do not exist", () => {
  for (const f of [
    "docs/feature-model-fallback.md",
    "docs/implementation-model-fallback.md",
  ]) {
    assert.ok(
      !fs.existsSync(path.join(ROOT, f)),
      `${f} should not exist — the model-failure fallback was removed`
    );
  }
});

test("retired model-fallback phrases are absent from README and docs", () => {
  for (const rel of docFiles()) {
    const abs = path.join(ROOT, rel);
    const lines = fs.readFileSync(abs, "utf8").split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      for (const phrase of RETIRED_PHRASES) {
        if (line.includes(phrase)) {
          assert.fail(
            `Retired phrase "${phrase}" found at ${rel}:${i + 1}: ${line.trim()}`
          );
        }
      }
    }
  }
});
