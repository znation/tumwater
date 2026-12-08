import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./helpers/repo-root.js";
import { feedConfigOptions } from "../src/acp/acp-config-options.js";
import { FEED_BURST_MAX, FEED_BURST_WINDOW_MS } from "../src/acp/acp-feed.js";
import { AGENT_MODES } from "../src/acp/acp-session-open.js";
import { availableCommandNames, type TeamControlDeps } from "../src/acp/acp-commands.js";
import { elsewhereRefusal } from "../src/team/team-liveness.js";
import { startLogPath } from "../src/paths.js";
import { TUMWATER_CONTRACT } from "../paseo-plugin/shared/contract.js";
import { statusArgs } from "../paseo-plugin/server/status-rows.js";

/** docs/paseo.md against the ACP command table (plans/paseo-acp.md part 10): every command the
 * table registers appears in the doc as `/name`, so a new command cannot ship without its docs.
 * The table is read from the source's COMMANDS rows rather than through `availableCommands()`,
 * which narrows the offer by session state; the doc must cover the whole table. Tests only; no
 * source change. */

const ROOT = repoRoot(fileURLToPath(import.meta.url));
const DOC = fs.readFileSync(path.join(ROOT, "docs/paseo.md"), "utf8");
const TABLE = fs.readFileSync(path.join(ROOT, "src/acp/acp-commands.ts"), "utf8");

/** The command names of the table: the `{ name: "help", … }` rows of COMMANDS. */
const names = [...TABLE.matchAll(/^\s*\{ name: "([a-z]+)"/gm)].map((m) => m[1]!);

test("the command table is readable (the row pattern matches)", () => {
  assert.ok(names.length >= 10, `expected the full command table, found ${names.length} rows`);
  assert.deepEqual(names, [...new Set(names)]);
});

test("docs/paseo.md names every command the table registers", () => {
  const missing = names.filter((name) => !DOC.includes(`/${name}`));
  assert.deepEqual(missing, []);
});

test("docs/paseo.md names the Paseo version tested", () => {
  assert.match(DOC, /0\.18\.2/);
});

/** The activity-feed section's level bullets: `- \`quiet\` — …`, the `merges` bullet marked
 * "(the default)". Compared against the option values and default of feedConfigOptions. */
test("docs/paseo.md's feed levels equal feedConfigOptions' values, default marked", () => {
  const bullets = [...DOC.matchAll(/^- `([a-z]+)`( \(the default\))? —/gm)];
  const option = feedConfigOptions()[0]!;
  assert.deepEqual(
    bullets.map((b) => b[1]),
    option.options.map((o) => o.value),
    "docs/paseo.md's activity-feed level bullets disagree with feedConfigOptions' option values",
  );
  const docDefault = bullets.find((b) => b[2] !== undefined)?.[1];
  assert.equal(
    docDefault,
    option.currentValue,
    `docs/paseo.md marks \`${docDefault}\` as the default but feedConfigOptions' currentValue is
     \`${option.currentValue}\``,
  );
});

/** The burst figures: "more than 20 updates per 10 seconds" equal FEED_BURST_MAX and
 * FEED_BURST_WINDOW_MS, and the quoted fold message equals the template acp-feed.ts emits. */
test("docs/paseo.md's burst cap figures equal FEED_BURST_MAX and FEED_BURST_WINDOW_MS", () => {
  const count = /more than (\d+) updates/.exec(DOC);
  const window = /per (\d+) seconds/.exec(DOC);
  assert.ok(count && window, "docs/paseo.md no longer states the burst cap as 'more than N updates per M seconds'");
  assert.equal(
    Number(count[1]),
    FEED_BURST_MAX,
    `docs/paseo.md says \`more than ${count[1]} updates\` but FEED_BURST_MAX is ${FEED_BURST_MAX}`,
  );
  assert.equal(
    Number(window[1]),
    FEED_BURST_WINDOW_MS / 1000,
    `docs/paseo.md says \`per ${window[1]} seconds\` but FEED_BURST_WINDOW_MS is ${FEED_BURST_WINDOW_MS}`,
  );
});

test("docs/paseo.md's quoted fold message equals the one acp-feed.ts emits", () => {
  const feedSrc = fs.readFileSync(path.join(ROOT, "src/acp/acp-feed.ts"), "utf8");
  const template = /`\$\{(\w+)\} more events — \/status`/.exec(feedSrc);
  const quoted = /folds into one "([^"]+)"/.exec(DOC);
  assert.ok(template, "acp-feed.ts no longer emits a `${word} more events — /status` template");
  assert.ok(quoted, "docs/paseo.md no longer quotes the fold message");
  const emitted = template[0].slice(1, -1).replace("${" + template[1] + "}", "N");
  assert.equal(
    quoted[1],
    emitted,
    `docs/paseo.md quotes "${quoted[1]}" but acp-feed.ts emits "${emitted}"`,
  );
});

/** The mode picker sentence: the backticked mode ids in order equal AGENT_MODES' ids. */
test("docs/paseo.md's mode ids equal AGENT_MODES' ids in order", () => {
  const sentence = /power switch:([\s\S]*?)\n\n/.exec(DOC);
  assert.ok(sentence, "docs/paseo.md no longer describes the mode picker after 'power switch:'");
  const docIds = [...sentence[1]!.matchAll(/`([a-z]+)`/g)].map((m) => m[1]!);
  assert.deepEqual(
    docIds,
    AGENT_MODES.map((m) => m.id),
    `docs/paseo.md's mode ids ${JSON.stringify(docIds)} disagree with AGENT_MODES'
     ${JSON.stringify(AGENT_MODES.map((m) => m.id))}`,
  );
});

/** A TeamControlDeps stub carrying only readLiveness — availableCommandNames reads no other dep. */
function stubDeps(state: "down" | "running"): TeamControlDeps {
  return { readLiveness: () => ({ state }) } as unknown as TeamControlDeps;
}

test("docs/paseo.md's availability rule matches availableCommandNames in all three states", () => {
  const uninitialized = /an uninitialized session offers ([^;]+);/.exec(DOC);
  assert.ok(uninitialized, "docs/paseo.md no longer states what an uninitialized session offers");
  const docUninit = [...uninitialized[1]!.matchAll(/`\/(\w+)`/g)].map((m) => m[1]!);
  assert.deepEqual(
    docUninit,
    availableCommandNames({ root: "/repo", initialized: false }, stubDeps("running")),
    `docs/paseo.md's uninitialized offers ${JSON.stringify(docUninit)} disagree with
     availableCommandNames' ${JSON.stringify(availableCommandNames({ root: "/repo", initialized: false }, stubDeps("running")))}`,
  );
  assert.match(DOC, /everything but `\/init`/, "docs/paseo.md no longer says an initialized session offers everything but /init");
  assert.match(
    DOC,
    /`\/start` only while the team is down/,
    "docs/paseo.md no longer says /start is offered only while the team is down",
  );
  const down = availableCommandNames({ root: "/repo", initialized: true }, stubDeps("down"));
  const up = availableCommandNames({ root: "/repo", initialized: true }, stubDeps("running"));
  assert.deepEqual(down, names.filter((n) => n !== "init"), "initialized+down must offer everything but /init (table names)");
  assert.deepEqual(up, names.filter((n) => n !== "init" && n !== "start"), "initialized+up must offer everything but /init and /start (table names)");
});

/** The one-team refusal sentence: the doc's quoted template, placeholders substituted, equals
 * elsewhereRefusal's output for the same sentinels. */
test("docs/paseo.md's refusal sentence equals elsewhereRefusal's output", () => {
  const frag = /`this repository's team[\s\S]*?`/.exec(DOC);
  assert.ok(frag, "docs/paseo.md no longer quotes the one-team refusal sentence");
  const docSentence = frag[0].slice(1, -1).replace(/\s+/g, " ");
  const sentinels = { root: "R", branch: "B", pid: 1 };
  const expected = docSentence
    .replaceAll("<root>", sentinels.root)
    .replaceAll("<branch>", sentinels.branch)
    .replaceAll("<n>", String(sentinels.pid));
  assert.equal(
    expected,
    elsewhereRefusal(sentinels),
    `docs/paseo.md's refusal sentence (placeholders substituted) disagrees with elsewhereRefusal's
     output`,
  );
});

/** The handshake: the doc's `tumwater paseo status --contract 1` names TUMWATER_CONTRACT and
 * the status subcommand statusArgs starts with. */
test("docs/paseo.md's handshake command names TUMWATER_CONTRACT and the status subcommand", () => {
  const built = `tumwater ${statusArgs([]).join(" ")} --contract ${TUMWATER_CONTRACT}`;
  assert.ok(
    DOC.includes(`\`${built}\``),
    `docs/paseo.md no longer quotes the handshake as \`${built}\` (from statusArgs([]) and TUMWATER_CONTRACT)`,
  );
});

/** The start-log path: the doc's `.tumwater/log/start.log` equals startLogPath's tail under
 * STATE_DIR. */
test("docs/paseo.md's start-log path equals startLogPath's tail", () => {
  const quoted = /appends its output to `([^`]+)`/.exec(DOC);
  assert.ok(quoted, "docs/paseo.md no longer quotes the start-log path");
  const built = path.relative("/sentinel-root", startLogPath("/sentinel-root"));
  assert.equal(
    quoted[1]!.split("/").join(path.sep),
    built,
    `docs/paseo.md quotes \`${quoted[1]}\` but startLogPath's tail under the root is \`${built}\``,
  );
});
