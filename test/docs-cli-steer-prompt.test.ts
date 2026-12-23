// Pins docs/cli.md's "Steer the project" table row's `tumwater prompt` inbox-family segment —
// the submit forms and their json ack, the --list grouping and its filters, --show, the
// --cancel/--top/--bottom verbs and their acknowledgement object, --edit's three forms and its
// deferral rules, and the --attach image gate — to the code that emits them, so a changed ack
// field, refusal sentence, list wording or image limit breaks a named case instead of silently
// stale-ing the doc. Emitters measured: cmdPrompt and its mode runners (runPromptSubmit,
// runPromptList, runPromptShow, runPromptCancel, runPromptTop/Bottom, runPromptEdit) with the
// shared reply helpers sayPromptOutcome/sayReorderOutcome/sayPromptGone, the guard renderer
// sayQueueGuardOutcome, and the image gate runPromptImageGate in src/inbox/prompt-commands.ts;
// promptLengthProblem and
// imagePromptGuidance in src/inbox/inbox-submit.ts; readPromptImageFiles and its extension,
// size and count rules in src/inbox/inbox-attachments.ts; parsePromptArgs and
// parsePromptDeferral (the --at grammar, the `now` sentinel and the 90d cap) in
// src/cli/cli-command-args.ts; failFollowJsonRival and failOverDurationCap in src/cli/cli-args.ts;
// queuedListRows/renderQueuedList/queuedAgeSuffix/queuedRowsMatching/listWideScope in
// src/inbox/inbox.ts; the dashboard Inbox tab's Role picker beside its Search box and its
// per-row Move to top / Move to back buttons in src/ui/gui/gui-client-backlog.ts (whose
// handlers post the queue file and role to the /api/prompt-top and /api/prompt-bottom routes);
// and the requestWake confirmation line in src/operator/operator-intent.ts. Part 2/4 of the
// row's pin; the siblings pin the row's git verbs, its backlog filing/list verbs and its
// backlog mutations. The behavior side of these commands is pinned without the doc by
// test/cli-prompt-queue.test.ts, test/cli-prompt-show.test.ts, test/cli-prompt-follow.test.ts,
// test/cli-prompt-strictness.test.ts, test/inbox-attachments.test.ts and
// test/prompt-commands.test.ts; this file pins the doc side of the same contract and the
// doc-to-emitter link, deriving every expected value from the row text, the fixture's own
// prompts, or the served browser script — never from the emitter's own output and never by
// importing the emitter's constants. The "same gate the dashboard's composer enforces" claim is
// a code fact — src/gui/gui-prompt-commands.ts imports the same imagePromptGuidance the CLI's
// gate calls — noted beside the gate case, not re-tested here. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { initProject } from "../src/init/init.js";
import { CLI, cli, cliWithEnv } from "./helpers/cli-harness.js";
import { submitPrompt, submitRolePrompt } from "../src/inbox/inbox-submit.js";
import { dequeueRolePrompt, queuedRolePrompts } from "../src/inbox/inbox.js";
import { DIRECTOR_ROLE } from "../src/roles/roles.js";
import { loadConfig, saveConfig } from "../src/config/config.js";
import { roleInboxDir } from "../src/paths.js";
import { makeRepo, tmpdir } from "./fixtures/repo-fixtures.js";
import { writeModelsFile } from "./fixtures/models-fixtures.js";
import { cliDocRowSegment, quotedClaim, quotedFieldList } from "./helpers/doc-claims.js";
import { editorStub } from "./helpers/editor-stub.js";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";
import { cmdPrompt } from "../src/inbox/prompt-commands.js";
import { followSeams, runFollowedView } from "./fixtures/follow-fixtures.js";
import { sleep } from "./helpers/wait.js";

// --- the row and its prompt-inbox segment ---

/** The clause that opens the row's prompt-inbox segment: everything before it is the row's
 * operator-git-verb claims, pinned by part 1/4 (test/docs-cli-steer-git.test.ts). */
const PROMPT_CLAUSE = '`tumwater prompt "prefer no third-party deps"`';

/** The clause that closes the segment: the backlog filing verbs after it belong to parts 3/4
 * and 4/4. */
const BUG_CLAUSE = '`tumwater bug "<symptom>"`';

/** The row's prompt-inbox segment, whitespace-collapsed: from the prompt clause up to the bug
 * clause. A moved or renamed boundary fails by name so the slice cannot silently widen. */
function promptSegment(): string {
  return cliDocRowSegment("Steer the project", PROMPT_CLAUSE, BUG_CLAUSE, "prompt-inbox");
}

// --- doc-side claims: the row says what the emitters must do ---

test("the row's submit claim: text to the director's inbox, --role, --file (- for stdin) and --at's shapes and cap", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: text submits to the director's inbox",
    /sends a message to the director's inbox/);
  quotedClaim(segment, "docs cli.md Steer row: --role aims at one role's next run",
    /add `--role <id>` to aim it at one role's next run/);
  quotedClaim(segment, "docs cli.md Steer row: --file reads the text from a file, - for stdin",
    /`--file <path>` \(`-` for stdin\) to read the text from a file/);
  quotedClaim(segment, "docs cli.md Steer row: --at sends it later once the duration passes",
    /`--at <duration>` to send it later, once the duration passes \(45s, 90m, 1h30m, 1d; capped at 90d\)/);
});

test("the row's list claim: numbered, grouped by role, wait times and the 4096-character prefill cap", () => {
  const segment = promptSegment();
  const match = quotedClaim(segment, "docs cli.md Steer row: the --list contract",
    /`tumwater prompt --list \[-f\/--follow\]` shows the inbox messages numbered and grouped by role, with how long each has waited, and each line naming the prompt's length against the (\d+)-character prefill cap \(`--json` for scripts\)/);
  assert.equal(match[1], "4096", "the row's prefill cap is no longer 4096");
});

test("the row's --role list-scoping claim keeps the listed sections, base ids include instances, numbers unchanged", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: --role keeps the listed roles' sections",
    /`--role <id>\[,<id>\.\.\.\]` keeps only the listed roles' sections \(a base id includes its instances\), under the same numbers/);
});

test("the row's Inbox tab Role picker claim sits beside the Search box and is remembered across reloads", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: the Inbox tab's Role picker beside its Search box",
    /the dashboard's Inbox tab offers the same role scope as a Role picker beside its Search box \(remembered across reloads\)/);
});

test("the row's --grep claim: a flag-shaped pattern is the literal text to match", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: --grep keeps only the messages containing the text",
    /`--grep <text>` keeps only the messages containing the text/);
  quotedClaim(segment, "docs cli.md Steer row: a flag-shaped --grep pattern is literal text",
    /\(a flag-shaped pattern after `--grep`, like `--list --grep --show`, is the literal text to match, not that flag\)/);
});

test("the row's follow claim: repaint cadence, parent-death ending, composition and the --json refusal", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: -f/--follow repaints until Ctrl+C or the parent exits",
    /`-f\/--follow` repaints the list every couple of seconds until Ctrl\+C or the process that started it exits/);
  quotedClaim(segment, "docs cli.md Steer row: a backgrounded follow does not outlive its parent",
    /\(a backgrounded follow does not outlive its parent, like `logs -f`\)/);
  quotedClaim(segment, "docs cli.md Steer row: follow composes with --role and --grep, refuses --json",
    /composing with `--role` and `--grep` and refusing `--json` \(a live view is one repainted document, not one snapshot\)/);
});

test("the row's --show claim: the Nth entry in full, read-only, as --list numbers them", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: --show prints the Nth entry in full",
    /`tumwater prompt --show <n>` prints the Nth entry in full — the whole message, read-only, as `--list` numbers them/);
  quotedClaim(segment, "docs cli.md Steer row: --show --role disambiguates and --json prints the entry as data",
    /\(`--role <id>` disambiguates like `--cancel`, and `--json` prints the entry as data\)/);
});

test("the row's cancel/top/bottom claim: list numbering, the front-and-back moves, and the deferral that still holds", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: --cancel removes the Nth entry as --list shows them",
    /`tumwater prompt --cancel <n>` removes the Nth entry as `--list` shows them/);
  quotedClaim(segment, "docs cli.md Steer row: --top moves the Nth entry to the front so the role dequeues it next",
    /`tumwater prompt --top <n>` moves the Nth entry as `--list` shows them to the front of its role's inbox, so the role dequeues it next/);
  quotedClaim(segment, "docs cli.md Steer row: --bottom is the reverse, moving it to the back",
    /`tumwater prompt --bottom <n>` is the reverse, moving it to the back/);
  quotedClaim(segment, "docs cli.md Steer row: an --at deferral still holds until its time",
    /\(a `--at` deferral still holds until its time;/);
});

test("the row's dashboard move-buttons claim: per-row buttons address the queue file, the CLI verbs the position", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: the Inbox tab's per-row Move buttons address the queue file",
    /the dashboard's Inbox tab offers the same moves per row — its Move to top and Move to back buttons address the queue file, `tumwater prompt --top` and `--bottom` the position/);
});

test("the row's --expect-id claim: the four verbs' guard, the promptId row field, the refusal sentence, and the named refusals", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: the four position verbs take the optional --expect-id",
    /the four position verbs — `--cancel`, `--top`, `--bottom` and `--edit`'s three forms — each take an optional `--expect-id <id>` carrying the prompt's stable id/);
  quotedClaim(segment, "docs cli.md Steer row: --list --json shows the id as promptId, the prose row unchanged",
    /which `prompt --list --json` now shows on every row as `promptId` \(the prose row is unchanged — the id stays plumbing\)/);
  quotedClaim(segment, "docs cli.md Steer row: a moved position refuses with the shared sentence, writing nothing",
    /a position now holding another prompt refuses with `prompt <n> is now <id> — the list changed since you read it; nothing changed`, writing nothing/);
  quotedClaim(segment, "docs cli.md Steer row: the flag on the non-position modes refuses by name",
    /the flag on `--list`, `--show` or a submit form refuses by name/);
});

test("the row enumerates the acknowledgement object's fields, statuses, the gone preview rule, and the prose-only failures", () => {
  const segment = promptSegment();
  const fields = quotedClaim(segment, "docs cli.md Steer row: the acknowledgement object's fields",
    /prints one `\{ ([^}]+) \}` acknowledgement object in place of the prose reply/);
  assert.deepEqual(fields[1]!.split(",").map((f) => f.trim()), ["position", "role", "status", "preview"]);
  quotedClaim(segment, "docs cli.md Steer row: position is the position addressed",
    /`position` is the position addressed/);
  quotedClaim(segment, "docs cli.md Steer row: role is the resolved role even when --role scoped it",
    /`role` the resolved role \(even when `--role` scoped it\)/);
  const statuses = quotedFieldList(segment, "docs cli.md Steer row: the acknowledgement's status words",
    /`status` ((?:`[^`]+`, )+`[^`]+` or `[^`]+`)/);
  assert.deepEqual(statuses, ["cancelled", "edited", "topped", "bottomed"]);
  quotedClaim(segment, "docs cli.md Steer row: gone when dequeued between resolution and the write",
    /\(or `gone` when the prompt was dequeued between resolution and the write\)/);
  quotedClaim(segment, "docs cli.md Steer row: preview is exactly the prose preview, absent for gone",
    /and `preview` exactly what the text reply shows \(absent for `gone`\)/);
  quotedClaim(segment, "docs cli.md Steer row: a list-wide ambiguity or miss still fails without JSON",
    /a list-wide ambiguity or miss still fails without JSON/);
});

test("the row's submit-ack claim: one queued object, notBefore on --at, the advisory on stderr, and the follow rival", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: --json on the submit forms prints one queued acknowledgement",
    /`--json` on the submit forms \(text, `--file`, `--at`, `--attach`\) prints one `\{ command:"prompt", role, status:"queued" \}` acknowledgement object in place of the prose confirmation and wake lines/);
  quotedClaim(segment, "docs cli.md Steer row: notBefore is the delivery time on the --at form",
    /\(adding `notBefore`, the delivery time, on the `--at` form; an image advisory rides stderr\)/);
  quotedClaim(segment, "docs cli.md Steer row: the submit ack remains a rival of --list's follow",
    /and remains a rival of `-f\/--follow`, which `--list` refuses it for/);
});

test("the row's edit claim: three forms, the rewritten entry's kept position and wait time, noChange, gone, --at replace and clear", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: --edit rewrites the Nth entry in place",
    /`tumwater prompt --edit <n> "new text" \[--attach <path>\]` rewrites the Nth entry in place/);
  quotedClaim(segment, "docs cli.md Steer row: --edit takes the replacement from a file or opens the editor",
    /\(or `--edit <n> --file <path>` takes the replacement from a file, or bare `--edit <n>` opens the prompt in `\$VISUAL`\/`\$EDITOR`, an unchanged buffer writing nothing\)/);
  quotedClaim(segment, "docs cli.md Steer row: the edit ack's status words include noChange and gone",
    /`status` `edited`, `noChange` for an unchanged buffer \(the no-op, with no `preview`\) or `gone`/);
  quotedClaim(segment, "docs cli.md Steer row: an edit keeps its position and wait time",
    /keeping its position and wait time/);
  quotedClaim(segment, "docs cli.md Steer row: --at on an edit replaces the deferral, --at now clears it",
    /`--at <duration>` on an edit \(capped at 90d\) replaces the entry's deferral with a fresh one, while `--at now` clears it so the prompt delivers at once/);
  quotedClaim(segment, "docs cli.md Steer row: the edit reply names the new delivery time and --json adds notBefore",
    /\(the reply then names the new delivery time, and `--json` adds `notBefore`\)/);
  quotedClaim(segment, "docs cli.md Steer row: an edit appends --attach images after the ones it carries",
    /and appends any `--attach` images after the ones it already carries/);
});

test("the row's attach claim: repeatable up to 4 images of six formats at most 5 MiB, and the blind-read gate", () => {
  const segment = promptSegment();
  quotedClaim(segment, "docs cli.md Steer row: --attach is repeatable up to 4 images of six formats",
    /`--attach <path>` \(repeatable, up to 4 images — png, jpg, jpeg, gif, webp, bmp, each at most 5 MiB\)/);
  quotedClaim(segment, "docs cli.md Steer row: the attachment is read by the receiving role at its next run",
    /attaches an image the receiving role reads at its next run, whether it is sent or edited/);
  quotedClaim(segment, "docs cli.md Steer row: a blind read is refused up front naming the fix",
    /when the target role's model cannot read images the attachment is refused up front naming the fix/);
  quotedClaim(segment, "docs cli.md Steer row: a vision reroute says where the message will run",
    /\(unless the role reroutes a blind read to a vision tier, in which case the command says where the message will run — the same gate the dashboard's composer enforces\)/);
});

// --- fixtures shared by the behavior cases ---

/** An initialized repo for one CLI-harness case. */
async function promptRepo(name: string): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, name);
  return repo;
}

/** The repo's config with a blind primary model and (optionally) a vision strong tier, plus the
 * pi models.json the gate resolves against: the seeding prompt-commands.test.ts's own gate
 * cases use, so the gate's answer is the same one the row promises. */
async function seedImageGate(repo: string, strong: string): Promise<{ modelsDir: string; imgDir: string }> {
  const modelsDir = tmpdir("docs-steer-prompt-models-");
  writeModelsFile(
    modelsDir,
    JSON.stringify({ providers: { local: { models: [{ id: "text" }, { id: "vision", input: ["text", "image"] }] } } }),
  );
  const imgDir = tmpdir("docs-steer-prompt-img-");
  const cfg = loadConfig(repo);
  cfg.model = { default: "local/text", strong };
  saveConfig(repo, cfg);
  return { modelsDir, imgDir };
}

/** The environment that points pi's models.json at `modelsDir`, for the spawned CLI. */
function imageEnv(modelsDir: string): NodeJS.ProcessEnv {
  return { PI_CODING_AGENT_DIR: modelsDir };
}

/** A minimal image file for one accepted extension: the harness never opens the images, so the
 * bytes only have to exist (inbox-attachments.test.ts's PNG stands in the same way). */
function imageFile(dir: string, name: string): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"));
  return file;
}

// --- submit: the forms, the --at shapes and cap, and the json ack ---

test("submit queues to the director's inbox or the named role's, with the wake line after the confirmation", async () => {
  const repo = await promptRepo("docs cli steer prompt submit");
  let r = await cli(repo, "prompt", "prefer no third-party deps");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^added to the director's inbox$/m);
  assert.match(r.stdout, /^wake requested for director/m);
  assert.deepEqual(queuedRolePrompts(repo, "director"), ["prefer no third-party deps"]);

  r = await cli(repo, "prompt", "--role", "qa", "check the flow");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^added to qa's inbox$/m);
  assert.deepEqual(queuedRolePrompts(repo, "qa"), ["check the flow"]);
  assert.deepEqual(queuedRolePrompts(repo, "director"), ["prefer no third-party deps"], "the scoped submit left the director's queue alone");
});

test("--file reads the text from a file, and - reads stdin", async () => {
  const repo = await promptRepo("docs cli steer prompt file");
  const file = path.join(repo, "steer.txt");
  fs.writeFileSync(file, "read me from the file\n");
  let r = await cli(repo, "prompt", "--file", file);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /added to the director's inbox/);
  assert.equal(dequeueRolePrompt(repo, DIRECTOR_ROLE), "read me from the file");

  const stdin = spawnSync(process.execPath, [CLI, "prompt", "--file", "-"], {
    cwd: repo, timeout: 20_000, input: "hi from stdin\n", encoding: "utf8",
  });
  assert.equal(stdin.status, 0, stdin.stderr);
  assert.match(stdin.stdout, /added to the director's inbox/);
  assert.equal(dequeueRolePrompt(repo, DIRECTOR_ROLE), "hi from stdin");
});

test("--at queues the four row shapes with their delivery prose, caps past 90d, and `now` delivers at once", async () => {
  const repo = await promptRepo("docs cli steer prompt at");
  const shapes = [
    ["45s", "45s", 45_000],
    ["90m", "90m", 90 * 60_000],
    ["1h30m", "90m", 90 * 60_000],
    ["1d", "1d", 24 * 60 * 60_000],
  ] as const;
  // The prose names the delivery delay in durationLabel's canonical vocabulary (the row's
  // shapes are the parse forms): 1h30m and 90m are the same 5400s, labelled `90m`.
  for (const [delay, label, ms] of shapes) {
    const before = Date.now();
    const r = await cli(repo, "prompt", "--at", delay, `deferred ${delay}`, "--json");
    assert.equal(r.code, 0, r.stderr);
    const payload = JSON.parse(r.stdout) as { command: string; role: string; status: string; notBefore: number };
    assert.equal(payload.command, "prompt");
    assert.equal(payload.role, "director");
    assert.equal(payload.status, "queued");
    assert.ok(typeof payload.notBefore === "number" && payload.notBefore >= before && payload.notBefore <= Date.now() + ms + 5_000,
      `--at ${delay}'s ack notBefore is the delivery time: ${payload.notBefore}`);
    const prose = await cli(repo, "prompt", "--at", delay, `deferred prose ${delay}`);
    assert.match(prose.stdout, new RegExp(`added to the director's inbox — delivers in ${label}`));
  }
  // The cap the row names: past 90d the submit fails before anything is queued.
  const over = await cli(repo, "prompt", "--at", "91d", "too far out");
  assert.equal(over.code, 1);
  assert.match(over.stderr, /--at is capped at 90d \(got 91d\)/);

  // `now` clears the deferral: no countdown in the prose, no notBefore in the ack.
  const now = await cli(repo, "prompt", "--at", "now", "deliver at once", "--json");
  assert.equal(now.code, 0, now.stderr);
  const nowPayload = JSON.parse(now.stdout) as Record<string, unknown>;
  assert.equal(nowPayload.notBefore, undefined, "the `now` form carries no notBefore");
  const nowProse = await cli(repo, "prompt", "--at", "now", "deliver at once prose");
  assert.match(nowProse.stdout, /^added to the director's inbox$/m);
});

test("the submit --json ack is one queued object for the director or the named role, with no wake line", async () => {
  const repo = await promptRepo("docs cli steer prompt submit json");
  const r = await cli(repo, "prompt", "--role", "qa", "check the flow", "--json");
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { command: "prompt", role: "qa", status: "queued" });
  assert.doesNotMatch(r.stdout, /added to|wake requested/, "the ack replaces the prose confirmation and wake lines");
  assert.deepEqual(queuedRolePrompts(repo, "qa"), ["check the flow"]);
});

// --- list: the grouping, the filters, the json shape, and the follow rules ---

test("--list numbers each role's section with its wait time and the prompt's length against the 4096 cap", async () => {
  const repo = await promptRepo("docs cli steer prompt list");
  const long = "x".repeat(120);
  submitPrompt(repo, "director task");
  submitRolePrompt(repo, "qa", "qa one");
  submitRolePrompt(repo, "qa", long);
  const r = await cli(repo, "prompt", "--list");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^director:\n1\. director task \(queued \d+[smh] ago\) \[\d+ of 4096 chars\]$/m);
  assert.match(r.stdout, /^qa:\n1\. qa one \(queued \d+[smh] ago\) \[\d+ of 4096 chars\]$/m);
  assert.match(r.stdout, new RegExp(`2\\. ${long} \\(queued \\d+[smh] ago\\) \\[${long.length} of 4096 chars\\]`));
});

test("--role keeps the listed roles' sections under the same numbers, a base id including its instances", async () => {
  const repo = await promptRepo("docs cli steer prompt list role");
  const cfg = loadConfig(repo);
  cfg.roles.feature = { ...cfg.roles.feature!, instances: 2 };
  saveConfig(repo, cfg);
  submitRolePrompt(repo, "feature", "feature task");
  submitRolePrompt(repo, "feature-2", "feature two task");
  submitRolePrompt(repo, "qa", "qa one");

  const r = await cli(repo, "prompt", "--list", "--role", "feature,qa");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /feature:\n1\. feature task/);
  assert.match(r.stdout, /feature-2:\n1\. feature two task/, "the base id's instance keeps its own section");
  assert.match(r.stdout, /qa:\n1\. qa one/, "the comma list keeps the second listed role's section");
});

test("--grep treats a flag-shaped pattern as literal text, and a no-match names the pattern", async () => {
  const repo = await promptRepo("docs cli steer prompt grep");
  submitPrompt(repo, "first task");
  submitPrompt(repo, "add a --show toggle");
  submitRolePrompt(repo, "qa", "qa one");

  const r = await cli(repo, "prompt", "--list", "--grep", "--show");
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.includes("add a --show toggle"), "the flag-shaped pattern matched as text");
  assert.ok(!r.stdout.includes("first task") && !r.stdout.includes("qa one"), "only the matching row is kept");

  const miss = await cli(repo, "prompt", "--list", "--grep", "--json");
  assert.equal(miss.code, 0, miss.stderr);
  assert.match(miss.stdout, /^no queued prompt matches "--json"$/m, "no match keeps the prose, naming the literal pattern");
});

test("--list --json prints one document whose rows carry the rendered list's fields", async () => {
  const repo = await promptRepo("docs cli steer prompt list json");
  submitPrompt(repo, "director task");
  submitRolePrompt(repo, "qa", "qa one");
  const r = await cli(repo, "prompt", "--list", "--json");
  assert.equal(r.code, 0, r.stderr);
  const doc = JSON.parse(r.stdout) as { prompts: { role: string; position: number; text: string; chars: number }[] };
  assert.deepEqual(doc.prompts.map((p) => [p.role, p.position, p.text]), [
    ["director", 1, "director task"],
    ["qa", 1, "qa one"],
  ]);
  assert.equal(doc.prompts[0]!.chars, "director task".length);
});

test("--list -f refuses --json, and the followed view composes with --role and --grep until its parent exits", async (t) => {
  const repo = await promptRepo("docs cli steer prompt follow");
  const rival = await cli(repo, "prompt", "--list", "-f", "--json");
  assert.equal(rival.code, 1);
  assert.match(rival.stderr, /prompt --json prints one document; -f\/--follow repaints a live view — drop one of them/);

  // The followed view runs in-process with the follow's seams (cli-prompt-follow.test.ts's
  // drive): the frame is the --role/--grep-filtered list, and the parent-death watch ends it.
  submitPrompt(repo, "director task");
  submitRolePrompt(repo, "qa", "qa one");
  submitRolePrompt(repo, "readme", "docs task");
  await sleep(50);
  const parent = { value: 4242 };
  const out = await runFollowedView(
    t,
    (seams) => cmdPrompt(repo, ["--list", "-f", "--role", "qa"], seams),
    followSeams(() => parent.value),
    (o) => (o.match(/qa one/g) ?? []).length,
    2,
    () => (parent.value = 1),
  );
  assert.match(out, /qa one/, "the composed frame carries the scoped row");
  assert.ok(!out.includes("director task") && !out.includes("docs task"), "the --role scope dropped the other sections");
});

// --- show: the full entry as data, and the ambiguity the row's --role disambiguates ---

test("--show prints the entry in full under the header --list numbers it, and --json prints the row as data", async () => {
  const repo = await promptRepo("docs cli steer prompt show");
  const long = "please: " + Array(4).fill("a line that runs past the eighty-character preview").join(" ");
  submitPrompt(repo, "short first");
  submitPrompt(repo, long);
  const list = await cli(repo, "prompt", "--list");
  assert.equal(list.code, 0, list.stderr);
  assert.match(list.stdout, /^2\. please:/m, "the list numbers the long prompt 2");

  const r = await cli(repo, "prompt", "--show", "2");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^director #2 \(queued \d+[smh] ago\)$/m);
  assert.ok(r.stdout.includes(long), `the show view prints the whole prompt:\n${r.stdout}`);
  assert.ok(!r.stdout.includes("…"), "no preview ellipsis in the show view");

  const json = await cli(repo, "prompt", "--show", "2", "--json");
  assert.equal(json.code, 0, json.stderr);
  const row = JSON.parse(json.stdout) as { role: string; position: number; text: string; chars: number };
  assert.equal(row.role, "director");
  assert.equal(row.position, 2);
  assert.equal(row.text, long);
  assert.equal(row.chars, long.length);
});

test("--show reports a shared position as ambiguous, naming the --role escape hatch", async () => {
  const repo = await promptRepo("docs cli steer prompt show ambiguous");
  submitRolePrompt(repo, "qa", "qa one");
  submitRolePrompt(repo, "readme", "docs one");
  const r = await cli(repo, "prompt", "--show", "1");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /position 1 is in more than one role's inbox \((qa, readme|readme, qa)\) — name one with --role <id>/);
  const scoped = await cli(repo, "prompt", "--show", "1", "--role", "qa");
  assert.equal(scoped.code, 0, scoped.stderr);
  assert.match(scoped.stdout, /^qa #1 /m);
});

// --- cancel / top / bottom: the ack object, the gone race, the prose-only failures ---

test("--cancel reports the removed text, and --json answers the acknowledgement object", async () => {
  const repo = await promptRepo("docs cli steer prompt cancel");
  submitPrompt(repo, "drop me");
  const prose = await cli(repo, "prompt", "--cancel", "1");
  assert.equal(prose.code, 0, prose.stderr);
  assert.match(prose.stdout, /^cancelled \(director\): drop me$/m);

  submitPrompt(repo, "drop me too");
  const json = await cli(repo, "prompt", "--cancel", "1", "--json");
  assert.equal(json.code, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), { position: 1, role: "director", status: "cancelled", preview: "drop me too" });
  assert.deepEqual(queuedRolePrompts(repo, "director"), [], "the cancel removed the entry");
});

test("--top and --bottom move the entry and answer topped and bottomed in the ack object", async () => {
  const repo = await promptRepo("docs cli steer prompt reorder");
  submitRolePrompt(repo, "qa", "first");
  submitRolePrompt(repo, "qa", "second");
  submitRolePrompt(repo, "qa", "third");

  const top = await cli(repo, "prompt", "--top", "3", "--role", "qa", "--json");
  assert.equal(top.code, 0, top.stderr);
  assert.deepEqual(JSON.parse(top.stdout), { position: 3, role: "qa", status: "topped", preview: "third" });
  assert.deepEqual(queuedRolePrompts(repo, "qa"), ["third", "first", "second"], "the entry moved to the front");

  const bottom = await cli(repo, "prompt", "--bottom", "1", "--role", "qa", "--json");
  assert.equal(bottom.code, 0, bottom.stderr);
  assert.deepEqual(JSON.parse(bottom.stdout), { position: 1, role: "qa", status: "bottomed", preview: "third" });
  assert.deepEqual(queuedRolePrompts(repo, "qa"), ["first", "second", "third"], "the entry moved to the back");

  const prose = await cli(repo, "prompt", "--top", "3", "--role", "qa");
  assert.match(prose.stdout, /^topped: third$/m);
});

test("a prompt dequeued between resolution and the write is a clean gone: the ack carries no preview", async () => {
  const repo = await promptRepo("docs cli steer prompt gone");
  // A dangling symlink is the deterministic stand-in for the race (the --cancel race test's
  // build): the position resolves but reading the file hits ENOENT.
  submitPrompt(repo, "alpha");
  const raced = path.join(roleInboxDir(repo, DIRECTOR_ROLE), "9999999999999-000001.md");
  fs.symlinkSync(path.join(repo, "no-such-prompt.md"), raced);

  const r = await cli(repo, "prompt", "--cancel", "2", "--json");
  assert.equal(r.code, 0, `expected clean exit for a gone prompt:\n${r.stderr}`);
  const payload = JSON.parse(r.stdout) as Record<string, unknown>;
  assert.equal(payload.position, 2);
  assert.equal(payload.role, "director");
  assert.equal(payload.status, "gone");
  assert.ok(!("preview" in payload), "the gone ack carries no preview");

  const prose = await cli(repo, "prompt", "--cancel", "2");
  assert.equal(prose.code, 0, prose.stderr);
  assert.match(prose.stdout, /prompt 2 is no longer in the inbox — director already took it/);
  assert.deepEqual(queuedRolePrompts(repo, "director"), ["alpha"], "the gone reply removed nothing");
});

test("a list-wide ambiguity or miss fails without JSON — the stdout carries no ack object", async () => {
  const repo = await promptRepo("docs cli steer prompt miss");
  submitRolePrompt(repo, "qa", "qa one");
  submitRolePrompt(repo, "readme", "docs one");

  const ambiguous = await cli(repo, "prompt", "--cancel", "1", "--json");
  assert.equal(ambiguous.code, 1);
  assert.match(ambiguous.stderr, /position 1 is in more than one role's inbox \((qa, readme|readme, qa)\) — name one with --role <id>/);
  assert.equal(ambiguous.stdout.trim(), "", "the failure prints no acknowledgement object");

  const miss = await cli(repo, "prompt", "--top", "2", "--json");
  assert.equal(miss.code, 1);
  assert.match(miss.stderr, /no prompt at position 2 \(longest inbox holds 1\)/);
  assert.equal(miss.stdout.trim(), "", "the miss prints no acknowledgement object");
});

test("an --at deferral still holds when --top moves the entry to the front", async () => {
  const repo = await promptRepo("docs cli steer prompt deferred move");
  submitPrompt(repo, "deliver now");
  await cli(repo, "prompt", "--at", "1h", "deliver later");

  const moved = await cli(repo, "prompt", "--top", "2");
  assert.equal(moved.code, 0, moved.stderr);
  assert.match(moved.stdout, /^topped \(director\): deliver later$/m);

  const shown = await cli(repo, "prompt", "--show", "1");
  assert.equal(shown.code, 0, shown.stderr);
  assert.match(shown.stdout, /^director #1 \(delivers in 1h\)$/m, "the moved entry still counts down its deferral");
});

test("the Inbox tab's Role picker and per-row Move buttons ride the served script, addressing the queue file", () => {
  // The dashboard's half of the row's claims, pinned against the served browser script the
  // way docs-cli-logs-backlog.test.ts pins the Backlog card's Ready toggle: the Role picker
  // beside the Search box, remembered across reloads, and the Move buttons posting the queue
  // file and role (the CLI verbs take the position instead).
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('let backlogRole = recall("backlog-role") || "";'), "the Role picker's choice is recalled");
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('store("backlog-role", backlogRole);'), "and stored, so a reload restores it");
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('$("backloggrep").value = backlogGrep;'), "the Search box is bound");
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('$("backlogrole").value = backlogRole;'), "the Role picker is bound beside it");
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('qbtn("prompttop", "Move to top")'), "each role's later rows carry Move to top");
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('qbtn("promptbottom", "Move to back")'), "each role's earlier rows carry Move to back");
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes(`const addr = "data-file='" + esc(q.file) + "' data-role='" + esc(q.role) + "'";`),
    "the row's buttons address the queue file and role");
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('postAction("/api/prompt-top", { role: top.dataset.role, file: top.dataset.file }'),
    "the top handler posts the addressed queue file");
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('postAction("/api/prompt-bottom", { role: bottom.dataset.role, file: bottom.dataset.file }'),
    "the bottom handler posts the addressed queue file");
});

// --- edit: the three forms, the kept position and wait time, and the deferral rules ---

test("--edit rewrites the entry in place, keeping its position and wait time, and answers edited", async () => {
  const repo = await promptRepo("docs cli steer prompt edit");
  submitPrompt(repo, "old text");
  const before = await cli(repo, "prompt", "--list", "--json");
  const beforeRow = (JSON.parse(before.stdout) as { prompts: { queuedAtMs: number; chars: number }[] }).prompts[0]!;

  const prose = await cli(repo, "prompt", "--edit", "1", "new text");
  assert.equal(prose.code, 0, prose.stderr);
  assert.match(prose.stdout, /^edited \(director\): new text$/m);

  const after = await cli(repo, "prompt", "--list", "--json");
  const afterRow = (JSON.parse(after.stdout) as { prompts: { position: number; text: string; chars: number; queuedAtMs: number }[] }).prompts[0]!;
  assert.equal(afterRow.position, 1, "the entry kept its position");
  assert.equal(afterRow.text, "new text");
  assert.equal(afterRow.queuedAtMs, beforeRow.queuedAtMs, "the entry kept its wait time");
  assert.deepEqual(queuedRolePrompts(repo, "director"), ["new text"]);

  const json = await cli(repo, "prompt", "--edit", "1", "again", "--json");
  assert.equal(json.code, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), { position: 1, role: "director", status: "edited", preview: "again" });
});

test("--edit --file takes the replacement from a file, and bare --edit opens the editor", async () => {
  const repo = await promptRepo("docs cli steer prompt edit file");
  submitPrompt(repo, "old text");
  const file = path.join(repo, "replacement.txt");
  fs.writeFileSync(file, "file replacement\n");

  const fromFile = await cli(repo, "prompt", "--edit", "1", "--file", file);
  assert.equal(fromFile.code, 0, fromFile.stderr);
  assert.match(fromFile.stdout, /^edited \(director\): file replacement$/m);
  assert.deepEqual(queuedRolePrompts(repo, "director"), ["file replacement"]);

  // Bare --edit with an editor stub that leaves the buffer unchanged: the no-op noChange.
  // The new submit is position 2 (the file replacement kept position 1).
  submitPrompt(repo, "buffer text");
  const same = editorStub("steer-prompt-same", "");
  const unchanged = await cliWithEnv(repo, same.env, ["prompt", "--edit", "2"]);
  assert.equal(unchanged.code, 0, unchanged.stderr);
  assert.match(unchanged.stdout, /^prompt 2 unchanged$/m);

  const stub = editorStub("steer-prompt-changed", 'const f = process.argv[2]; fs.writeFileSync(f, "edited in the editor");');
  const edited = await cliWithEnv(repo, stub.env, ["prompt", "--edit", "2", "--json"]);
  assert.equal(edited.code, 0, edited.stderr);
  assert.deepEqual(JSON.parse(edited.stdout), { position: 2, role: "director", status: "edited", preview: "edited in the editor" });
  assert.deepEqual(queuedRolePrompts(repo, "director"), ["file replacement", "edited in the editor"]);
});

test("--at on an edit replaces the deferral and --at now clears it, the reply naming the delivery time", async () => {
  const repo = await promptRepo("docs cli steer prompt edit at");
  submitPrompt(repo, "plain entry");

  const deferred = await cli(repo, "prompt", "--edit", "1", "--at", "2h", "deferred entry", "--json");
  assert.equal(deferred.code, 0, deferred.stderr);
  const deferredPayload = JSON.parse(deferred.stdout) as { status: string; notBefore: number };
  assert.equal(deferredPayload.status, "edited");
  assert.ok(typeof deferredPayload.notBefore === "number" && deferredPayload.notBefore > Date.now(),
    "the ack's notBefore is the fresh delivery time");
  const deferredProse = await cli(repo, "prompt", "--edit", "1", "--at", "90m", "deferred again");
  assert.match(deferredProse.stdout, / — delivers in 90m$/m);

  const cleared = await cli(repo, "prompt", "--edit", "1", "--at", "now", "deliver at once", "--json");
  assert.equal(cleared.code, 0, cleared.stderr);
  const clearedPayload = JSON.parse(cleared.stdout) as { status: string; notBefore: unknown };
  assert.equal(clearedPayload.status, "edited");
  assert.equal(clearedPayload.notBefore, null, "the cleared deferral answers notBefore null");
  const clearedProse = await cli(repo, "prompt", "--edit", "1", "plain again");
  assert.ok(!clearedProse.stdout.includes("delivers"), "the deferral-less edit's reply names no delivery time");
  const shown = await cli(repo, "prompt", "--show", "1");
  assert.match(shown.stdout, /^director #1 \(queued \d+[smh] ago\)$/m, "the entry delivers at once again");
});

// --- attach: the limits, the formats, and the blind-read gate ---

test("--attach takes up to 4 images of the row's six formats and refuses the over-count, a bad type and the over-size", async () => {
  const repo = await promptRepo("docs cli steer prompt attach");
  const imgDir = tmpdir("docs-steer-prompt-attach-");
  const four = [".png", ".jpg", ".jpeg", ".gif"].map((ext) => imageFile(imgDir, `shot${ext}`));
  const r = await cli(repo, "prompt", ...four.flatMap((f) => ["--attach", f]), "look at these");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /added to the director's inbox with 4 images/);
  assert.equal(queuedRolePrompts(repo, "director").length, 1);

  const five = [...four, imageFile(imgDir, "fifth.png")];
  const over = await cli(repo, "prompt", ...five.flatMap((f) => ["--attach", f]), "too many");
  assert.equal(over.code, 1);
  assert.match(over.stderr, /at most 4 images per prompt \(got 5\)/);

  fs.writeFileSync(path.join(imgDir, "notes.txt"), "text");
  const badTypeRun = await cli(repo, "prompt", "--attach", path.join(imgDir, "notes.txt"), "not an image");
  assert.equal(badTypeRun.code, 1);
  assert.match(badTypeRun.stderr, /unsupported image type "\*\.txt" — expected one of \.png \.jpg \.jpeg \.gif \.webp \.bmp/);

  const oversize = path.join(imgDir, "huge.png");
  fs.writeFileSync(oversize, Buffer.alloc(5 * 1024 * 1024 + 1));
  const big = await cli(repo, "prompt", "--attach", oversize, "too big");
  assert.equal(big.code, 1);
  assert.match(big.stderr, /image "\S*huge\.png" is 5242881 bytes — at most 5242880 \(5 MiB\) per image/);

  // The remaining two formats queue like the first four.
  const rest = [".webp", ".bmp"].map((ext) => imageFile(imgDir, `rest${ext}`));
  const okRest = await cli(repo, "prompt", ...rest.flatMap((f) => ["--attach", f]), "the rest");
  assert.equal(okRest.code, 0, okRest.stderr);
  assert.match(okRest.stdout, /added to the director's inbox with 2 images/);
});

test("a blind read is refused up front naming the fix, and a vision reroute says where the message will run", async () => {
  const repo = await promptRepo("docs cli steer prompt gate");
  const { modelsDir, imgDir } = await seedImageGate(repo, "local/text");
  const img = imageFile(imgDir, "shot.png");
  const env = imageEnv(modelsDir);

  // No configured model can read images: the attach is refused before anything is queued,
  // naming the fix (the shared gate src/gui/gui-prompt-commands.ts's composer handlers call).
  const refused = await cliWithEnv(repo, env, ["prompt", "--role", "feature", "--attach", img, "look at this"]);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /feature's model can't read images and no configured model reads images for it/);
  assert.match(refused.stderr, /declare image input on a vision model in pi's models\.json, or point a tier at one/);
  assert.deepEqual(queuedRolePrompts(repo, "feature"), [], "the refused attachment queues nothing");

  // A vision strong tier reroutes the blind read: the prompt queues and the notice names
  // where it runs — stdout on the prose path.
  const cfg = loadConfig(repo);
  cfg.model = { default: "local/text", strong: "local/vision" };
  saveConfig(repo, cfg);
  const rerouted = await cliWithEnv(repo, env, ["prompt", "--role", "feature", "--attach", img, "look at this"]);
  assert.equal(rerouted.code, 0, rerouted.stderr);
  assert.match(rerouted.stdout, /feature's model can't read images; this prompt runs on strong \(local\/vision\)/);
  assert.match(rerouted.stdout, /added to feature's inbox/);
  assert.equal(queuedRolePrompts(repo, "feature").length, 1);

  // With --json the advisory rides stderr, so stdout stays the one acknowledgement object.
  const json = await cliWithEnv(repo, env, ["prompt", "--role", "feature", "--attach", img, "look again", "--json"]);
  assert.equal(json.code, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), { command: "prompt", role: "feature", status: "queued" });
  assert.match(json.stderr, /feature's model can't read images; this prompt runs on strong \(local\/vision\)/);
});

test("--edit appends its --attach images after the ones the entry already carries", async () => {
  const repo = await promptRepo("docs cli steer prompt edit attach");
  const { modelsDir, imgDir } = await seedImageGate(repo, "local/vision");
  const first = imageFile(imgDir, "first.png");
  const second = imageFile(imgDir, "second.png");
  const env = imageEnv(modelsDir);

  const submit = await cliWithEnv(repo, env, ["prompt", "--role", "feature", "--attach", first, "look at this"]);
  assert.equal(submit.code, 0, submit.stderr);
  const edited = await cliWithEnv(repo, env, ["prompt", "--edit", "1", "--role", "feature", "--attach", second, "look at this"]);
  assert.equal(edited.code, 0, edited.stderr);
  assert.match(edited.stdout, /^edited: look at this/m, "the --role-scoped edit's reply omits the role label");

  // The entry's text carries both reference lines — the carried one first, the appended one
  // after it: the same-extension save lands as the queue stem's `-2` sibling (the shape
  // savePromptImages writes), so the two lines' saved names prove the append order.
  const shown = await cli(repo, "prompt", "--show", "1", "--role", "feature", "--json");
  assert.equal(shown.code, 0, shown.stderr);
  const row = JSON.parse(shown.stdout) as { text: string };
  const refs = row.text.match(/\[image attached: [^\]]+\]/g) ?? [];
  assert.equal(refs.length, 2, `the entry carries both image references:\n${row.text}`);
  assert.match(refs[0]!, /\.png\]$/, "the carried image's reference comes first");
  assert.match(refs[1]!, /-2\.png\]$/, "the appended image's reference follows it");
});

test("the row's --expect-id guard holds at the CLI: promptId rides --list --json, a moved position refuses with the sentence, the non-position modes refuse by name", async () => {
  const repo = await promptRepo("docs cli steer prompt expect-id");
  const first: { promptId?: string } = {};
  submitPrompt(repo, "one", undefined, undefined, first);
  const second: { promptId?: string } = {};
  submitPrompt(repo, "two", undefined, undefined, second);
  const firstId = first.promptId as string;
  const secondId = second.promptId as string;

  // The doc's promptId claim: every row carries the id the submit reported, beside the text
  // the prose list shows.
  const list = await cli(repo, "prompt", "--list", "--json");
  assert.equal(list.code, 0, list.stderr);
  const doc = JSON.parse(list.stdout) as { prompts: { text: string; promptId: string }[] };
  assert.deepEqual(doc.prompts.map((p) => p.promptId), [firstId, secondId]);
  assert.deepEqual(doc.prompts.map((p) => p.text), ["one", "two"]);

  // The doc's refusal claim: the typed edit, the cancel and the top all refuse a moved
  // position with the shared sentence, writing nothing.
  const refusal = `— the list changed since you read it; nothing changed`;
  const edit = await cli(repo, "prompt", "--edit", "2", "--expect-id", firstId, "wrong body");
  assert.equal(edit.code, 1);
  assert.ok(edit.stderr.includes(`prompt 2 is now ${secondId} ${refusal}`), edit.stderr);
  const cancel = await cli(repo, "prompt", "--cancel", "2", "--expect-id", firstId);
  assert.equal(cancel.code, 1);
  assert.ok(cancel.stderr.includes(`prompt 2 is now ${secondId} ${refusal}`), cancel.stderr);
  const top = await cli(repo, "prompt", "--top", "2", "--expect-id", firstId);
  assert.equal(top.code, 1);
  assert.ok(top.stderr.includes(`prompt 2 is now ${secondId} ${refusal}`), top.stderr);
  assert.deepEqual(queuedRolePrompts(repo, "director"), ["one", "two"], "nothing was written or retracted");

  // The doc's match side: the position's own id edits as the flagless call does.
  const ok = await cli(repo, "prompt", "--edit", "2", "--expect-id", secondId, "two fixed");
  assert.equal(ok.code, 0, ok.stderr);
  assert.match(ok.stdout, /edited \(director\): two fixed/);

  // The doc's named-refusal claim: the flag on the non-position modes refuses by name.
  for (const args of [["--list", "--expect-id", "x"], ["--show", "1", "--expect-id", "x"], ["--expect-id", "x", "some prompt"]]) {
    const r = await cli(repo, "prompt", ...args);
    assert.equal(r.code, 1, args.join(" "));
    assert.match(r.stderr, /--expect-id only applies to --cancel, --edit, --top and --bottom/);
  }
});
