import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { HELP, helpStanzas } from "../src/cli/cli-help.js";
import { DOCTOR_CHECK_NAMES } from "../src/doctor/doctor-check-names.js";
import { piBackend } from "../src/pi/pi-backend.js";
import { claudeBackend } from "../src/agent/claude/claude-backend.js";
import { opencodeBackend } from "../src/agent/opencode/opencode-backend.js";
import { codexBackend } from "../src/agent/codex/codex-backend.js";

/** Every `tumwater <command>` the current docs quote is a command `tumwater help` lists, and
 * every doctor check name the docs quote is a row `tumwater doctor` prints, so a rename cannot
 * leave a stale name in the docs. Tests only; no source change. */

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const BANNER = "> Written before the 2026-10-16 plain-terms rename";
const INLINE_RE = /`tumwater ([a-z][\w-]*)/g;
const FENCED_RE = /^\s*(?:\$ )?tumwater ([a-z][\w-]*)/;
/** A check name quoted right after `doctor`, `doctor's` or the split `doctor` + backtick +
 * `'s` form docs/how-it-works.md uses: the possessive or a plain space, then the quoted name.
 * A closing code-span backtick (`tumwater doctor` row) is never an anchor by itself. */
const DOCTOR_RE = /doctor(?:`'s|'s)?[ \t]+[`"]([^`"]+)[`"]/g;

function docFiles(): string[] {
  const docs = fs.readdirSync(`${ROOT}docs`).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`);
  return ["README.md", "DEVELOPMENT.md", ...docs].filter((rel) => {
    const head = fs.readFileSync(ROOT + rel, "utf8").split("\n").slice(0, 5).join("\n");
    return !head.includes(BANNER);
  });
}

/** `"<file>:<line> <word>"` for each quoted command mention in a doc. */
function mentions(rel: string): string[] {
  const out: string[] = [];
  let fenced = false;
  fs.readFileSync(ROOT + rel, "utf8").split("\n").forEach((line, i) => {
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
  fs.readFileSync(ROOT + rel, "utf8").split("\n").forEach((line, i) => {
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
    .map((rel) => fs.readFileSync(ROOT + rel, "utf8"))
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
  const doc = fs.readFileSync(ROOT + "docs/feature-doctor.md", "utf8");
  const m = /runs (\d+) named checks/.exec(doc);
  assert.ok(m !== null, "docs/feature-doctor.md no longer says \"runs N named checks\"");
  assert.equal(
    Number(m[1]),
    DOCTOR_CHECK_NAMES.length,
    `docs/feature-doctor.md claims ${m[1]} named checks but DOCTOR_CHECK_NAMES holds ${DOCTOR_CHECK_NAMES.length}`,
  );
});
