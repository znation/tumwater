// The reader of pi's own saved default (src/pi/pi-settings.ts): every settings file is written
// in a temp dir, so the reader never touches the host's real ~/.pi/agent — and the project-root
// override seam is exercised with its own temp project dir.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { piSettingsPath, readPiDefaultModel, readPiThinkingLevel } from "../src/pi/pi-settings.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";

function writeSettings(agentDir: string, body: unknown): string {
  const file = path.join(agentDir, "settings.json");
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(body));
  return file;
}

test("piSettingsPath derives settings.json beside the models catalog", () => {
  assert.equal(piSettingsPath("/a/agent/models.json"), path.join("/a/agent", "settings.json"));
  assert.equal(piSettingsPath(path.join("x", "models.json")), path.join("x", "settings.json"));
});

test("readPiDefaultModel reads pi's saved default pair and its thinking", () => {
  const project = tmpdir("pi-default-project-");
  const file = writeSettings(tmpdir("pi-default-a-"), {
    defaultProvider: "prov",
    defaultModel: "org/m:route",
    defaultThinkingLevel: "low",
  });
  assert.deepEqual(readPiDefaultModel(file, project), { provider: "prov", model: "org/m:route", thinking: "low" });

  // A modelThinkingLevels entry for the exact pair wins over defaultThinkingLevel — pi's
  // precedence.
  const file2 = writeSettings(tmpdir("pi-default-b-"), {
    defaultProvider: "prov",
    defaultModel: "org/m:route",
    defaultThinkingLevel: "low",
    modelThinkingLevels: { "prov/org/m:route": "high" },
  });
  assert.deepEqual(readPiDefaultModel(file2, project), { provider: "prov", model: "org/m:route", thinking: "high" });
});

test("readPiDefaultModel reads as null when the saved default cannot be known", () => {
  const project = tmpdir("pi-default-null-project-");
  // A missing file.
  assert.equal(readPiDefaultModel(path.join(tmpdir("pi-null-missing-"), "settings.json"), project), null);
  // Malformed JSON.
  const malformed = path.join(tmpdir("pi-null-bad-"), "settings.json");
  writeFileDeep(malformed, "{ not json");
  assert.equal(readPiDefaultModel(malformed, project), null);
  // defaultModel without defaultProvider — pi uses a saved default only as a pair.
  assert.equal(
    readPiDefaultModel(writeSettings(tmpdir("pi-null-pair-"), { defaultModel: "org/m:route" }), project),
    null,
  );
  // enabledModels scoped: pi starts on the first scoped model, not the saved pair.
  assert.equal(
    readPiDefaultModel(
      writeSettings(tmpdir("pi-null-scoped-"), { defaultProvider: "prov", defaultModel: "org/m:route", enabledModels: ["x/*"] }),
      project,
    ),
    null,
  );
});

test("readPiDefaultModel re-reads a rewritten settings.json (stat-keyed cache stays fresh)", () => {
  const project = tmpdir("pi-default-stale-project-");
  const file = writeSettings(tmpdir("pi-default-stale-"), {
    defaultProvider: "prov",
    defaultModel: "org/old:m",
  });
  assert.deepEqual(readPiDefaultModel(file, project), { provider: "prov", model: "org/old:m" });
  // Rewrite the file with a different model: the stat key (dev/ino/mtime/size) changes, so
  // a later read must not serve the stale saved default.
  writeFileDeep(file, JSON.stringify({
    defaultProvider: "prov",
    defaultModel: "org/new:m",
    defaultThinkingLevel: "high",
  }));
  assert.deepEqual(
    readPiDefaultModel(file, project),
    { provider: "prov", model: "org/new:m", thinking: "high" },
    "the rewritten model and its thinking are served, not the stale pair",
  );
  // A third read is stable: the fresh value is cached under the new stat key.
  assert.deepEqual(readPiDefaultModel(file, project), { provider: "prov", model: "org/new:m", thinking: "high" });
});

test("a project .pi/settings.json that names a default key makes the read null", () => {
  const settings = writeSettings(tmpdir("pi-override-settings-"), {
    defaultProvider: "prov",
    defaultModel: "org/m:route",
  });
  // A project override naming defaultModel: pi's final choice depends on whether it trusts the
  // project, so tumwater shows nothing.
  const overrideRoot = tmpdir("pi-override-project-");
  fs.mkdirSync(path.join(overrideRoot, ".pi"), { recursive: true });
  fs.writeFileSync(path.join(overrideRoot, ".pi", "settings.json"), JSON.stringify({ defaultModel: "other/model" }));
  assert.equal(readPiDefaultModel(settings, overrideRoot), null);

  // A project override naming only `theme` leaves the result unchanged.
  const benignRoot = tmpdir("pi-override-benign-");
  fs.mkdirSync(path.join(benignRoot, ".pi"), { recursive: true });
  fs.writeFileSync(path.join(benignRoot, ".pi", "settings.json"), JSON.stringify({ theme: "dark" }));
  assert.deepEqual(readPiDefaultModel(settings, benignRoot), { provider: "prov", model: "org/m:route" });
});

test("a project override appearing after a cached read takes effect on the next read", () => {
  const settings = writeSettings(tmpdir("pi-live-override-settings-"), {
    defaultProvider: "prov",
    defaultModel: "org/m:route",
  });
  const project = tmpdir("pi-live-override-project-");
  // First read: no project override, so the saved pair is what the cache now holds.
  assert.deepEqual(readPiDefaultModel(settings, project), { provider: "prov", model: "org/m:route" });
  // The operator adds a project-local override naming a default key while settings.json itself
  // is untouched: pi's final choice now depends on whether it trusts the project, so the next
  // read must be null — a cache that folded the override into the settings-keyed load would
  // keep serving the stale pair (the GUI server polls status in one long-lived process).
  fs.mkdirSync(path.join(project, ".pi"), { recursive: true });
  fs.writeFileSync(path.join(project, ".pi", "settings.json"), JSON.stringify({ defaultModel: "other/model" }));
  assert.equal(readPiDefaultModel(settings, project), null);
  // Removing the override flips the result back on the next read, again without settings.json
  // changing.
  fs.rmSync(path.join(project, ".pi", "settings.json"));
  assert.deepEqual(readPiDefaultModel(settings, project), { provider: "prov", model: "org/m:route" });
});

test("two project roots sharing one settings.json do not collide in the cache", () => {
  const settings = writeSettings(tmpdir("pi-shared-settings-"), {
    defaultProvider: "prov",
    defaultModel: "org/m:route",
  });
  const overridden = tmpdir("pi-shared-overridden-");
  fs.mkdirSync(path.join(overridden, ".pi"), { recursive: true });
  fs.writeFileSync(path.join(overridden, ".pi", "settings.json"), JSON.stringify({ defaultModel: "other/model" }));
  const plain = tmpdir("pi-shared-plain-");
  // The override-less root reads first and caches the pair under the shared settings path…
  assert.deepEqual(readPiDefaultModel(settings, plain), { provider: "prov", model: "org/m:route" });
  // …so the overridden root must still judge its OWN override: null, not the cached pair.
  assert.equal(readPiDefaultModel(settings, overridden), null);
  assert.deepEqual(readPiDefaultModel(settings, plain), { provider: "prov", model: "org/m:route" });
});

test("readPiThinkingLevel falls back past a torn level and reads undefined when neither field names one", () => {
  // A modelThinkingLevels entry that is not a string is not pi's level: the pair's
  // defaultThinkingLevel answers instead.
  const torn = writeSettings(tmpdir("pi-thinking-torn-"), {
    defaultThinkingLevel: "high",
    modelThinkingLevels: { "p/q": 3 },
  });
  assert.equal(readPiThinkingLevel(torn, "p/q"), "high");
  // Neither field names a string level — a torn entry with no default, a non-string
  // default, an empty object: pi uses its built-in default, so the reader says undefined.
  assert.equal(
    readPiThinkingLevel(writeSettings(tmpdir("pi-thinking-no-default-"), { modelThinkingLevels: { "p/q": 3 } }), "p/q"),
    undefined,
  );
  assert.equal(
    readPiThinkingLevel(writeSettings(tmpdir("pi-thinking-num-default-"), { defaultThinkingLevel: 7 }), "p/q"),
    undefined,
  );
  assert.equal(readPiThinkingLevel(writeSettings(tmpdir("pi-thinking-empty-"), {}), "p/q"), undefined);
});
