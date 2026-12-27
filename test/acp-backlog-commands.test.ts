/** Part 7's ACP backlog commands (src/acp/acp-backlog-commands.ts and
 * src/acp/acp-question-commands.ts) driven with injected cores, the same harness shape as
 * test/acp-commands.test.ts: `/plan` and `/bug` hand the shared
 * backlog-file core the first line's title and the later lines' body and answer the filed
 * heading and stamp or the core's problem sentence; `/questions` renders the open list numbered
 * from 1, `--show <n>` shows one in full, `--answered` lists the answered newest-first, and
 * `--grep`/`--role` narrow the list through the payload's own filter; `/answer` checks its
 * number against the listed question (so a stale number refuses), records the answer with the
 * listed title as the expected title, commits, and wakes the asker — never the CLI's
 * fail()-based cores. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  runAcpCommand,
  helpText,
  defaultTeamControlDeps,
  type CommandContext,
  type TeamControlDeps,
} from "../src/acp/acp-commands.js";
import {
  UNCLOSED_FENCE_MESSAGE,
  questionListPayload,
  type AnswerOutcome,
} from "../src/backlog/backlog-question-answer.js";
import type { FileEntryOutcome } from "../src/backlog/backlog-file-entry.js";
import { renderBacklogListText } from "../src/cli/cli-backlog-view.js";
import { requestWake } from "../src/operator/operator-intent.js";
import { scheduledWakeDir, wakeRequestPath } from "../src/paths.js";
import { readJson } from "./helpers/json-read.js";
import { acpRepo, commitIn, gitRunner, sh, tmpdir, writeBacklogFile, writeConfig } from "./fixtures/repo-fixtures.js";

/** The fake core set: every call lands in `calls` with its arguments; the backlog cores answer
 * from the fixture fields the test overrides, so a test asserts the reply and what (and with
 * what) the command called. The team cores keep the plain defaults of the part-6 harness. */
function fakeDeps(over?: {
  file?: FileEntryOutcome;
  list?: string;
  /** Drive the real renderBacklogListText instead of the fake prose; records no call. */
  realList?: boolean;
  show?: string;
  /** Override the retire member's answer (file, title, committed); default retires "Beta". */
  retire?: { file: string; title: string; committed: boolean };
  /** Override the cancel member's answer; default cancels "Beta" with no claim and no parts. */
  cancel?: { file: string; title: string; committed: boolean; workingOn: string | null; released: { position: number; title: string }[] };
  /** Override the top member's answer (file, title, committed); default tops "Beta". */
  top?: { file: string; title: string; committed: boolean };
  /** Override the bottom member's answer (file, title, committed); default defers "Beta". */
  bottom?: { file: string; title: string; committed: boolean };
  /** Override the edit member's answer (file, title, unchanged, committed); default edits. */
  edit?: { file: string; title: string; unchanged?: true; committed: boolean };
  questions?: { position: number; title: string; body: string; askedBy: string | null }[];
  /** Override the `--answered` list prose; default is the fake's own line. */
  answeredList?: string;
  /** Override the `--show <n> --answered` prose; null drives the past-the-end sentence. */
  answeredShow?: string | null;
  answer?: AnswerOutcome;
  wake?: string | null;
  wakeFailure?: string | null;
  committed?: boolean;
  backlog?: string;
  backlogThrows?: string;
}): { deps: TeamControlDeps; calls: string[] } {
  const calls: string[] = [];
  const deps: TeamControlDeps = {
    readLiveness: () => ({ state: "down" }),
    readPaused: () => false,
    startTeam: async () => { calls.push("startTeam"); return { status: "started", pid: 77, log: "" }; },
    stopNow: () => { calls.push("stopNow"); return "signalled"; },
    scheduleStop: (_root, ms) => { calls.push(`scheduleStop:${ms}`); return { ok: true, message: "scheduled" }; },
    cancelScheduledStop: () => { calls.push("cancelScheduledStop"); throw new Error("unused"); },
    pauseEveryone: () => { calls.push("pauseEveryone"); return true; },
    pauseOneRole: () => { calls.push("pauseOneRole"); return true; },
    resumeEveryone: () => { calls.push("resumeEveryone"); return true; },
    resumeOneRole: () => { calls.push("resumeOneRole"); return true; },
    wakeRoles: (_root, roles) => { calls.push(`wakeRoles:${roles.join(",")}`); return "woken"; },
    listScheduledWakes: (_root, roles) => {
      calls.push(`listScheduledWakes:${roles ? roles.join(",") : "-"}`);
      throw new Error("unused");
    },
    cancelScheduledWake: (_root, position, roles) => {
      calls.push(`cancelScheduledWake:${position}:${roles ? roles.join(",") : "-"}`);
      throw new Error("unused");
    },
    cancelAllScheduledWakes: (_root, roles) => {
      calls.push(`cancelAllScheduledWakes:${roles ? roles.join(",") : "-"}`);
      throw new Error("unused");
    },
    abortRole: (_root, role) => { calls.push(`abortRole:${role}`); return { ok: true, message: "aborted" }; },
    abortAllRoles: () => { calls.push("abortAllRoles"); return { ok: true, message: "aborted all" }; },
    readStatus: async () => { calls.push("readStatus"); throw new Error("unused"); },
    listInbox: () => { calls.push("listInbox"); throw new Error("unused"); },
    cancelInboxAt: (_root, role, position) => { calls.push(`cancelInboxAt:${role}:${position}`); return "cancelled: one"; },
    topInboxAt: () => { calls.push("topInboxAt"); throw new Error("unused"); },
    bottomInboxAt: () => { calls.push("bottomInboxAt"); throw new Error("unused"); },
    editInboxAt: () => { calls.push("editInboxAt"); throw new Error("unused"); },
    initialize: async () => { calls.push("initialize"); throw new Error("unused"); },
    knownRoleIds: () => ["director", "feature", "bugfix"],
    mainConfigPath: async () => null,
    copyMainConfig: async () => { calls.push("copyMainConfig"); },
    fileBacklogEntry: async (root, kind, title, body) => {
      calls.push(`fileBacklogEntry:${root}:${kind}:${title}:${body}`);
      return over?.file ?? { status: "filed", file: kind === "plan" ? "PLANS.md" : "BUGS.md", title, stamp: "reported by the user 2026-12-07", committed: true };
    },
    backlogOverview: (root, flags) => {
      calls.push(`backlogOverview:${root}:${flags.join(" ")}`);
      if (over?.backlogThrows) throw new Error(over.backlogThrows);
      return over?.backlog ?? "backlog overview";
    },
    listBacklog: (root, kind, flags) => {
      if (over?.realList === true) return renderBacklogListText(root, kind, flags);
      calls.push(`listBacklog:${root}:${kind}:${flags.join(" ")}`);
      return over?.list ?? "no open bugs";
    },
    showBacklog: (root, kind, n, done) => {
      calls.push(`showBacklog:${root}:${kind}:${n}${done === true ? ":done" : ""}`);
      return over?.show ?? "shown entry";
    },
    cancelBacklog: async (root, kind, n) => {
      calls.push(`cancelBacklog:${root}:${kind}:${n}`);
      return over?.cancel ?? { file: kind === "plan" ? "PLANS.md" : "BUGS.md", title: "Beta", committed: true, workingOn: null, released: [] };
    },
    topBacklog: async (root, kind, n) => {
      calls.push(`topBacklog:${root}:${kind}:${n}`);
      return over?.top ?? { file: kind === "plan" ? "PLANS.md" : "BUGS.md", title: "Beta", committed: true };
    },
    bottomBacklog: async (root, kind, n) => {
      calls.push(`bottomBacklog:${root}:${kind}:${n}`);
      return over?.bottom ?? { file: kind === "plan" ? "PLANS.md" : "BUGS.md", title: "Beta", committed: true };
    },
    retireBacklog: async (root, kind, n, reason) => {
      calls.push(`retireBacklog:${root}:${kind}:${n}:${reason ?? ""}`);
      return over?.retire ?? { file: kind === "plan" ? "PLANS.md" : "BUGS.md", title: "Beta", committed: true };
    },
    releaseBacklog: () => { calls.push("releaseBacklog"); throw new Error("unused"); },
    editBacklog: async (root, kind, n, title, body) => {
      calls.push(`editBacklog:${root}:${kind}:${n}:${title}:${body}`);
      return over?.edit ?? { file: kind === "plan" ? "PLANS.md" : "BUGS.md", title, committed: true };
    },
    readOpenQuestions: (_root, pattern, roles) => {
      const scope = pattern === undefined && roles === undefined ? "" : `:${pattern ?? ""}:${(roles ?? []).join(",")}`;
      calls.push(`readOpenQuestions${scope}`);
      return { questions: over?.questions ?? [] };
    },
    listAnsweredQuestions: (_root, count, pattern, roles) => {
      calls.push(`listAnsweredQuestions:${count}:${pattern ?? "-"}:${roles ? roles.join(",") : "-"}`);
      return over?.answeredList ?? "answered list";
    },
    showAnsweredQuestion: (_root, n) => {
      calls.push(`showAnsweredQuestion:${n}`);
      return over?.answeredShow === undefined ? "answered question in full" : over.answeredShow;
    },
    recordQuestionAnswer: (_root, n, decision, expectedTitle, keepLines) => {
      calls.push(`recordQuestionAnswer:${n}:${decision}:${expectedTitle}${keepLines ? ":keepLines" : ""}`);
      if (over?.answer !== undefined) return over.answer;
      return { status: "answered", title: expectedTitle, decision };
    },
    wakeAsker: (_root, title) => {
      calls.push(`wakeAsker:${title}`);
      return { wake: over?.wake === undefined ? "woken the asker" : over.wake, failure: over?.wakeFailure ?? null };
    },
    commitOperatorEdit: async (_root, file, subject) => {
      calls.push(`commitOperatorEdit:${file}:${subject}`);
      return over?.committed ?? true;
    },
    listPostReviews: () => { calls.push("listPostReviews"); return "post-merge review queue empty"; },
    showPostReview: (_root, n) => { calls.push(`showPostReview:${n}`); return "shown review"; },
    acceptPostReview: () => { calls.push("acceptPostReview"); throw new Error("unused"); },
    usageReport: () => { calls.push("usageReport"); throw new Error("unused"); },
    usageReportSince: () => { calls.push("usageReportSince"); throw new Error("unused"); },
    doctorReport: async () => { calls.push("doctorReport"); throw new Error("unused"); },
    historyReport: () => { calls.push("historyReport"); throw new Error("unused"); },
  };
  return { deps, calls };
}

const ctx = (over?: Partial<CommandContext>): CommandContext => ({
  root: "/repo",
  initialized: true,
  ...over,
});

test("/plan files through the shared core with the first line's title and no body, and answers the filed heading and stamp", async () => {
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/plan add retry backoff", ctx(), deps);
  assert.deepEqual(calls, ["fileBacklogEntry:/repo:plan:add retry backoff:"]);
  assert.equal(reply, "Filed plan: add retry backoff — PLANS.md ## Planned (reported by the user 2026-12-07).");
});

test("/bug keeps the later lines as the body and files through the same core", async () => {
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/bug doctor hangs\r\n\r\nSteps:\r\n1. run it", ctx(), deps);
  assert.deepEqual(calls, ["fileBacklogEntry:/repo:bug:doctor hangs:\nSteps:\n1. run it"]);
  assert.equal(reply, "Filed bug: doctor hangs — BUGS.md ## Open (reported by the user 2026-12-07).");
});

test("/plan answers the filed line plus the wake-failure clause when the wake tail failed after the commit", async () => {
  const { deps } = fakeDeps({
    file: {
      status: "filed",
      file: "PLANS.md",
      title: "add retry backoff",
      stamp: "reported by the user 2026-12-07",
      committed: true,
      wakeFailure: "EISDIR: illegal operation on a directory",
    },
  });
  const reply = await runAcpCommand("/plan add retry backoff", ctx(), deps);
  assert.equal(
    reply,
    "Filed plan: add retry backoff — PLANS.md ## Planned (reported by the user 2026-12-07).\nthe wake request failed (EISDIR: illegal operation on a directory); feature wakes on its own schedule — run `tumwater wake feature` if it must run sooner.",
  );
});

test("/plan answers the core's problem sentence when a check stops the filing", async () => {
  const { deps, calls } = fakeDeps({ file: { status: "problem", problem: "title required" } });
  assert.equal(await runAcpCommand("/plan", ctx(), deps), "title required");
  assert.deepEqual(calls, ["fileBacklogEntry:/repo:plan::"]);
});

test("/questions lists the open questions numbered, with age and asker, closing with the answer form", async () => {
  const { deps } = fakeDeps({
    questions: [
      { position: 1, title: "Which runner owns retries?", body: "body", askedBy: "qa" },
      { position: 2, title: "Cut v2 now (asked by the qa role 2020-01-01)", body: "", askedBy: "qa" },
    ],
  });
  const reply = await runAcpCommand("/questions", ctx(), deps);
  const lines = reply.split("\n");
  assert.equal(lines[0], "Open questions:");
  assert.equal(lines[1], "1. Which runner owns retries? — asked by qa");
  assert.match(lines[2]!, /^2\. Cut v2 now \(asked by the qa role 2020-01-01\) · since 2020-01-01 \(\d+d\) — asked by qa$/);
  assert.equal(lines[3], "Answer one: /answer <n> <decision>");
});

test("/questions with nothing open says so", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(
    await runAcpCommand("/questions", ctx(), deps),
    "No open questions — the team files one when it needs your decision.",
  );
  assert.deepEqual(calls, ["readOpenQuestions"]);
});

// The `--grep`/`--role` list filters: the narrowed list answers through the same payload the
// CLI's `questions --grep`/`--role` narrow through, so the real-payload arm drives the real
// questionListPayload over a seeded QUESTIONS.md and the fake-driven arms pin what the handler
// records and renders. Kept rows answer under the payload's `position` — the unfiltered
// file-order number — so `/answer <n>` keeps consuming the number the list showed.

test("/questions --grep and --role narrow through the real questionListPayload, keeping unfiltered numbers", async () => {
  const root = tmpdir("acp-questions-filter-");
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    "# q\n\n## Open\n\n### Q1 ship it (asked by feature)\n\nfresh question\n\n### Q2 stale cache? (asked by qa)\n\nthe stale body waits\n\n### Q3 stale lock?\n\nno asker here\n\n## Answered\n\n_None._\n",
  );
  const { deps } = fakeDeps();
  deps.readOpenQuestions = questionListPayload;
  deps.knownRoleIds = () => ["director", "feature", "bugfix", "qa"];
  const answerForm = "Answer one: /answer <n> <decision>";
  // --grep keeps the heading-or-body match under its unfiltered number: Q2 keeps 2, not 1.
  const grep = (await runAcpCommand("/questions --grep stale", ctx({ root }), deps)).split("\n");
  assert.equal(grep[0], "Open questions:");
  assert.equal(grep[1], "2. Q2 stale cache? (asked by qa) — asked by qa");
  assert.equal(grep[2], "3. Q3 stale lock?");
  assert.equal(grep[3], answerForm);
  // --role keeps the asker-clause match; an asker-less heading is excluded by any role scope.
  assert.deepEqual((await runAcpCommand("/questions --role qa", ctx({ root }), deps)).split("\n"), [
    "Open questions:",
    "2. Q2 stale cache? (asked by qa) — asked by qa",
    answerForm,
  ]);
  // The two compose: the intersection of the role scope and the pattern.
  assert.deepEqual((await runAcpCommand("/questions --role qa --grep stale", ctx({ root }), deps)).split("\n"), [
    "Open questions:",
    "2. Q2 stale cache? (asked by qa) — asked by qa",
    answerForm,
  ]);
  // The asker-less Q3 stays out of every role scope, feature's list is Q1 alone.
  assert.deepEqual((await runAcpCommand("/questions --role feature", ctx({ root }), deps)).split("\n"), [
    "Open questions:",
    "1. Q1 ship it (asked by feature) — asked by feature",
    answerForm,
  ]);
});

test("/questions --grep stale --role qa records the pattern and the role ids and renders the kept rows under the payload positions", async () => {
  const { deps, calls } = fakeDeps({
    questions: [
      { position: 2, title: "Q2?", body: "b", askedBy: "qa" },
      { position: 5, title: "Q5?", body: "b", askedBy: null },
    ],
  });
  deps.knownRoleIds = () => ["director", "feature", "bugfix", "qa"];
  const reply = await runAcpCommand("/questions --grep stale --role qa", ctx(), deps);
  assert.deepEqual(calls, ["readOpenQuestions:stale:qa"]);
  assert.deepEqual(reply.split("\n"), [
    "Open questions:",
    "2. Q2? — asked by qa",
    "5. Q5?",
    "Answer one: /answer <n> <decision>",
  ]);
});

test("/questions --grep keeping nothing answers the empty-filter sentence, the bare list its own", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(
    await runAcpCommand("/questions --grep nothing", ctx(), deps),
    "No open questions match — /questions without filters lists the whole queue.",
  );
  assert.deepEqual(calls, ["readOpenQuestions:nothing:"]);
  calls.length = 0;
  assert.equal(
    await runAcpCommand("/questions", ctx(), deps),
    "No open questions — the team files one when it needs your decision.",
  );
  assert.deepEqual(calls, ["readOpenQuestions"]);
});

test("/questions --grep keeps a flag-shaped token in its value slot as filter text, not a rival flag", async () => {
  const { deps, calls } = fakeDeps({
    questions: [{ position: 1, title: "Q1?", body: "b", askedBy: null }],
  });
  for (const word of ["--show", "--answered"]) {
    const reply = await runAcpCommand(`/questions --grep ${word}`, ctx(), deps);
    assert.deepEqual(calls, [`readOpenQuestions:${word}:`], word);
    assert.deepEqual(reply.split("\n"), ["Open questions:", "1. Q1?", "Answer one: /answer <n> <decision>"], word);
    calls.length = 0;
  }
});

test("/questions filter refusals answer their sentence and record no readOpenQuestions call", async () => {
  const { deps, calls } = fakeDeps();
  const forms = /\/questions takes --show <n>, --grep <text> or --role <id>\[,<id>\.\.\.\]/;
  const refusals: [string, RegExp][] = [
    ["/questions --grep", /--grep needs text: \/questions --grep <text>/],
    ["/questions --grep a --grep b", /--grep may only be given once/],
    // The --role repeat refuses the same way — the scan's two repeat guards are sibling
    // calls, and a refactor dropping one would let the last role win instead of refusing.
    ["/questions --role feature --role director", /--role may only be given once/],
    ["/questions --role", /--role needs a role id/],
    ["/questions --role nosuchrole", /unknown role: nosuchrole/],
    ["/questions --show 1 --grep x", /pick one form/],
    // The flag-shaped token stays filter text (the value-scored-filter rule), so the scan
    // refuses the leftover "qa" with the usage sentence rather than a second filter.
    ["/questions --grep --role qa", forms],
    ["/questions whatever", forms],
  ];
  for (const [text, re] of refusals) {
    await assert.rejects(() => runAcpCommand(text, ctx(), deps), re, text);
    assert.deepEqual(calls, [], text);
  }
});

// The `--show <n>` viewing mode: the reply is the CLI's own renderer's text for the same
// questions[n - 1] row the list numbers and /answer consumes — heading, blank line, whole body,
// the heading alone when the body is empty — and a malformed `--show` rest refuses with the
// --show sentence without reading or recording anything (a word that is not `--show` at all
// answers the forms sentence, pinned in the filter refusals test above).

test("/questions --show 2 answers the second question in full — heading, blank line, whole body", async () => {
  const { deps, calls } = fakeDeps({
    questions: [
      { position: 1, title: "Which runner owns retries?", body: "first body", askedBy: "qa" },
      { position: 2, title: "Cut v2 now", body: "Options:\n1. cut\n2. wait\n\nReasoning: the queue is deep.", askedBy: "director" },
    ],
  });
  const reply = await runAcpCommand("/questions --show 2", ctx(), deps);
  assert.equal(reply, "Cut v2 now\n\nOptions:\n1. cut\n2. wait\n\nReasoning: the queue is deep.");
  assert.deepEqual(calls, ["readOpenQuestions"]);
});

test("/questions --show shows the heading alone when the body is empty", async () => {
  const { deps, calls } = fakeDeps({
    questions: [{ position: 1, title: "Q?", body: "", askedBy: null }],
  });
  assert.equal(await runAcpCommand("/questions --show 1", ctx(), deps), "Q?");
  assert.deepEqual(calls, ["readOpenQuestions"]);
});

test("/questions --show past the open list answers /answer's sentence without recording", async () => {
  const two = fakeDeps({
    questions: [
      { position: 1, title: "One?", body: "", askedBy: null },
      { position: 2, title: "Two?", body: "", askedBy: null },
    ],
  });
  assert.equal(
    await runAcpCommand("/questions --show 3", ctx(), two.deps),
    "No open question 3 — /questions lists the numbers.",
  );
  assert.deepEqual(two.calls, ["readOpenQuestions"]);
  const none = fakeDeps();
  assert.equal(
    await runAcpCommand("/questions --show 1", ctx(), none.deps),
    "No open question 1 — /questions lists the numbers.",
  );
  assert.deepEqual(none.calls, ["readOpenQuestions"]);
});

test("/questions --show with a rest that is not exactly --show <n> refuses without reading", async () => {
  const { deps, calls } = fakeDeps({
    questions: [{ position: 1, title: "Q?", body: "b", askedBy: null }],
  });
  for (const text of [
    "/questions --show",
    "/questions --show x",
    "/questions --show 0",
    "/questions --show -1",
    "/questions --show 1 extra",
    "/questions --show 1 --show 1",
  ]) {
    await assert.rejects(
      () => runAcpCommand(text, ctx(), deps),
      /questions --show takes a question number: \/questions --show <n>/,
    );
  }
  assert.deepEqual(calls, []);
});

test("/questions --show 2 shows the row /answer 2 answers", async () => {
  const { deps, calls } = fakeDeps({
    questions: [
      { position: 1, title: "One?", body: "b1", askedBy: "qa" },
      { position: 2, title: "Two?", body: "b2", askedBy: "qa" },
    ],
  });
  const shown = await runAcpCommand("/questions --show 2", ctx(), deps);
  assert.ok(shown.startsWith("Two?\n\nb2"));
  await runAcpCommand("/answer 2 do it", ctx(), deps);
  assert.ok(calls.includes("recordQuestionAnswer:2:do it:Two?"));
});

// The `--answered` viewing mode: the answered positions are a separate newest-first numbering
// (the file appends, so the list reverses the file order), and a rest carrying `--answered`
// that is not exactly one of the two forms refuses with the answered usage sentence before the
// open list or the filter scan reads anything. The real-core arms drive defaultTeamControlDeps
// over a hand-written QUESTIONS.md; the expected lines come from the seed and the CLI's own
// list-prose contract, never from calling the list or the handler to compute them.

/** A root whose QUESTIONS.md holds one open question and two answered ones appended in file
 * order — the seed the real-core `--answered` pins below read. */
function answeredSeedRoot(): string {
  const root = tmpdir("acp-questions-answered-");
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    "# q\n\n## Open\n\n### Open one\n\nthe open body\n\n## Answered\n\n### Why did the build switch?\n\n**Answered 2026-12-01 by the user:** the first decision\n\n### Which port does the dev server take?\n\n**Answered 2026-12-02 by the user:** port 7331\n",
  );
  return root;
}

test("/questions --answered answers the CLI's list prose newest-first over the real core", async () => {
  const reply = await runAcpCommand("/questions --answered", ctx({ root: answeredSeedRoot() }), defaultTeamControlDeps());
  assert.deepEqual(reply.split("\n"), [
    "answered questions in QUESTIONS.md, newest first:",
    "1. Which port does the dev server take? — Answered 2026-12-02 by the user: port 7331",
    "2. Why did the build switch? — Answered 2026-12-01 by the user: the first decision",
  ]);
});

test("/questions --answered says no answered questions over a real core whose Answered section holds none", async () => {
  const root = tmpdir("acp-questions-answered-none-");
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), "# q\n\n## Open\n\n### Open one\n\nbody\n\n## Answered\n\n_None._\n");
  assert.equal(
    await runAcpCommand("/questions --answered", ctx({ root }), defaultTeamControlDeps()),
    "no answered questions",
  );
});

test("/questions --show <n> --answered answers the nth newest in full over the real core, past the end with the family sentence", async () => {
  const root = answeredSeedRoot();
  const deps = defaultTeamControlDeps();
  assert.equal(
    await runAcpCommand("/questions --show 1 --answered", ctx({ root }), deps),
    "Which port does the dev server take?\n\n**Answered 2026-12-02 by the user:** port 7331",
  );
  assert.equal(
    await runAcpCommand("/questions --show 2 --answered", ctx({ root }), deps),
    "Why did the build switch?\n\n**Answered 2026-12-01 by the user:** the first decision",
  );
  assert.equal(
    await runAcpCommand("/questions --show 3 --answered", ctx({ root }), deps),
    "No answered question at position 3 — /questions --answered lists the numbers.",
  );
});

test("/questions --answered keeps the two numberings apart: the open forms still read the open list", async () => {
  const root = answeredSeedRoot();
  const deps = defaultTeamControlDeps();
  assert.equal(await runAcpCommand("/questions --show 1", ctx({ root }), deps), "Open one\n\nthe open body");
  assert.deepEqual((await runAcpCommand("/questions", ctx({ root }), deps)).split("\n"), [
    "Open questions:",
    "1. Open one",
    "Answer one: /answer <n> <decision>",
  ]);
});

test("/questions --answered and --show <n> --answered answer the fake's prose and record their calls", async () => {
  const { deps, calls } = fakeDeps({ answeredList: "the fake answered list" });
  assert.equal(await runAcpCommand("/questions --answered", ctx(), deps), "the fake answered list");
  assert.equal(await runAcpCommand("/questions --show 2 --answered", ctx(), deps), "answered question in full");
  assert.deepEqual(calls, ["listAnsweredQuestions:10:-:-", "showAnsweredQuestion:2"]);
});

test("/questions --show <n> --answered past the answered list answers the past-the-end sentence", async () => {
  const { deps, calls } = fakeDeps({ answeredShow: null });
  assert.equal(
    await runAcpCommand("/questions --show 9 --answered", ctx(), deps),
    "No answered question at position 9 — /questions --answered lists the numbers.",
  );
  assert.deepEqual(calls, ["showAnsweredQuestion:9"]);
});

test("/questions rests carrying --answered that are not one of the two forms refuse without reading", async () => {
  const usage = /\/questions --answered takes -n <count>, --grep <text> or --role <id>\[,<id>\.\.\.\] — the filters compose — and --show <n> --answered shows one in full/;
  for (const text of [
    "/questions --answered extra",
    "/questions --answered --show 1",
    "/questions --show 1 --answered extra",
    "/questions --show --answered",
    "/questions --show x --answered",
  ]) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(() => runAcpCommand(text, ctx(), deps), usage, text);
    assert.deepEqual(calls, [], text);
  }
});

test("/questions --answered narrows through -n, --grep and --role and records the call", async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(
    await runAcpCommand("/questions --answered -n 2 --grep budget --role bugfix", ctx(), deps),
    "answered list",
  );
  assert.deepEqual(calls, ["listAnsweredQuestions:2:budget:bugfix"]);
});

test("/questions --answered accepts the filters in any order", async () => {
  const { deps, calls } = fakeDeps();
  await runAcpCommand("/questions --role bugfix -n 3 --grep cap --answered", ctx(), deps);
  assert.deepEqual(calls, ["listAnsweredQuestions:3:cap:bugfix"]);
});

test("/questions --answered refusals answer their sentence and call no dep", async () => {
  const cases: [string, RegExp][] = [
    ["/questions --answered -n 100001", /-n must be between 1 and 100000 \(got "100001"\)/],
    ["/questions --answered --role nope", /unknown role: nope/],
    ["/questions --answered --answered", /--answered may only be given once/],
    ["/questions --answered -n 2 -n 3", /-n may only be given once/],
    ["/questions --answered --grep a --grep b", /--grep may only be given once/],
    ["/questions --answered --role feature --role bugfix", /--role may only be given once/],
    ["/questions --answered --grep", /--grep needs text: \/questions --grep <text>/],
    ["/questions -n 2", /-n needs --answered \(it limits the answered questions listed\)/],
    ["/questions --grep x -n 2", /-n needs --answered \(it limits the answered questions listed\)/],
  ];
  for (const [text, pattern] of cases) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(() => runAcpCommand(text, ctx(), deps), pattern, text);
    assert.deepEqual(calls, [], text);
  }
});

/** A root whose QUESTIONS.md holds 12 answered questions, oldest first in file order, with
 * varied titles, bodies and asker clauses — the seed the narrowing pins below read. */
function answeredNarrowSeedRoot(): string {
  const root = tmpdir("acp-questions-answered-narrow-");
  const entries: [string, string][] = [
    ["Legacy budget audit (asked by qa, 2026-01-01)", "**Answered 2026-01-01 by operator:** old audit"],
    ["Early port check (asked by director, 2026-01-02)", "**Answered 2026-01-02 by operator:** 7331"],
    ["First retry policy (asked by bugfix, 2026-01-03)", "**Answered 2026-01-03 by operator:** retry once"],
    ["Budget memo (asked by feature, 2026-01-04)", "**Answered 2026-01-04 by operator:** memo read"],
    ["Cache tuning (asked by qa, 2026-01-05)", "**Answered 2026-01-05 by operator:** tuned"],
    ["Second retry policy (asked by bugfix, 2026-01-06)", "**Answered 2026-01-06 by operator:** retry twice for the budget"],
    ["Spend report (asked by director, 2026-01-07)", "**Answered 2026-01-07 by operator:** the BUDGET line"],
    ["Runner choice (asked by feature, 2026-01-08)", "**Answered 2026-01-08 by operator:** runner"],
    ["Budget forecast (asked by bugfix, 2026-01-09)", "**Answered 2026-01-09 by operator:** forecast"],
    ["Retry backoff (asked by qa, 2026-01-10)", "**Answered 2026-01-10 by operator:** backoff"],
    ["Port question (asked by director, 2026-01-11)", "**Answered 2026-01-11 by operator:** 7331"],
    ["Budget cap review (asked by bugfix, 2026-01-12)", "**Answered 2026-01-12 by operator:** cap set"],
  ];
  const body = entries.map(([title, answer]) => `### ${title}\n\n${answer}\n`).join("\n");
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), `# q\n\n## Open\n\n_None._\n\n## Answered\n\n${body}`);
  return root;
}

test("/questions --answered shows the newest 10 by default with the CLI's tail over the real core", async () => {
  const reply = await runAcpCommand(
    "/questions --answered",
    ctx({ root: answeredNarrowSeedRoot() }),
    defaultTeamControlDeps(),
  );
  const lines = reply.split("\n");
  assert.equal(lines.length, 12, reply);
  assert.equal(lines[0], "answered questions in QUESTIONS.md, newest first:");
  assert.equal(lines[1], "1. Budget cap review (asked by bugfix, 2026-01-12) — Answered 2026-01-12 by operator: cap set");
  assert.equal(lines[10], "10. First retry policy (asked by bugfix, 2026-01-03) — Answered 2026-01-03 by operator: retry once");
  assert.equal(lines[11], "(2 older; -n <count> shows more)");
});

test("/questions --answered -n 2 shows the newest two with the remaining tail over the real core", async () => {
  const reply = await runAcpCommand(
    "/questions --answered -n 2",
    ctx({ root: answeredNarrowSeedRoot() }),
    defaultTeamControlDeps(),
  );
  assert.deepEqual(reply.split("\n"), [
    "answered questions in QUESTIONS.md, newest first:",
    "1. Budget cap review (asked by bugfix, 2026-01-12) — Answered 2026-01-12 by operator: cap set",
    "2. Port question (asked by director, 2026-01-11) — Answered 2026-01-11 by operator: 7331",
    "(10 older; -n <count> shows more)",
  ]);
});

test("/questions --answered --grep matches case-insensitively under unfiltered numbers", async () => {
  const reply = await runAcpCommand(
    "/questions --answered --grep budget",
    ctx({ root: answeredNarrowSeedRoot() }),
    defaultTeamControlDeps(),
  );
  const lines = reply.split("\n");
  assert.equal(lines[0], 'answered questions in QUESTIONS.md matching "budget", newest first:');
  assert.deepEqual(
    lines.slice(1).map((line) => line.split(".")[0]),
    ["1", "4", "6", "7", "9", "12"],
  );
  assert.ok(lines.includes("6. Spend report (asked by director, 2026-01-07) — Answered 2026-01-07 by operator: the BUDGET line"));
});

test("/questions --answered --role keeps only the role's questions under unfiltered numbers", async () => {
  const reply = await runAcpCommand(
    "/questions --answered --role bugfix",
    ctx({ root: answeredNarrowSeedRoot() }),
    defaultTeamControlDeps(),
  );
  const lines = reply.split("\n");
  assert.equal(lines[0], 'answered questions in QUESTIONS.md for role "bugfix", newest first:');
  assert.deepEqual(
    lines.slice(1).map((line) => line.split(".")[0]),
    ["1", "4", "7", "10"],
  );
});

test("/questions --answered composes --grep, --role and -n in any flag order over the real core", async () => {
  const root = answeredNarrowSeedRoot();
  const expected = [
    'answered questions in QUESTIONS.md matching "budget" for role "bugfix", newest first:',
    "1. Budget cap review (asked by bugfix, 2026-01-12) — Answered 2026-01-12 by operator: cap set",
    "4. Budget forecast (asked by bugfix, 2026-01-09) — Answered 2026-01-09 by operator: forecast",
    "(1 older; -n <count> shows more)",
  ];
  for (const text of [
    "/questions --answered -n 2 --grep budget --role bugfix",
    "/questions --answered --role bugfix --grep budget -n 2",
  ]) {
    const reply = await runAcpCommand(text, ctx({ root }), defaultTeamControlDeps());
    assert.deepEqual(reply.split("\n"), expected, text);
  }
});

test("/questions --answered filter misses answer the CLI's lines", async () => {
  const root = answeredNarrowSeedRoot();
  const deps = defaultTeamControlDeps();
  assert.equal(
    await runAcpCommand("/questions --answered --grep zzz", ctx({ root }), deps),
    'no answered questions match "zzz"',
  );
  assert.equal(
    await runAcpCommand("/questions --answered --role plan", ctx({ root }), deps),
    'no answered questions for role "plan"',
  );
});

test("/questions --answered -n 100001 refuses the CLI's cap sentence over the real core", async () => {
  await assert.rejects(
    () =>
      runAcpCommand(
        "/questions --answered -n 100001",
        ctx({ root: answeredNarrowSeedRoot() }),
        defaultTeamControlDeps(),
      ),
    /-n must be between 1 and 100000 \(got "100001"\)/,
  );
});

test("/help shows the questions row with the answered form appended", () => {
  const { deps } = fakeDeps();
  assert.ok(
    helpText(ctx(), deps).includes(
      "/questions [--show <n>] | [--grep <text>] [--role <id>[,<id>...]] | --answered [-n <count>] [--grep <text>] [--role <id>[,<id>...]] — list the open questions — narrowed by --grep or --role — or show one in full, or list the answered questions newest-first, narrowed by --grep or --role with -n <count> (--show <n> --answered shows one in full)",
    ),
    "/help's questions row must carry the answered form",
  );
});

test("/help shows the plan and bug rows with the retire, release, cancel and reorder forms appended", () => {
  const { deps } = fakeDeps();
  const text = helpText(ctx(), deps);
  assert.ok(
    text.includes(
      "/plan [--list [--grep <text> | --ready | --held | --older-than <days> | --done [-n <count>]] | --show <n> [--done] | --retire <n> [--reason <text>] | --release <n> | --cancel <n> | --top <n> | --bottom <n> | --edit <n> <title>] | <title> + body lines — file a plan under PLANS.md ## Planned, or --list the queue (its finished entries with --done), or --show one in full (--show <n> --done for a finished one), or --retire one as closed without being built, or release a held one, or --cancel one as deleted with no record kept, or move one to the top or bottom of its section, or --edit one in place",
    ),
    "/help's plan row must carry the retire, release, cancel and reorder forms",
  );
  assert.ok(
    text.includes(
      "/bug [--list [--grep <text> | --ready | --held | --older-than <days> | --done [-n <count>]] | --show <n> [--done] | --retire <n> [--reason <text>] | --release <n> | --cancel <n> | --top <n> | --bottom <n> | --edit <n> <title>] | <title> + body lines — file a bug under BUGS.md ## Open, or --list the queue (its finished entries with --done), or --show one in full (--show <n> --done for a finished one), or --retire one as closed without being fixed, or release a held one, or --cancel one as deleted with no record kept, or move one to the top or bottom of its section, or --edit one in place",
    ),
    "/help's bug row must carry the retire, release, cancel and reorder forms",
  );
});

test("/answer records the decision against the listed title, commits QUESTIONS.md and wakes the asker", async () => {
  const { deps, calls } = fakeDeps({
    questions: [{ position: 1, title: "Which runner owns retries?", body: "body", askedBy: "qa" }],
  });
  const reply = await runAcpCommand("/answer 1 keep the current runner", ctx(), deps);
  assert.deepEqual(calls, [
    "readOpenQuestions",
    "recordQuestionAnswer:1:keep the current runner:Which runner owns retries?",
    "commitOperatorEdit:QUESTIONS.md:tumwater(operator): Answer question: Which runner owns retries?",
    "wakeAsker:Which runner owns retries?",
  ]);
  assert.equal(reply, "Answered: Which runner owns retries? — woken the asker");
});

test("/answer reports a failed wake request beside the recorded answer, never as an error", async () => {
  const { deps } = fakeDeps({
    questions: [{ position: 1, title: "Q?", body: "body", askedBy: "qa" }],
    wake: null,
    wakeFailure: "EISDIR: illegal operation on a directory, rename",
  });
  const reply = await runAcpCommand("/answer 1 yes", ctx(), deps);
  assert.equal(
    reply,
    "Answered: Q? — the wake request failed (EISDIR: illegal operation on a directory, rename); the answer is recorded, and the asking role wakes on its own schedule",
  );
});

test("/help shows the answer row with the later-lines form appended", () => {
  const { deps } = fakeDeps();
  assert.ok(
    helpText(ctx(), deps).includes(
      "/answer <n> <decision> + later lines — answer the nth open question, keeping the lines of a multi-line decision",
    ),
    "/help's answer row must carry the later-lines form",
  );
});

test("/answer with later lines records the joined decision with its lines kept", async () => {
  const { deps, calls } = fakeDeps({
    questions: [{ position: 1, title: "Which runner owns retries?", body: "body", askedBy: "qa" }],
  });
  const reply = await runAcpCommand("/answer 1 first line\nsecond line", ctx(), deps);
  assert.deepEqual(calls, [
    "readOpenQuestions",
    "recordQuestionAnswer:1:first line\nsecond line:Which runner owns retries?:keepLines",
    "commitOperatorEdit:QUESTIONS.md:tumwater(operator): Answer question: Which runner owns retries?",
    "wakeAsker:Which runner owns retries?",
  ]);
  assert.equal(reply, "Answered: Which runner owns retries? — woken the asker");
});

test("/answer with only later lines keeps them as the decision, normalized, with lines kept", async () => {
  const { deps, calls } = fakeDeps({
    questions: [{ position: 1, title: "Q?", body: "body", askedBy: null }],
  });
  await runAcpCommand("/answer 1\nsecond line  \n\n  third", ctx(), deps);
  assert.deepEqual(calls.filter((c) => c.startsWith("recordQuestionAnswer")), [
    "recordQuestionAnswer:1:second line\n\n  third:Q?:keepLines",
  ]);
});

test("/answer refuses a blank multi-line decision or a structurally unsound one before any dep call", async () => {
  const { deps, calls } = fakeDeps({
    questions: [{ position: 1, title: "Q?", body: "body", askedBy: null }],
  });
  await assert.rejects(
    () => runAcpCommand("/answer 1\n   ", ctx(), deps),
    /answer takes a question number and a decision: \/answer <n> <decision>/,
  );
  await assert.rejects(
    () => runAcpCommand("/answer 1 x\n## heading", ctx(), deps),
    { message: "answer: the body may not contain a `## `/`### ` heading line outside a code fence" },
  );
  await assert.rejects(
    () => runAcpCommand("/answer 1 x\n```\nfence", ctx(), deps),
    { message: "answer: the body leaves a code fence open" },
  );
  assert.deepEqual(calls, [], "no unsound or blank decision reads the questions or records anything");
});

test("/plan answers the rolled-back sentence when the commit did not land, not the Filed reply", async () => {
  const { deps, calls } = fakeDeps({
    file: { status: "filed", file: "PLANS.md", title: "add retry backoff", stamp: "reported by the user 2026-12-07", committed: false },
  });
  const reply = await runAcpCommand("/plan add retry backoff", ctx(), deps);
  assert.equal(
    reply,
    "Filing rolled back — the commit failed, so PLANS.md is back at HEAD and the entry is discarded; re-file it with /plan <title> + body lines.",
  );
  assert.deepEqual(calls, ["fileBacklogEntry:/repo:plan:add retry backoff:"]);
});

test("/answer reports the rolled-back write and wakes no asker", async () => {
  const { deps, calls } = fakeDeps({
    questions: [{ position: 1, title: "Which runner owns retries?", body: "body", askedBy: "qa" }],
    committed: false,
  });
  const reply = await runAcpCommand("/answer 1 keep the current runner", ctx(), deps);
  assert.equal(
    reply,
    "Answer rolled back — the commit failed, so QUESTIONS.md is back at HEAD and the answer is discarded; question 1 is still open, redo it with /questions and /answer <n> <decision>.",
  );
  assert.deepEqual(calls, [
    "readOpenQuestions",
    "recordQuestionAnswer:1:keep the current runner:Which runner owns retries?",
    "commitOperatorEdit:QUESTIONS.md:tumwater(operator): Answer question: Which runner owns retries?",
  ]);
});

test("/answer refuses a number past the listed questions without recording anything", async () => {
  const { deps, calls } = fakeDeps({
    questions: [{ position: 1, title: "Which runner owns retries?", body: "body", askedBy: "qa" }],
  });
  assert.equal(await runAcpCommand("/answer 2 do it", ctx(), deps), "No open question 2 — /questions lists the numbers.");
  assert.deepEqual(calls, ["readOpenQuestions"]);
});

test("/answer answers the core's fenced, moved and missing outcomes with their sentences", async () => {
  const questions = [{ position: 1, title: "Q?", body: "", askedBy: null }];
  const fenced = fakeDeps({ questions, answer: { status: "fenced" } });
  assert.equal(await runAcpCommand("/answer 1 x", ctx(), fenced.deps), UNCLOSED_FENCE_MESSAGE);
  const moved = fakeDeps({ questions, answer: { status: "moved", title: "Q?" } });
  assert.equal(
    await runAcpCommand("/answer 1 x", ctx(), moved.deps),
    "That question moved since the list was read — run /questions again, then /answer <n> <decision>.",
  );
  const missing = fakeDeps({ questions, answer: { status: "missing", open: 0 } });
  assert.equal(
    await runAcpCommand("/answer 1 x", ctx(), missing.deps),
    "That question moved since the list was read — run /questions again, then /answer <n> <decision>.",
  );
});

test("/answer with no wake answers without the wake clause", async () => {
  const { deps } = fakeDeps({
    questions: [{ position: 1, title: "Q?", body: "", askedBy: null }],
    wake: null,
  });
  assert.equal(await runAcpCommand("/answer 1 x", ctx(), deps), "Answered: Q?");
});

test("/answer shape errors: no number, a non-number, or no decision", async () => {
  const { deps, calls } = fakeDeps();
  for (const text of ["/answer", "/answer x the decision", "/answer 1"]) {
    await assert.rejects(() => runAcpCommand(text, ctx(), deps), /answer takes a question number and a decision/);
  }
  assert.deepEqual(calls, []);
});

test("/answer refuses a zero-padded or past-exact position with the shape sentence", async () => {
  const { deps, calls } = fakeDeps();
  for (const text of ["/answer 007 x", "/answer 99999999999999999999 x"]) {
    await assert.rejects(
      () => runAcpCommand(text, ctx(), deps),
      /answer takes a question number and a decision/,
      text,
    );
  }
  assert.deepEqual(calls, [], "neither position reaches the answer core");
});

/** An acpRepo whose QUESTIONS.md holds one open question with no asker (so no wake) and whose
 * `## Answered` section is empty, committed on main so the answer's commit lands. */
function openQuestionRepo(): { root: string; seed: string } {
  const root = acpRepo();
  const seed = "# q\n\n## Open\n\n### Which runner owns retries?\n\nthe question body\n\n## Answered\n\n_None._\n";
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), seed);
  commitIn(root, "seed questions");
  return { root, seed };
}

test("/answer with later lines keeps both decision lines under the stamp over the real core", async () => {
  const { root } = openQuestionRepo();
  const reply = await runAcpCommand("/answer 1 first line\nsecond line", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "Answered: Which runner owns retries?");
  const md = fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8");
  assert.match(
    md,
    /^# q\n\n## Open\n\n_None yet\._\n\n## Answered\n\n_None\._\n\n### Which runner owns retries\?\n\nthe question body\n\n\*\*Answered \d{4}-\d{2}-\d{2} by the user:\*\*\n\nfirst line\nsecond line\n?$/,
  );
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), "tumwater(operator): Answer question: Which runner owns retries?");
});

test("/answer with one line keeps today's collapsed one-line decision over the real core", async () => {
  const { root } = openQuestionRepo();
  assert.equal(await runAcpCommand("/answer 1 keep   the current runner", ctx({ root }), defaultTeamControlDeps()), "Answered: Which runner owns retries?");
  const md = fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8");
  assert.match(md, /\*\*Answered \d{4}-\d{2}-\d{2} by the user:\*\* keep the current runner\n?$/);
});

test("/answer refuses a heading-line decision over the real core and leaves QUESTIONS.md byte-identical", async () => {
  const { root, seed } = openQuestionRepo();
  await assert.rejects(
    () => runAcpCommand("/answer 1 x\n## heading", ctx({ root }), defaultTeamControlDeps()),
    { message: "answer: the body may not contain a `## `/`### ` heading line outside a code fence" },
  );
  assert.equal(fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8"), seed);
});

// The `--list` viewing mode: the reply is the CLI's active-list prose verbatim (the fake
// supplies its text), the call record carries listBacklog and nothing else — no filing, no
// commit, no wake — and the session's team is down (fakeDeps' default liveness), which the
// read-only mode serves just the same.

test("/plan --list answers the queue prose verbatim without filing, committing or waking", async () => {
  const prose = "planned features in PLANS.md:\n1. add retry backoff (planned 2026-12-20) [working on it: feature #2]";
  const { deps, calls } = fakeDeps({ list: prose });
  assert.equal(await runAcpCommand("/plan --list", ctx(), deps), prose);
  assert.deepEqual(calls, ["listBacklog:/repo:plan:"]);
});

test("/bug --list answers the bug queue the same way", async () => {
  const prose = "open bugs in BUGS.md:\n1. doctor hangs (reported by the operator 2026-12-20)";
  const { deps, calls } = fakeDeps({ list: prose });
  assert.equal(await runAcpCommand("/bug --list", ctx(), deps), prose);
  assert.deepEqual(calls, ["listBacklog:/repo:bug:"]);
});

test("/plan --list passes the flag tokens through to the list core and answers its prose", async () => {
  const prose = "planned features in PLANS.md:\n2. stale export plan (planned 2026-10-01)";
  const { deps, calls } = fakeDeps({ list: prose });
  assert.equal(await runAcpCommand("/plan --list --grep stale", ctx(), deps), prose);
  assert.deepEqual(calls, ["listBacklog:/repo:plan:--grep stale"]);
});

test("/plan --list with a leftover word refuses with the usage sentence without listing or filing", async () => {
  const { deps, calls } = fakeDeps({ realList: true });
  await assert.rejects(
    () => runAcpCommand("/plan --list extra", ctx(), deps),
    /--list takes --grep <text>, --ready, --held, --older-than <days> or --done \[-n <count>\] — file with \/plan <title> \+ body lines/,
  );
  assert.deepEqual(calls, [], "the refusal reads no queue, files nothing, commits nothing, wakes no role");
});

test("/bug --list with a leftover word refuses the same way", async () => {
  const { deps, calls } = fakeDeps({ realList: true });
  await assert.rejects(
    () => runAcpCommand("/bug --list extra", ctx(), deps),
    /--list takes --grep <text>, --ready, --held, --older-than <days> or --done \[-n <count>\] — file with \/bug <title> \+ body lines/,
  );
  assert.deepEqual(calls, []);
});

test("/plan --list's real-seam refusals answer the CLI's or the seam's sentence", async () => {
  const { deps, calls } = fakeDeps({ realList: true });
  const refusals: [string, RegExp][] = [
    ["/plan --list --grep", /--grep needs text \(usage: tumwater plan --list --grep <text>\)/],
    ["/plan --list --json", /--json answers a data document — the ACP list reply is one prose snapshot/],
    ["/plan --list -f", /-f\/--follow repaints a live view — the ACP list reply is one prose snapshot/],
    // The seam's two rival delegations: the CLI shells pin these sentences through their own
    // call sites; these pin that the ACP arm delegates them too, so dropping a delegation
    // cannot ship a merged --ready --held view or an ignored -n to the phone.
    ["/plan --list -n 3", /-n needs --done \(it limits the finished entries listed\)/],
    ["/plan --list --ready --held", /--ready and --held are mutually exclusive: each keeps the entries the other hides/],
  ];
  for (const [text, re] of refusals) {
    await assert.rejects(() => runAcpCommand(text, ctx(), deps), re, text);
  }
  assert.deepEqual(calls, [], "no refusal reaches the filing, commit or wake cores");
});

test("/plan --show 2 --done answers the finished entry's call with done set, and /bug --show 1 --done the same way", async () => {
  const shown = "Older plan (done 2026-12-10)\n\nolder body";
  const { deps, calls } = fakeDeps({ show: shown });
  assert.equal(await runAcpCommand("/plan --show 2 --done", ctx(), deps), shown);
  assert.equal(await runAcpCommand("/bug --show 1 --done", ctx(), deps), shown);
  assert.deepEqual(calls, ["showBacklog:/repo:plan:2:done", "showBacklog:/repo:bug:1:done"]);
});

test("/plan --list --done and --show <n> --done answer the finished entries over the real core, refusing the active-only rivals", async () => {
  const root = acpRepo();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: "_None yet._" },
    { heading: "## Done", body: "### Newer plan (done 2026-12-20)\n\nnewer body\n\n### Older plan (done 2026-12-10)\n\nolder body" },
  ]);
  writeBacklogFile(root, "BUGS.md", [
    { heading: "## Open", body: "_None yet._" },
    { heading: "## Fixed", body: "### Fixed bug (fixed 2026-12-15)\n\nbug body" },
  ]);
  commitIn(root, "seed finished entries");
  const deps = defaultTeamControlDeps();
  assert.equal(
    await runAcpCommand("/plan --list --done", ctx({ root }), deps),
    "done plans in PLANS.md, newest first:\n1. Newer plan (done 2026-12-20)\n2. Older plan (done 2026-12-10)",
  );
  assert.equal(
    await runAcpCommand("/plan --list --done -n 1", ctx({ root }), deps),
    "done plans in PLANS.md, newest first:\n1. Newer plan (done 2026-12-20)\n(1 older; -n 2 shows more)",
  );
  assert.equal(
    await runAcpCommand("/plan --list --done --grep zzz", ctx({ root }), deps),
    'no done plans match "zzz"',
  );
  assert.equal(
    await runAcpCommand("/bug --list --done", ctx({ root }), deps),
    "fixed bugs in BUGS.md, newest first:\n1. Fixed bug (fixed 2026-12-15)",
  );
  assert.equal(
    await runAcpCommand("/plan --show 2 --done", ctx({ root }), deps),
    "Older plan (done 2026-12-10)\n\nolder body",
  );
  assert.equal(
    await runAcpCommand("/plan --show 9 --done", ctx({ root }), deps),
    "No done plan at position 9 — /plan --list --done lists the numbers.",
  );
  await assert.rejects(
    () => runAcpCommand("/plan --list --done --ready", ctx({ root }), deps),
    /--ready needs the active list \(finished entries carry no holds\)/,
  );
  await assert.rejects(
    () => runAcpCommand("/plan --list --done --older-than 3", ctx({ root }), deps),
    /--older-than needs the active list \(finished entries carry no waiting age\)/,
  );
});

// The `--show <n>` viewing mode: the reply is the CLI's show prose for the same nth active
// entry the list numbers (the fake supplies its text, the not-found sentence included), the
// call record carries showBacklog and nothing else — no filing, no commit, no wake — and a
// rest that is not exactly `--show <n>` refuses with the usage sentence without reading.

test("/plan --show 2 answers the nth entry in full, the call carrying root, kind and n", async () => {
  const shown = "Export series, part 2/2: add import\n\nbody two";
  const { deps, calls } = fakeDeps({ show: shown });
  assert.equal(await runAcpCommand("/plan --show 2", ctx(), deps), shown);
  assert.deepEqual(calls, ["showBacklog:/repo:plan:2"]);
});

test("/bug --show 1 answers the bug queue's first entry the same way", async () => {
  const shown = "held bug\n\n**Refused 2026-10-01 by bugfix: not reproducible.**";
  const { deps, calls } = fakeDeps({ show: shown });
  assert.equal(await runAcpCommand("/bug --show 1", ctx(), deps), shown);
  assert.deepEqual(calls, ["showBacklog:/repo:bug:1"]);
});

test("/plan --show past the list answers the not-found sentence without recording anything", async () => {
  const miss = "No planned feature at position 3 — /plan --list lists the numbers.";
  const { deps, calls } = fakeDeps({ show: miss });
  assert.equal(await runAcpCommand("/plan --show 3", ctx(), deps), miss);
  assert.deepEqual(calls, ["showBacklog:/repo:plan:3"]);
});

test("/plan --show and /bug --show with a rest that is not exactly --show <n> refuse without reading", async () => {
  for (const kind of ["plan", "bug"] as const) {
    const { deps, calls } = fakeDeps();
    for (const text of [
      `/${kind} --show`,
      `/${kind} --show x`,
      `/${kind} --show 0`,
      `/${kind} --show -1`,
      `/${kind} --show 1 extra`,
      `/${kind} --show 1 --show 1`,
      `/${kind} --show 1 --done extra`,
      `/${kind} --show --done`,
      `/${kind} --show 1 --done --done`,
    ]) {
      await assert.rejects(
        () => runAcpCommand(text, ctx(), deps),
        new RegExp(`${kind} --show takes a position: /${kind} --show <n> \\[--done\\]`),
      );
    }
    assert.deepEqual(calls, []);
  }
});

// The `--retire <n> [--reason <text>]` closing mode: the reply is the CLI's retired line for
// the kind's nth active entry (the fake supplies the record), the call record carries
// retireBacklog and nothing else — no filing, no commit through the edit member, no wake — a
// `committed: false` answer rolls the sentence back, and a rest that is not one of the two
// forms refuses with the usage sentence without reading.

test("/plan --retire 2 answers the retired line and records the member call with no reason", async () => {
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/plan --retire 2", ctx(), deps);
  assert.equal(reply, "retired plan in PLANS.md: Beta");
  assert.deepEqual(calls, ["retireBacklog:/repo:plan:2:"]);
});

test("/bug --retire 1 --reason keeps every word after --reason as the reason", async () => {
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/bug --retire 1 --reason duplicate of the other", ctx(), deps);
  assert.equal(reply, "retired bug in BUGS.md: Beta");
  assert.deepEqual(calls, ["retireBacklog:/repo:bug:1:duplicate of the other"]);
});

test("/plan --retire 1 --reason --json refuses with the CLI's flag-slot wording without reading", async () => {
  for (const kind of ["plan", "bug"] as const) {
    const { deps, calls } = fakeDeps();
    await assert.rejects(
      () => runAcpCommand(`/${kind} --retire 1 --reason --json`, ctx(), deps),
      new RegExp(`${kind} --retire --reason needs a value \\(the next token "--json" is a flag, not a value\\)`),
    );
    assert.deepEqual(calls, []);
  }
});

test("/plan --retire answers the rolled-back sentence when the commit did not land", async () => {
  const { deps, calls } = fakeDeps({ retire: { file: "PLANS.md", title: "Beta", committed: false } });
  const reply = await runAcpCommand("/plan --retire 1", ctx(), deps);
  assert.equal(
    reply,
    "Retire rolled back — the commit failed, so PLANS.md is back at HEAD and the entry stands in its section; redo it with /plan --retire <n>.",
  );
  assert.deepEqual(calls, ["retireBacklog:/repo:plan:1:"]);
});

test("/plan --retire with body lines below the command line still retires, the arm ignoring them", async () => {
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/plan --retire 2\nbody line below the command", ctx(), deps);
  assert.equal(reply, "retired plan in PLANS.md: Beta");
  assert.deepEqual(calls, ["retireBacklog:/repo:plan:2:"]);
});

test("/plan --retire and /bug --retire with a rest that is not one of the two forms refuse without reading", async () => {
  for (const kind of ["plan", "bug"] as const) {
    const { deps, calls } = fakeDeps();
    for (const text of [
      `/${kind} --retire`,
      `/${kind} --retire x`,
      `/${kind} --retire 0`,
      `/${kind} --retire 1 extra`,
      `/${kind} --retire 1 --json`,
      `/${kind} --retire 1 --reason`,
      `/${kind} --retire 1 --retire 2`,
      // The verb word mid-rest: the arm reads every rest carrying --retire, so a typo'd rest
      // refuses with the retire sentence instead of filing an entry titled with the words.
      `/${kind} typo --retire 2`,
      `/${kind} --json --retire 1`,
    ]) {
      await assert.rejects(
        () => runAcpCommand(text, ctx(), deps),
        new RegExp(`${kind} --retire takes a position: /${kind} --retire <n> \\[--reason <text>\\]`),
      );
    }
    assert.deepEqual(calls, []);
  }
});

// The `--cancel <n>` deleting mode: the reply is the CLI's cancelled line for the kind's nth
// active entry (the fake supplies the record), the claim note and the released-parts note as
// further lines when the record carries them, the call record carries cancelBacklog and nothing
// else — no filing, no commit through the edit member, no wake — a `committed: false` answer
// rolls the sentence back, and every rest carrying `--cancel` that is not exactly `--cancel <n>`
// refuses with the usage sentence without reading.

test("/plan --cancel 2 answers the cancelled line and records the member call", async () => {
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/plan --cancel 2", ctx(), deps);
  assert.equal(reply, "cancelled plan in PLANS.md: Beta");
  assert.deepEqual(calls, ["cancelBacklog:/repo:plan:2"]);
});

test("/bug --cancel 1 answers the bug twin's cancelled line the same way", async () => {
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/bug --cancel 1", ctx(), deps);
  assert.equal(reply, "cancelled bug in BUGS.md: Beta");
  assert.deepEqual(calls, ["cancelBacklog:/repo:bug:1"]);
});

test("/plan --cancel answers the claim note after the cancelled line when the record names a live claim", async () => {
  const { deps } = fakeDeps({
    cancel: { file: "PLANS.md", title: "Beta", committed: true, workingOn: "feature", released: [] },
  });
  const reply = await runAcpCommand("/plan --cancel 1", ctx(), deps);
  assert.equal(
    reply,
    "cancelled plan in PLANS.md: Beta\nfeature is still working on it — its run goes on; `tumwater abort --role feature` stops it",
  );
});

test("/plan --cancel appends the released-parts note when the record carries released parts", async () => {
  const { deps } = fakeDeps({
    cancel: {
      file: "PLANS.md",
      title: "S, part 1/3: a",
      committed: true,
      workingOn: null,
      released: [{ position: 1, title: "S, part 2/3: b" }],
    },
  });
  const reply = await runAcpCommand("/plan --cancel 1", ctx(), deps);
  assert.equal(
    reply,
    "cancelled plan in PLANS.md: S, part 1/3: a\nplan #1 required it and no longer waits on it: S, part 2/3: b — cancel what cannot stand alone with `tumwater plan --cancel <n>`",
  );
});

test("/plan --cancel answers the rolled-back sentence when the commit did not land", async () => {
  const { deps, calls } = fakeDeps({
    cancel: { file: "PLANS.md", title: "Beta", committed: false, workingOn: null, released: [] },
  });
  const reply = await runAcpCommand("/plan --cancel 1", ctx(), deps);
  assert.equal(
    reply,
    "Cancel rolled back — the commit failed, so PLANS.md is back at HEAD and the entry stands in its section; redo it with /plan --cancel <n>.",
  );
  assert.deepEqual(calls, ["cancelBacklog:/repo:plan:1"]);
});

test("/plan --cancel and /bug --cancel with a rest that is not exactly --cancel <n> refuse without reading", async () => {
  for (const kind of ["plan", "bug"] as const) {
    const { deps, calls } = fakeDeps();
    for (const text of [
      `/${kind} --cancel`,
      `/${kind} --cancel x`,
      `/${kind} --cancel 0`,
      `/${kind} --cancel 1 extra`,
      `/${kind} --cancel extra 1`,
      `/${kind} --cancel 1 --cancel 2`,
    ]) {
      await assert.rejects(
        () => runAcpCommand(text, ctx(), deps),
        new RegExp(`${kind} --cancel takes a position: /${kind} --cancel <n>`),
      );
    }
    assert.deepEqual(calls, []);
  }
});

// The real-core arm: defaultTeamControlDeps' retireBacklog over a git-backed seed — the nth
// entry moves to the kind's closed section as a retired record, the file commits on main under
// the operator's Retire subject, and a past-the-end position answers the core's locateEntry
// refusal writing nothing.

/** A git-backed tmpdir root on the base branch for the real-core retire pins: PLANS.md holds two
 * ## Planned entries and a ## Done placeholder, BUGS.md one ## Open entry and a ## Fixed
 * placeholder — the commit arm needs the repo, seeded the way the session tests' git helper
 * does (git init -b main plus a seed commit). */
function retireSeedRoot(): string {
  const root = tmpdir("acp-retire-");
  fs.writeFileSync(
    path.join(root, "PLANS.md"),
    [
      "# Plans",
      "",
      "## Planned",
      "",
      "### Keep the first (planned 2026-12-20 by the plan role)",
      "",
      "body one",
      "",
      "### Drop the second (planned 2026-12-21 by the plan role)",
      "",
      "body two",
      "",
      "## Done",
      "",
      "_None yet._",
      "",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(root, "BUGS.md"),
    [
      "# Bugs",
      "",
      "## Open",
      "",
      "### Doctor hangs on empty input (found by the qa role 2026-12-20)",
      "",
      "body",
      "",
      "## Fixed",
      "",
      "_None yet._",
      "",
    ].join("\n"),
  );
  const git = gitRunner(root);
  git("init", "-b", "main");
  git("add", "-A");
  git("commit", "-m", "seed");
  return root;
}

test("/plan --retire 2 retires the second planned entry on main, answering the CLI's retired line", async () => {
  const root = retireSeedRoot();
  const reply = await runAcpCommand("/plan --retire 2", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "retired plan in PLANS.md: Drop the second");
  const md = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  // The first entry keeps ## Planned; the retired copy lands under ## Done with the stamp and
  // audit line, the placeholder dropped (the cores' pinned record shape).
  assert.match(md, /## Planned\n\n### Keep the first \(planned 2026-12-20 by the plan role\)\n\nbody one\n\n## Done\n\n### Drop the second \(planned 2026-12-21 by the plan role, retired \d{4}-\d{2}-\d{2} by the user\)\n\n\*\*Retired \d{4}-\d{2}-\d{2} by the user\*\*\n\nbody two\n/);
  assert.ok(!md.includes("_None yet._"), "the Done placeholder is dropped");
  assert.equal(
    gitRunner(root)("log", "-1", "--format=%s"),
    "tumwater(operator): Retire plan: Drop the second",
  );
});

test("/bug --retire 1 --reason retires the open bug with the reason in the audit line", async () => {
  const root = retireSeedRoot();
  const reply = await runAcpCommand("/bug --retire 1 --reason duplicate of the other", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "retired bug in BUGS.md: Doctor hangs on empty input");
  const md = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.match(
    md,
    /## Fixed\n\n### Doctor hangs on empty input \(found by the qa role 2026-12-20, retired \d{4}-\d{2}-\d{2} by the user\)\n\n\*\*Retired \d{4}-\d{2}-\d{2} by the user: duplicate of the other\*\*\n\nbody\n/,
  );
  assert.equal(
    gitRunner(root)("log", "-1", "--format=%s"),
    "tumwater(operator): Retire bug: Doctor hangs on empty input",
  );
});

test("/plan --retire and /bug --retire past the end answer the locateEntry refusal writing nothing", async () => {
  const root = retireSeedRoot();
  const head = gitRunner(root)("rev-parse", "HEAD");
  await assert.rejects(
    () => runAcpCommand("/plan --retire 3", ctx({ root }), defaultTeamControlDeps()),
    /no planned feature at position 3 \(2 in PLANS\.md\) — valid: 1-2/,
  );
  await assert.rejects(
    () => runAcpCommand("/bug --retire 2", ctx({ root }), defaultTeamControlDeps()),
    /no open bug at position 2 \(1 in BUGS\.md\) — valid: 1/,
  );
  assert.equal(gitRunner(root)("rev-parse", "HEAD"), head, "no commit landed");
  const plans = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.match(plans, /### Drop the second \(planned 2026-12-21 by the plan role\)\n\nbody two\n\n## Done\n\n_None yet\._/);
  const bugs = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.match(bugs, /## Open\n\n### Doctor hangs on empty input \(found by the qa role 2026-12-20\)/);
});

test("/plan --anything-else still files an entry titled --anything-else", async () => {
  const { deps, calls } = fakeDeps();
  const reply = await runAcpCommand("/plan --anything-else", ctx(), deps);
  assert.deepEqual(calls, ["fileBacklogEntry:/repo:plan:--anything-else:"]);
  assert.equal(reply, "Filed plan: --anything-else — PLANS.md ## Planned (reported by the user 2026-12-07).");
});

// The `/wake` pending-wake forms over the real cores: the CLI's own `wake --list` prose and
// `wake --cancel <n>` confirmation, seeded through requestWake — the scheduled core the CLI's
// own rig seeds through (test/cli-wake-expect-id.test.ts's import).

/** The scheduled wakes' marker files in the pending list's own order — by notBeforeMs, the
 * rule pendingScheduledWakes shares — read back from scheduledWakeDir, the cli-wake-expect-id
 * rig's wakeFiles shape. */
function wakeFiles(root: string): { roles: string[]; notBeforeMs: number }[] {
  const dir = scheduledWakeDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .map((n) => readJson<{ roles: string[]; notBeforeMs: number }>(path.join(dir, n)))
    .sort((a, b) => a.notBeforeMs - b.notBeforeMs);
}

test("/wake --list answers the CLI's wake --list prose over the real core, the empty line included", async () => {
  const root = tmpdir();
  requestWake(root, ["feature"], 2 * 3600_000);
  requestWake(root, ["director"], 4 * 3600_000);
  assert.equal(
    await runAcpCommand("/wake --list", ctx({ root }), defaultTeamControlDeps()),
    "1. in 2h — feature\n2. in 4h — director",
  );
  assert.equal(
    await runAcpCommand("/wake --list", ctx({ root: tmpdir() }), defaultTeamControlDeps()),
    "no scheduled wake pending",
  );
});

test("/wake --cancel <n> drops the nth pending wake over the real core; a miss answers and removes nothing", async () => {
  const root = tmpdir();
  requestWake(root, ["feature"], 2 * 3600_000);
  requestWake(root, ["director"], 4 * 3600_000);
  assert.equal(
    await runAcpCommand("/wake --cancel 1", ctx({ root }), defaultTeamControlDeps()),
    "cancelled scheduled wake 1 (in 2h — feature)",
  );
  assert.deepEqual(
    wakeFiles(root).map((f) => f.roles),
    [["director"]],
    "the feature marker is gone and the director wake remains",
  );
  assert.equal(
    await runAcpCommand("/wake --list", ctx({ root }), defaultTeamControlDeps()),
    "1. in 4h — director",
  );
  assert.equal(
    await runAcpCommand("/wake --cancel 5", ctx({ root }), defaultTeamControlDeps()),
    "no scheduled wake at position 5 (1 scheduled wake pending)",
  );
  assert.deepEqual(
    wakeFiles(root).map((f) => f.roles),
    [["director"]],
    "the miss removes nothing",
  );
});

test("/wake --cancel drops every pending wake over the real core, or only the named roles' share", async () => {
  const deps = defaultTeamControlDeps();
  const root = tmpdir();
  requestWake(root, ["feature"], 2 * 3600_000);
  requestWake(root, ["director"], 4 * 3600_000);
  requestWake(root, ["qa"], 6 * 3600_000);
  assert.equal(
    await runAcpCommand("/wake --cancel --role feature", ctx({ root }), deps),
    "cancelled 1 scheduled wake for feature",
  );
  assert.deepEqual(
    wakeFiles(root).map((f) => f.roles),
    [["director"], ["qa"]],
    "only feature's marker is gone",
  );
  assert.equal(
    await runAcpCommand("/wake --cancel --role feature,qa", ctx({ root }), deps),
    "cancelled 1 scheduled wake for feature, qa",
  );
  assert.deepEqual(
    wakeFiles(root).map((f) => f.roles),
    [["director"]],
    "qa's marker is gone too",
  );
  assert.equal(
    await runAcpCommand("/wake --cancel --role feature", ctx({ root }), deps),
    "no scheduled wake pending for feature",
  );
  assert.equal(
    await runAcpCommand("/wake --cancel", ctx({ root }), deps),
    "cancelled 1 scheduled wake",
  );
  assert.deepEqual(wakeFiles(root), [], "the bare cancel drops the last pending wake");
  assert.equal(
    await runAcpCommand("/wake --cancel", ctx({ root }), deps),
    "no scheduled wake pending",
  );
});

test("/wake --list --role lists only the wakes naming the roles, numbered within that scope", async () => {
  const root = tmpdir();
  requestWake(root, ["feature"], 2 * 3600_000);
  requestWake(root, ["director"], 4 * 3600_000);
  requestWake(root, ["qa"], 6 * 3600_000);
  const deps = defaultTeamControlDeps();
  assert.equal(await runAcpCommand("/wake --list --role feature", ctx({ root }), deps), "1. in 2h — feature");
  assert.equal(await runAcpCommand("/wake --role feature --list", ctx({ root }), deps), "1. in 2h — feature");
  assert.equal(await runAcpCommand("/wake --list --role qa", ctx({ root }), deps), "1. in 6h — qa");
  assert.equal(
    await runAcpCommand("/wake --list --role clean", ctx({ root }), deps),
    "no scheduled wake pending for clean",
  );
  assert.equal(
    await runAcpCommand("/wake --list --role feature,qa", ctx({ root }), deps),
    "1. in 2h — feature\n2. in 6h — qa",
  );
  assert.equal(
    await runAcpCommand("/wake --list", ctx({ root }), deps),
    "1. in 2h — feature\n2. in 4h — director\n3. in 6h — qa",
  );
});

test("/wake --cancel <n> --role drops the nth wake of that scoped list; a scoped miss removes nothing", async () => {
  const seeded = () => {
    const root = tmpdir();
    requestWake(root, ["feature"], 2 * 3600_000);
    requestWake(root, ["director"], 4 * 3600_000);
    requestWake(root, ["qa"], 6 * 3600_000);
    return root;
  };
  const deps = defaultTeamControlDeps();
  const directorRoot = seeded();
  assert.equal(
    await runAcpCommand("/wake --cancel 1 --role director", ctx({ root: directorRoot }), deps),
    "cancelled scheduled wake 1 (in 4h — director)",
  );
  assert.deepEqual(
    wakeFiles(directorRoot).map((f) => f.roles),
    [["feature"], ["qa"]],
    "director's marker is gone and feature's and qa's remain",
  );
  const missRoot = seeded();
  assert.equal(
    await runAcpCommand("/wake --cancel 2 --role qa", ctx({ root: missRoot }), deps),
    "no scheduled wake at position 2 for qa (1 scheduled wake pending)",
  );
  assert.deepEqual(
    wakeFiles(missRoot).map((f) => f.roles),
    [["feature"], ["director"], ["qa"]],
    "the scoped miss removes nothing",
  );
  const pairRoot = seeded();
  assert.equal(
    await runAcpCommand("/wake --cancel 2 --role feature,qa", ctx({ root: pairRoot }), deps),
    "cancelled scheduled wake 2 (in 6h — qa)",
  );
  assert.deepEqual(
    wakeFiles(pairRoot).map((f) => f.roles),
    [["feature"], ["director"]],
    "qa's marker is gone and feature's remains",
  );
});

// The `--release <n>` hold-lifting mode over the real cores: releaseEntry's lift, the file
// committed on main under the CLI's own `Release <kind>: <title>` subject, and the CLI's
// released line answered with the wake confirmation, the still-held note when another hold
// keeps the entry, or the rolled-back sentence when the commit failed. The roots are git repos
// because commitOperatorBacklogEdit rolls a root whose branch is not the base branch back to
// HEAD; the expected lines come from the seed and the CLI's own prose contract, never from
// calling the release core or the handler to compute them.

const RELEASED_PLAN = "export command (planned 2026-12-08 by the plan role)";
const PLAIN_PLAN = "import command (planned 2026-12-09 by the plan role)";
const RELEASED_BUG = "zebra crash on start (reported by the operator 2026-12-07)";
const REFUSED_NOTE = "**Refused 2026-12-05 by bugfix: not reproducible**";
const NEEDS_REVIEW_NOTE = "**Needs review 2026-10-16 by feature: too large for one run**";

/** The roles named by the wake marker at wakeRequestPath, or null when no marker exists — the
 * expect-title rig's wakeRoles reader's shape. */
function wakeMarkerRoles(root: string): string[] | null {
  const marker = wakeRequestPath(root);
  if (!fs.existsSync(marker)) return null;
  return readJson<{ roles?: string[] }>(marker).roles ?? null;
}

/** An acpRepo whose PLANS.md ## Planned holds the refused plan at position 1 (the expect-title
 * rig's refused fixture's shape: the Refused line over the body) and the plain plan at position
 * 2, committed on main so the release's commit lands. */
function refusedPlanRepo(): string {
  const root = acpRepo();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: `### ${RELEASED_PLAN}\n\n${REFUSED_NOTE}\n\nbody one\n\n### ${PLAIN_PLAN}` },
    { heading: "## Done" },
  ]);
  commitIn(root, "seed backlog entries");
  return root;
}

test("/plan --release 1 lifts the Refused note over the real core, wakes feature and commits Release plan: <title>", async () => {
  const root = refusedPlanRepo();
  const before = sh(root, "git", "rev-parse", "HEAD");
  const lines = (await runAcpCommand("/plan --release 1", ctx({ root }), defaultTeamControlDeps())).split("\n");
  assert.equal(lines[0], `released plan in PLANS.md: ${RELEASED_PLAN} (lifted the Refused notes)`);
  assert.match(lines[1] ?? "", /^wake requested for feature/, "the second line is the immediate wake's confirmation");
  assert.equal(lines.length, 2, "the reply is the released line and the wake confirmation");
  const plans = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(!plans.includes("**Refused"), "the Refused note is lifted");
  assert.ok(plans.includes(`### ${RELEASED_PLAN}\n\nbody one`), "the entry keeps its heading and body");
  assert.notEqual(sh(root, "git", "rev-parse", "HEAD"), before, "the release committed");
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), `tumwater(operator): Release plan: ${RELEASED_PLAN}`);
  assert.deepEqual(wakeMarkerRoles(root), ["feature"], "the marker names feature");
});

test("/bug --release 1 lifts the Needs-review note over the real core, wakes bugfix and commits Release bug: <title>", async () => {
  const root = acpRepo();
  writeBacklogFile(root, "BUGS.md", [
    { heading: "## Open", body: `### ${RELEASED_BUG}\n\n${NEEDS_REVIEW_NOTE}\n\nbody one` },
    { heading: "## Fixed" },
  ]);
  commitIn(root, "seed backlog entries");
  const lines = (await runAcpCommand("/bug --release 1", ctx({ root }), defaultTeamControlDeps())).split("\n");
  assert.equal(lines[0], `released bug in BUGS.md: ${RELEASED_BUG} (lifted the Needs review notes)`);
  assert.match(lines[1] ?? "", /^wake requested for bugfix/);
  assert.equal(lines.length, 2);
  const bugs = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.ok(!bugs.includes("**Needs review"), "the Needs-review note is lifted");
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), `tumwater(operator): Release bug: ${RELEASED_BUG}`);
  assert.deepEqual(wakeMarkerRoles(root), ["bugfix"], "the marker names bugfix");
});

test("/plan --release 1 over an entry carrying both notes lifts the Refused notes, answers still held and wakes no one", async () => {
  const root = acpRepo();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: `### ${RELEASED_PLAN}\n\n${REFUSED_NOTE}\n\n${NEEDS_REVIEW_NOTE}\n\nbody one` },
    { heading: "## Done" },
  ]);
  commitIn(root, "seed backlog entries");
  const lines = (await runAcpCommand("/plan --release 1", ctx({ root }), defaultTeamControlDeps())).split("\n");
  assert.equal(lines[0], `released plan in PLANS.md: ${RELEASED_PLAN} (lifted the Refused notes)`);
  assert.equal(lines[1], "still held [blocked: needs review]: no role takes it until that clears");
  assert.equal(lines.length, 2, "the still-held note replaces the wake line");
  const plans = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(!plans.includes("**Refused"), "the Refused notes lifted");
  assert.ok(plans.includes(NEEDS_REVIEW_NOTE), "the Needs-review note keeps the entry held");
  assert.equal(wakeMarkerRoles(root), null, "a still-held release leaves no wake marker");
});

test("/plan --release 1 on a root whose branch is not the base branch answers the rolled-back sentence, leaves the file at HEAD and wakes no one", async () => {
  const root = refusedPlanRepo();
  sh(root, "git", "checkout", "-q", "-b", "side");
  writeConfig(root, { baseBranch: "main" });
  const reply = await runAcpCommand("/plan --release 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(
    reply,
    `Release rolled back — the commit failed, so PLANS.md is back at HEAD and the release is discarded; redo it with /plan --release 1.`,
  );
  const plans = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(plans.includes(REFUSED_NOTE), "the file reads back at its committed state");
  assert.equal(wakeMarkerRoles(root), null, "a rolled-back release wakes no one");
});

test("/plan --release 9 over the two-entry file answers the core's out-of-range sentence and writes nothing", async () => {
  const root = refusedPlanRepo();
  await assert.rejects(
    () => runAcpCommand("/plan --release 9", ctx({ root }), defaultTeamControlDeps()),
    /no planned feature at position 9 \(2 in PLANS\.md\) — valid: 1-2/,
  );
  const plans = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(plans.includes(REFUSED_NOTE), "the refusal writes nothing");
  assert.equal(wakeMarkerRoles(root), null, "the refusal wakes no one");
});

test("/plan --release 1 over an entry carrying neither note answers the core's no-note sentence and writes nothing", async () => {
  const root = acpRepo();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: `### ${PLAIN_PLAN}\n\nbody one` },
    { heading: "## Done" },
  ]);
  commitIn(root, "seed backlog entries");
  await assert.rejects(
    () => runAcpCommand("/plan --release 1", ctx({ root }), defaultTeamControlDeps()),
    (err: unknown) => {
      assert.equal((err as Error).message, `plan #1 "${PLAIN_PLAN}" carries no Refused or Needs review note`);
      return true;
    },
  );
  const plans = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(plans.includes(`### ${PLAIN_PLAN}`), "the refusal writes nothing");
  assert.equal(wakeMarkerRoles(root), null, "the refusal wakes no one");
});

// The `--cancel <n>` deleting mode over the real cores: defaultTeamControlDeps' cancelBacklog
// over a git-backed seed — the nth entry leaves the file outright, no record in ## Done, the
// file commits on main under the operator's Cancel subject and no role wakes. The roots are git
// repos because commitOperatorBacklogEdit rolls a root whose branch is not the base branch back
// to HEAD; the expected lines come from the seed and the CLI's own prose contract, never from
// calling the cancel core or the handler to compute them.

const CANCEL_KEEP = "Keep the first (planned 2026-12-23 by the plan role)";
const CANCEL_DROP = "Drop the second (planned 2026-12-23 by the plan role)";
const CANCEL_BUG = "Doctor hangs on empty input (found by the qa role 2026-12-23)";
const SERIES_PART_ONE = "S, part 1/3: a (planned 2026-12-23 by the plan role)";
const SERIES_PART_TWO = "S, part 2/3: b (planned 2026-12-23 by the plan role; requires part 1/3 landed)";

/** An acpRepo whose PLANS.md ## Planned holds the two plain entries at positions 1 and 2 and
 * whose BUGS.md ## Open holds one entry, committed on main so the cancel's commit lands. */
function cancelSeedRoot(): string {
  const root = acpRepo();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: `### ${CANCEL_KEEP}\n\nbody one\n\n### ${CANCEL_DROP}` },
    { heading: "## Done" },
  ]);
  writeBacklogFile(root, "BUGS.md", [
    { heading: "## Open", body: `### ${CANCEL_BUG}` },
    { heading: "## Fixed" },
  ]);
  commitIn(root, "seed backlog entries");
  return root;
}

test("/plan --cancel 2 deletes the second planned entry outright, answering the CLI's cancelled line alone", async () => {
  const root = cancelSeedRoot();
  const reply = await runAcpCommand("/plan --cancel 2", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, `cancelled plan in PLANS.md: ${CANCEL_DROP}`);
  const md = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(md.includes(`### ${CANCEL_KEEP}`), "the first entry keeps ## Planned");
  assert.ok(!md.includes("Drop the second"), "the cancelled entry leaves no trace");
  assert.match(md, /## Done\n\n_None yet\._\n/, "## Done gains no record");
  assert.equal(
    sh(root, "git", "log", "-1", "--format=%s"),
    `tumwater(operator): Cancel plan: ${CANCEL_DROP}`,
  );
  assert.equal(wakeMarkerRoles(root), null, "a cancel wakes no role");
});

test("/bug --cancel 1 deletes the open bug outright, answering the bug twin's cancelled line", async () => {
  const root = cancelSeedRoot();
  const reply = await runAcpCommand("/bug --cancel 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, `cancelled bug in BUGS.md: ${CANCEL_BUG}`);
  const md = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.ok(!md.includes("Doctor hangs"), "the cancelled bug leaves no trace");
  assert.equal(
    sh(root, "git", "log", "-1", "--format=%s"),
    `tumwater(operator): Cancel bug: ${CANCEL_BUG}`,
  );
  assert.equal(wakeMarkerRoles(root), null, "a cancel wakes no role");
});

test("/plan --cancel 1 of a required part answers the cancelled line then releasedPartsNote's sentence at the post-removal position", async () => {
  const root = acpRepo();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: `### ${SERIES_PART_ONE}\n\nbody one\n\n### ${SERIES_PART_TWO}` },
    { heading: "## Done" },
  ]);
  commitIn(root, "seed backlog entries");
  const lines = (await runAcpCommand("/plan --cancel 1", ctx({ root }), defaultTeamControlDeps())).split("\n");
  assert.equal(lines[0], `cancelled plan in PLANS.md: ${SERIES_PART_ONE}`);
  assert.equal(
    lines[1],
    "plan #1 required it and no longer waits on it: S, part 2/3: b — cancel what cannot stand alone with `tumwater plan --cancel <n>`",
  );
  assert.equal(lines.length, 2, "the reply is the cancelled line and the released-parts sentence");
  const md = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(md.includes(`### ${SERIES_PART_TWO}`), "the dependent keeps ## Planned");
});

test("/plan --cancel 1 on a root whose branch is not the base branch answers the rolled-back sentence, leaves the file at HEAD and wakes no one", async () => {
  const root = cancelSeedRoot();
  sh(root, "git", "checkout", "-q", "-b", "side");
  writeConfig(root, { baseBranch: "main" });
  const reply = await runAcpCommand("/plan --cancel 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(
    reply,
    "Cancel rolled back — the commit failed, so PLANS.md is back at HEAD and the entry stands in its section; redo it with /plan --cancel <n>.",
  );
  const md = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(md.includes(`### ${CANCEL_KEEP}`), "the file reads back at its committed state");
  assert.equal(wakeMarkerRoles(root), null, "a rolled-back cancel wakes no one");
});

test("/plan --cancel 9 over the one-entry file answers the locateEntry refusal writing nothing", async () => {
  const root = acpRepo();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: `### ${CANCEL_KEEP}` },
    { heading: "## Done" },
  ]);
  commitIn(root, "seed backlog entries");
  await assert.rejects(
    () => runAcpCommand("/plan --cancel 9", ctx({ root }), defaultTeamControlDeps()),
    /no planned feature at position 9 \(1 in PLANS\.md\) — valid: 1-1/,
  );
  const md = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(md.includes(`### ${CANCEL_KEEP}`), "the refusal writes nothing");
  assert.equal(wakeMarkerRoles(root), null, "the refusal wakes no one");
});

// The `--top <n>` / `--bottom <n>` reorder modes over the real cores: defaultTeamControlDeps'
// topBacklog/bottomBacklog call moveEntryToTop/moveEntryToBottom and commit the file on main
// under the CLI's Prioritize/Defer subjects, waking no one; the reply is the moved line (plus
// the still-held note for a committed top when the entry now at position 1 is held), the core's
// already-first, already-last and locateEntry refusals write nothing, and a failed commit rolls
// the file back to HEAD. The roots are git repos because commitOperatorBacklogEdit rolls a root
// whose branch is not the base branch back to HEAD.

const REORDER_FIRST = "First";
const REORDER_SECOND = "Second";
const REORDER_THIRD = "Third";
const REORDER_BUG_ONE = "Doctor hangs on empty input (found by the qa role 2026-12-23)";
const REORDER_BUG_TWO = "Doctor crashes on long input (found by the qa role 2026-12-23)";
const REORDER_PLAN_STAMP = "(planned 2026-12-23 by the plan role)";

/** An acpRepo whose PLANS.md ## Planned holds First, Second and Third (each carrying a planned
 * stamp in its body) and whose BUGS.md ## Open holds the two bug entries, committed on main. */
function reorderSeedRoot(): string {
  const root = acpRepo();
  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Planned",
      body: `### ${REORDER_FIRST}\n\n${REORDER_PLAN_STAMP}\n\n### ${REORDER_SECOND}\n\n${REORDER_PLAN_STAMP}\n\n### ${REORDER_THIRD}\n\n${REORDER_PLAN_STAMP}`,
    },
    { heading: "## Done" },
  ]);
  writeBacklogFile(root, "BUGS.md", [
    { heading: "## Open", body: `### ${REORDER_BUG_ONE}\n\nbody one\n\n### ${REORDER_BUG_TWO}\n\nbody two` },
    { heading: "## Fixed" },
  ]);
  commitIn(root, "seed backlog entries");
  return root;
}

test("/plan --top 3 moves Third to the head of PLANS.md, commits Prioritize plan and wakes no one", async () => {
  const root = reorderSeedRoot();
  const reply = await runAcpCommand("/plan --top 3", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "moved plan to the top of PLANS.md: Third");
  const md = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(
    md.indexOf(`### ${REORDER_THIRD}`) < md.indexOf(`### ${REORDER_FIRST}`) &&
      md.indexOf(`### ${REORDER_FIRST}`) < md.indexOf(`### ${REORDER_SECOND}`),
    "## Planned order becomes Third, First, Second",
  );
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), "tumwater(operator): Prioritize plan: Third");
  assert.equal(wakeMarkerRoles(root), null, "a top move wakes no role");
});

test("/bug --top 2 moves the second open bug to the head of BUGS.md, commits Prioritize bug and wakes no one", async () => {
  const root = reorderSeedRoot();
  const reply = await runAcpCommand("/bug --top 2", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, `moved bug to the top of BUGS.md: ${REORDER_BUG_TWO}`);
  const md = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.ok(
    md.indexOf(`### ${REORDER_BUG_TWO}`) < md.indexOf(`### ${REORDER_BUG_ONE}`),
    "## Open order puts the second bug first",
  );
  assert.equal(
    sh(root, "git", "log", "-1", "--format=%s"),
    `tumwater(operator): Prioritize bug: ${REORDER_BUG_TWO}`,
  );
  assert.equal(wakeMarkerRoles(root), null, "a top move wakes no role");
});

test("/plan --bottom 1 moves First to the end of PLANS.md, commits Defer plan and wakes no one", async () => {
  const root = reorderSeedRoot();
  const reply = await runAcpCommand("/plan --bottom 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "moved plan to the bottom of PLANS.md: First");
  const md = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(
    md.indexOf(`### ${REORDER_SECOND}`) < md.indexOf(`### ${REORDER_THIRD}`) &&
      md.indexOf(`### ${REORDER_THIRD}`) < md.indexOf(`### ${REORDER_FIRST}`),
    "## Planned order becomes Second, Third, First",
  );
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), "tumwater(operator): Defer plan: First");
  assert.equal(wakeMarkerRoles(root), null, "a bottom move wakes no role");
});

test("/bug --bottom 1 moves the first open bug to the end of BUGS.md, commits Defer bug and wakes no one", async () => {
  const root = reorderSeedRoot();
  const reply = await runAcpCommand("/bug --bottom 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, `moved bug to the bottom of BUGS.md: ${REORDER_BUG_ONE}`);
  const md = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.ok(
    md.indexOf(`### ${REORDER_BUG_TWO}`) < md.indexOf(`### ${REORDER_BUG_ONE}`),
    "## Open order puts the first bug last",
  );
  assert.equal(
    sh(root, "git", "log", "-1", "--format=%s"),
    `tumwater(operator): Defer bug: ${REORDER_BUG_ONE}`,
  );
  assert.equal(wakeMarkerRoles(root), null, "a bottom move wakes no role");
});

test("/plan --top appends the still-held note when the entry now at position 1 is refused; --bottom prints only the moved line", async () => {
  const root = acpRepo();
  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Planned",
      body: `### ${REORDER_FIRST}\n\n${REORDER_PLAN_STAMP}\n\n### Held second\n\n**Refused 2026-12-23 by feature: reason**\n\nbody two`,
    },
    { heading: "## Done" },
  ]);
  commitIn(root, "seed backlog entries");
  const reply = await runAcpCommand("/plan --top 2", ctx({ root }), defaultTeamControlDeps());
  assert.equal(
    reply,
    "moved plan to the top of PLANS.md: Held second\nstill held [blocked: refused]: no role takes it until that clears",
  );
  const bottom = await runAcpCommand("/plan --bottom 1", ctx({ root }), defaultTeamControlDeps());
  assert.equal(bottom, "moved plan to the bottom of PLANS.md: Held second");
});

test("/plan --top 1, /plan --bottom 3 and /plan --top 9 refuse with the cores' wording and write nothing", async () => {
  const root = reorderSeedRoot();
  const before = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  await assert.rejects(
    () => runAcpCommand("/plan --top 1", ctx({ root }), defaultTeamControlDeps()),
    /plan #1 "First" is already first/,
  );
  await assert.rejects(
    () => runAcpCommand("/plan --bottom 3", ctx({ root }), defaultTeamControlDeps()),
    /plan #3 "Third" is already last/,
  );
  await assert.rejects(
    () => runAcpCommand("/plan --top 9", ctx({ root }), defaultTeamControlDeps()),
    /no planned feature at position 9 \(3 in PLANS\.md\)/,
  );
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), before, "the refusals write nothing");
  assert.equal(wakeMarkerRoles(root), null, "the refusals wake no one");
});

test("/bug --top 9 refuses with locateEntry's bug wording and writes nothing", async () => {
  const root = reorderSeedRoot();
  const before = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  await assert.rejects(
    () => runAcpCommand("/bug --top 9", ctx({ root }), defaultTeamControlDeps()),
    /no open bug at position 9 \(2 in BUGS\.md\)/,
  );
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), before, "the refusal writes nothing");
  assert.equal(wakeMarkerRoles(root), null, "the refusal wakes no one");
});

test("/plan and /bug --top/--bottom malformed forms refuse with the usage sentence and write nothing", async () => {
  for (const kind of ["plan", "bug"] as const) {
    const file = kind === "plan" ? "PLANS.md" : "BUGS.md";
    for (const flag of ["--top", "--bottom"] as const) {
      const root = reorderSeedRoot();
      const before = fs.readFileSync(path.join(root, file), "utf8");
      for (const text of [
        `/${kind} ${flag}`,
        `/${kind} ${flag} x`,
        `/${kind} ${flag} 0`,
        `/${kind} ${flag} 1 extra`,
        `/${kind} ${flag} extra 1`,
        `/${kind} ${flag} 1 ${flag} 2`,
      ]) {
        await assert.rejects(
          () => runAcpCommand(text, ctx({ root }), defaultTeamControlDeps()),
          new RegExp(`${kind} ${flag} takes a position: /${kind} ${flag} <n>`),
          text,
        );
      }
      assert.equal(fs.readFileSync(path.join(root, file), "utf8"), before, `${kind} ${flag} writes nothing`);
      assert.equal(wakeMarkerRoles(root), null, `${kind} ${flag} wakes no one`);
    }
  }
});

test("/plan --top and --bottom on a root whose branch is not the base branch answer the rolled-back sentence, leave the file at HEAD and wake no one", async () => {
  const topRoot = reorderSeedRoot();
  sh(topRoot, "git", "checkout", "-q", "-b", "side");
  writeConfig(topRoot, { baseBranch: "main" });
  const topReply = await runAcpCommand("/plan --top 2", ctx({ root: topRoot }), defaultTeamControlDeps());
  assert.equal(
    topReply,
    "Prioritize rolled back — the commit failed, so PLANS.md is back at HEAD and the entry stands in its section; redo it with /plan --top <n>.",
  );
  const topMd = fs.readFileSync(path.join(topRoot, "PLANS.md"), "utf8");
  assert.ok(
    topMd.indexOf(`### ${REORDER_FIRST}`) < topMd.indexOf(`### ${REORDER_SECOND}`),
    "the file reads back at HEAD order",
  );
  assert.equal(wakeMarkerRoles(topRoot), null, "a rolled-back top wakes no one");

  const bottomRoot = reorderSeedRoot();
  sh(bottomRoot, "git", "checkout", "-q", "-b", "side");
  writeConfig(bottomRoot, { baseBranch: "main" });
  const bottomReply = await runAcpCommand("/plan --bottom 1", ctx({ root: bottomRoot }), defaultTeamControlDeps());
  assert.equal(
    bottomReply,
    "Defer rolled back — the commit failed, so PLANS.md is back at HEAD and the entry stands in its section; redo it with /plan --bottom <n>.",
  );
  const bottomMd = fs.readFileSync(path.join(bottomRoot, "PLANS.md"), "utf8");
  assert.ok(
    bottomMd.indexOf(`### ${REORDER_FIRST}`) < bottomMd.indexOf(`### ${REORDER_SECOND}`),
    "the file reads back at HEAD order",
  );
  assert.equal(wakeMarkerRoles(bottomRoot), null, "a rolled-back bottom wakes no one");
});

test("/plan --top and /bug --bottom fake-driven arms record the dep calls and answer the moved line", async () => {
  const top = fakeDeps();
  assert.equal(await runAcpCommand("/plan --top 2", ctx(), top.deps), "moved plan to the top of PLANS.md: Beta");
  assert.deepEqual(top.calls, ["topBacklog:/repo:plan:2"]);
  const bottom = fakeDeps();
  assert.equal(await runAcpCommand("/bug --bottom 1", ctx(), bottom.deps), "moved bug to the bottom of BUGS.md: Beta");
  assert.deepEqual(bottom.calls, ["bottomBacklog:/repo:bug:1"]);
});

// The `--edit <n> <title>` in-place rewrite over the real cores: defaultTeamControlDeps'
// editBacklog calls editPlanFromText/editBugFromText and commits the file on main under the
// CLI's Edit subject, keeping position and original stamp; a byte-identical rewrite answers
// unchanged and commits nothing, a held entry appends stillHeldNote, and a failed commit rolls
// the file back to HEAD. The expected lines come from the seed and the CLI's own prose contract,
// never from calling the edit core or handler to compute them.

const EDIT_ALPHA = "Alpha (planned 2026-12-20 by the plan role)";
const EDIT_BETA = "Beta (planned 2026-12-20 by the plan role)";
const EDIT_BUG = "Old symptom (found by the qa role 2026-12-23)";

/** An acpRepo whose PLANS.md ## Planned holds Alpha (no body) and Beta (body "second body"),
 * and whose BUGS.md ## Open holds one stamped bug, committed on main. */
function editSeedRoot(): string {
  const root = acpRepo();
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: `### ${EDIT_ALPHA}\n\n### ${EDIT_BETA}\n\nsecond body` },
    { heading: "## Done" },
  ]);
  writeBacklogFile(root, "BUGS.md", [
    { heading: "## Open", body: `### ${EDIT_BUG}\n\nbug body` },
    { heading: "## Fixed" },
  ]);
  commitIn(root, "seed backlog entries");
  return root;
}

test("/plan --edit 2 rewrites the second planned entry in place, keeping its stamp and position, and commits Edit plan", async () => {
  const root = editSeedRoot();
  const reply = await runAcpCommand(
    "/plan --edit 2 new title\nfresh body\nline two",
    ctx({ root }),
    defaultTeamControlDeps(),
  );
  assert.equal(reply, "edited plan in PLANS.md: new title");
  const md = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(md.includes("### new title (planned 2026-12-20 by the plan role)"), "the heading carries the new title and original stamp");
  assert.ok(md.includes("fresh body\nline two"), "both body lines are kept");
  assert.ok(md.includes(`### ${EDIT_ALPHA}`), "position 1 is untouched");
  assert.ok(md.indexOf(`### ${EDIT_ALPHA}`) < md.indexOf("### new title"), "the edited entry keeps position 2");
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), "tumwater(operator): Edit plan: new title");
  assert.equal(wakeMarkerRoles(root), null, "an edit wakes no role");
});

test("/plan --edit keeps -h and --help title words as prose like the CLI", async () => {
  const root = editSeedRoot();
  const reply = await runAcpCommand(
    "/plan --edit 2 GUI mishandles -h and --help output",
    ctx({ root }),
    defaultTeamControlDeps(),
  );
  assert.equal(reply, "edited plan in PLANS.md: GUI mishandles -h and --help output");
  const md = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(
    md.includes("### GUI mishandles -h and --help output (planned 2026-12-20 by the plan role)"),
    "the edited heading keeps -h and --help as prose and keeps its stamp",
  );
});

test("/bug --edit 1 rewrites the open bug in place, keeping its stamp, and commits Edit bug", async () => {
  const root = editSeedRoot();
  const reply = await runAcpCommand("/bug --edit 1 new symptom", ctx({ root }), defaultTeamControlDeps());
  assert.equal(reply, "edited bug in BUGS.md: new symptom");
  const md = fs.readFileSync(path.join(root, "BUGS.md"), "utf8");
  assert.ok(md.includes("### new symptom (found by the qa role 2026-12-23)"), "the heading carries the new symptom and original stamp");
  assert.equal(sh(root, "git", "log", "-1", "--format=%s"), "tumwater(operator): Edit bug: new symptom");
  assert.equal(wakeMarkerRoles(root), null, "an edit wakes no role");
});

test("/plan --edit answers unchanged and leaves HEAD unchanged when the rewrite reproduces the entry", async () => {
  const root = editSeedRoot();
  const head = sh(root, "git", "rev-parse", "HEAD");
  const first = await runAcpCommand(`/plan --edit 1 ${EDIT_ALPHA}`, ctx({ root }), defaultTeamControlDeps());
  assert.equal(first, "unchanged plan 1: Alpha");
  const second = await runAcpCommand(
    `/plan --edit 2 ${EDIT_BETA}\nsecond body`,
    ctx({ root }),
    defaultTeamControlDeps(),
  );
  assert.equal(second, "unchanged plan 2: Beta");
  assert.equal(sh(root, "git", "rev-parse", "HEAD"), head, "an unchanged rewrite commits nothing");
  assert.equal(wakeMarkerRoles(root), null, "an unchanged rewrite wakes no role");
});

test("/plan --edit on a refused entry answers the edited line then the still-held note and wakes no one", async () => {
  const root = acpRepo();
  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Planned",
      body: `### Held (planned 2026-12-20 by the plan role)\n\n**Refused 2026-12-23 by feature: reason**`,
    },
    { heading: "## Done" },
  ]);
  commitIn(root, "seed backlog entries");
  const reply = await runAcpCommand(
    "/plan --edit 1 new title\n**Refused 2026-12-23 by feature: reason**",
    ctx({ root }),
    defaultTeamControlDeps(),
  );
  assert.equal(
    reply,
    "edited plan in PLANS.md: new title\nstill held [blocked: refused]: no role takes it until that clears",
  );
  const md = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(md.includes("### new title (planned 2026-12-20 by the plan role)"), "the edited heading keeps its stamp");
  assert.ok(md.includes("**Refused 2026-12-23 by feature: reason**"), "the hold stays in the body");
  assert.equal(wakeMarkerRoles(root), null, "a held edit wakes no role");
});

test("/plan --edit on a root whose branch is not the base branch answers the rolled-back sentence, leaves the file at HEAD and wakes no one", async () => {
  const root = editSeedRoot();
  sh(root, "git", "checkout", "-q", "-b", "side");
  writeConfig(root, { baseBranch: "main" });
  const reply = await runAcpCommand("/plan --edit 1 new title", ctx({ root }), defaultTeamControlDeps());
  assert.equal(
    reply,
    "Edit rolled back — the commit failed, so PLANS.md is back at HEAD and the entry is back at its old text; redo it with /plan --edit <n> <title>.",
  );
  const md = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  assert.ok(md.includes(`### ${EDIT_ALPHA}`), "the file reads back at its committed state");
  assert.ok(!md.includes("new title"), "the rolled-back edit leaves no new title");
  assert.equal(wakeMarkerRoles(root), null, "a rolled-back edit wakes no one");
});

test("/plan --edit malformed forms refuse with the usage sentence and write nothing", async () => {
  const root = editSeedRoot();
  const before = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  for (const text of [
    "/plan --edit",
    "/plan --edit 2",
    "/plan --edit x title",
    "/plan --edit 0 title",
    "/plan title --edit 2",
    "/plan --edit 2 title --edit 3",
    "/plan --edit 2 title --list",
    "/plan --edit 2 title --cancel 1",
    "/plan --edit 2 title --top 1",
    "/plan --edit 2 title --bottom 1",
    "/plan --edit 2 -x title",
  ]) {
    await assert.rejects(
      () => runAcpCommand(text, ctx({ root }), defaultTeamControlDeps()),
      /plan --edit takes a position and a new title: \/plan --edit <n> <title>/,
      text,
    );
  }
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), before, "the refusals write nothing");
  assert.equal(wakeMarkerRoles(root), null, "the refusals wake no one");
});

test("/plan --edit 9 answers the core's locateEntry refusal and writes nothing", async () => {
  const root = editSeedRoot();
  const before = fs.readFileSync(path.join(root, "PLANS.md"), "utf8");
  await assert.rejects(
    () => runAcpCommand("/plan --edit 9 title", ctx({ root }), defaultTeamControlDeps()),
    /no planned feature at position 9 \(2 in PLANS\.md\)/,
  );
  assert.equal(fs.readFileSync(path.join(root, "PLANS.md"), "utf8"), before, "the refusal writes nothing");
  assert.equal(wakeMarkerRoles(root), null, "the refusal wakes no one");
});

test("/plan --edit fake-driven arms record the dep call, answer the fake's prose, and keep unchanged and rollback distinct", async () => {
  const moved = fakeDeps();
  const reply = await runAcpCommand(
    "/plan --edit 2 new title\nfresh body\nline two",
    ctx(),
    moved.deps,
  );
  assert.equal(reply, "edited plan in PLANS.md: new title");
  assert.deepEqual(moved.calls, ["editBacklog:/repo:plan:2:new title:fresh body\nline two"]);
  const unchanged = fakeDeps({ edit: { file: "PLANS.md", title: "Beta", unchanged: true, committed: true } });
  assert.equal(
    await runAcpCommand("/plan --edit 2 new title", ctx(), unchanged.deps),
    "unchanged plan 2: Beta",
  );
  assert.deepEqual(unchanged.calls, ["editBacklog:/repo:plan:2:new title:"]);
  const rolled = fakeDeps({ edit: { file: "PLANS.md", title: "new title", committed: false } });
  assert.equal(
    await runAcpCommand("/plan --edit 2 new title", ctx(), rolled.deps),
    "Edit rolled back — the commit failed, so PLANS.md is back at HEAD and the entry is back at its old text; redo it with /plan --edit <n> <title>.",
  );
  assert.deepEqual(rolled.calls, ["editBacklog:/repo:plan:2:new title:"]);
});

test("/backlog answers the backlogOverview seam's text with the words after it and records nothing", async () => {
  const { deps, calls } = fakeDeps({ backlog: "one view" });
  assert.equal(await runAcpCommand("/backlog", ctx(), deps), "one view");
  assert.equal(await runAcpCommand("/backlog --ready --grep budget", ctx(), deps), "one view");
  assert.deepEqual(calls, ["backlogOverview:/repo:", "backlogOverview:/repo:--ready --grep budget"]);
});

test("/backlog surfaces a seam refusal as the reply's error and files nothing", async () => {
  const { deps, calls } = fakeDeps({ backlogThrows: "backlog refused here" });
  await assert.rejects(() => runAcpCommand("/backlog", ctx(), deps), /backlog refused here/);
  assert.deepEqual(calls, ["backlogOverview:/repo:"]);
});
