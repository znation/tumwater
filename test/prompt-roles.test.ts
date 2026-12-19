import test from "node:test";
import assert from "node:assert/strict";
import { buildDirectorPrompt, buildRunPrompt } from "../src/prompt/prompt.js";
import { NOTHING_TO_DO, SUMMARY_BLOCK } from "../src/verdict/reply-contract.js";
import { ROLES, roleById } from "../src/roles/roles.js";
import { teamMapBlock } from "../src/prompt/team-map.js";
import { CONVERGENCE_HOLD_MARKER, NEEDS_REVIEW_NOTE, PLAN_DEFECT_MARKER, REQUIRES_PART_FORM, RETIRED_NOTE, VALIDATION_GAP_QUERY } from "../src/roles/role-guidance.js";
import { oneLine } from "./helpers/oracles.js";

// What each role's own prompt says: the per-role find text and content contracts (qa,
// selfcheck, readme, clean, coverage, feature, bugfix, plan, steward) and the director's
// routing text — the wording a specific role carries. How prompts are assembled and the rules
// every prompt shares stay in prompt.test.ts.
test("buildDirectorPrompt routes work to the specialist roles instead of implementing", () => {
  const prompt = buildDirectorPrompt("add dark mode");
  assert.match(prompt, /project-level command/);
  assert.match(prompt, /do NOT implement substantial\nwork yourself/);
  assert.match(prompt, /plan for it in PLANS\.md/);
  assert.match(prompt, /record it in BUGS\.md/);
  assert.match(prompt, /Do not build\n {2}it now/);
  assert.match(prompt, /Do not fix it now/);
});
test("director routing records standing guidance in PRINCIPLES.md first", () => {
  const prompt = buildDirectorPrompt("prefer no third-party deps");
  assert.match(prompt, /PRINCIPLES\.md first for standing design guidance and taste/);
});
test("a director's instructions override is appended identically to a role's; unset stays byte-identical", () => {
  const withInstructions = buildDirectorPrompt("add dark mode", undefined, undefined, undefined, undefined, undefined, undefined, "Prefer small plans.");
  assert.match(withInstructions, /Additional standing instructions from the user:\nPrefer small plans\./);
  const without = buildDirectorPrompt("add dark mode");
  assert.ok(!without.includes("Additional standing instructions"));
});
// No-decision mode (config `autoDecide`, plans issue #10 part 2/3): the mode's standing block
// rides the director prompt only when the flag is true — the three instructions it must name are
// the sweep, the tryAnswerQuestion-shaped recording with the director's attribution, and the
// never-park-a-new-question rule.
test("buildDirectorPrompt carries the no-decision-mode block only when the mode is on", () => {
  const on = buildDirectorPrompt(
    "add dark mode", undefined, undefined, undefined, undefined, undefined, undefined, undefined,
    undefined, undefined, true,
  );
  assert.match(on, /No-decision mode is on/);
  const flat = oneLine(on);
  assert.match(flat, /read QUESTIONS\.md's ## Open and answer every open question/);
  assert.match(
    flat,
    /moving the entry from ## Open to the end of ## Answered, keeping the question's title and body verbatim/,
  );
  assert.match(flat, /\*\*Answered <today> by the director:\*\*/);
  assert.match(flat, /says you decided under no-decision mode, stamped with today's date/);
  assert.match(flat, /Never append a new question to ## Open/);
  assert.match(flat, /record the decision where the work lives/);
  const omitted = buildDirectorPrompt("add dark mode");
  assert.ok(!omitted.includes("No-decision mode"), "omitted: no block, as before the flag existed");
  const off = buildDirectorPrompt(
    "add dark mode", undefined, undefined, undefined, undefined, undefined, undefined, undefined,
    undefined, undefined, false,
  );
  assert.ok(!off.includes("No-decision mode"), "false: no block");
});
// Maintenance mode (config `maintenanceMode`, plans issue #11 part 3/3): the mode's standing
// block rides the plan-role prompt only when the flag is true — the three rules it must name are
// the no-new-user-facing-feature rule, the internal-facing-work-and-improvements planning
// surface, and the untouched ## Planned entries. Every other role's prompt ignores the flag.
test("the plan role's prompt carries the maintenance-mode block only when the mode is on", () => {
  const plan = roleById("plan");
  assert.ok(plan);
  const on = buildRunPrompt({ role: plan, maintenanceMode: true });
  assert.match(on, /Maintenance mode is on \(the config's `maintenanceMode`\)/);
  const flat = oneLine(on);
  assert.match(flat, /Never write a new plan for a new user-facing feature/);
  assert.match(flat, /internal-facing work .* and improvements to existing features/);
  assert.match(flat, /Leave every existing `## Planned` entry in place/);
  assert.match(flat, /they build when the mode turns off/);
  assert.match(flat, /Your other duties are unchanged/);
  const omitted = buildRunPrompt({ role: plan });
  assert.ok(!omitted.includes("Maintenance mode"), "omitted: no block, as before the flag existed");
  const off = buildRunPrompt({ role: plan, maintenanceMode: false });
  assert.ok(!off.includes("Maintenance mode"), "false: no block");
  assert.equal(off, omitted, "false is byte-identical to omitted: no stray block or whitespace");
  for (const id of ["feature", "bugfix"]) {
    const role = roleById(id);
    assert.ok(role);
    const roleOn = buildRunPrompt({ role, maintenanceMode: true });
    const roleOff = buildRunPrompt({ role });
    assert.equal(roleOn, roleOff, `${id}: the gate is plan-only — the prompt is identical true vs false`);
    assert.ok(!roleOn.includes("Maintenance mode"), `${id}: the block is plan-only`);
  }
});
test("the readme role leaves PRINCIPLES.md to the director and steward", () => {
  const role = roleById("readme");
  assert.ok(role);
  // oneLine so a reflow of the hard-wrapped find text cannot break this contract check.
  assert.match(oneLine(role.find), /but not PRINCIPLES\.md, which only the director and steward edit/);
});
test("the perf role hunts measured wins and refuses speculative micro-optimization", () => {
  const role = roleById("perf");
  assert.ok(role, "perf role exists");
  assert.equal(role.title, "performance optimizer");
  const prompt = oneLine(buildRunPrompt({ role }));
  assert.match(prompt, /"perf" role/);
  assert.match(prompt, /CLEAR performance win/);
  assert.match(prompt, /measure or reason from actual data/);
  assert.match(prompt, /Do NOT micro-optimize cold paths/);
  assert.match(prompt, /nothing to do/);
});
test("the security role traces a reachable source-to-sink path and proves it with a test", () => {
  const role = roleById("security");
  assert.ok(role, "security role exists");
  assert.equal(role.title, "security reviewer");
  const prompt = oneLine(buildRunPrompt({ role }));
  assert.match(prompt, /"security" role/);
  assert.match(prompt, /Find ONE real, reachable security weakness/);
  assert.match(prompt, /Start from the trust boundaries, not from a file listing/);
  assert.match(prompt, /name the input an attacker controls, the path it travels, and the missing check/);
  assert.match(prompt, /a sink fed only by constants or the user's own trusted config is not a finding/);
  assert.match(prompt, /a test that feeds the hostile input .* fails before your fix/);
  assert.match(prompt, /Put the source, the sink, and the path between them in your WHY/);
  assert.match(prompt, /Never paste a discovered secret's value anywhere/);
  assert.match(prompt, /Do not add or upgrade dependencies/);
  assert.match(prompt, /git log --oneline -15 --grep="tumwater\(security\)"/);
  assert.match(prompt, /If no candidate survives the trace, there is nothing to do/);
});
test("the robustness role injects a concrete fault and refuses to silence errors", () => {
  const role = roleById("robustness");
  assert.ok(role, "robustness role exists");
  assert.equal(role.title, "robustness hardener");
  const prompt = oneLine(buildRunPrompt({ role }));
  assert.match(prompt, /"robustness" role/);
  assert.match(prompt, /fails halfway, returns garbage, or never returns/);
  assert.match(prompt, /write-to-temp-then-rename/);
  assert.match(prompt, /no timeout or cancellation/);
  assert.match(prompt, /name the concrete fault .* and the wrong outcome it causes/);
  assert.match(prompt, /a test that injects that fault .* fails before your fix/);
  assert.match(prompt, /it never turns a visible error into a silent one/);
  assert.match(prompt, /Do not wrap code in blanket try\/catch/);
  assert.match(prompt, /git log --oneline -15 --grep="tumwater\(robustness\)"/);
  assert.match(prompt, /If no candidate survives, there is nothing to do/);
});
test("security and robustness sit between the observers and improve in catalog order", () => {
  const ids = ROLES.map((r) => r.id);
  assert.deepEqual(ids.slice(ids.indexOf("selfcheck"), ids.indexOf("improve") + 1), [
    "selfcheck",
    "feedback",
    "security",
    "robustness",
    "improve",
  ]);
});
test("the feature find text hands a defective plan back to the plan role and reserves Refused for the user", () => {
  const role = roleById("feature");
  assert.ok(role);
  const prompt = oneLine(buildRunPrompt({ role }));
  assert.match(prompt, /a finding the plan role owns, not a refusal/);
  assert.ok(prompt.includes(PLAN_DEFECT_MARKER), "feature offers the replan note for a plan defect");
  assert.match(prompt, /Reserve \*\*Refused …\*\* for a plan that should not be done at all/);
  assert.match(prompt, /Skip plans whose entry carries a Refused note/);
});
test("the feature find text hands a plan with nothing to build to the plan role, not a refusal", () => {
  const find = oneLine(roleById("feature")!.find);
  assert.match(find, /A plan whose approach or criteria are wrong is a finding the plan role owns, not a refusal/);
  assert.match(find, /So is a plan with nothing to build/);
  assert.match(find, /deliverable already exists on main, that another entry already carries, or that a measurement disproves/);
  assert.match(find, /naming the evidence in the objection \(the commit's short SHA on main, the other entry's quoted heading, or the measurement\)/);
  assert.match(find, /Never refuse such a plan, and never mark it done/);
  assert.match(find, /the plan role checks the evidence and retires the entry/);
  assert.match(find, /because of a product or design decision that is the user's to make/);
});
test("the plan charter's plan-defect bullet offers retire, checks the evidence, and re-points dependents", () => {
  const find = oneLine(roleById("plan")!.find);
  assert.match(find, /approach or criteria wrong, or the plan has nothing to build/);
  assert.match(find, /deliverable already exists, another entry already carries it, or a measurement disproves it/);
  assert.match(find, /check that first with grep, `git log`, or by rerunning the measurement/);
  assert.match(find, /retire the entry/);
  assert.match(find, /`retired` heading stamp/);
  assert.ok(find.includes(RETIRED_NOTE), "plan charter embeds the retired note shape");
  assert.match(find, /point any `requires part N\/M landed` clause that named the entry at the survivor/);
  assert.ok(find.includes(REQUIRES_PART_FORM), "plan charter names the requires clause form");
});
test("the bugfix find text refuses harmful fixes and skips refused bugs", () => {
  const role = roleById("bugfix");
  assert.ok(role);
  const prompt = oneLine(buildRunPrompt({ role }));
  assert.match(prompt, /A "bug" whose fix would harm the project is refused, not force-fixed/);
  assert.match(prompt, /Skip BUGS\.md entries the index block marks/);
});
test("the director routes refusal decisions by clearing the Refused note", () => {
  const prompt = oneLine(buildDirectorPrompt("clear the refusal on plan X"));
  assert.match(prompt, /A decision about a refused entry/);
  assert.match(prompt, /clear its \*\*Refused …\*\* note from PLANS\.md\/BUGS\.md/);
  assert.match(prompt, /so roles can pick it up again/);
});
test("the director routes role-management requests to the config request file", () => {
  const prompt = oneLine(
    buildDirectorPrompt("add a role named docs-sync that keeps the README examples current"),
  );
  assert.match(prompt, /A request to manage custom roles/);
  assert.match(prompt, /\.tumwater-config-request\.json/);
  assert.match(prompt, /\[a-z0-9_-\] no built-in role uses/);
  assert.match(prompt, /standing per-run instruction/);
  assert.match(prompt, /array order is display\/scheduling order/);
  // Replace semantics and the worked example are pinned — a partial array would silently
  // delete roles the director forgot to repeat.
  assert.match(prompt, /REPLACES the current one/);
  assert.match(prompt, /"name": "docs"/);
});
test("the director's request-file contract replaces the tumwater.json edit exception; role prompts keep the blanket ban", () => {
  const d = oneLine(buildDirectorPrompt("add a role named x that does y"));
  assert.match(d, /Note on one boundary in the rules below, director only/);
  // The note precedes the shared rules so the reply contract still closes the prompt.
  assert.ok(buildDirectorPrompt("x").trimEnd().endsWith("write none when nothing was run>"));
  assert.match(d, /may carry only customRoles and check\.command/);
  assert.match(d, /runs a declared check\.command green in the worktree before writing it/);
  assert.match(d, /discarded with a warning/);
  // The off-limits sentence still lists the keys a role may not set — declaring a check can
  // never turn the safety gates off.
  assert.match(d, /gateCommand, mergeCommand, check\.cwd/);
  assert.match(d, /timeouts/);
  // No edit exception remains: the director is told the config stays off-limits to it too.
  assert.ok(!d.includes("Exception to one boundary above"), "no tumwater.json edit exception");
  assert.ok(!d.includes("you may edit tumwater.json"), "the director never edits the config");
  // The blanket ban still stands in the director prompt — the request file sits at the
  // worktree root, so the boundary is untouched.
  assert.match(d, /Never touch the \.tumwater directory or tumwater\.json/);
  for (const role of ROLES) {
    const p = oneLine(buildRunPrompt({ role }));
    assert.match(p, /Never touch the \.tumwater directory or tumwater\.json/, `${role.id} keeps the ban`);
    assert.ok(!p.includes("config-request"), `${role.id} carries no request-file contract`);
  }
});
test("the director routes answers back by moving the entry to Answered verbatim", () => {
  const prompt = oneLine(buildDirectorPrompt("answer Q3: choose SQLite"));
  assert.match(prompt, /An answer to an open question/);
  assert.match(prompt, /to ## Answered verbatim with the decision recorded/);
});
test("the qa role exists after perf in catalog order", () => {
  assert.ok(qa, "roleById('qa') returns a role");
  const ids = ROLES.map((r) => r.id);
  assert.equal(ids[ids.indexOf("perf") + 1], "qa", "qa sits right after perf (tie-break priority)");
  assert.equal(qa.title, "product QA");
});
test("the qa prompt is a first-time-user exercise of the README in a scratch dir", () => {
  const find = qa!.find;
  assert.match(find, /first-time user/);
  assert.match(find, /README's usage instructions literally/);
  assert.match(find, /scratch directory made with `mktemp -d` under `\$TMPDIR`/);
  assert.match(find, /never in your home, this worktree, or \.tumwater\//);
  assert.match(find, /build the product fresh per its README/i);
  assert.match(find, /endpoints via curl/);
  assert.match(find, /check outputs against what the docs promise/);
  assert.match(find, /Delete the scratch dir when the flow is done/);
});
test("the qa prompt restricts writes to BUGS.md", () => {
  const find = qa!.find;
  assert.match(find, /record ONE reproducible bug in BUGS\.md/);
  assert.match(find, /exact commands, expected vs actual/);
  assert.match(find, /never edit source, tests, or docs — BUGS\.md is your only write/);
  assert.match(find, /If the flow works as documented, there is nothing to do/);
});
test("the qa prompt carries the safety rails for launched processes", () => {
  const find = qa!.find;
  assert.match(find, /every process gets a hard time limit and an explicit kill/i);
  assert.match(find, /ephemeral high ports, never the product's documented default port/);
  assert.match(find, /no listening process may outlive your run/);
});
test("the qa prompt keeps servers on loopback and tracks background processes by their own pid", () => {
  const find = qa!.find;
  assert.match(
    find,
    /on loopback only — check a flag that widens the bind \(e\.g\. `--all-interfaces`\) from its startup banner and stop it at once/,
  );
  assert.match(find, /track each background process by its own pid/i);
  assert.match(find, /in `cd dir && server & echo \$!`, `\$!` names the subshell, not the server/);
});
test("the qa prompt picks one flow per run from the README usage menu, cheap first", () => {
  const find = qa!.find;
  assert.match(find, /README's usage section is your menu of flows/);
  assert.match(find, /cheapest-first/);
  assert.match(find, /pick ONE per run/);
});
test("the qa prompt rotates through the coverage block and carries the FLOW contract", () => {
  const find = qa!.find;
  assert.match(find, /Flow coverage block from the team's own record/);
  assert.match(find, /exercise the flow at the top of that list/);
  assert.match(find, /leaves NO record in the repo — declare nothing-to-do/);
  assert.match(find, /FLOW: <name> — <passed\|bug>/);
  // The verdict is required (BUGS.md 2026-09-23): the sole FLOW producer must not be taught
  // that a bare `FLOW: <name>` counts as passed — the parser rejects exactly that form.
  assert.match(
    find,
    /verdict is required: a bare `FLOW: <name>` with no `passed\|bug` suffix is not a result and is not recorded/,
  );
  assert.doesNotMatch(find, /counts as passed/);
});
test("the qa prompt guards the expensive real run: constrained, capped, once per day", () => {
  // Prefer a deterministic offline mode when the project documents one.
  const find = qa!.find;
  assert.match(find, /prefer a deterministic offline mode \(a fake\/shim\)/);
  // Otherwise ONE real bounded run — minimal scope (constrained nested team), wall-capped,
  // and killed with its whole process tree so no orphaned child survives the run.
  assert.match(find, /exactly one enabled role and maxConcurrent 1/);
  assert.match(find, /wall-cap it \(~10 min including prefill\)/);
  assert.match(find, /kill its whole process tree when done/);
  // The once-per-day guard is self-enforcing across fresh sessions through the Verified note.
  assert.match(find, /only when the newest Verified note for the flow is older than a day/);
  assert.match(find, /## Verified section at the end of BUGS\.md/);
  assert.match(find, /- 2026-08-28 run \(real\): init \+ one run merged; status\/logs confirm/);
});
test("buildRunPrompt for qa carries the find text plus the shared rules", () => {
  const prompt = buildRunPrompt({ role: qa! });
  assert.match(prompt, /"qa" role \(product QA\)/);
  assert.ok(prompt.includes(qa!.find.trim()), "the full find text is embedded");
  assert.match(prompt, /TUMWATER_NOTHING_TO_DO/);
});
test("buildRunPrompt renders the coverage block only when one is passed", () => {
  const withCoverage = buildRunPrompt({
    role: qa!,
    coverage: "Flow coverage (from this team's own record; least recently exercised first):\n  init — never exercised",
  });
  assert.ok(withCoverage.includes("Flow coverage (from this team's own record"));
  assert.match(withCoverage, /init — never exercised/);
  const without = buildRunPrompt({ role: qa! });
  assert.ok(!without.includes("least recently exercised first"), "no coverage block when none is supplied");
  // The injection is qa-scoped by the caller, so a non-qa prompt must not carry it either.
  const improve = buildRunPrompt({ role: roleById("improve")! });
  assert.ok(!improve.includes("least recently exercised first"));
});
test("the ci role sits right after qa, and selfcheck right after ci, in catalog order", () => {
  const ids = ROLES.map((r) => r.id);
  assert.equal(ids[ids.indexOf("qa") + 1], "ci", "ci sits right after qa (both observers)");
  assert.equal(ids[ids.indexOf("ci") + 1], "selfcheck", "selfcheck sits right after ci");
  assert.ok(selfcheck, "roleById('selfcheck') returns a role");
  assert.equal(selfcheck.title, "self-check: files tumwater bugs from its own failure log");
});
test("the ci find carries the parity block and the CI line contract", () => {
  const ci = roleById("ci");
  assert.ok(ci, "roleById('ci') returns a role");
  const find = oneLine(ci.find);
  assert.match(find, /your prompt carries a CI parity block from this team's own record/);
  assert.match(find, /declare nothing-to-do in ONE model run without running the suite/);
  assert.match(find, /CI: <sha> — <passed\|failed>/);
  assert.match(find, /a bare `CI: <sha>` is not a result and is not recorded/);
  assert.match(find, /tumwater records it for the next run's parity block/);
  assert.ok(ci.find.includes(`   CI: <sha> — passed
   ${NOTHING_TO_DO}`), "the passing run's two-line ending is spelled out");
});
test("buildRunPrompt renders the ciParity block only when one is passed", () => {
  const ci = roleById("ci");
  assert.ok(ci);
  const withParity = buildRunPrompt({
    role: ci,
    ciParity: "CI parity (from this team's own record):\n  current — main is unmoved",
  });
  assert.ok(withParity.includes("CI parity (from this team's own record"));
  const without = buildRunPrompt({ role: ci });
  assert.ok(!without.includes("CI parity (from this team's own record:"), "no block when none is injected");
});
test("the selfcheck find text carries tumwater-response rule, one bug, and the dedup check", () => {
  const find = oneLine(selfcheck!.find);
  assert.match(find, /File ONE bug in BUGS\.md's ## Open section per run/);
  assert.match(find, /ONLY when tumwater's RESPONSE to it is wrong/);
  assert.match(find, /A mere infrastructure failure .* is weather, not a bug/);
  assert.match(find, /cite the cluster's normalized key plus the correlated .* commit/);
  assert.match(find, /BUGS\.md is your only write; never edit source, tests, or docs/);
  assert.match(find, /git log --grep="tumwater\(selfcheck\)" --grep="tumwater\(telemetry\)"/);
  assert.match(find, /no duplicate filings/);
});
test("a selfcheck prompt renders the injected digest in a <failure-digest> block", () => {
  const prompt = buildRunPrompt({
    role: selfcheck!,
    digest: "# Failure digest\n- cluster",
  });
  assert.ok(prompt.includes("<failure-digest>\n# Failure digest\n- cluster\n</failure-digest>"));
  assert.match(prompt, /your evidence base/);
  // The block is the rendered digest, never a raw event dump.
  assert.ok(!prompt.includes(".tumwater/log/events.jsonl"));
});
test("the feedback role exists after selfcheck in catalog order", () => {
  assert.ok(feedback, "roleById('feedback') returns a role");
  const ids = ROLES.map((r) => r.id);
  assert.equal(ids[ids.indexOf("selfcheck") + 1], "feedback", "feedback sits right after selfcheck (both observers)");
  assert.equal(feedback.title, "feedback: files tumwater bugs upstream on GitHub");
});
test("the feedback find text files upstream via gh, never into BUGS.md, and never edits the repo", () => {
  const find = oneLine(feedback!.find);
  assert.match(find, /File ONE bug per run as a GitHub issue on github\.com\/znation\/tumwater/);
  assert.match(find, /ONLY when tumwater's RESPONSE to it is wrong/);
  assert.match(find, /gh issue create --repo znation\/tumwater/);
  assert.match(find, /gh issue list --repo znation\/tumwater --search/);
  assert.match(find, /You never edit files in this repo/);
  assert.match(find, /redact absolute paths and secrets/);
});
test("a feedback prompt renders the injected digest in a <failure-digest> block", () => {
  const prompt = buildRunPrompt({
    role: feedback!,
    digest: "# Failure digest\n- cluster",
  });
  assert.ok(prompt.includes("<failure-digest>\n# Failure digest\n- cluster\n</failure-digest>"));
});
test("prompts omit the <failure-digest> block when no digest is injected", () => {
  for (const id of ["qa", "feature"]) {
    const role = roleById(id);
    assert.ok(role);
    assert.ok(!buildRunPrompt({ role }).includes("<failure-digest>"));
  }
});
test("the readme prompt rewrites the status section wholesale instead of appending", () => {
  const find = oneLine(readme!.find);
  assert.match(find, /describes CURRENT STATE ONLY/);
  assert.match(find, /rewrite it wholesale on each sync — never append to it/);
});
test("the readme prompt names the state-only content: summary, backlog pointer — no stamp", () => {
  const find = oneLine(readme!.find);
  assert.match(
    find,
    /one-line version\/capability summary — no command or flag lists, which belong in the usage docs/,
  );
  // Open work is pointed at, never copied: PLANS.md/BUGS.md/QUESTIONS.md are read every run
  // anyway, so a mirrored list in the brief is duplicate prefill that drifts.
  assert.match(
    find,
    /one line pointing at PLANS\.md, BUGS\.md, and QUESTIONS\.md for open work — never a copy of their entries/,
  );
  // No freshness stamp: main's build/suite state
  // is volatile — it is reported live by `tumwater status`'s mainCheck, never committed, so a
  // a merge no longer forces a README sync.
  assert.doesNotMatch(find, /[Ff]reshness stamp|Current main \(/);
  assert.match(find, /reported live by `tumwater status` \(its mainCheck\) — never stamped into the section/);
});
test("the readme prompt works from the delta since its own last commit", () => {
  const find = oneLine(readme!.find);
  // The delta anchor is the role's own last commit (found via its Run trailer), not a stamped
  // sha in the brief — the stamp was the only thing that made the old anchor resolvable.
  assert.match(find, /git log --oneline <last readme commit>\.\.main/);
  assert.match(find, /Run: readme #N/);
  assert.match(find, /git log -E --grep='\^\(Run\|Tick\): readme #' -1 --format=%H/);
  // Sync is need-based now: a merge that touched no user-facing surface needs no sync.
  assert.match(find, /a merge that touched no user-facing surface \(commands, flags, config keys, docs\) needs no sync/);
});
test("the readme prompt forbids per-run merge narrative; merges belong in PLANS.md/BUGS.md and git log", () => {
  const find = oneLine(readme!.find);
  // Listed under "Keep these out of the status section" — the heading states the ban once.
  assert.match(find, /Keep these out of the status section: .* - Per-run merge narrative: merges are recorded/);
  assert.match(find, /merges are recorded by their owning roles in PLANS\.md\/BUGS\.md and git log/);
  // Deleting stale narrative is part of the update — the one-off collapse at 1f70a95 must not
  // read as loss.
  assert.match(find, /stale narrative found in the section is deleted as part of updating it/);
});
test("the readme prompt carries the ~1KB drift guard", () => {
  const find = oneLine(readme!.find);
  assert.match(
    find,
    /exceeds ~1KB it has drifted back into narrative — prune it to the state-only form/,
  );
});
test("the readme prompt keeps the brief short and moves detail into linked docs", () => {
  const find = oneLine(readme!.find);
  assert.match(find, /Keep the brief short: a summary, the status, and brief usage/);
  assert.match(find, /move detail there instead of growing the brief/);
});
test("buildRunPrompt for readme carries the find text plus the shared rules", () => {
  const prompt = buildRunPrompt({ role: readme! });
  assert.match(prompt, /"readme" role \(brief and README keeper\)/);
  assert.ok(prompt.includes(readme!.find.trim()), "the full find text is embedded");
});
test("the clean role names the suite's unused-export check instead of hunting internal-only exports", () => {
  const role = roleById("clean");
  assert.ok(role);
  const find = oneLine(role.find);
  assert.match(find, /test\/exports\.test\.ts/);
  assert.match(find, /do not spend a run/);
});
test("the coverage role locates gaps from evidence, not by reading every module", () => {
  const find = oneLine(roleById("coverage")!.find);
  assert.match(find, /Locate it from evidence rather than by reading every module/);
  assert.match(find, /compare the source module list against the test files/);
  assert.match(
    find,
    /run the\s+project's coverage command — for an npm project that is `npm run test:coverage`, piped\s+through `tail`/,
  );
  // Non-Node projects must not be handed npm commands: the prompt names npm only as the
  // example inside a generic instruction (BUGS.md 2026-10-04).
  assert.match(find, /node's own table above it can flip between runs on the same tree/);
  assert.match(find, /then read only that file and its existing tests/i);
  // The fallback model's longest coverage run (2026-10-01, 97 turns) wrote its own V8
  // instrumentation scripts instead of reading the project's coverage table.
  assert.match(find, /do not write your own coverage instrumentation/);
});

test("the coverage role consults the validation-gap traces before the structural fallback", () => {
  const find = oneLine(roleById("coverage")!.find);
  // The trace query is the first evidence, embedded verbatim.
  assert.ok(find.includes(VALIDATION_GAP_QUERY), "coverage embeds the trace query");
  // The trace step must precede the structural fallback, so a coverage run consults the team's
  // own record first and falls back to comparing module lists only when no trace names a candidate.
  assert.ok(
    find.indexOf(VALIDATION_GAP_QUERY) <
      find.indexOf("compare the source module list against the test files"),
    "the trace step comes before the structural fallback",
  );
});
test("role prompts and the reply contract name npm only inside a generic instruction (non-Node projects get no npm commands)", () => {
  // BUGS.md 2026-10-04: the coverage find prescribed `npm run test:coverage` and the
  // SUMMARY_BLOCK's VERIFIED example said "npm test" verbatim, so a Rust/Python/Go project's
  // roles were told to run npm. The npm names may appear only as the example inside a generic
  // instruction ("for an npm project that is …"), never as the instruction itself.
  for (const role of ROLES) {
    const text = oneLine(`${role.find} ${role.title}`);
    for (const m of text.matchAll(/\bnpm (?:run|ci|test)\b\S*/g)) {
      assert.ok(
        /for an npm project[^.]*$/.test(text.slice(0, m.index ?? 0).slice(-120)),
        `role ${role.id} names ${m[0]} outside a generic "for an npm project" example`,
      );
    }
  }
  const block = oneLine(SUMMARY_BLOCK);
  assert.doesNotMatch(block, /"npm test/);
});
test("the feature role reads its plan from the injected index, matches the reviewer's plan check, and hands oversized plans to the plan role", () => {
  const find = oneLine(roleById("feature")!.find);
  assert.match(find, /The prompt's <backlog-index> block lists PLANS\.md's `## Planned` entries/);
  assert.match(find, /read only the chosen entry's line range and the code it names/i);
  assert.match(find, /The reviewer checks your diff against the entry's files-touched list and acceptance criteria/);
  assert.match(find, /A plan too large to finish in this run is not split by you/);
  assert.ok(find.includes(NEEDS_REVIEW_NOTE), "feature embeds the marker");
  assert.match(find, /append the note .* under its heading, skip it, and implement the next available plan that fits/);
  assert.match(find, /land exactly one plan/);
  assert.match(find, /skip entries already carrying a \*\*Needs review …\*\* note/i);
  assert.ok(!find.includes('split before implementing'), "the inline-split instruction is gone");
  assert.match(find, /correct the entry in the same change instead of refusing/);
});
test("the feature find text moves a done plan under the EXISTING ## Done heading", () => {
  const find = oneLine(roleById("feature")!.find);
  // The failure this pins (PLANS.md 2026-09-30, part 1/3): "move it to a Done section" read
  // as "create a section", and five commits left PLANS.md with two `## Done` headings.
  assert.match(find, /cut the entry out of `## Planned`/);
  assert.match(find, /paste it as the first entry under the file's existing `## Done` heading/);
  assert.match(find, /never add, remove, or rename a `## ` heading/i);
  assert.match(find, /leave a `_None yet\._` placeholder there/);
  assert.match(find, /`grep -n '\^## ' PLANS\.md` must list the same headings before and after/);
  assert.ok(!find.includes('Done section'), "the 'create a section' wording is gone");
  // tumwater archives the pasted entry (plans/backlog-archive.md); the run never opens the archive.
  assert.match(find, /When your change commits, tumwater moves the pasted entry to the top of PLANS-DONE\.md; do not open or edit PLANS-DONE\.md yourself/);
});
test("the bugfix find text moves a fixed bug under the EXISTING ## Fixed heading", () => {
  const find = oneLine(roleById("bugfix")!.find);
  assert.match(find, /cut the entry out of `## Open`/);
  assert.match(find, /paste it as the first entry under the file's existing `## Fixed` heading/);
  assert.match(find, /never add, remove, or rename a `## ` heading/i);
  assert.match(find, /`grep -n '\^## ' BUGS\.md` must list the same headings before and after/);
  assert.ok(!find.includes('Fixed section'), "the 'create a section' wording is gone");
  assert.match(find, /tumwater moves the pasted entry to the top of BUGS-FIXED\.md; do not open or edit BUGS-FIXED\.md yourself/);
});
test("the plan role prioritizes a Needs review plan, clears the note after splitting, and stops while plans wait", () => {
  const find = oneLine(roleById("plan")!.find);
  assert.ok(find.includes(NEEDS_REVIEW_NOTE), "plan embeds the marker");
  assert.ok(find.includes(CONVERGENCE_HOLD_MARKER), "plan names the automatic convergence hold marker");
  assert.ok(find.includes(PLAN_DEFECT_MARKER), "plan recognizes the plan-defect replan note");
  assert.match(find, /read the objection after the marker and the code it names and rewrite the plan/);
  assert.match(find, /outranks adding another plan/);
  assert.match(find, /split it into independently mergeable sub-plans that cross-reference each other/);
  assert.ok(find.includes(RETIRED_NOTE), "the plan-defect bullet names the retired note");
  assert.match(find, /in the same change, point any `requires part N\/M landed` clause that named the entry at the survivor/);
  assert.match(find, /read the quoted objections and the code they name and rewrite the plan/);
  assert.ok((find.match(/because of a product or design decision that is the user's to make/g) ?? []).length >= 2, "both plan refusal routes are the user's call");
  assert.match(find, /then remove the note/);
  assert.ok(!find.includes('refining the weakest'), "the refine-the-weakest clause is gone");
  assert.match(find, /holds one more eligible plan than there are feature instances/);
  assert.match(find, /the index block does not mark `\[blocked: …\]`/);
  assert.match(find, /prefer a plan independent of the waiting series/);
  assert.ok(!find.includes("{{"), "the plan charter carries no unresolved placeholder");
  assert.ok(find.includes(NOTHING_TO_DO), "plan embeds the nothing-to-do sentinel");
  assert.match(find, /refined by the feature run that picks it up/);
  assert.match(find, /at the END of `## Planned`, after every existing entry/);
});
test("the plan charter names the <duplicate-plans> block and the retire rule, ranked above adding a plan", () => {
  const find = oneLine(roleById("plan")!.find);
  assert.match(find, /`<duplicate-plans>` block, when it is present, also outranks adding another plan/);
  assert.match(find, /keep the claimed copy — if both or neither is claimed, the one earlier in file order/);
  assert.match(find, /with evidence `duplicate of "<surviving title>"`/);
  assert.ok(find.includes(`point any \`${REQUIRES_PART_FORM}\` clause that named a retired copy's label at the survivor`));
  assert.match(find, /That retire is this run's task, and it happens before planning anything new/);
  // feature and clean never carry the block or the retire rule.
  assert.ok(!roleById("feature")!.find.includes("<duplicate-plans>"));
  assert.ok(!roleById("clean")!.find.includes("<duplicate-plans>"));
});
test("the plan charter treats <pending-plans> entries as already planned and their removals as handled", () => {
  const find = oneLine(roleById("plan")!.find);
  assert.match(find, /The prompt's <pending-plans> block \(when it is present\) lists what the unmerged changes/);
  assert.match(find, /count it toward the eligible-plan stop and include it in step 3's dedupe/);
  assert.match(find, /never plan the same change again while it waits to merge/);
  assert.match(find, /never split, replan, retire or refuse it/);
  assert.match(find, /no Planned entry, nor any entry a <pending-plans> block adds, nor any finished plan/);
});
test("the plan role states acceptance criteria as observable outcomes", () => {
  // A criterion naming the helper to reuse ("folding those exact rows (`summarizeTickRows`)")
  // became a test that deep-equals that helper's output (2026-11-02 test-oracle audit).
  const find = oneLine(roleById("plan")!.find);
  assert.match(find, /State each criterion as an observable outcome — given these inputs, what a user, a file, or a caller sees — not as which helper the code reuses or which calls it makes/);
  assert.match(find, /quote exact output text only where that text is itself the contract/);
});
test("the plan role resolves a BUGS.md hold", () => {
  const find = oneLine(roleById("plan")!.find);
  assert.match(find, /BUGS\.md entry/);
  assert.match(find, /split/);
  assert.match(find, /then removing the note/);
  assert.match(find, /no other role takes a held bug/);
});
test("the director routes a user ruling on a marked plan", () => {
  const prompt = oneLine(buildDirectorPrompt("split plan X"));
  assert.match(prompt, /A decision about a marked plan/);
  assert.match(prompt, /split it into independently landable sub-plans per PLAN_SIZING/);
  assert.match(prompt, /or clear the \*\*Needs review <YYYY-MM-DD> by feature: too large for one run\*\* note/);
});
test("the bugfix find text hands an unreproducible bug to the director before parking it for the user", () => {
  const find = oneLine(roleById("bugfix")!.find);
  // The request file is named, with the harness's queue-and-delete contract.
  assert.match(find, /write `\.tumwater-director-request\.md` at your worktree root/);
  assert.match(find, /it is queued as one director prompt and deleted before staging/);
  // The director handoff comes before the by-bugfix needs-review note, and the note is named
  // the last resort for when the file cannot be written.
  assert.ok(find.indexOf("director handoff") < find.indexOf("last resort"), "the handoff is ordered before the last resort");
  assert.match(find, /If the request file cannot be written, keep the old park/);
  assert.match(find, /the last resort/);
  // The skip rule: an entry with a director-handoff Progress note and no by-director
  // needs-review note is with the director.
  assert.match(find, /Skip an entry whose newest Progress note names a director handoff/);
  assert.match(find, /by director: …\*\*\*? note/);
  // The body is size-bounded: the harness truncates it to fit the cap once the fixed framing
  // rides in, so the guidance says so rather than leaving an unbounded body to be dropped.
  assert.match(find, /truncates the body to at most ~3659 chars/);
  assert.match(find, /composed prompt fits the 4096-char cap/);
});
test("the bugfix role bounds its latent-bug hunt and demands a reproduction", () => {
  const find = oneLine(roleById("bugfix")!.find);
  assert.match(find, /hunt briefly for one latent bug — at most ~10 tool calls, not a tour of the codebase/);
  assert.match(find, /read the regions changed most recently \(`git log --stat -10` on main\)/);
  assert.match(find, /Confirm a candidate is real — a failing test or a scratch reproduction — before fixing it/);
  assert.match(find, /if nothing concrete surfaces within that budget, there is nothing to do/);
});
test("the director investigates only enough to route", () => {
  const prompt = oneLine(buildDirectorPrompt("the gui flickers"));
  assert.match(prompt, /Investigate only as much as routing precisely needs/);
  assert.match(prompt, /never a survey of the codebase, and never the implementation itself/);
});
const qa = roleById("qa");
const selfcheck = roleById("selfcheck");
const feedback = roleById("feedback");
const readme = roleById("readme");
// Sweep completeness (2026-10-01): the budgeted model's dedupe/organize/clean rejections were
// mostly a refactor or rename left half-swept — call sites unconverted, a stale path in a doc
// comment or PLANS.md — and its coverage rejections were "untested" claims about modules other
// test files already imported. Each role names the grep that proves its change complete.
test("organize, dedupe, and clean each end with a whole-tree sweep for what they changed", () => {
  assert.match(oneLine(roleById("organize")!.find), /A change is complete only when a grep for every old path and every moved or renamed name — over the source, the tests, and the markdown docs .* finds no stale reference/);
  assert.match(oneLine(roleById("dedupe")!.find), /grep for the original expression once more across the source and the tests: every remaining copy is either converted or named in your WHY/);
  assert.match(oneLine(roleById("clean")!.find), /A rename or deletion is complete only when a grep for the old name over the source, the tests, and the markdown docs finds nothing stale/);
});
test("organize starts from production size outliers, with no fixed line threshold", () => {
  const find = oneLine(roleById("organize")!.find);
  assert.match(find, /rank the production source files \(not the tests\) by `wc -l`/);
  assert.match(find, /several times the project's median file size .* first candidate, ahead of any test file/);
  assert.match(find, /cannot be split in one run: do not start the split, write it as a plan in PLANS\.md under ## Planned that states the target structure/);
  assert.doesNotMatch(roleById("organize")!.find, /\b500\b/);
});
test("clean sweeps one kind of drift across the tree, not one site", () => {
  const find = oneLine(roleById("clean")!.find);
  assert.ok(!find.includes("clean that one thing"), "the one-site rule is gone");
  assert.match(find, /pick ONE kind of uncleanliness .* and sweep every instance of that kind across the tree/);
  assert.match(find, /One theme applied everywhere it holds is one focused change, not one site per run/);
  assert.match(find, /Keep the diff under about 300 changed lines/);
});
test("clean sweeps deeply nested branching, found by an indentation grep", () => {
  const find = oneLine(roleById("clean")!.find);
  assert.match(find, /deeply nested branching .* flatten it with early returns, guard clauses, or extracted named helpers/);
  assert.match(find, /Grep is your detector:.*\^ \{10,\}\(if\|for\|while\|switch\) .*Hits are candidates, not proof/);
});
test("the coverage role checks every importing test before calling anything untested", () => {
  const find = oneLine(roleById("coverage")!.find);
  assert.match(find, /every test that imports it, not just the one named after it: `grep -rln '<module name>' test\/`/);
  assert.match(find, /Call a module or branch untested only when that check shows no test reaches it/);
});
test("the coverage role takes expected values from the contract and treats a disagreeing test as a possible bug", () => {
  // Tests written against existing code under "make them pass" copy its output, so they pin any
  // bug it already has (2026-11-02 test-oracle audit).
  const find = oneLine(roleById("coverage")!.find);
  assert.match(find, /Each test must exercise the case its name promises/);
  assert.match(find, /take each expected value from what the code promises .* never from running it and copying the output/);
  assert.match(find, /decide which side is wrong before changing either/);
  assert.match(find, /record it in BUGS\.md and leave that case out; never bend the expected value to match/);
  assert.ok(!find.includes("make them pass"));
});

test("qa's ending example is a template, never a real flow name a model could copy", () => {
  const find = qa!.find;
  // `logs` is a real QA_FLOWS name: a verbatim copy of a concrete example would record the wrong
  // flow as passed and leave the one actually exercised stale at the top of the rotation.
  assert.match(oneLine(find), /two lines in this form, with the name of the flow you actually exercised in place of <name>: FLOW: <name> — passed TUMWATER_NOTHING_TO_DO/);
  assert.ok(!/^\s*FLOW: logs/m.test(find), "no concrete flow name in the ending example");
});
test("feature and bugfix verify last, after their backlog edits", () => {
  // The suite reads the backlog files (backlog-structure, validation-gap tests), and the claims
  // rule wants verification after the LAST edit — so the closing PLANS.md/BUGS.md move comes
  // before the one final check rather than forcing a second one after it.
  const feature = oneLine(roleById("feature")!.find);
  assert.match(feature, /6\. Mark the plan done in PLANS\.md .* 7\. Verify last, after the PLANS\.md edit, so one run of the project's check covers everything you changed/);
  const bugfix = oneLine(roleById("bugfix")!.find);
  assert.match(bugfix, /4\. Mark it fixed in BUGS\.md .* 6\. Verify last, after the BUGS\.md edits, so one run of the project's check covers everything you changed/);
});
test("bugfix treats an all-refused Open section as nothing to do, and only an empty one as the hunt", () => {
  const find = oneLine(roleById("bugfix")!.find);
  assert.match(find, /when every open entry is marked, there is nothing to do/);
  assert.match(find, /When `## Open` holds no entries at all, skip to the latent-bug hunt at the end instead/);
});
test("the steward's tally query stands as its own sentence, not inside a parenthetical", () => {
  const find = oneLine(roleById("steward")!.find);
  assert.match(find, /citing those entries\. One query counts both the verbatim line and the older compressed `gap: <tag>` suffix across BUGS\.md and its archive:/);
  assert.ok(!find.includes("uniq -c`.);"), "no sentence-in-parentheses rendering");
});

test("the common rules send scratch files to $TMPDIR, not a fixed /tmp path", () => {
  const prompt = oneLine(buildRunPrompt({ role: roleById("bugfix")! }));
  assert.match(prompt, /Put scratch files under `\$TMPDIR` \(made with `mktemp`\), never at a fixed `\/tmp` path/);
});

test("the team block sits between the identity line and the worktree preamble in a run prompt", () => {
  const role = roleById("feature");
  assert.ok(role);
  const teamMap = teamMapBlock(ROLES.map((r) => ({ role: r, instances: 1 })), "feature");
  const prompt = buildRunPrompt({ role, teamMap });
  const identity = prompt.indexOf('You are the "feature" role');
  const team = prompt.indexOf("<team>");
  const worktree = prompt.indexOf("You work in a dedicated git worktree");
  assert.ok(identity >= 0 && team > identity, "the team block follows the identity line");
  assert.ok(worktree > team, "the team block precedes the worktree preamble");
});
