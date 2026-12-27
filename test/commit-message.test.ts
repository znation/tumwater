import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCommitMessage,
  commitTrailer,
  modelTrailerLine,
  extractCommitBody,
  extractSummary,
  summaryOverCap,
  fallbackSummary,
  commitSubject,
  formatCommitBody,
  hasFrictionTrailer,
  appendSelfCheckNotes,
  revisionCarryOver,
  parseCommitMetadata,
  claimOf,
  priorReviewOf,
} from "../src/run/commit-message.js";

test("summaryOverCap reports the untruncated length only past the 100-character cap", () => {
  assert.equal(summaryOverCap("no summary here"), null);
  assert.equal(summaryOverCap(`SUMMARY: ${"a".repeat(100)}`), null);
  assert.equal(summaryOverCap(`SUMMARY: ${"a".repeat(101)}`), 101);
});

test("extractSummary finds the SUMMARY line anywhere in the reply", () => {
  assert.equal(extractSummary("did stuff\nSUMMARY: add foo helper\n"), "add foo helper");
  assert.equal(extractSummary("SUMMARY:    trimmed   "), "trimmed");
  assert.equal(extractSummary("no summary here"), null);
  assert.equal(extractSummary(""), null);
});

test("extractSummary caps over-long summaries at exactly 100 chars with an ellipsis", () => {
  // Consistent with the commit-body fields: a truncated subject is visibly marked (…)
  // rather than silently cut mid-word, and lands at exactly the cap.
  const summary = extractSummary(`SUMMARY: ${"x".repeat(500)}`);
  assert.ok(summary?.length === 100, "capped at exactly 100");
  assert.match(summary!, /…$/);
});

test("extractSummary leaves a compliant (under-cap) summary untouched", () => {
  // The prompt asks for ≤72 chars; anything under the cap must pass through verbatim —
  // no ellipsis, no truncation.
  const s = extractSummary(`SUMMARY: ${"y".repeat(72)}`);
  assert.equal(s, "y".repeat(72));
});

// The commit body is the author's own explanation (WHY/RISK/VERIFIED), parsed out of pi's
// final reply and stamped into every run commit. The review gate checks these claims
// against the diff, so a parsing regression silently strips rationale from every commit —
// or worse, fabricates it from unrelated lines.

test("extractCommitBody pulls all three fields, trimmed", () => {
  const body = extractCommitBody(
    "done\nSUMMARY: add helper\nWHY:   the loops needed one. \nRISK: callers of old path\nVERIFIED: npm test, 325 pass\n",
  );
  assert.deepEqual(body, {
    why: "the loops needed one.",
    risk: "callers of old path",
    verified: "npm test, 325 pass",
  });
});

test("extractCommitBody tolerates any subset and returns null when none are present", () => {
  // Absent fields come back as explicit undefined (the CommitBody shape is fixed).
  assert.deepEqual(extractCommitBody("WHY: only a reason\n"), {
    why: "only a reason",
    risk: undefined,
    verified: undefined,
  });
  assert.deepEqual(extractCommitBody("VERIFIED: ran the suite\n"), {
    why: undefined,
    risk: undefined,
    verified: "ran the suite",
  });
  // A non-compliant reply still commits (subject + trailer): no fields, not an error.
  assert.equal(extractCommitBody("SUMMARY: did a thing\nall good\n"), null);
  assert.equal(extractCommitBody(""), null);
});

test("extractCommitBody only matches line-anchored fields", () => {
  // "WHY:" mid-sentence is prose, not the contract — matching it would fabricate a claim.
  const body = extractCommitBody("the WHY: this matters\nRISK: none that I can see\n");
  assert.equal(body?.why, undefined, "mid-line WHY: is prose, not the contract");
  assert.equal(body?.risk, "none that I can see");
});

test("extractCommitBody caps each field at 1000 chars with an ellipsis", () => {
  const body = extractCommitBody(`WHY: ${"w".repeat(1500)}\nRISK: short\n`);
  assert.equal(body?.why?.length, 1000, "capped at exactly 1000");
  assert.match(body!.why!, /…$/);
  assert.equal(body!.risk, "short", "other fields untouched by the cap");
});

test("extractCommitBody keeps a 600-character field whole", () => {
  const risk = "word ".repeat(119) + "words";
  const body = extractCommitBody(`RISK: ${risk}\n`);
  assert.equal(risk.length, 600);
  assert.equal(body?.risk, risk);
  assert.doesNotMatch(body!.risk!, /…/);
});

test("formatCommitBody orders WHY, RISK, VERIFIED and skips missing fields", () => {
  assert.equal(
    formatCommitBody({ why: "a", risk: "b", verified: "c" }),
    "WHY: a\nRISK: b\nVERIFIED: c",
  );
  // A partial body must not leave blank lines in the commit message.
  assert.equal(formatCommitBody({ why: "a", verified: "c" }), "WHY: a\nVERIFIED: c");
  assert.equal(formatCommitBody({}), "");
});

// A revision run's closing block teaches one Objection N: line per prior reason, which the
// commit body carries so the re-review reads a claim per objection (plans/reviewer-as-role.md
// part 4/4). A non-revision reply never teaches them, so a body without Objection lines is
// unchanged.
test("extractCommitBody parses numbered Objection lines out of a reply", () => {
  const body = extractCommitBody(
    "done\nSUMMARY: revise\nWHY: fixed the dep\nObjection 1: done\nObjection 2: dropped\nVERIFIED: test:gate\n",
  );
  assert.deepEqual(body?.objections, [
    { n: 1, text: "done" },
    { n: 2, text: "dropped" },
  ]);
  // The Objection lines make it a body even with no WHY/RISK/VERIFIED.
  assert.equal(extractCommitBody("Objection 3: unchanged-by-design because main moved\n")?.objections?.[0]?.text, "unchanged-by-design because main moved");
  // Numbered order is preserved even when the author wrote them out of order.
  assert.deepEqual(
    extractCommitBody("Objection 2: dropped\nObjection 1: done\n")?.objections?.map((o) => o.n),
    [1, 2],
  );
  // A mid-line mention is prose, not the contract (anchored at line start).
  assert.equal(extractCommitBody("the Objection 1: was resolved\n")?.objections ?? null, null);
});

test("formatCommitBody appends Objection lines after VERIFIED, numbered as written", () => {
  assert.equal(
    formatCommitBody({ why: "a", verified: "c", objections: [{ n: 1, text: "done" }, { n: 2, text: "dropped" }] }),
    "WHY: a\nVERIFIED: c\nObjection 1: done\nObjection 2: dropped",
  );
  assert.equal(formatCommitBody({ objections: [{ n: 1, text: "done" }] }), "Objection 1: done");
});

test("revisionCarryOver keeps the rejected subject and WHY, notes the revision's lines, keeps Objections", () => {
  const rejected = "tumwater(improve): Give ACP narrowing\n\nWHY: the original reason\nRISK: none\n\nRun: improve #1";
  const revision = {
    summary: "fix objection one",
    body: { why: "fixes the objection only", verified: "ran the test", objections: [{ n: 1, text: "done" }] },
  };
  assert.deepEqual(revisionCarryOver(rejected, revision, 2), {
    summary: "Give ACP narrowing",
    body: {
      why: "the original reason (revision 2: fix objection one)",
      risk: "none",
      verified: "revision 2: ran the test",
      objections: [{ n: 1, text: "done" }],
    },
  });
  // An unreadable rejected commit leaves the revision's own description as it was.
  assert.deepEqual(revisionCarryOver(null, revision, 2), revision);
});

test("appendSelfCheckNotes adds a fix-up's RISK/VERIFIED after the change's own and drops its WHY", () => {
  const base = { why: "original why", risk: "original risk", verified: "original verified" };
  // The fix-up turn answers the self-check's findings, not the change, so it never replaces the
  // change's description (BUGS.md 2026-10-21).
  assert.deepEqual(
    appendSelfCheckNotes(base, { why: "No change", risk: "the finding is wrong", verified: "read the file" }),
    {
      why: "original why",
      risk: "original risk (self-check: the finding is wrong)",
      verified: "original verified (self-check: read the file)",
    },
  );
  // A reply with one line notes only that field; one with neither leaves the base untouched.
  assert.deepEqual(appendSelfCheckNotes(base, { risk: "fixed the link" }), {
    ...base,
    risk: "original risk (self-check: fixed the link)",
  });
  assert.deepEqual(appendSelfCheckNotes(base, { why: "only why" }), base);
  assert.deepEqual(appendSelfCheckNotes(base, null), base);
  // With no authoring line the note stands alone; a null base passes through.
  assert.deepEqual(appendSelfCheckNotes(null, { risk: "only risk" }), {
    risk: "self-check: only risk",
    verified: undefined,
  });
  assert.equal(appendSelfCheckNotes(null, null), null);
});

test("commitTrailer compacts context at 10k and below", () => {
  assert.equal(commitTrailer("feature", 7, 2, 9_999), "Run: feature #7 · turns 2 · ctx 9999");
  assert.equal(commitTrailer("feature", 7, 2, 10_000), "Run: feature #7 · turns 2 · ctx 10.0k");
  assert.equal(commitTrailer("bugfix", 1, 3, 12_345), "Run: bugfix #1 · turns 3 · ctx 12.3k");
});

test("commitTrailer appends a sibling Friction line only when flagged high-friction", () => {
  // Without the flag: exactly the Run line — its asserted format stays stable (plans/
  // refusal-and-thrash.md, trailer format decided in the 2026-08-29 re-audit).
  assert.equal(
    commitTrailer("feature", 7, 41, 9_999),
    "Run: feature #7 · turns 41 · ctx 9999",
  );
  // With it: a sibling git-trailer line after the Run line — minutes rounded to whole
  // minutes, e.g. `Friction: high (41 turns / 62m)`. Only changed runs carry it.
  assert.equal(
    commitTrailer("feature", 7, 41, 9_999, 62.4),
    "Run: feature #7 · turns 41 · ctx 9999\nFriction: high (41 turns / 62m)",
  );
});

test("buildCommitMessage assembles subject, body, and trailer as separate paragraphs", () => {
  const trailer = commitTrailer("clean", 3, 1, 500);
  assert.equal(
    buildCommitMessage("tumwater(clean): tidy imports", { why: "duplication" }, trailer),
    `tumwater(clean): tidy imports\n\nWHY: duplication\n\n${trailer}`,
  );
  // A non-compliant reply (no body) still gets subject + trailer — no empty paragraph.
  assert.equal(
    buildCommitMessage("tumwater(clean): tidy imports", null, trailer),
    `tumwater(clean): tidy imports\n\n${trailer}`,
  );
});

test("fallbackSummary names the changed paths, counts the rest, and keeps the bare form only when nothing is known", () => {
  // The last resort for a changed run with no SUMMARY (even after the follow-up turn): the log
  // must still say what the commit touched — "feature run 105" told a reader nothing.
  assert.equal(fallbackSummary(["src/a.ts"], "dedupe", 7), "Update src/a.ts");
  assert.equal(fallbackSummary(["src/a.ts", "test/a.test.ts", "README.md"], "dedupe", 7), "Update src/a.ts, test/a.test.ts, README.md");
  assert.equal(fallbackSummary(["a", "b", "c", "d", "e"], "dedupe", 7), "Update a, b, c and 2 more");
  assert.equal(fallbackSummary([], "dedupe", 7), "dedupe run 7");
  const long = fallbackSummary(["x".repeat(80), "y".repeat(80), "z".repeat(80)], "dedupe", 7);
  assert.ok(long.length <= 100, "capped like a real summary");
  assert.ok(long.endsWith("…"));
});

// The recovery readback (BUGS.md 2026-09-19): a pinned leftover commit's message is the only
// surviving record of its high-friction flag and its author's body, since the authoring run is
// gone. A parse bug would silently downgrade the review gate on exactly the risky changes the
// flag exists to mark.

test("hasFrictionTrailer matches only the harness-stamped Friction line", () => {
  assert.equal(hasFrictionTrailer("Tick: improve #5 · turns 44 · ctx 20.0k\nFriction: high (44 turns / 4m)"), true);
  assert.equal(hasFrictionTrailer("Tick: improve #5 · turns 2 · ctx 20.0k"), false);
  // Prose that merely mentions friction mid-line is not the trailer.
  assert.equal(hasFrictionTrailer("Friction: high (44 turns / 4m) is what the digest said"), false);
  assert.equal(hasFrictionTrailer(""), false);
});

test("commitSubject returns the message's first line with the harness stamp stripped", () => {
  // A harness-stamped commit: the `tumwater(<role>): ` prefix is stamp, not subject.
  assert.equal(commitSubject("tumwater(improve): add hello file\n\nWHY: …"), "add hello file");
  // A hand-made commit has no stamp: its whole subject is the answer.
  assert.equal(commitSubject("interrupted run's commit\n\nbody"), "interrupted run's commit");
  // An empty subject line (or a stamp with nothing after it) names nothing.
  assert.equal(commitSubject("\n\nWHY: only a body"), undefined);
  assert.equal(commitSubject("tumwater(clean):\n"), undefined);
  assert.equal(commitSubject(""), undefined);
});

test("parseCommitMetadata reconstructs the subject, body, and friction flag from a stamped message", () => {
  const message = buildCommitMessage(
    "tumwater(improve): slow but worthwhile",
    { why: "the fix was fiddly", risk: "touches landing", verified: "npm test" },
    commitTrailer("improve", 5, 44, 20_000, 4.2),
  );
  assert.deepEqual(parseCommitMetadata(message), {
    subject: "slow but worthwhile",
    body: "WHY: the fix was fiddly\nRISK: touches landing\nVERIFIED: npm test",
    highFriction: true,
  });
});

test("parseCommitMetadata yields absent fields for a message with neither body nor trailer", () => {
  assert.deepEqual(parseCommitMetadata("interrupted run's commit"), {
    subject: "interrupted run's commit",
    body: undefined,
    highFriction: undefined,
  });
  // A routine harness commit: the Run trailer alone still carries no friction flag.
  assert.deepEqual(
    parseCommitMetadata(buildCommitMessage("tumwater(clean): tidy", null, commitTrailer("clean", 1, 3, 500))),
    { subject: "tidy", body: undefined, highFriction: undefined },
  );
});

test("modelTrailerLine names the model and backend per agent", () => {
  assert.equal(modelTrailerLine("claude", undefined, "claude-opus-5-5"), "Model: claude-opus-5-5 · backend claude");
  assert.equal(
    modelTrailerLine("pi", "huggingface", "deepseek-ai/DeepSeek-V4.1-Flash:deepinfra"),
    "Model: huggingface/deepseek-ai/DeepSeek-V4.1-Flash:deepinfra · backend pi",
  );
  assert.equal(modelTrailerLine("opencode", undefined, "some-id"), "Model: opencode/some-id · backend opencode");
  assert.equal(modelTrailerLine("pi", undefined, undefined), "Model: default · backend pi");
});

test("commitTrailer puts the Model line right after Run, with Revision last", () => {
  const line = "Model: claude-opus-5-5 · backend claude";
  assert.equal(
    commitTrailer("feature", 7, 41, 9_999, 62.4, 2, line),
    `Run: feature #7 · turns 41 · ctx 9999\n${line}\nFriction: high (41 turns / 62m)\nRevision: 2`,
  );
  const meta = parseCommitMetadata(buildCommitMessage("tumwater(feature): x", null, commitTrailer("feature", 7, 41, 9_999, 62.4, 2, line)));
  assert.equal(meta.highFriction, true);
  assert.equal(commitTrailer("feature", 7, 2, 9_999, undefined, undefined, undefined), "Run: feature #7 · turns 2 · ctx 9999");
});

test("commitTrailer puts the Claim and Prior-review lines after Friction, with Revision last", () => {
  const claim = { file: "PLANS.md" as const, key: "alpha", title: "Alpha (planned 2026-01-01 by operator)" };
  const priorReview = { sha: "a".repeat(40), reasons: ["fix the bug"], counts: [1] };
  const line = "Model: claude-opus-5-5 · backend claude";
  assert.equal(
    commitTrailer("feature", 7, 41, 9_999, 62.4, 2, line, claim, priorReview),
    `Run: feature #7 · turns 41 · ctx 9999\n${line}\nFriction: high (41 turns / 62m)\n` +
      `Claim: ${JSON.stringify(claim)}\nPrior-review: ${JSON.stringify(priorReview)}\nRevision: 2`,
  );
  // A user-request run stamps no claim and a fresh change no prior review: each unset field
  // adds no line, so the trailer is unchanged from the pre-3j shape.
  assert.equal(
    commitTrailer("feature", 7, 2, 9_999, undefined, undefined, undefined, undefined, undefined),
    "Run: feature #7 · turns 2 · ctx 9999",
  );
});

test("claimOf reads a whole Claim line, and a malformed, wrong-shape, or prose line reads absent", () => {
  const claim = { file: "PLANS.md" as const, key: "alpha", title: "Alpha" };
  const stamped = commitTrailer("feature", 7, 2, 9_999, undefined, undefined, undefined, claim);
  assert.deepEqual(claimOf(stamped), claim);
  // A hand-made commit carries no trailer line: absent.
  assert.equal(claimOf("a hand-made commit"), undefined);
  // A whole line that is not valid JSON reads absent.
  assert.equal(claimOf(`Claim: not json`), undefined);
  // A whole line that parses but is not the claim shape (wrong file) reads absent.
  assert.equal(claimOf(`Claim: {"file":"NOT.md","key":"a","title":"b"}`), undefined);
  // The same text inside the body prose is not a trailer line: absent.
  assert.equal(claimOf(`tumwater(feature): x\n\nWHY: Claim: ${JSON.stringify(claim)}`), undefined);
});

test("priorReviewOf reads a whole Prior-review line, and a malformed, wrong-shape, or prose line reads absent", () => {
  const priorReview = { sha: "a".repeat(40), reasons: ["fix the bug", "add a test"] };
  const stamped = commitTrailer("feature", 7, 2, 9_999, undefined, 1, undefined, undefined, priorReview);
  assert.deepEqual(priorReviewOf(stamped), priorReview);
  assert.equal(priorReviewOf("a hand-made commit"), undefined);
  // A whole line that is not valid JSON reads absent.
  assert.equal(priorReviewOf(`Prior-review: {`), undefined);
  // A whole line that parses but is not the review shape (reasons not a list) reads absent.
  assert.equal(priorReviewOf(`Prior-review: {"sha":"a","reasons":"not a list"}`), undefined);
  // The same text inside the body prose is not a trailer line: absent.
  assert.equal(priorReviewOf(`tumwater(feature): x\n\nWHY: Prior-review: ${JSON.stringify(priorReview)}`), undefined);
});

test("parseCommitMetadata carries a stamped claim and prior review, and omits each when unset", () => {
  const claim = { file: "PLANS.md" as const, key: "alpha", title: "Alpha" };
  const priorReview = { sha: "a".repeat(40), reasons: ["fix the bug"], counts: [1] };
  const stamped = buildCommitMessage(
    "tumwater(feature): x",
    { why: "w" },
    commitTrailer("feature", 7, 2, 9_999, undefined, 1, undefined, claim, priorReview),
  );
  assert.deepEqual(parseCommitMetadata(stamped), {
    subject: "x",
    body: "WHY: w",
    highFriction: undefined,
    revisionRound: 1,
    claim,
    priorReview,
  });
  // A routine run stamps neither trailer: the metadata omits both fields (not undefined keys).
  const plain = buildCommitMessage("tumwater(clean): tidy", { why: "w" }, commitTrailer("clean", 1, 3, 500));
  assert.deepEqual(parseCommitMetadata(plain), { subject: "tidy", body: "WHY: w", highFriction: undefined });
});
