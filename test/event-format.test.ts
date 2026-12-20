import test from "node:test";
import assert from "node:assert/strict";
import { eventMessage, eventResult, eventFeedItem, formatEvent, outcomeText, usageText } from "../src/events/event-format.js";
import { EVENT_TYPE_LABELS } from "../src/events/event-labels.js";
import type { HarnessEvent } from "../src/events/events.js";
import { formatTimestamp } from "../src/text/datetime.js";
import { truncate } from "../src/text/text.js";
import { displayWidth } from "../src/text/text-width.js";
test("formatEvent renders image_blind naming the file, the model, and the action", () => {
  const fail = formatEvent({
    ts: 0,
    source: "improve",
    type: "image_blind",
    run: 7,
    path: "/x/shot.png",
    model: "huggingface/deepseek",
    action: "fail",
  } as never);
  assert.match(fail, /blind image read: \/x\/shot\.png on huggingface\/deepseek — run failed/);

  const logged = formatEvent({
    ts: 0,
    source: "improve",
    type: "image_blind",
    path: "/x/shot.png",
    model: "huggingface/deepseek",
    action: "logged",
  } as never);
  assert.match(logged, /blind image read: \/x\/shot\.png on huggingface\/deepseek \(gate run logged\)/);
});

test("formatEvent renders image_reroute naming the hop and the preflight distinction", () => {
  const followup = formatEvent({
    ts: 0,
    source: "feature",
    type: "image_reroute",
    run: 7,
    from: "local/text",
    to: "local/vision",
    tier: "strong",
    preflight: false,
  } as never);
  assert.match(followup, /image rerouted to local\/vision \(strong\)/);
  assert.match(followup, /after a blind read on local\/text/);

  const preflight = formatEvent({
    ts: 0,
    source: "feature",
    type: "image_reroute",
    run: 8,
    to: "local/vision",
    tier: "strong",
    preflight: true,
  } as never);
  assert.match(preflight, /image attachment routed to local\/vision \(strong\)/);
  assert.match(preflight, /no failed run/);
});

test("formatEvent renders the image-reroute resume cause as a fresh-session handoff", () => {
  const line = formatEvent({
    ts: 0,
    source: "feature",
    type: "resume",
    cause: "image-reroute",
  } as never);
  assert.match(line, /handing the blind-read run off to a fresh session on an image-capable model/);
  assert.match(line, /uncommitted edits kept/);
});

test("formatEvent renders each type as one line", () => {
  const cases = [
    { ts: 0, source: "clean", type: "run_start", run: 3 },
    { ts: 0, source: "clean", type: "run_end", run: 3, result: "changed", summary: "tidy up" },
    { ts: 0, source: "clean", type: "run_end", run: 4, result: "error", error: "boom" },
    { ts: 0, source: "clean", type: "merged", commit: "abcdef1234567890", summary: "tidy up" },
    { ts: 0, source: "tumwater", type: "orchestrator_start", pid: 1 },
    { ts: 0, source: "director", type: "prompt_enqueued", preview: "do x" },
  ] as const;
  for (const e of cases) {
    const line = formatEvent(e as never);
    assert.ok(line.includes(e.source === "tumwater" ? "tumwater" : e.source), `line should name the source: ${line}`);
    assert.ok(!line.includes("\n"));
  }
  assert.match(formatEvent(cases[1] as never), /tidy up/);
  assert.match(formatEvent(cases[2] as never), /boom/);
  assert.match(formatEvent(cases[3] as never), /abcdef12/);
});

test("formatEvent renders operator_revert naming the revert, the inverse, and the role it undid", () => {
  const stamped = formatEvent({
    ts: 0,
    source: "tumwater",
    type: "operator_revert",
    commit: "abcdef1234567890",
    revert: "9999999",
    runner: "feature",
    subject: "tumwater(feature): add x",
  } as never);
  assert.match(stamped, /reverted abcdef12 \(by operator\) as 9999999, undid feature/);
  const unstamped = formatEvent({
    ts: 0,
    source: "tumwater",
    type: "operator_revert",
    commit: "abcdef1234567890",
    revert: "9999999",
    subject: "hand-made change",
  } as never);
  assert.match(unstamped, /reverted abcdef12 \(by operator\) as 9999999/);
  assert.doesNotMatch(unstamped, /undid/);
});

test("formatEvent renders a sha-less operator_revert / main_check / main_culprit as ?", () => {
  // A torn or hand-edited event drops its commit field; shortSha's missing-hash rule (INV-AA2)
  // reads it as "?", the same placeholder every other shortSha site in this file uses. The
  // old String(e.x ?? "") wrapper turned the missing field into an empty string, printing a
  // blank where the "?" belongs.
  const revert = formatEvent({ ts: 0, source: "tumwater", type: "operator_revert", subject: "hand-made change" } as never);
  assert.match(revert, /reverted \? \(by operator\) as \?/);
  const check = formatEvent({ ts: 0, source: "tumwater", type: "main_check", status: "failed" } as never);
  assert.match(check, /main \? full check failed/);
  const culprit = formatEvent({ ts: 0, source: "tumwater", type: "main_culprit" } as never);
  assert.match(culprit, /main turned red at \?$/);
});

test("formatEvent renders a red main_check's failing test names, capped at 3 with a +N more overflow", () => {
  // mainCheckMessage's names arm: joinWithMore(failing, 3, "; ") — the first three names,
  // then "+N more". The team status header renders main_culprit's names through a different
  // path; this pins the event-feed line. Past the cap (L26): four names overflow.
  const four = formatEvent({
    ts: 0, source: "tumwater", type: "main_check", sha: "abcdef1234567890", status: "failed",
    failingTests: ["t1", "t2", "t3", "t4"],
  } as never);
  assert.match(four, /main abcdef12 full check failed: t1; t2; t3; \+1 more/);
  assert.doesNotMatch(four, /\bt4\b/, "the fourth failing test is cut by the cap");
  // Exactly at the cap: three names render, no overflow marker.
  const three = formatEvent({
    ts: 0, source: "tumwater", type: "main_check", sha: "abcdef1234567890", status: "failed",
    failingTests: ["p", "q", "r"],
  } as never);
  assert.match(three, /main abcdef12 full check failed: p; q; r$/);
  assert.doesNotMatch(three, /more/);
});

test("formatEvent renders a conflict hand-back's action, revision marker, and conflicted paths", () => {
  // conflictHandbackMessage's three writer shapes (events.ts's conflict_handback row): an
  // applied re-apply names its reason and the conflicted paths it left; a queued pin and a
  // failed apply render bare. The (revision) marker and the ": files" suffix are the arms
  // the corrupt-field test's bare render never reaches.
  const applied = formatEvent({
    ts: 0, source: "feature", type: "conflict_handback", action: "applied",
    sha: "abcdef1234567890", reason: "revision", conflicted: ["PLANS.md", "BUGS.md"],
  } as never);
  assert.match(applied, /conflict hand-back applied abcdef12 \(revision\): PLANS\.md, BUGS\.md$/);
  // A queued hand-back carries reason "merge" and no paths: neither marker nor suffix.
  const queued = formatEvent({
    ts: 0, source: "feature", type: "conflict_handback", action: "queued",
    sha: "abcdef1234567890", reason: "merge",
  } as never);
  assert.match(queued, /conflict hand-back queued abcdef12$/);
  // The apply failed: the sha and action only (runner-apply.ts's failure writer).
  const failed = formatEvent({
    ts: 0, source: "feature", type: "conflict_handback", action: "failed",
    sha: "abcdef1234567890", reason: "merge",
  } as never);
  assert.match(failed, /conflict hand-back failed abcdef12$/);
});

test("formatEvent prints an instance id as its role label and the harness source as tumwater", () => {
  const run = formatEvent({ ts: 0, source: "feature-2", type: "run_end", run: 12, result: "no_change" } as never);
  assert.match(run, /^\S+ \S+ feature #2 run #12 no change$/);
  const start = formatEvent({ ts: 0, source: "tumwater", type: "orchestrator_start", pid: 1 } as never);
  assert.match(start, /^\S+ \S+ tumwater   tumwater started \(pid 1\)$/);
});

test("formatEvent renders a corrupt event ts as the em dash, never NaN", () => {
  // The event log is read without a ts filter (readEvents/scanEventTail push any parsed
  // object), so a corrupt `ts` reaches this renderer through the real paths. new Date(NaN)
  // as the leading column printed "NaN-NaN-NaN NaN:NaN:NaN" on every such line.
  for (const ts of [NaN, Infinity, "oops"]) {
    const line = formatEvent({ ts, source: "clean", type: "wake", reason: "main moved" } as never);
    assert.ok(!line.includes("NaN"), `corrupt ts must not print NaN: ${line}`);
    assert.ok(line.startsWith("— "), `corrupt ts must render the time as the dash: ${line}`);
  }
});

test("formatEvent renders a corrupt event's role as ? like the reports", () => {
  // The event log is read without a filter, so a torn or hand-edited event with no role (or
  // an empty one) reaches this renderer. String(undefined) printed the literal "undefined" in
  // the role column; eventRole's "?" is the rule the usage report and failure digest apply.
  for (const source of [undefined, ""]) {
    const line = formatEvent({ ts: 0, source, type: "wake", reason: "main moved" } as never);
    assert.ok(line.includes("?"), `corrupt loop must render ?: ${line}`);
    assert.ok(!line.includes("undefined"), `corrupt loop must not render undefined: ${line}`);
  }
});

test("formatEvent renders a corrupt event's run as #0, never undefined or NaN", () => {
  // The log is read without a shape filter, so a torn or hand-edited run_start/run_end can
  // carry no run ("#undefined") or a non-numeric one ("#NaN"). eventRun's 0 is the one
  // rule; runs are 1-based, so 0 is visibly not a real run.
  for (const run of [undefined, NaN, Infinity, "oops"] as const) {
    for (const type of ["run_start", "run_end"] as const) {
      const line = formatEvent({ ts: 0, source: "clean", type, run, result: "changed" } as never);
      assert.ok(line.includes("#0"), `corrupt run must render #0: ${line}`);
      assert.ok(!/undefined|NaN/.test(line), `corrupt run must not print undefined or NaN: ${line}`);
    }
  }
});

test("formatEvent keeps the role column aligned when a role name holds a wide character", () => {
  // The role column is padded so every line's message starts at the same display column.
  // A custom role name carrying a wide character (CJK, emoji) is one UTF-16 code unit but
  // two terminal columns per char, so a String#padEnd cell rendered wider than its column
  // and that row's message sat right of every ASCII row's (BUGS.md, event feed sibling of
  // the aligned-tables fix).
  const ts = 0;
  const ascii = formatEvent({ ts, source: "bugfix", type: "wake", reason: "main moved" } as never);
  const wide = formatEvent({ ts, source: "翻译", type: "wake", reason: "main moved" } as never);
  // Both lines share the identical time prefix, so the role column starts right after it.
  const time = formatTimestamp(ts);
  const messageColumn = (line: string) =>
    displayWidth(line.slice(time.length + 1).split("woke")[0]!);
  assert.equal(messageColumn(ascii), 11, `expected the 10-wide role column plus a space: ${ascii}`);
  assert.equal(messageColumn(wide), messageColumn(ascii), `wide-character row misaligned: ${wide}`);
});

test("formatEvent renders wake reasons and warning messages operators rely on", () => {
  // These are the diagnostic lines read in logs/GUI when figuring out why a role woke or
  // what went wrong: the reason and message payloads must survive formatting.
  const wake = formatEvent({ ts: 0, source: "clean", type: "wake", reason: "main moved" } as never);
  assert.match(wake, /woke \(main moved\)/, `wake line must carry its reason: ${wake}`);

  const warn = formatEvent({
    ts: 0,
    source: "tumwater",
    type: "warning",
    message: "tumwater.json invalid — keeping current config",
  } as never);
  assert.match(warn, /warning: tumwater\.json invalid/, `warning line must carry its message: ${warn}`);

  const stop = formatEvent({ ts: 0, source: "tumwater", type: "orchestrator_stop" } as never);
  assert.match(stop, /tumwater stopped/);
  assert.match(
    formatEvent({ ts: 0, source: "tumwater", type: "orchestrator_stop", cause: "restart" } as never),
    / tumwater stopped to restart onto the new build$/,
  );
});

test("formatEvent carries the reason on non-changed run outcomes", () => {
  // The event feed is where operators see why a run did not merge its work. refused and
  // rejected runs log their reason in `summary`, merge failures log lastError in `error` —
  // showing only "changed"/"error" left those outcomes as bare result words.
  const refused = formatEvent({
    ts: 0,
    source: "feature",
    type: "run_end",
    run: 7,
    result: "refused",
    summary: "plan harms the architecture",
  } as never);
  assert.match(refused, /run #7 refused — plan harms the architecture/, `refusal reason must show: ${refused}`);

  const rejected = formatEvent({
    ts: 0,
    source: "feature",
    type: "run_end",
    run: 8,
    result: "rejected",
    summary: "adds a runtime dep",
  } as never);
  assert.match(rejected, /run #8 rejected in review — adds a runtime dep/, `rejection detail must show: ${rejected}`);

  const mergeFailed = formatEvent({
    ts: 0,
    source: "bugfix",
    type: "run_end",
    run: 9,
    result: "merge_conflict",
    error: "merge failed: merge_conflict",
  } as never);
  assert.match(mergeFailed, /run #9 merge conflict — merge failed: merge_conflict/, `merge failure must show its error: ${mergeFailed}`);

  // review_error runs carry both (summary = gate detail, error = "review failed: …"); the
  // summary is the more specific of the two and wins.
  const reviewError = formatEvent({
    ts: 0,
    source: "feature",
    type: "run_end",
    run: 10,
    result: "review_error",
    summary: "no parseable VERDICT line in the reviewer's reply",
    error: "review failed: no parseable VERDICT line in the reviewer's reply",
  } as never);
  assert.match(reviewError, /run #10 review failed — no parseable VERDICT line/);
});

test("formatEvent renders a no-change run with no summary or error suffix", () => {
  // The third arm of the run_end ternary is the empty string: a regression that gave every
  // result a suffix would print "— undefined" on every idle run in every display surface.
  const line = formatEvent({ ts: 0, source: "clean", type: "run_end", run: 5, result: "no_change" } as never);
  assert.match(line, /run #5 no change$/, `no-change run must end at the result: ${line}`);
});

test("formatEvent degrades gracefully for unknown event types", () => {
  // The default branch is a safety net: HarnessEvent's union has no exhaustiveness check, so a
  // type added in events.ts without a case here would otherwise render empty or crash on every
  // display surface. Pin the graceful fallback.
  const line = formatEvent({ ts: 0, source: "clean", type: "brand_new_type" } as never);
  assert.match(line, /clean\s+brand_new_type/, `unknown types must still render their name: ${line}`);
});

test("formatEvent renders run_start's model after the run number, and omits it when absent", () => {
  const withModel = formatEvent({ ts: 0, source: "feature", type: "run_start", run: 3, model: "prov/m1" } as never);
  assert.match(withModel, /feature\s+run #3 started on prov\/m1$/);
  const bare = formatEvent({ ts: 0, source: "feature", type: "run_start", run: 3 } as never);
  assert.match(bare, /feature\s+run #3 started$/);
});

test("formatEvent renders counters_reset plainly, naming all roles when several are affected", () => {
  const single = formatEvent({ ts: 0, source: "clean", type: "counters_reset" } as never);
  assert.match(single, /clean\s+counters reset \(runs, merges, tokens, cost\)/);
  const multi = formatEvent(
    { ts: 0, source: "tumwater", type: "counters_reset", roles: ["feature", "bugfix"] } as never,
  );
  assert.match(multi, /tumwater\s+counters reset for feature, bugfix \(runs, merges, tokens, cost\)/);
});

// The review-gate lines are what operators read in logs/GUI when a merge stalls on the
// gate: head is truncated to 8 chars, only the first rejection reason shows, and the optional
// payloads (approval reason, reasons list) must degrade instead of printing "undefined".
test("formatEvent renders the review-gate events with truncated heads and safe fallbacks", () => {
  const head = "0123456789abcdef"; // full hash as logged by review.ts

  const start = formatEvent({ ts: 0, source: "feature", type: "review_start", head } as never);
  assert.match(start, /feature\s+reviewing 01234567 before merge$/);
  assert.ok(!start.includes("89abcdef"), `full hash must not leak into the line: ${start}`);

  // Model-tiers part 2/8 (PLANS.md): when the run's model is configured it renders after the
  // existing text; an old event without the field must still read unchanged.
  const startWithModel = formatEvent(
    { ts: 0, source: "feature", type: "review_start", head, model: "prov/r1:high" } as never,
  );
  assert.match(startWithModel, /reviewing 01234567 before merge on prov\/r1:high$/);

  // A revision merge labels its round (plans/revise-rejected.md part 2/2); a fresh one has
  // no revision field and renders exactly as before.
  const startRevision = formatEvent(
    { ts: 0, source: "feature", type: "review_start", head, revision: 2 } as never,
  );
  assert.match(startRevision, /reviewing 01234567 \(revision 2\) before merge$/);

  // Approvals carry reason = verdict.reasons[0], which is undefined when the reviewer gave
  // none: the suffix must vanish, not print "— undefined".
  const bareApproval = formatEvent({ ts: 0, source: "feature", type: "review_verdict", head } as never);
  assert.match(bareApproval, /review approved 01234567$/);

  const approval = formatEvent(
    { ts: 0, source: "feature", type: "review_verdict", head, reason: "principles upheld" } as never,
  );
  assert.match(approval, /review approved 01234567 — principles upheld/);

  // A bare `VERDICT: reject` reply parses to an empty reasons list; several reasons show only
  // the first plus a count of the rest (the full list rides along in state.lastReview for the
  // author's next run) — the second reason's text itself must not leak into the one-liner.
  const rejected = formatEvent(
    { ts: 0, source: "feature", type: "review_rejected", head, reasons: ["adds a runtime dep", "second reason"] } as never,
  );
  assert.match(rejected, /review rejected 01234567 — adds a runtime dep/);
  assert.match(rejected, /\+1 more — the author's next run carries every reason/);
  assert.ok(!rejected.includes("second reason"), `only the first reason shows: ${rejected}`);

  const singleReject = formatEvent(
    { ts: 0, source: "feature", type: "review_rejected", head, reasons: ["adds a runtime dep"] } as never,
  );
  assert.ok(!singleReject.includes("more"), `one reason renders without a more-count: ${singleReject}`);

  const bareReject = formatEvent(
    { ts: 0, source: "feature", type: "review_rejected", head, reasons: [] } as never,
  );
  assert.match(bareReject, /review rejected 01234567 — no reasons given/);

  // A torn or hand-edited event line could carry a non-array reasons field; the fallback must
  // still render instead of crashing every display surface.
  const malformed = formatEvent(
    { ts: 0, source: "feature", type: "review_rejected", head, reasons: "oops" } as never,
  );
  assert.match(malformed, /no reasons given/);

  const failed = formatEvent(
    {
      ts: 0,
      source: "feature",
      type: "review_failed",
      head,
      message: "no parseable VERDICT line in the reviewer's reply",
    } as never,
  );
  assert.match(failed, /review failed for 01234567: no parseable VERDICT line/);
  assert.match(failed, /\(commit kept for re-review\)/);
});

test("formatEvent names the after-merge tier on the review lines", () => {
  const head = "0123456789abcdef";

  // A post-merge review's events carry afterMerge: true (written by reviewMergedCommit,
  // src/review/post-merge-review.ts); the feed must say so — the unchanged pre-merge shapes are
  // pinned by the review-gate test above. === true is the discriminator, so a hand-edited
  // non-boolean field never fabricates the tier.
  const start = formatEvent({ ts: 0, source: "feature", type: "review_start", head, afterMerge: true } as never);
  assert.match(start, /feature\s+reviewing 01234567 after merge$/);

  const approval = formatEvent(
    { ts: 0, source: "feature", type: "review_verdict", head, afterMerge: true, reason: "ok" } as never,
  );
  assert.match(approval, /review approved 01234567 after merge — ok$/);
  const bareApproval = formatEvent(
    { ts: 0, source: "feature", type: "review_verdict", head, afterMerge: true } as never,
  );
  assert.match(bareApproval, /review approved 01234567 after merge$/);

  const rejected = formatEvent(
    { ts: 0, source: "feature", type: "review_rejected", head, afterMerge: true, reasons: ["adds a runtime dep"] } as never,
  );
  assert.match(rejected, /review rejected 01234567 after merge — adds a runtime dep$/);

  // A reviewer fix its own pre-check withheld is not a rejection of the author's commit: the feed
  // line names the reviewer's finding and the withheld sha, and says the review stays open, so an
  // operator reading the feed is not told the review ended (BUGS.md 2026-11-22).
  const withheld = formatEvent(
    { ts: 0, source: "feature", type: "review_rejected", head, afterMerge: true, withheldFix: "8".repeat(40), reasons: ["check failed: comment width"], finding: ["breaks the contract"] } as never,
  );
  assert.match(withheld, /reviewer fix 88888888 withheld from main — breaks the contract \(the review of 01234567 stays open\)$/);
  assert.ok(!withheld.includes("review rejected"), `not rendered as an author rejection: ${withheld}`);
  // A withholding whose event carried no finding still renders, naming the pre-check line.
  const withheldBare = formatEvent(
    { ts: 0, source: "feature", type: "review_rejected", head, afterMerge: true, withheldFix: "8".repeat(40), reasons: ["check failed: comment width"] } as never,
  );
  assert.match(withheldBare, /reviewer fix 88888888 withheld from main — check failed: comment width/);

  // Without the flag the lines keep today's pre-merge shapes: no fabricated tier suffix.
  const startNoFlag = formatEvent({ ts: 0, source: "feature", type: "review_start", head } as never);
  assert.match(startNoFlag, /reviewing 01234567 before merge$/);
  assert.ok(!startNoFlag.includes("after merge"));
  const approvalNoFlag = formatEvent(
    { ts: 0, source: "feature", type: "review_verdict", head, reason: "ok" } as never,
  );
  assert.match(approvalNoFlag, /review approved 01234567 — ok$/);
  assert.ok(!approvalNoFlag.includes("after merge"));
  const rejectedNoFlag = formatEvent(
    { ts: 0, source: "feature", type: "review_rejected", head, reasons: ["adds a runtime dep"] } as never,
  );
  assert.match(rejectedNoFlag, /review rejected 01234567 — adds a runtime dep$/);
  assert.ok(!rejectedNoFlag.includes("after merge"));
});

// A rejected change's revision round (events.ts: "action applied|conflict|dropped|exhausted,
// with round and sha"): the writers are runner-apply.ts (applied on a clean re-apply, conflict
// on a conflict with main), run-verdict.ts (dropped by its author), and merge-core.ts plus
// post-merge-review.ts (exhausted at the round backstop). The line names the round before the
// action and shortens the sha to its first 8 characters.
test("formatEvent renders a revision round's number, writer action, and short sha", () => {
  const sha = "abcdef1234567890abcdef1234567890abcdef12";
  const line = (action: string, round: number) =>
    eventMessage({ ts: 0, source: "feature", type: "revision", round, action, sha } as never);
  assert.equal(line("applied", 1), "revision 1 applied abcdef12");
  assert.equal(line("conflict", 2), "revision 2 conflict abcdef12");
  assert.equal(line("dropped", 3), "revision 3 dropped abcdef12");
  assert.equal(line("exhausted", 4), "revision 4 exhausted abcdef12");
});

// The questions-outbox feature emits question_posted alongside merged (emission is pinned in
// test/merge-to-main.test.ts and test/runner.test.ts); this pins what operators actually read in
// logs
// and the GUI feed: the new Open heading verbatim on a plain line —
// routine operation, not a warning.
test("formatEvent renders question_posted with the posted heading and no warning prefix", () => {
  const line = formatEvent({
    ts: 0,
    source: "feature",
    type: "question_posted",
    question: "Should we support multiple repos per team?",
  } as never);
  assert.match(
    line,
    /feature\s+question posted: Should we support multiple repos per team\?/,
    `the posted heading must show verbatim: ${line}`,
  );
  assert.ok(!line.includes("warning"), `a posted question is routine, not a warning: ${line}`);
});

test("formatEvent names the question's number and answer command when position is valid", () => {
  const base = { ts: 0, source: "feature", type: "question_posted", question: "Which storage?" };
  const line = formatEvent({ ...base, position: 3, open: 3 } as never);
  assert.ok(
    line.includes('question posted: Which storage? — question 3 in `tumwater questions`; answer it with `tumwater questions answer 3 "<decision>"`'),
    line,
  );
  assert.ok(!line.includes("warning"), line);
  const plain = formatEvent(base as never);
  for (const position of [0, "3", 1.5]) {
    assert.equal(formatEvent({ ...base, position } as never), plain);
  }
});

test("formatEvent renders entry_refused with the reason and files and no warning prefix", () => {
  const line = formatEvent({ ts: 0, source: "feature", type: "entry_refused", reason: "too risky", files: ["PLANS.md"] } as never);
  assert.match(line, /entry refused: too risky \(PLANS\.md\)/);
  assert.ok(!line.includes("warning"), line);
});

test("formatEvent renders remote_ci_failed with the commit URL and the ci role's promise", () => {
  const line = formatEvent({
    ts: 0,
    source: "ci",
    type: "remote_ci_failed",
    sha: "3e450b0c4d99",
    repo: "znation/tumwater",
  } as never);
  assert.equal(
    eventMessage({ ts: 0, source: "ci", type: "remote_ci_failed", sha: "3e450b0c4d99", repo: "znation/tumwater" } as never),
    "GitHub CI failed at 3e450b0c on znation/tumwater; the ci role reproduces it and fixes or files it — https://github.com/znation/tumwater/commit/3e450b0c4d99",
  );
  assert.match(line, /https:\/\/github\.com\/znation\/tumwater\/commit\/3e450b0c4d99/);
  // A torn event without the fields reads "?", never "undefined".
  const torn = formatEvent({ ts: 0, source: "ci", type: "remote_ci_failed" } as never);
  assert.match(torn, /GitHub CI failed at \? on \?/);
  assert.doesNotMatch(torn, /undefined/);
});

test("formatEvent renders issue_filed with the issue number, title and target repo", () => {
  const line = formatEvent({ ts: 0, source: "feedback", type: "issue_filed", issue: 12, title: "a bug" } as never);
  assert.match(line, /filed issue #12 a bug on znation\/tumwater/);
  assert.ok(!line.includes("warning"), `a filing is routine, not a warning: ${line}`);
  // A torn event without a number reads "?" never "undefined".
  const torn = formatEvent({ ts: 0, source: "feedback", type: "issue_filed", title: "a bug" } as never);
  assert.match(torn, /filed issue #\? a bug on znation\/tumwater/);
});

test("formatEvent names the refused entry, with a count when several are held", () => {
  const two = formatEvent({ ts: 0, source: "feature", type: "entry_refused", reason: "too risky", files: ["PLANS.md"], entries: ["Add X", "Add Y"] } as never);
  assert.match(two, /entry refused: "Add X" \(and 1 more\): too risky \(PLANS\.md\)/);
  const one = formatEvent({ ts: 0, source: "feature", type: "entry_refused", reason: "too risky", files: ["PLANS.md"], entries: ["Add X"] } as never);
  assert.match(one, /entry refused: "Add X": too risky/);
  assert.ok(!one.includes("more"), one);
});

// The director inbox's prompt_cancelled event (director inbox management plan): a plain line
// like its prompt_enqueued sibling — routine operation, not a warning.
test("formatEvent renders prompt_cancelled plainly with the preview", () => {
  const line = formatEvent({
    ts: 0,
    source: "director",
    type: "prompt_cancelled",
    preview: "add dark mode",
  } as never);
  assert.match(line, /director\s+message removed from the inbox: add dark mode/, `the preview must show: ${line}`);
  assert.ok(!line.includes("warning"), `a cancelled prompt is routine, not a warning: ${line}`);

  // A torn or hand-edited event line could carry no preview; the fallback must render "?",
  // never String(undefined)'s literal "undefined".
  const bare = formatEvent({ ts: 0, source: "director", type: "prompt_cancelled" } as never);
  assert.match(bare, /message removed from the inbox: \?$/);
  assert.ok(!bare.includes("undefined"), `corrupt preview must not render undefined: ${bare}`);
});

test("formatEvent renders the resume event", () => {
  const line = formatEvent({ ts: 0, source: "feature", type: "resume" } as never);
  assert.match(line, /feature\s+resuming the run a shutdown interrupted \(same agent session and workspace\)/);
});

// Per-run usage in the event feed (PLANS.md): run_end carries this run's tokens and cost so
// operators see where spend went — after result/summary/error, "·"-separated like the budget
// badge. Zero or absent fields render byte-identical to a pre-feature line (no trailing sep).
test("formatEvent renders per-run usage on run_end after result, summary, and error", () => {
  // Both parts, in order: tokens first (compactTokens), then two-decimal cost.
  const both = formatEvent({
    ts: 0,
    source: "feature",
    type: "run_end",
    run: 7,
    result: "changed",
    summary: "add per-run usage",
    tokens: 18400,
    costUsd: 0.37,
  } as never);
  assert.match(
    both,
    /run #7 merged — add per-run usage · 18\.4k tok · \$0\.37$/,
    `both parts must render in order after the summary: ${both}`,
  );

  // Tokens-only (the local-model case where pi reports no cost): just the token part.
  const tokensOnly = formatEvent({
    ts: 0,
    source: "feature",
    type: "run_end",
    run: 8,
    result: "no_change",
    tokens: 1234,
  } as never);
  assert.match(tokensOnly, /run #8 no change · 1234 tok$/, `tokens-only must render just the token part: ${tokensOnly}`);

  // Cost rides after an error payload too (error runs are exactly where spend matters).
  const withError = formatEvent({
    ts: 0,
    source: "bugfix",
    type: "run_end",
    run: 9,
    result: "error",
    error: "boom",
    tokens: 500,
    costUsd: 1.5,
  } as never);
  assert.match(withError, /run #9 error — boom · 500 tok · \$1\.50$/, `cost is two decimals after the error: ${withError}`);

  // Zero or absent fields render byte-identical to today's line — no trailing separator.
  const zero = formatEvent({
    ts: 0,
    source: "clean",
    type: "run_end",
    run: 5,
    result: "no_change",
    tokens: 0,
    costUsd: 0,
  } as never);
  const absent = formatEvent({ ts: 0, source: "clean", type: "run_end", run: 5, result: "no_change" } as never);
  assert.equal(zero, absent, `zero fields must render exactly like absent ones: ${JSON.stringify([zero, absent])}`);
  assert.match(absent, /run #5 no change$/);
});

// run_end cut-off / self-check-reverted / high-friction flags (PLANS.md): the same suffixes
// the team and history views print, appended after the outcome and before the payload
// and usage; the suffix order everywhere is cut-off, then reverted, then high friction.
test("formatEvent renders run_end cutOff / selfCheckReverted / highFriction suffixes", () => {
  const cut = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 6, result: "no_change", cutOff: true, tokens: 900 } as never);
  assert.match(cut, /run #6 no change \(cut off\) · 900 tok$/, `cut-off flag: ${cut}`);
  const rev = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 7, result: "no_change", selfCheckReverted: true, tokens: 500 } as never);
  assert.match(rev, /run #7 no change \(self-check reverted\) · 500 tok$/, `self-check-reverted flag: ${rev}`);
  const both = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 8, result: "no_change", cutOff: true, selfCheckReverted: true } as never);
  assert.match(both, /run #8 no change \(cut off\) \(self-check reverted\)$/, `both flags: ${both}`);
  const withSummary = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 9, result: "merged", summary: "add flags", cutOff: true } as never);
  assert.match(withSummary, /run #9 merged \(cut off\) — add flags$/, `summary after flags: ${withSummary}`);
  // The high-friction flag (the run_end's `highFriction`, true-only): its own suffix after
  // the outcome, riding after the siblings when they share a run, and before the payload.
  const hf = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 10, result: "changed", highFriction: true, tokens: 1200 } as never);
  assert.match(hf, /run #10 merged \(high friction\) · 1200 tok$/, `high-friction flag: ${hf}`);
  const acceptance = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 11, result: "changed", summary: "add flags", cutOff: true, highFriction: true } as never);
  assert.match(acceptance, /run #11 merged \(cut off\) \(high friction\) — add flags$/, `cut-off beside high friction: ${acceptance}`);
  const allThree = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 12, result: "changed", cutOff: true, selfCheckReverted: true, highFriction: true } as never);
  assert.match(allThree, /run #12 merged \(cut off\) \(self-check reverted\) \(high friction\)$/, `all three flags in order: ${allThree}`);
});

// run_end compactions suffix (PLANS.md): the per-run twin of the history trail header's
// compactions cell — appended after usage; clamped share; absent when total is not positive.
test("formatEvent renders run_end compactions suffix after usage", () => {
  const both = formatEvent({
    ts: 0, source: "feature", type: "run_end", run: 7, result: "changed", summary: "add usage",
    tokens: 18400, costUsd: 0.37, compactions: 2, checkpointCompactions: 1,
  } as never);
  assert.match(both, /run #7 merged — add usage · 18\.4k tok · \$0\.37 · compactions 2 \(1 checkpoint-driven\)$/, both);

  const totalOnly = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 8, result: "no_change", compactions: 3 } as never);
  assert.match(totalOnly, /run #8 no change · compactions 3$/, totalOnly);

  const clamped = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 9, result: "no_change", compactions: 2, checkpointCompactions: 5 } as never);
  assert.match(clamped, /compactions 2 \(2 checkpoint-driven\)$/, clamped);

  const absent = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 10, result: "no_change" } as never);
  assert.match(absent, /run #10 no change$/, absent);
  const zero = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 10, result: "no_change", compactions: 0 } as never);
  assert.equal(zero, absent, "zero compactions must render like absent");
  const negative = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 10, result: "no_change", compactions: -1 } as never);
  assert.equal(negative, absent, "negative compactions must render like absent");

  const noUsage = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 11, result: "changed", summary: "compactions", compactions: 2 } as never);
  assert.match(noUsage, /run #11 merged — compactions · compactions 2$/, noUsage);
});

test("eventFeedItem carries the same compactions suffix", () => {
  const item = eventFeedItem({
    ts: 0, source: "feature", type: "run_end", run: 7, result: "changed", summary: "add usage",
    tokens: 18400, costUsd: 0.37, compactions: 2, checkpointCompactions: 1,
  } as never);
  assert.match(item.message, / · compactions 2 \(1 checkpoint-driven\)$/, item.message);
});

// The user-abort feature's events (PLANS.md, abort plan item (f)): when the orchestrator
// consumes a role's abort marker it logs run_aborted under that role, and the killed run
// ends with result "user_aborted". These are the lines an operator reads in logs/GUI to
// see that their `tumwater abort` landed — routine state changes, not warnings.
test("formatEvent renders run_aborted plainly under its role", () => {
  const line = formatEvent({ ts: 0, source: "feature", type: "run_aborted" } as never);
  assert.match(
    line,
    /feature\s+run stopped by you/,
    `the abort must name the role and say who did it: ${line}`,
  );
  assert.ok(!line.includes("warning"), `a user-initiated abort is routine, not a warning: ${line}`);
});

// Need-based scheduling (src/scheduling/scheduling.ts): a maintenance run held back because its
// last
// run did nothing and no work has merged since. Routine state, not a warning — but the line
// must name the role and its cause, since it is the only signal that a role is being deferred.
test("formatEvent renders run_deferred with the clause that deferred it", () => {
  const backlog = formatEvent({ ts: 0, source: "clean", type: "run_deferred", reason: "backlog" } as never);
  assert.match(
    backlog,
    /clean\s+deferred — feature\/bugfix backlog open$/,
    `a backlog deferral must say so: ${backlog}`,
  );
  const noWork = formatEvent({ ts: 0, source: "clean", type: "run_deferred", reason: "no-work" } as never);
  assert.match(
    noWork,
    /clean\s+deferred — nothing merged since the last run$/,
    `a no-work deferral must say so: ${noWork}`,
  );
  const full = formatEvent({ ts: 0, source: "plan", type: "run_deferred", reason: "plans-full" } as never);
  assert.match(full, /plan\s+deferred — plan backlog at its target$/);
  // A torn line or a pre-field event has no clause recorded: fall back to the old spelling.
  const legacy = formatEvent({ ts: 0, source: "clean", type: "run_deferred" } as never);
  assert.match(
    legacy,
    /clean\s+deferred — nothing merged since the last run$/,
    `a reason-less deferral falls back to no-work: ${legacy}`,
  );
  for (const line of [backlog, noWork, legacy])
    assert.ok(!line.includes("warning"), `a deferral is routine, not a warning: ${line}`);
});

test("formatEvent renders a user_aborted run_end with its result verbatim", () => {
  // "user_aborted" (deliberate stop) must stay distinct from "aborted" (harness shutdown):
  // the result word is what tells them apart in the feed. The aborted outcome carries no
  // summary or error, so the line ends at the result — a regression appending an empty
  // payload would print "— undefined".
  const line = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 12, result: "user_aborted" } as never);
  assert.match(line, /run #12 stopped by you$/, `the result must render verbatim with no suffix: ${line}`);
  assert.ok(!line.includes("warning"), `a deliberate stop is not a warning: ${line}`);

  // The kill can land after pi already streamed turns on the run; runRolePi folds that
  // partial spend, so usage still rides on the end line like every other result.
  const withUsage = formatEvent({
    ts: 0,
    source: "feature",
    type: "run_end",
    run: 12,
    result: "user_aborted",
    tokens: 900,
    costUsd: 0.25,
  } as never);
  assert.match(
    withUsage,
    /run #12 stopped by you · 900 tok · \$0\.25$/,
    `partial spend must still show on the aborted end line: ${withUsage}`,
  );
});

test("formatEvent renders the self-redeploy events and the build stamp on orchestrator_start", () => {
  // Build provenance (src/build/build-info.ts, src/redeploy/redeploy.ts): a stale build is the one
  // fact about
  // the team nothing inside it can otherwise see, so its events must name both commits.
  const start = formatEvent({ ts: 0, source: "tumwater", type: "orchestrator_start", pid: 7, build: "abcdef1234567890" } as never);
  assert.match(start, /tumwater started \(pid 7, version abcdef12\)/);
  const bare = formatEvent({ ts: 0, source: "tumwater", type: "orchestrator_start", pid: 7 } as never);
  assert.match(bare, /tumwater started \(pid 7\)$/, "no stamp: the pre-stamp line, byte for byte");

  const stale = formatEvent({
    ts: 0, source: "tumwater", type: "build_stale", build: "a".repeat(40), head: "b".repeat(40), aheadCommits: 12,
  } as never);
  assert.match(stale, /update available \(12 commits behind\) — restarts after cooldown; work continues/);
  assert.doesNotMatch(stale, /warning/, "staleness is a state, not a warning");

  // A stage-less restart_pending predates the hold-begin event: it was logged as the compile
  // started, so it keeps its old line.
  const pending = formatEvent({ ts: 0, source: "tumwater", type: "restart_pending", head: "b".repeat(40) } as never);
  assert.match(pending, /restart pending — main bbbbbbbb is green; finishing current runs/);
  // One line per step the hold enters (2026-10-30), in the build badge's words.
  const step = (fields: object) =>
    formatEvent({ ts: 0, source: "tumwater", type: "restart_pending", head: "b".repeat(40), ...fields } as never);
  assert.match(step({ stage: "checking" }), /restart pending — holding new runs: checking main bbbbbbbb before restarting$/);
  assert.match(step({ stage: "compiling" }), /restart pending — holding new runs: compiling bbbbbbbb before restarting$/);
  assert.match(step({ stage: "finishing", runs: 2 }), /restart pending — holding new runs: finishing 2 runs before restarting$/);
  assert.match(
    step({ stage: "compiling", prewarmed: true }),
    /holding new runs: compiling bbbbbbbb before restarting \(pre-warmed during the cooldown\)$/,
    "a hold that adopted the cooldown's compile says so",
  );
  assert.match(step({ stage: "finishing", runs: "x" }), /holding new runs: finishing current runs before restarting$/, "a torn count");

  const restart = formatEvent({
    ts: 0, source: "tumwater", type: "restart", from: "a".repeat(40), to: "b".repeat(40), finishedMs: 5 * 60_000, abortedRuns: 2,
  } as never);
  assert.match(restart, /restarting onto update bbbbbbbb \(finished current work in 5m, 2 runs resume after the restart\)/);
  const clean = formatEvent({
    ts: 0, source: "tumwater", type: "restart", from: "a".repeat(40), to: "b".repeat(40), finishedMs: 0, abortedRuns: 0,
  } as never);
  assert.match(clean, /\(finished current work in 0m\)$/, "nothing aborted: no resume clause");

  // A torn or hand-edited numeric field reads as zero, never NaN: "NaN commits", "after
  // NaNm", and "true run(s)" would all mislead an operator, and `String`/`Number`
  // coercions otherwise leak them through.
  const staleTorn = formatEvent({
    ts: 0, source: "tumwater", type: "build_stale", build: "a".repeat(40), head: "b".repeat(40), aheadCommits: "12",
  } as never);
  assert.match(staleTorn, /\(0 commits behind\)/, `corrupt aheadCommits must read zero: ${staleTorn}`);
  assert.doesNotMatch(staleTorn, /NaN/);
  const restartTorn = formatEvent({
    ts: 0, source: "tumwater", type: "restart", from: "a".repeat(40), to: "b".repeat(40), finishedMs: "x", abortedRuns: "2",
  } as never);
  assert.match(restartTorn, /\(finished current work in 0m\)$/, `corrupt drain/abort counts must read zero: ${restartTorn}`);
  assert.doesNotMatch(restartTorn, /NaN|true run/);

  // A main_check's covered commit count renders only when it is a real number over 1; a
  // hand-edited string must not coerce Number("0x10") → 16 into a fabricated parenthetical.
  const batch = formatEvent({
    ts: 0, source: "tumwater", type: "main_check", sha: "a".repeat(40), status: "passed", covered: 2,
  } as never);
  assert.match(batch, /\(2 commits\)/);
  const single = formatEvent({
    ts: 0, source: "tumwater", type: "main_check", sha: "a".repeat(40), status: "passed", covered: 1,
  } as never);
  assert.doesNotMatch(single, /\(1 commits?\)/);
  const corrupt = formatEvent({
    ts: 0, source: "tumwater", type: "main_check", sha: "a".repeat(40), status: "passed", covered: "0x10",
  } as never);
  assert.doesNotMatch(corrupt, /\(.*commits?\)/, `corrupt covered must read as none: ${corrupt}`);
  assert.doesNotMatch(corrupt, /0x10/);

  // BUGS.md 2026-09-23: a refused restart names both builds and the reason; a dead team says so.
  const refused = formatEvent({
    ts: 0, source: "tumwater", type: "restart_refused", from: "a".repeat(40), to: "b".repeat(40), reason: "not initialized",
  } as never);
  assert.match(refused, /restart onto update bbbbbbbb refused — the new version could not start here: not initialized; staying on version aaaaaaaa/);
  // A blocked restart is a different verdict (redeploy latched this head, and only main
  // moving ends it): the line must name the blocked head, the reason, and the build that
  // stays — the refused wording would mislead an operator into repairing the wrong thing.
  const blocked = formatEvent({
    ts: 0, source: "tumwater", type: "restart_blocked", from: "a".repeat(40), to: "b".repeat(40), reason: "main is red",
  } as never);
  assert.match(blocked, /restart blocked for main bbbbbbbb — main is red; staying on version aaaaaaaa until main moves/);
  const down = formatEvent({ ts: 0, source: "tumwater", type: "supervisor_exit", generation: 2, code: 1, reason: "not initialized" } as never);
  assert.match(down, /tumwater is down — restart 2 exited 1: not initialized; start it again with `tumwater start`/);
  const killed = formatEvent({ ts: 0, source: "tumwater", type: "supervisor_exit", generation: 1, code: null, signal: "SIGKILL" } as never);
  assert.match(killed, /tumwater is down — restart 1 was killed by SIGKILL; start it again/);
});

test("formatEvent tells a cut-off resume from a restart resume", () => {
  const cut = formatEvent({ ts: 0, source: "improve", type: "resume", cause: "cut-off" } as never);
  assert.match(cut, /resuming the run cut off at the context ceiling/);
  const restart = formatEvent({ ts: 0, source: "improve", type: "resume", cause: "restart" } as never);
  assert.match(restart, /resuming the run a shutdown interrupted/);
  // Events written by builds that predate the cause field render the restart wording.
  assert.equal(formatEvent({ ts: 0, source: "improve", type: "resume" } as never), restart);
  // A cross-agent handoff keeps the worktree but starts a fresh session — its own line.
  const handoff = formatEvent({ ts: 0, source: "improve", type: "resume", cause: "handoff" } as never);
  assert.match(handoff, /handing the interrupted run off to a fresh session on another agent/);
});

test("formatEvent prices the gates: build_check lines and review durations", () => {
  const gate = formatEvent({ ts: 0, source: "feature", type: "build_check", scope: "gate", status: "passed", script: "test", durationMs: 57_000 } as never);
  assert.match(gate, /check \(gate\): test passed \(in 57s\)/);
  const baseline = formatEvent({ ts: 0, source: "clean", type: "build_check", scope: "baseline", status: "failed", script: "test", durationMs: 130_000 } as never);
  assert.match(baseline, /check \(baseline\): test failed \(in 2m\)/);
  // script carries the FULL command for a configured-command check (an npm prefix would
  // misrender it), so the line shows the bare name for both kinds.
  const command = formatEvent({ ts: 0, source: "feature", type: "build_check", scope: "merge", status: "passed", script: "cargo test", durationMs: 90_000 } as never);
  assert.match(command, /check \(merge\): cargo test passed \(in 90s\)/);
  const approved = formatEvent({ ts: 0, source: "feature", type: "review_verdict", head: "a".repeat(40), reason: "ok", durationMs: 5 * 60_000 } as never);
  assert.match(approved, /review approved aaaaaaaa — ok \(in 5m\)$/);
  // Events from builds that predate durationMs render exactly as before.
  const legacy = formatEvent({ ts: 0, source: "feature", type: "review_verdict", head: "a".repeat(40), reason: "ok" } as never);
  assert.match(legacy, /review approved aaaaaaaa — ok$/);
  const rejected = formatEvent({ ts: 0, source: "feature", type: "review_rejected", head: "a".repeat(40), reasons: ["dup"], durationMs: 61_000 } as never);
  assert.match(rejected, /review rejected aaaaaaaa — dup \(in 61s\)$/);
});

// The merge queue's events (merge queue 3/5): the feed shows the queue's state changes — the
// run's enqueue, the slot's completion (with the merge's own spend), and the slot's failure.
test("formatEvent renders merge_queued, landed, and merge_failed", () => {
  // Every line starts with the wall-clock time and the padded role name — assert the payload.
  const queued = formatEvent({ ts: 0, source: "clean", type: "merge_queued", commit: "abcdef1234567890", summary: "tidy up" } as never);
  assert.match(queued, /clean\s+waiting to merge abcdef12 — tidy up$/, `merge_queued must name the sha and summary: ${queued}`);
  // A retry-bearing merge_queued appends its suffix; a fresh one's line above is unchanged.
  const requeued = formatEvent({ ts: 0, source: "clean", type: "merge_queued", commit: "abcdef1234567890", summary: "tidy up", retry: "merge_blocked" } as never);
  assert.match(requeued, /clean\s+waiting to merge abcdef12 — tidy up \(re-queued after merge_blocked\)$/, `a retry-bearing merge_queued names it: ${requeued}`);

  // Spent nothing (review-exempt or zero-usage reviewer): renders bare, like run_end.
  const bare = formatEvent({ ts: 0, source: "clean", type: "merge_done", commit: "abcdef1234567890", result: "changed", durationMs: 1234 } as never);
  assert.match(bare, /clean\s+merge of abcdef12 done \(in 1s\)$/, `zero-usage merge renders bare: ${bare}`);
  // The merge's own spend rides after the duration, "·"-separated like run_end (minutes
  // at two minutes and up, compact tokens at 10k and up — the shared text.ts rules).
  const withUsage = formatEvent({
    ts: 0,
    source: "clean",
    type: "merge_done",
    commit: "abcdef1234567890",
    result: "changed",
    durationMs: 130_000,
    tokens: 12_345,
    costUsd: 0.05,
  } as never);
  assert.match(withUsage, /merge of abcdef12 done \(in 2m\) · 12\.3k tok · \$0\.05$/, `usage must ride after the duration: ${withUsage}`);

  // A failed merge names the outcome — the detail lives in the review/merge events themselves.
  const failed = formatEvent({ ts: 0, source: "clean", type: "merge_failed", commit: "abcdef1234567890", result: "merge_conflict", durationMs: 500 } as never);
  assert.match(failed, /merge of abcdef12 failed \(merge conflict\) \(in 1s\)$/, `merge_failed must name the outcome: ${failed}`);
  const named = formatEvent({ ts: 0, source: "clean", type: "merge_failed", commit: "abcdef1234567890", result: "merge_conflict", durationMs: 500, summary: "tidy up" } as never);
  assert.match(named, /merge of abcdef12 failed \(merge conflict\) \(in 1s\) — tidy up$/);
  const long = formatEvent({ ts: 0, source: "clean", type: "merge_failed", commit: "abcdef1234567890", result: "merge_conflict", durationMs: 500, summary: "x".repeat(200) } as never);
  assert.ok(long.endsWith(` — ${truncate("x".repeat(200), 80)}`), `long summary clipped: ${long}`);
  const reasoned = formatEvent({ ts: 0, source: "clean", type: "merge_failed", commit: "abcdef1234567890", result: "rejected", reason: "no test covers the new flag" } as never);
  assert.match(reasoned, /failed \(rejected in review: no test covers the new flag\)/);
  const longReason = formatEvent({ ts: 0, source: "clean", type: "merge_failed", commit: "abcdef1234567890", result: "rejected", reason: "y".repeat(300) } as never);
  assert.ok(longReason.includes(`(rejected in review: ${truncate("y".repeat(300), 120)})`), `long reason cut to 120: ${longReason}`);
  assert.ok(longReason.includes("…"), "the cut ends in an ellipsis");
});

// The operator's queue --cancel (PLANS.md): the merge_cancelled event names the sha and
// summary, routine like prompt_cancelled — no warning prefix — with the "?" fallback on a
// torn line.
test("formatEvent renders merge_cancelled plainly with the sha and summary", () => {
  const line = formatEvent({
    ts: 0,
    source: "organize",
    type: "merge_cancelled",
    commit: "abcdef1234567890",
    summary: "split the module",
  } as never);
  assert.match(line, /organize\s+cancelled the merge of abcdef12 — split the module$/, `must name the sha and summary: ${line}`);
  assert.ok(!line.includes("warning"), `a cancelled merge is routine, not a warning: ${line}`);

  // A torn or hand-edited event line could carry no commit or summary; the fallbacks must
  // render "?", never String(undefined)'s literal "undefined".
  const bare = formatEvent({ ts: 0, source: "organize", type: "merge_cancelled" } as never);
  assert.match(bare, /cancelled the merge of \? — \?$/);
  assert.ok(!bare.includes("undefined"), `corrupt commit/summary must not render undefined: ${bare}`);
});

// The operator's queue --top (PLANS.md): the merge_topped event names the sha and
// summary, routine like prompt_topped — no warning prefix — with the "?" fallback on a
// torn line.
test("formatEvent renders merge_topped plainly with the sha and summary", () => {
  const line = formatEvent({
    ts: 0,
    source: "feature",
    type: "merge_topped",
    commit: "abcdef1234567890",
    summary: "add the widget",
  } as never);
  assert.match(line, /feature\s+moved the merge of abcdef12 to the front — add the widget$/, `must name the sha and summary: ${line}`);
  assert.ok(!line.includes("warning"), `a topped merge is routine, not a warning: ${line}`);
  assert.equal(EVENT_TYPE_LABELS["merge_topped"], "merge moved to front", "the event's label");

  // A torn or hand-edited event line could carry no commit or summary; the fallbacks must
  // render "?", never String(undefined)'s literal "undefined".
  const bare = formatEvent({ ts: 0, source: "feature", type: "merge_topped" } as never);
  assert.match(bare, /moved the merge of \? to the front — \?$/);
  assert.ok(!bare.includes("undefined"), `corrupt commit/summary must not render undefined: ${bare}`);
});

// Every payload on HarnessEvent arrives loosely typed off the NDJSON log, so a torn or
// hand-edited line can omit any field. The feed's fallbacks ("?", pi's default provider,
// "several roles") must render — the operator reading `logs` during an incident sees these
// lines, and a blank or undefined-injected line would be worse than the degraded truth.
test("formatEvent renders the fallback sides of optional payload fields", () => {
  // budget_fallback without provider/model: the switch still happened; name the unknown.
  const fallbackBare = formatEvent({ ts: 0, source: "tumwater", type: "budget_fallback", spentUsd: 10.5, capUsd: 10 } as never);
  assert.match(
    fallbackBare,
    /over-cap model — \$10\.50 of \$10\.00 daily cost reached; roles continue on pi's default provider\/pi's default model \(cost n\/a\)$/,
    `absent backend must read as pi's defaults: ${fallbackBare}`,
  );

  // With the per-tier map (part 7b/8, carried only for two or more distinct pairs), each
  // tier's pair is listed in tier order and the borrowed one carries its `(from …)` suffix.
  const fallbackTiers = formatEvent({
    ts: 0, source: "tumwater", type: "budget_fallback", spentUsd: 10.5, capUsd: 10,
    tiers: { small: "free/qwen-free (from default)", default: "free/qwen-free", strong: "free/llama-free" },
  } as never);
  assert.match(
    fallbackTiers,
    /over-cap model — \$10\.50 of \$10\.00 daily cost reached; roles continue on small: free\/qwen-free \(from default\), default: free\/qwen-free, strong: free\/llama-free \(cost n\/a\)$/,
    `the tier map must list every tier's pair: ${fallbackTiers}`,
  );
  // A torn line's non-map or partial tiers fall back to the single-pair sentence.
  assert.match(
    formatEvent({ ts: 0, source: "tumwater", type: "budget_fallback", spentUsd: 10.5, capUsd: 10, tiers: "garbage" } as never),
    /continue on pi's default provider\/pi's default model/,
    "a torn tiers field must not break the line",
  );
  assert.match(
    formatEvent({ ts: 0, source: "tumwater", type: "budget_fallback", spentUsd: 10.5, capUsd: 10, tiers: { default: "free/qwen-free" } } as never),
    /continue on pi's default provider\/pi's default model/,
    "a one-entry tiers field (never emitted) keeps the single-pair text",
  );

  // A demoted fallback whose failure count was lost still reads — the "?" says a field is
  // missing, not that nothing failed.
  const demotedBare = formatEvent({
    ts: 0, source: "tumwater", type: "budget_paused", spentUsd: 10.5, capUsd: 10, fallbackDemoted: "omlx/qwen",
  } as never);
  assert.match(
    demotedBare,
    /\(over-cap model omlx\/qwen is not serving — \? runs failed in a row on it; one trial run retries it after a cool-down\)/,
    `absent failure count must degrade to "?": ${demotedBare}`,
  );

  // role_paused/role_resumed carry the role loosely; without one the line still names its kind.
  const pausedBare = formatEvent({ ts: 0, source: "tumwater", type: "role_paused" } as never);
  assert.match(pausedBare, /role \? paused — it starts no new runs/, `absent role must read "?": ${pausedBare}`);
  const resumedBare = formatEvent({ ts: 0, source: "tumwater", type: "role_resumed" } as never);
  assert.match(resumedBare, /role \? resumed — it runs again$/, `absent role must read "?": ${resumedBare}`);

  // rate_limit_hold whose roles payload is not an array (a torn line): "several roles" beats
  // crashing the feed or joining a string's characters.
  const holdBare = formatEvent({
    ts: 0, source: "tumwater", type: "rate_limit_hold", roles: "feature", holdMs: 60_000, escalation: 0,
  } as never);
  assert.match(
    holdBare,
    /waiting: provider limit — several roles rate-limited by the provider/, `a non-array roles payload must read "several roles": ${holdBare}`,
  );

  // restart without finishedMs/abortedRuns (the old event shape, or a torn line): zero
  // defaults, and no resume clause.
  const restartBare = formatEvent({ ts: 0, source: "tumwater", type: "restart", from: "a".repeat(40), to: "b".repeat(40) } as never);
  assert.match(restartBare, /\(finished current work in 0m\)$/, `absent drain/abort counts must default to zero: ${restartBare}`);
});

// eventResult — the activity feeds' outcome key: a run's result, else a merge's or build
// check's status, else undefined. Single-homes the extraction the status payload's eventItem
// and the GUI's eventTone both render through, so the two surfaces cannot key differently.
test("eventResult takes a run's result, else a merge's or build check's status, else undefined", () => {
  assert.equal(eventResult({ ts: 0, source: "x", type: "run_end", result: "changed" }), "changed");
  assert.equal(eventResult({ ts: 0, source: "x", type: "merge_done", status: "merged" }), "merged");
  assert.equal(eventResult({ ts: 0, source: "x", type: "build_check", status: "failed" }), "failed");
  // A status is only a fallback: when both ride one event the run's result wins.
  assert.equal(eventResult({ ts: 0, source: "x", type: "run_end", result: "error", status: "failed" }), "error");
  // Non-string values (a number smuggled into the loose payload) are not an outcome.
  assert.equal(eventResult({ ts: 0, source: "x", type: "run_end", result: 7 } as never), undefined);
  assert.equal(eventResult({ ts: 0, source: "x", type: "wake" }), undefined);
});

// outcomeText — eventResult as a display cell: the same extraction with "?" for an absent
// outcome, so a torn run_end renders like eventRole's role and eventRun's run rather than
// String(undefined)'s literal "undefined". eventResult must stay undefined for the tone and
// filter keys, so the corrupt-field guard lives here, not there.
test("outcomeText renders eventResult or ? for a missing or non-string outcome", () => {
  assert.equal(outcomeText({ ts: 0, source: "x", type: "run_end", result: "changed" }), "changed");
  assert.equal(outcomeText({ ts: 0, source: "x", type: "merge_done", status: "merged" }), "merged");
  assert.equal(outcomeText({ ts: 0, source: "x", type: "run_end" }), "?");
  // A non-string value smuggled into the loose payload is not an outcome.
  assert.equal(outcomeText({ ts: 0, source: "x", type: "run_end", result: 7 } as never), "?");
});

test("formatEvent renders a corrupt outcome as ?, never undefined", () => {
  const runEnd = formatEvent({ ts: 0, source: "clean", type: "run_end", run: 5 } as never);
  assert.match(runEnd, /run #5 \?$/);
  const mergeFailed = formatEvent({ ts: 0, source: "clean", type: "merge_failed", commit: "abc1234", result: 7 } as never);
  assert.match(mergeFailed, /failed \(\?\)/);
  const build = formatEvent({ ts: 0, source: "clean", type: "build_check", scope: "merge", script: "test" } as never);
  assert.match(build, /check \(merge\): test \?$/);
});

// Every free-text payload eventMessage interpolates must survive a torn or hand-edited line: a
// missing field renders textOr's "?" (and a missing sha shortSha's) rather than the literal
// "undefined" that String(undefined) would print, and a foreign value (object/array) renders the
// same placeholder rather than String(...)'s "[object Object]". Both reach the feed and the GUI
// through formatEvent/eventMessage.
test("formatEvent never renders undefined or [object Object] for corrupt event fields", () => {
  const corrupt: HarnessEvent[] = [
    { ts: 0, source: "clean", type: "merged", commit: "abcdef1234567890" } as never,
    { ts: 0, source: "clean", type: "merge_queued" } as never,
    { ts: 0, source: "feature", type: "question_posted" } as never,
    { ts: 0, source: "feature", type: "wake" } as never,
    { ts: 0, source: "tumwater", type: "orchestrator_start" } as never,
    { ts: 0, source: "director", type: "prompt_enqueued" } as never,
    { ts: 0, source: "feature", type: "review_start" } as never,
    { ts: 0, source: "feature", type: "review_failed" } as never,
    { ts: 0, source: "feature", type: "revision" } as never,
    { ts: 0, source: "feature", type: "conflict_handback" } as never,
    { ts: 0, source: "tumwater", type: "build_check" } as never,
    { ts: 0, source: "tumwater", type: "max_concurrent_changed" } as never,
    { ts: 0, source: "tumwater", type: "retention_changed" } as never,
    { ts: 0, source: "tumwater", type: "restart_refused" } as never,
    { ts: 0, source: "tumwater", type: "restart_blocked" } as never,
    { ts: 0, source: "tumwater", type: "supervisor_exit" } as never,
    { ts: 0, source: "tumwater", type: "warning" } as never,
  ];
  for (const e of corrupt) {
    const line = formatEvent(e);
    assert.ok(!line.includes("undefined"), `${e.type} must not render undefined: ${line}`);
  }
  // A hand-edited field can also hold a foreign value, which String(...) would render as
  // "[object Object]"; textOr substitutes its placeholder instead.
  const foreign: HarnessEvent[] = [
    { ts: 0, source: "feature", type: "run_end", run: 5, result: "changed", summary: { a: 1 } } as never,
    { ts: 0, source: "feature", type: "run_end", run: 5, result: "error", error: ["boom"] } as never,
    { ts: 0, source: "feature", type: "review_verdict", head: "abcdef12", reason: { a: 1 } } as never,
    { ts: 0, source: "tumwater", type: "dep_install", status: "failed", error: { a: 1 } } as never,
    { ts: 0, source: "tumwater", type: "budget_paused", fallbackRejected: { a: 1 } } as never,
    { ts: 0, source: "tumwater", type: "budget_paused", fallbackDemoted: "free/model", failures: { a: 1 } } as never,
    { ts: 0, source: "tumwater", type: "role_streak_paused", role: { a: 1 }, streak: { a: 1 } } as never,
    // Array-valued fields can be corrupt too: stringList drops foreign entries, so a
    // hand-edited packages/keys/reasons array never joins to "[object Object]".
    { ts: 0, source: "tumwater", type: "dep_install", packages: ["pi", { a: 1 }] } as never,
    { ts: 0, source: "tumwater", type: "config_changed", keys: ["maxConcurrent", { a: 1 }] } as never,
    { ts: 0, source: "feature", type: "review_rejected", head: "abcdef12", reasons: [{ a: 1 }, "bad"] } as never,
    { ts: 0, source: "tumwater", type: "disk_reclaim", worktrees: [{ a: 1 }, "wt-1"] } as never,
    // rolesPhrase is the one reader behind three event-feed lines; a foreign entry is dropped
    // there too, so none of them renders "[object Object]".
    { ts: 0, source: "tumwater", type: "counters_reset", roles: [{ a: 1 }, "feature"] } as never,
    { ts: 0, source: "tumwater", type: "budget_handback", roles: [{ a: 1 }, "feature"] } as never,
    { ts: 0, source: "tumwater", type: "rate_limit_hold", roles: [{ a: 1 }, "feature"] } as never,
    { ts: 0, source: "tumwater", type: "counters_reset", roles: [{ a: 1 }] } as never,
  ];
  for (const e of foreign) {
    const line = formatEvent(e);
    assert.ok(!line.includes("[object Object]"), `${e.type} with foreign values must render a placeholder: ${line}`);
  }
  // parseEventLine admits any JSON object, so a typeless event reaches eventMessage's default
  // branch; it must read the placeholder, not "undefined".
  const typeless = formatEvent({ ts: 0, source: "tumwater" } as never);
  assert.ok(!typeless.includes("undefined"), `a typeless event must not render undefined: ${typeless}`);
});

// usageText's either-part-omitted rule has a third shape the run_end/landed tests never hit:
// cost without tokens (a provider that reports spend but not token counts). The separator
// must not appear before the money, and a fully empty usage must contribute nothing at all.
test("usageText renders cost-only usage without a dangling separator", () => {
  assert.equal(usageText({ ts: 0, source: "x", type: "run_end", costUsd: 0.05 } as never), "$0.05");
  assert.equal(usageText({ ts: 0, source: "x", type: "run_end", tokens: 0, costUsd: 0 } as never), "");
  // In a sentence context the cost-only fragment rides the same " · " glue — and an event
  // with no usage contributes neither text nor separator.
  const costOnly = formatEvent({ ts: 0, source: "clean", type: "run_end", run: 5, result: "changed", costUsd: 0.05 } as never);
  assert.match(costOnly, /run #5 merged · \$0\.05$/, `cost-only usage: ${costOnly}`);
  assert.doesNotMatch(costOnly, /tok/);
  const noUsage = formatEvent({ ts: 0, source: "clean", type: "run_end", run: 6, result: "changed" } as never);
  assert.doesNotMatch(noUsage, / · /, `a usage-free run_end must carry no usage clause: ${noUsage}`);
});

// The director inbox's prompt_edited event (inbox-edit.ts): the third queued-prompt lifecycle
// line, beside the prompt_enqueued and prompt_cancelled siblings — routine operation, not a
// warning, with the same preview rendering.
test("formatEvent renders prompt_edited plainly with the preview", () => {
  const line = formatEvent({
    ts: 0,
    source: "director",
    type: "prompt_edited",
    preview: "add dark mode, then verify",
  } as never);
  assert.match(line, /director\s+inbox message edited: add dark mode, then verify/, `the edited text must show: ${line}`);
  assert.ok(!line.includes("warning"), `an edited prompt is routine, not a warning: ${line}`);

  // A torn or hand-edited event line could carry no preview; the fallback must render "?",
  // never String(undefined)'s literal "undefined".
  const bare = formatEvent({ ts: 0, source: "director", type: "prompt_edited" } as never);
  assert.match(bare, /inbox message edited: \?$/);
  assert.ok(!bare.includes("undefined"), `corrupt preview must not render undefined: ${bare}`);
});

test("formatEvent renders prompt_taken plainly with the run and preview", () => {
  const line = formatEvent({ ts: 0, source: "perf", type: "prompt_taken", run: 7, preview: "fix x" });
  assert.match(line, /inbox message taken by run #7: fix x/);
  assert.ok(!line.includes("warning"), `a taken prompt is routine: ${line}`);
});

// The requeue/discard pair an ended run leaves on the feed (pending-prompt.ts's
// requeueUnfulfilled / discardRequest, the Paseo ACP part 3/10 path): what the operator reads
// when a run handed its prompt back under the same id, or a user abort dropped it instead.
// The ACP turn asserts its own card wording; these are the `tumwater logs` lines, and the
// producer's doc makes the reason the line's payload — "the reason names the outcome that
// returned it", and a discard is "dropped ... instead of re-queueing".
test("formatEvent renders prompt_requeued with the role, run, and reason", () => {
  const line = formatEvent({
    ts: 0,
    source: "director",
    type: "prompt_requeued",
    promptId: "p1",
    run: 7,
    preview: "fix x",
    reason: "aborted",
  } as never);
  assert.match(line, /prompt re-queued for director after run 7 \(aborted\)/);
  assert.ok(!line.includes("warning"), `a re-queued prompt is routine: ${line}`);

  // A torn or hand-edited line can carry no role, run, or reason; each documented fallback
  // renders ("?" via textOr, a run read as 0 by the corrupt-value-reads-as-0 rule), never
  // String(undefined)'s literal "undefined" or a NaN.
  const bare = formatEvent({ ts: 0, type: "prompt_requeued", promptId: "p1" } as never);
  assert.match(bare, /prompt re-queued for \? after run 0 \(\?\)/);
  assert.ok(!bare.includes("undefined") && !bare.includes("NaN"), `corrupt fields must not leak: ${bare}`);
});

test("formatEvent renders prompt_discarded with the role and reason", () => {
  const line = formatEvent({
    ts: 0,
    source: "director",
    type: "prompt_discarded",
    promptId: "p1",
    run: 7,
    preview: "fix x",
    reason: "user abort",
  } as never);
  assert.match(line, /prompt for director dropped \(user abort\)/);
  assert.ok(!line.includes("warning"), `a discarded prompt is routine: ${line}`);

  const bare = formatEvent({ ts: 0, type: "prompt_discarded", promptId: "p1" } as never);
  assert.match(bare, /prompt for \? dropped \(\?\)/);
  assert.ok(!bare.includes("undefined") && !bare.includes("NaN"), `corrupt fields must not leak: ${bare}`);
});

// The dispatch-table audit's remainder: the EVENT_MESSAGE_FAMILY arms whose rendered lines
// had no assertion anywhere in test/ — the tests that name these types assert the event record
// (the github ledger, the model-check state machine, the migration log's fields), the requeue
// CLI's message, or the digest's describeStateChange wording, never the feed line `tumwater
// logs` renders. Each fixture matches what its producer writes (post-merge-review-settle.ts's
// fileDroppedReview, github/issue-outcome.ts, github/issue-scan.ts, model-check/model-check-
// gate.ts, orchestrator/startup-migrations.ts, paseo/paseo-notify-test.ts); the expected lines
// are the builders' contracts.
test("eventMessage renders review_dropped with the commit, the reason, and the stays-on-main clause", () => {
  const line = eventMessage({
    ts: 0,
    source: "reviewer",
    type: "review_dropped",
    commit: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    summary: "fix the parser",
    reason: "3 review failures in a row",
  } as never);
  // shortSha is the first 8 characters (text/format.ts); the summary rides in the filed BUGS.md
  // entry, not the line.
  assert.equal(line, "review dropped for a1b2c3d4 after repeated failures: 3 review failures in a row (commit stays on main unreviewed)");

  const bare = eventMessage({ ts: 0, type: "review_dropped" } as never);
  assert.equal(bare, "review dropped for ? after repeated failures: ? (commit stays on main unreviewed)");
});

test("eventMessage renders the github-issue action lines the ledger records without", () => {
  // issue-outcome.ts records a decline on the ledger and logs the event; the ledger test reads
  // the record's fields, so the feed line is pinned here. Every field goes through textOr, so
  // a torn line still renders.
  const declined = eventMessage({
    ts: 0, source: "director", type: "github_issue_declined",
    repo: "znation/tumwater", issue: 12, reason: "duplicate of #9",
  } as never);
  assert.equal(declined, "declined GitHub issue #12 on znation/tumwater: duplicate of #9");
  const tornDeclined = eventMessage({ ts: 0, type: "github_issue_declined" } as never);
  assert.equal(tornDeclined, "declined GitHub issue #? on ?: ?");

  // issue-scan.ts's poll hands an unmirrored issue to the director.
  const queued = eventMessage({
    ts: 0, source: "tumwater", type: "github_issue_queued", repo: "znation/tumwater", issue: 7,
  } as never);
  assert.equal(queued, "queued GitHub issue #7 on znation/tumwater for the director");

  // The outage line, logged once per outage: the repo, the gh status, and the reason.
  const unavailable = eventMessage({
    ts: 0, source: "tumwater", type: "github_issues_unavailable",
    repo: "znation/tumwater", gh: "auth", reason: "gh auth login required",
  } as never);
  assert.equal(unavailable, "GitHub issues unavailable for znation/tumwater (auth): gh auth login required");
});

test("eventMessage renders the model-check pair: the lift, the deferral, and the failures suffix", () => {
  // model-check-gate.ts logs model_check_passed when a failed pair answers and model_check_
  // busy when the team answers while the probe waits; the state-machine test reads the checks
  // map and the digest test its own describeStateChange wording — these feed lines are neither.
  const passed = eventMessage({
    ts: 0, source: "tumwater", type: "model_check_passed", pair: "deepseek-v4 → claude", failures: 3,
  } as never);
  assert.equal(passed, "model check passed: deepseek-v4 → claude answers again after 3 failed checks — its roles run again");

  // The suffix counts failed probes: one is "check", several are "checks", and a torn or zero
  // count leaves no dangling separator (modelCheckFailuresSuffix).
  const once = eventMessage({
    ts: 0, source: "tumwater", type: "model_check_passed", pair: "deepseek-v4 → claude", failures: 1,
  } as never);
  assert.equal(once, "model check passed: deepseek-v4 → claude answers again after 1 failed check — its roles run again");
  const bare = eventMessage({
    ts: 0, source: "tumwater", type: "model_check_passed", pair: "deepseek-v4 → claude",
  } as never);
  assert.equal(bare, "model check passed: deepseek-v4 → claude answers again — its roles run again");

  // Not a fault and not a hold: the probe is deferred, and the line says so without a warning.
  const busy = eventMessage({
    ts: 0, source: "tumwater", type: "model_check_busy", pair: "deepseek-v4 → claude",
  } as never);
  assert.equal(busy, "model check deferred: deepseek-v4 → claude answered the team's own runs while its probe waited — the probe is not a failure");
  const tornBusy = eventMessage({ ts: 0, type: "model_check_busy" } as never);
  assert.equal(tornBusy, "model check deferred: ? answered the team's own runs while its probe waited — the probe is not a failure");
  assert.ok(!tornBusy.includes("undefined") && !tornBusy.includes("NaN"), `corrupt fields must not leak: ${tornBusy}`);
});

test("eventMessage renders state_migrated with the detail, and the static paseo_notify_test line", () => {
  // startup-migrations.ts logs one state_migrated per migrated step with the moved entries
  // joined by "; "; the migration test reads the event's fields, so the feed line is pinned
  // here — the step name and count ride the record, not the line.
  const line = eventMessage({
    ts: 0, source: "tumwater", type: "state_migrated", step: "mergeQueue", moved: 1,
    detail: "land queue; merge queue",
  } as never);
  assert.equal(line, "state migrated — land queue; merge queue");
  const bare = eventMessage({ ts: 0, type: "state_migrated" } as never);
  assert.equal(bare, "state migrated — ?");

  // `tumwater paseo test-notify` appends a paseo_notify_test event to prove the notify route;
  // the table's arm is static — nothing in the payload (the appended message) varies the line.
  const notify = eventMessage({
    ts: 0, source: "tumwater", type: "paseo_notify_test",
    message: "Paseo notify test — appended by `tumwater paseo test-notify`",
  } as never);
  assert.equal(notify, "Paseo notify test — the notify route is live");
});

// The root install's dep_install event (build/dep-install.ts syncRootInstall): the operator's
// line for the checkout catching up with main's lockfile — routine when it passed, with the
// failed packages and reason carried when it did not. Both shapes belong in the feed's tests
// because the error clause is conditional: an absent detail must leave no dangling separator.
test("formatEvent renders dep_install with packages, status, duration, and an optional error", () => {
  const passed = formatEvent({
    ts: 0,
    source: "tumwater",
    type: "dep_install",
    packages: ["pi", "ink"],
    status: "passed",
    durationMs: 4_200,
  } as never);
  assert.match(
    passed,
    /tumwater\s+root install \(pi, ink\) passed \(in 4s\)$/,
    `a passed install must name the packages, status, and duration with no error clause: ${passed}`,
  );
  assert.ok(!passed.includes("warning"), `a passed install is routine, not a warning: ${passed}`);

  const failed = formatEvent({
    ts: 0,
    source: "tumwater",
    type: "dep_install",
    packages: ["ink"],
    status: "failed",
    durationMs: 0,
    error: "npm install exited 1",
  } as never);
  assert.match(
    failed,
    /tumwater\s+root install \(ink\) failed — npm install exited 1 \(in 0s\)$/,
    `a failed install must carry the reason after the status: ${failed}`,
  );
});

test("formatEvent reads a torn non-number durationMs as absent, like minutes", () => {
  // A hand-edited event can quote the number; a bare Number("4200") would coerce it and
  // render a duration the event never recorded. The shared finiteNumber rule keeps it absent.
  const quoted = formatEvent({
    ts: 0,
    source: "tumwater",
    type: "dep_install",
    packages: ["ink"],
    status: "passed",
    durationMs: "4200",
  } as never);
  assert.doesNotMatch(quoted, /\(in \d/, `a quoted duration must read absent: ${quoted}`);
  // The same event with a real number still renders its duration.
  const real = formatEvent({
    ts: 0,
    source: "tumwater",
    type: "dep_install",
    packages: ["ink"],
    status: "passed",
    durationMs: 4_200,
  } as never);
  assert.match(real, /\(in 4s\)$/);
});

test("formatEvent renders model_changed with the new selector, or pi's default", () => {
  const changed = formatEvent({
    ts: 0,
    source: "tumwater",
    type: "model_changed",
    from: "prov-a/model-a",
    to: "prov-b/model-b",
  } as never);
  assert.match(changed, /tumwater\s+model changed — now prov-b\/model-b$/);
  const cleared = formatEvent({
    ts: 0,
    source: "tumwater",
    type: "model_changed",
    from: "prov-a/model-a",
    to: null,
  } as never);
  assert.match(cleared, /tumwater\s+model changed — now pi's default$/);
});

test("formatEvent renders an opencode free model billed as demoted from free to priced", () => {
  const line = formatEvent({
    ts: 0,
    source: "feature",
    type: "opencode_free_model_billed",
    model: "opencode/deepseek-v4.1-flash-free",
    costUsd: 0.05,
  } as never);
  assert.match(line, /feature\s+opencode opencode\/deepseek-v4\.1-flash-free billed \$0\.05 — demoted from free to priced$/);
  // A torn cost reads as $0, never NaN or undefined.
  const torn = formatEvent({
    ts: 0,
    source: "feature",
    type: "opencode_free_model_billed",
    model: "opencode/m",
    costUsd: "five",
  } as never);
  assert.match(torn, /\$0\.00 — demoted from free to priced$/);
  assert.doesNotMatch(torn, /NaN|undefined/);
});

test("formatEvent renders slot_wait with the wait, purpose, and pool shape", () => {
  const line = formatEvent({
    ts: 0,
    source: "clean",
    type: "slot_wait",
    role: "clean",
    purpose: "verify",
    waitedMs: 31_000,
    slots: 4,
    pinned: 1,
  } as never);
  assert.match(line, /waited 31s to start/);
  assert.match(line, /clean check/);
  assert.match(line, /4 workspaces, 1 pinned/);
});

test("formatEvent renders check_wait with the wait and the role", () => {
  const line = formatEvent({
    ts: 0,
    source: "feature",
    type: "check_wait",
    role: "feature",
    scope: "merge",
    waitedMs: 45_000,
  } as never);
  assert.match(line, /waited 45s for a check slot/);
  assert.match(line, /feature merge check/);
  const base = { ts: 0, source: "feature", type: "check_wait", role: "feature", scope: "merge", waitedMs: 45_000 };
  const held = formatEvent({ ...base, heldBy: ["feature-2 merge", "main baseline"], limit: 2 } as never);
  assert.match(held, /\(feature merge check; held by feature-2 merge, main baseline of maxConcurrentChecks 2\)/);
  assert.doesNotMatch(formatEvent({ ...base, heldBy: [] } as never), /held by/);
  assert.doesNotMatch(formatEvent({ ...base, heldBy: "x" } as never), /held by/);
});

test("formatEvent renders provider_wait as a team-slot wait", () => {
  const keyed = formatEvent({
    ts: 0,
    source: "feature",
    type: "provider_wait",
    role: "feature",
    waitedMs: 120_000,
  } as never);
  assert.match(keyed, /waited 2m for a run slot \(feature\)/);
  const keyless = formatEvent({
    ts: 0,
    source: "feature",
    type: "provider_wait",
    role: "feature",
    waitedMs: 30_000,
  } as never);
  assert.match(keyless, /waited 30s for a run slot \(feature\)/);
  // A stale keyed/capped wait (the removed fields) now renders the plain team-slot line: the
  // key and cap wording are gone, so an old event regresses to the same reading as a new one.
  const stale = formatEvent({
    ts: 0,
    source: "feature",
    type: "provider_wait",
    role: "feature",
    waitedMs: 120_000,
    key: "omlx",
    cap: "provider",
    limit: 2,
  } as never);
  assert.match(stale, /waited 2m for a run slot \(feature\)/);
  assert.doesNotMatch(stale, /omlx/);
  assert.doesNotMatch(stale, /capped at 2/);
});

test("formatEvent renders claim assignment and release lines", () => {
  const assigned = formatEvent({ ts: 0, source: "feature-2", type: "claim", action: "assigned", key: "plan a", title: "Plan A" } as never);
  assert.match(assigned, /feature #2\s+assigned "Plan A"/);
  const released = formatEvent({ ts: 0, source: "feature-2", type: "claim", action: "released", key: "plan a", title: "Plan A", reason: "left" } as never);
  assert.match(released, /released "Plan A" \(left\)/);
  // A torn event: the reason falls back to "?", never the literal "undefined".
  const torn = formatEvent({ ts: 0, source: "feature", type: "claim", action: "released", title: "Plan A" } as never);
  assert.match(torn, /released "Plan A" \(\?\)/);
  assert.doesNotMatch(torn, /undefined/);
});

test("eventMessage gives every event type its own line, never the bare code", () => {
  for (const type of Object.keys(EVENT_TYPE_LABELS)) {
    assert.notEqual(eventMessage({ ts: 0, source: "tumwater", type } as never), type, type);
  }
});

test("formatEvent renders quiet hours, a forced restart, and a backend check in words", () => {
  const line = (e: Record<string, unknown>) => formatEvent({ ts: 0, source: "tumwater", ...e } as never);
  const started = line({ type: "quiet_hours_started", window: "23:00-07:00" });
  assert.match(started, /quiet hours \(23:00-07:00\)/);
  assert.match(started, /no new runs/);
  const bare = line({ type: "quiet_hours_started" });
  assert.doesNotMatch(bare, /undefined|\(\)/);
  assert.match(line({ type: "quiet_hours_ended" }), /roles start runs again/);
  assert.match(line({ type: "restart_forced", build: "abcdef1234567890" }), /abcdef12/);
  const found = line({ type: "backend_binary", agent: "claude", found: true });
  assert.match(found, /claude/);
  assert.match(found, /binary found/);
  assert.match(eventMessage({ ts: 0, source: "tumwater", type: "backend_binary", agent: "claude", found: false } as never), /^warning:/);
});

// The two operator-facing arms above carry only fragment pins — restart_forced is pinned by
// its sha alone, and the missing-binary warning by its /^warning:/ prefix — so an arm swap
// or a wording drift in either turns no test red. The full messages pin each site (the
// review_dropped test's shape): restart_forced names the operator's own hand and the skipped
// cooldown beside the running build's 8-character shortSha, and the warning arm is the one
// backend_binary verdict that carries a prefix, naming the newly routed agent.
test("eventMessage renders restart_forced with the operator's hand and the skipped cooldown", () => {
  const line = eventMessage({ ts: 0, source: "tumwater", type: "restart_forced", build: "abcdef1234567890" } as never);
  assert.equal(line, "restart forced by you — the update skips its cooldown (running version abcdef12)");
});

test("eventMessage renders the missing newly-routed backend binary as a warning naming the agent", () => {
  const line = eventMessage({ ts: 0, source: "tumwater", type: "backend_binary", agent: "codex", found: false } as never);
  assert.equal(line, "warning: newly routed codex backend — its binary was not found");
});

// The image/reroute family's remaining arms carry fragment-only pins too: restart_refused's
// line is pinned to "staying on version aaaaaaaa" without its "until it can" tail, and
// image_reroute's pins sit on either side of the "— next run goes there" connective, with the
// preflight arm's "to read its image" between its two fragment pins — wording drift in any of
// them turns no test red. Each site gets its full message pinned (the review_dropped shape).
test("eventMessage renders restart_refused naming both builds and the until-it-can tail", () => {
  const line = eventMessage({ ts: 0, source: "tumwater", type: "restart_refused", from: "a".repeat(40), to: "b".repeat(40), reason: "not initialized" } as never);
  assert.equal(line, "restart onto update bbbbbbbb refused — the new version could not start here: not initialized; staying on version aaaaaaaa until it can");
});

test("eventMessage renders both image_reroute arms as full lines", () => {
  const followup = eventMessage({ ts: 0, source: "feature", type: "image_reroute", run: 7, from: "local/text", to: "local/vision", tier: "strong", preflight: false } as never);
  assert.equal(followup, "image rerouted to local/vision (strong) — next run goes there after a blind read on local/text");
  const preflight = eventMessage({ ts: 0, source: "feature", type: "image_reroute", run: 8, to: "local/vision", tier: "strong", preflight: true } as never);
  assert.equal(preflight, "image attachment routed to local/vision (strong) to read its image — no failed run");
});

// The session-cleanup pair (PLANS.md "Visible session cleanup, part 1/3"): src/orchestrator/
// retention.ts logs one maintenance_start and one maintenance_done per half of a blocking prune
// pass that has work, and event-format-hold.ts renders both. Routine state change, like
// maintenance_quota_hold — no warning prefix: the pass IS the harness keeping the session store
// bounded, and the pair exists to explain the blocked poll loop. The finish's span rides the
// shared elapsed() fragment, so the s/m bucketing cannot drift from the countdowns elsewhere.
test("formatEvent renders maintenance_start and maintenance_done with task, backend and counts", () => {
  const line = (e: Record<string, unknown>) => formatEvent({ ts: 0, source: "tumwater", ...e } as never);
  const started = line({ type: "maintenance_start", task: "session-prune", backend: "codex", total: 3944 });
  assert.match(started, /tumwater\s+cleanup started — session-prune \(codex\): 3944 sessions to handle$/);
  assert.ok(!started.includes("warning"), `the cleanup start is routine, not a warning: ${started}`);

  // 4,500,000 ms is 75 whole minutes, so shortSpanPhrase takes its minute arm.
  const done = line({ type: "maintenance_done", task: "session-prune", backend: "codex", done: 3944, durationMs: 4_500_000 });
  assert.match(done, /tumwater\s+cleanup finished — session-prune \(codex\): 3944 sessions handled \(in 75m\)$/);
  // Under two minutes reads as seconds, not minutes.
  const quick = line({ type: "maintenance_done", task: "session-prune", backend: "opencode", done: 2, durationMs: 90_000 });
  assert.match(quick, /2 sessions handled \(in 90s\)$/);

  // A torn or hand-edited line renders the "?" placeholders, never "undefined" or a bare "(in )".
  const tornStart = line({ type: "maintenance_start" });
  assert.match(tornStart, /cleanup started — \? \(\?\): \? sessions to handle$/);
  assert.doesNotMatch(tornStart, /undefined/);
  // With no durationMs at all, elapsed() contributes nothing — the line does not end in "(in )".
  const tornDone = line({ type: "maintenance_done" });
  assert.match(tornDone, /cleanup finished — \? \(\?\): \? sessions handled$/);
  assert.doesNotMatch(tornDone, /undefined|\(in\s*\)/);
});

// The upstream-close record's log line (PLANS.md "The mirror's upstream-close record" part 2/2):
// the ledger already holds the lost row (part 1/2), but `tumwater logs` said nothing at all about
// the one mirror outcome nobody in tumwater caused. The `updatedAt` is GitHub's own last word about
// the issue, printed as recorded — not aged — because the log line keeps every field verbatim.
test("formatEvent renders github_issue_upstream_closed naming the issue, the repo, and the last sighting", () => {
  const lost = formatEvent({
    ts: 0,
    source: "tumwater",
    type: "github_issue_upstream_closed",
    repo: "znation/proj",
    issue: 8,
    updatedAt: "2026-11-10T12:00:00.000Z",
  } as never);
  assert.match(lost, /tumwater\s+GitHub closed issue #8 on znation\/proj, last seen open 2026-11-10T12:00:00\.000Z$/);
  // A routine outcome like its github_issue_closed twin — no warning prefix: tumwater caused
  // nothing.
  assert.ok(!lost.includes("warning"), `the upstream close is routine, not a warning: ${lost}`);

  // A torn or hand-edited line renders the "?" placeholders, never "undefined", never the bare
  // code.
  const torn = eventMessage({ ts: 0, source: "tumwater", type: "github_issue_upstream_closed" } as never);
  assert.equal(torn, "GitHub closed issue #? on ?, last seen open ?");
  assert.doesNotMatch(torn, /undefined/);
});

// The close record's log line cites each fix commit at the shared 8-character abbreviation
// (shortSha, INV-AA2) — the same home the merged/review lines use — so a foreign entry inside
// the shas array reads "?" too, and a line with no shas array reads "?" through textOr, never
// the bare "undefined".
test("formatEvent renders github_issue_closed citing each shas entry at its first 8 characters", () => {
  const closed = eventMessage({
    ts: 0,
    source: "tumwater",
    type: "github_issue_closed",
    repo: "o/r",
    issue: 9,
    shas: ["abcdef1234567890abcdef", "fedcba9876543210"],
  } as never);
  assert.equal(closed, "closed GitHub issue #9 on o/r, citing abcdef12, fedcba98");

  // A torn or hand-edited line with no shas array at all cites "?", never "undefined".
  const torn = eventMessage({ ts: 0, source: "tumwater", type: "github_issue_closed", issue: 9 } as never);
  assert.equal(torn, "closed GitHub issue #9 on ?, citing ?");
  assert.doesNotMatch(torn, /undefined/);

  // A foreign entry inside the shas array reads "?" through shortSha's contract, not the old
  // idiom's String(null) — the one behavioral delta of routing this line through the helper.
  const foreign = eventMessage({
    ts: 0,
    source: "tumwater",
    type: "github_issue_closed",
    repo: "o/r",
    issue: 9,
    shas: [null, "abcdef1234567890"],
  } as never);
  assert.equal(foreign, "closed GitHub issue #9 on o/r, citing ?, abcdef12");
});

// permit_reserve renders the withheld permit count as plural ("1 permit reserved",
// "N permits reserved"), with an unreadable reserve read as 0 — the event is a routine
// state change, never a warning.
test("formatEvent renders permit_reserve with the withheld count as plural", () => {
  const one = formatEvent({ ts: 0, source: "tumwater", type: "permit_reserve", reserve: 1 } as never);
  assert.match(one, /1 permit reserved for work roles that have work to take$/);
  const many = formatEvent({ ts: 0, source: "tumwater", type: "permit_reserve", reserve: 3 } as never);
  assert.match(many, /3 permits reserved for work roles that have work to take$/);
  const torn = formatEvent({ ts: 0, source: "tumwater", type: "permit_reserve" } as never);
  assert.match(torn, /0 permits reserved for work roles that have work to take$/);
  assert.doesNotMatch(torn, /undefined/);
  assert.ok(!many.includes("warning"), `a permit reserve is routine, not a warning: ${many}`);
});

// run_end prompt-token suffix (PLANS.md): the per-run twin of the history trail header's
// prompt cell — appended after usage, before compactions; clamped share; omitted when absent.
test("formatEvent renders run_end prompt suffix after usage", () => {
  const both = formatEvent({
    ts: 0, source: "feature", type: "run_end", run: 7, result: "changed", summary: "add usage",
    tokens: 18400, costUsd: 0.37, promptTokens: 12000, cacheReadTokens: 9000, preEditPromptTokens: 3000, compactions: 2, checkpointCompactions: 1,
  } as never);
  assert.match(both, /run #7 merged — add usage · 18\.4k tok · \$0\.37 · prompt 12\.0k tok \(75% cached · 25% pre-edit\) · compactions 2 \(1 checkpoint-driven\)$/, both);

  const promptOnly = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 8, result: "no_change", promptTokens: 5000 } as never);
  assert.match(promptOnly, /run #8 no change · prompt 5000 tok$/, promptOnly);

  const clamped = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 9, result: "no_change", promptTokens: 100, cacheReadTokens: 500 } as never);
  assert.match(clamped, /prompt 100 tok \(100% cached\)$/, clamped);

  const preEditOnly = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 9, result: "no_change", promptTokens: 5000, preEditPromptTokens: 1000 } as never);
  assert.match(preEditOnly, /prompt 5000 tok \(20% pre-edit\)$/, preEditOnly);

  const preEditClamped = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 9, result: "no_change", promptTokens: 100, preEditPromptTokens: 500 } as never);
  assert.match(preEditClamped, /prompt 100 tok \(100% pre-edit\)$/, preEditClamped);

  const zeroPreEdit = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 9, result: "no_change", promptTokens: 5000, preEditPromptTokens: 0 } as never);
  assert.match(zeroPreEdit, /prompt 5000 tok$/, zeroPreEdit);
  const negativePreEdit = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 9, result: "no_change", promptTokens: 5000, preEditPromptTokens: -1 } as never);
  assert.match(negativePreEdit, /prompt 5000 tok$/, negativePreEdit);
  const nonFinitePreEdit = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 9, result: "no_change", promptTokens: 5000, preEditPromptTokens: 1e999 } as never);
  assert.match(nonFinitePreEdit, /prompt 5000 tok$/, nonFinitePreEdit);

  const absent = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 10, result: "no_change" } as never);
  assert.match(absent, /run #10 no change$/, absent);
  const zero = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 10, result: "no_change", promptTokens: 0 } as never);
  assert.equal(zero, absent);
  const negative = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 10, result: "no_change", promptTokens: -1 } as never);
  assert.equal(negative, absent);

  const noUsage = formatEvent({ ts: 0, source: "feature", type: "run_end", run: 11, result: "changed", summary: "prompt", promptTokens: 8000, cacheReadTokens: 4000 } as never);
  assert.match(noUsage, /run #11 merged — prompt · prompt 8000 tok \(50% cached\)$/, noUsage);
});

test("eventFeedItem carries the same prompt suffix", () => {
  const item = eventFeedItem({
    ts: 0, source: "feature", type: "run_end", run: 7, result: "changed", summary: "add usage",
    tokens: 18400, costUsd: 0.37, promptTokens: 12000, cacheReadTokens: 9000, preEditPromptTokens: 3000,
  } as never);
  assert.match(item.message, / · prompt 12\.0k tok \(75% cached · 25% pre-edit\)$/, item.message);
});

test("usageText renders notional estimated spend after any real cost", () => {
  assert.equal(usageText({ ts: 0, source: "x", type: "run_end", tokens: 0, notionalCostUsd: 0.42 } as never), "$0.42 est.");
  assert.equal(usageText({ ts: 0, source: "x", type: "run_end", tokens: 1000, costUsd: 0.05, notionalCostUsd: 0.42 } as never), "1000 tok · $0.05 · $0.42 est.");
  assert.equal(usageText({ ts: 0, source: "x", type: "run_end", tokens: 1000, costUsd: 0.05, notionalCostUsd: 0 } as never), "1000 tok · $0.05");
  assert.equal(usageText({ ts: 0, source: "x", type: "run_end", tokens: 1000, costUsd: 0.05 } as never), "1000 tok · $0.05");
});
