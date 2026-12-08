import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { HELP, helpStanzas } from "../src/cli/cli-help.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { TOP_LEVEL_KEYS } from "../src/config/config-schema.js";
import { piBackend } from "../src/pi/pi-backend.js";
import { claudeBackend } from "../src/agent/claude/claude-backend.js";
import { opencodeBackend } from "../src/agent/opencode/opencode-backend.js";
import { codexBackend } from "../src/agent/codex/codex-backend.js";

/** Every `tumwater <command>` the current docs quote is a command `tumwater help` lists, and
 * every doctor check name the docs quote is a row `tumwater doctor` prints, so a rename cannot
 * leave a stale name in the docs. Tests only; no source change. */

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const BANNER = "> Written before the 2026-10-16 plain-terms rename";
const INLINE_RE = /`tumwater ([a-z][\w-]*)/g;
const FENCED_RE = /^\s*(?:\$ )?tumwater ([a-z][\w-]*)/;
/** A check name quoted right after `doctor`, `doctor's` or the split `doctor` + backtick +
 * `'s` form docs/how-it-works.md uses: the possessive or a plain space, then the quoted name.
 * A closing code-span backtick (`tumwater doctor` row) is never an anchor by itself. */
const DOCTOR_RE = /doctor(?:`'s|'s)?[ \t]+[`"]([^`"]+)[`"]/g;

function docFiles(): string[] {
  const docs = fs.readdirSync(path.join(ROOT, "docs")).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`);
  return ["README.md", "DEVELOPMENT.md", ...docs].filter((rel) => {
    const head = fs.readFileSync(path.join(ROOT, rel), "utf8").split("\n").slice(0, 5).join("\n");
    return !head.includes(BANNER);
  });
}

/** `"<file>:<line> <word>"` for each quoted command mention in a doc. */
function mentions(rel: string): string[] {
  const out: string[] = [];
  let fenced = false;
  fs.readFileSync(path.join(ROOT, rel), "utf8").split("\n").forEach((line, i) => {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      return;
    }
    if (rel === "docs/glossary.md" && line.startsWith("|")) return;
    const words = fenced
      ? [FENCED_RE.exec(line)?.[1]]
      : [...line.matchAll(INLINE_RE)].map((m) => m[1]);
    for (const w of words) if (w) out.push(`${rel}:${i + 1} ${w}`);
  });
  return out;
}

test("every command the docs quote is a command `tumwater help` lists", () => {
  const known = new Set(helpStanzas(HELP).map((s) => s.command));
  const stale = docFiles()
    .flatMap(mentions)
    .filter((m) => !known.has(m.slice(m.lastIndexOf(" ") + 1)));
  assert.deepEqual(stale, []);
});

test("the scan finds command mentions in README.md and docs/how-it-works.md", () => {
  assert.ok(mentions("README.md").length > 0);
  assert.ok(mentions("docs/how-it-works.md").length > 0);
});

/** `{ where, name }` for each doctor-check-name mention quoted in a doc: the quoted
 * phrase directly after `doctor` or `doctor's` (glossary table rows skipped, so its rename
 * table stays; fenced blocks and banner-tagged files skipped, as in the command scan). */
function doctorMentions(rel: string): { where: string; name: string }[] {
  const out: { where: string; name: string }[] = [];
  let fenced = false;
  fs.readFileSync(path.join(ROOT, rel), "utf8").split("\n").forEach((line, i) => {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      return;
    }
    if (fenced) return;
    if (rel === "docs/glossary.md" && line.startsWith("|")) return;
    for (const m of line.matchAll(DOCTOR_RE)) {
      const name = m[1];
      if (name !== undefined) out.push({ where: `${rel}:${i + 1}`, name });
    }
  });
  return out;
}

test("every doctor check name the docs quote is a row `tumwater doctor` prints", () => {
  const known = new Set<string>(DOCTOR_CHECK_NAMES);
  const stale = docFiles()
    .flatMap(doctorMentions)
    .filter((m) => !known.has(m.name))
    .map((m) => `${m.where} ${m.name}`);
  assert.deepEqual(stale, []);
});

test("every registered backend's binEnv variable is named in the override docs", () => {
  const docs = ["docs/backends.md", "docs/config.md"]
    .map((rel) => fs.readFileSync(path.join(ROOT, rel), "utf8"))
    .join("\n");
  const backends = [piBackend, claudeBackend, opencodeBackend, codexBackend];
  for (const backend of backends) {
    assert.ok(
      docs.includes(backend.binEnv),
      `${backend.id}'s binEnv ${backend.binEnv} is named in no override doc`,
    );
  }
});

test("docs/feature-doctor.md's claimed doctor check count equals DOCTOR_CHECK_NAMES.length", () => {
  const doc = fs.readFileSync(path.join(ROOT, "docs/feature-doctor.md"), "utf8");
  const m = /runs (\d+) named checks/.exec(doc);
  assert.ok(m !== null, "docs/feature-doctor.md no longer says \"runs N named checks\"");
  assert.equal(
    Number(m[1]),
    DOCTOR_CHECK_NAMES.length,
    `docs/feature-doctor.md claims ${m[1]} named checks but DOCTOR_CHECK_NAMES holds ${DOCTOR_CHECK_NAMES.length}`,
  );
});

/** The top-level config keys the doctor's own modules read: every `config?.KEY` / `config.KEY`
 * on a non-comment line of src/doctor/*.ts where KEY is a `TOP_LEVEL_KEYS` member — the allow-list
 * membership also filters out string literals like "config.json" and "config.toml". Tests only;
 * no source change. */
function doctorConfigKeyReads(): Set<string> {
  const dir = path.join(ROOT, "src/doctor");
  const found = new Set<string>();
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
    for (const line of fs.readFileSync(`${dir}/${file}`, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) continue;
      for (const m of line.matchAll(/config\??\.(\w+)/g)) {
        if (m[1] !== undefined && (TOP_LEVEL_KEYS as readonly string[]).includes(m[1])) found.add(m[1]);
      }
    }
  }
  return found;
}

/** The backticked words in docs/feature-doctor.md's "Config keys it reads" bullet: from the
 * bullet's line to the next top-level bullet or end of file. Tests only; no source change. */
function doctorDocConfigKeys(): Set<string> {
  const lines = fs.readFileSync(path.join(ROOT, "docs/feature-doctor.md"), "utf8").split("\n");
  const start = lines.findIndex((l) => l.includes("**Config keys it reads**"));
  assert.notEqual(start, -1, "docs/feature-doctor.md no longer has a **Config keys it reads** bullet");
  const found = new Set<string>();
  for (let i = start; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (i > start && line.startsWith("- ")) break;
    for (const m of line.matchAll(/`(\w+)`/g)) {
      if (m[1] !== undefined) found.add(m[1]);
    }
  }
  return found;
}

test("docs/feature-doctor.md's config-key list names exactly the keys the doctor modules read", () => {
  const read = doctorConfigKeyReads();
  const documented = doctorDocConfigKeys();
  assert.ok(read.size > 0, "the scan finds no config keys in src/doctor — the shapes have drifted");
  const missing = [...read].filter((k) => !documented.has(k));
  const extra = [...documented].filter((k) => !read.has(k));
  assert.deepEqual(
    { missing, extra },
    { missing: [], extra: [] },
    "docs/feature-doctor.md's config-key list must follow the doctor's reads in both directions",
  );
});

test("docs/feature-doctor.md names no `--only` flag", () => {
  const doc = fs.readFileSync(path.join(ROOT, "docs/feature-doctor.md"), "utf8");
  assert.ok(!doc.includes("--only"), "docs/feature-doctor.md names a `--only` flag that does not exist");
});
