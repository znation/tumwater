import { PI_DIALECT, type PromptDialect } from "./dialect.js";

/** The rule text the team's prompts share word for word: the context-budget rule (every run, and
 * the resume bridge in prompt-followup.ts), and the kill-by-PID, test-runner, test-oracle and
 * synthetic-load rules that the run prompts (prompt.ts) and the merge gate's prompts
 * (gate-prompts.ts) both carry. Kept apart from prompt.ts, which assembles whole prompts from
 * these, so every consumer and the kill guards' doc comments name one module. */

/** The context-budget rule every run carries. Under the old 87k window half of all runs ended
 * at the ceiling merging nothing (308 of 733 in the autonomous fortnight; 216 of 245 no-change
 * runs in the first week of September), almost all of it whole-file reads: the model, told only
 * to "work economically", read the codebase file by file (277 whole-file reads against 6 ranged
 * ones in the bugfix/improve/clean logs). Every token read is prefill and dilutes the model's
 * attention, so the rule states the cost in numbers and the one habit that prevents it: check
 * size, then read in ranges. The range-read threshold is ~150 lines, what a 64k window's read cap
 * holds (bounded-output.ts outputLimits), and the first bullet names the cost rather than the
 * window's size, since every model gets it. One rule per bullet (2026-10-01), so a small model can
 * follow each on its own. (Reasoning length is not addressed here: a "think briefly" bullet
 * measured no drop in the fallback model's thinking — the oMLX thinking-budget cap is the lever.)
 * The bundled context-budget extension (src/pi-extension/context-budget.ts) complements this rule
 * with the live fill level. Stated once so the run rules and prompt-followup.ts's resume bridge
 * cannot drift. Must not contain the phrase "ran out of context" — the loop tests use it to tell
 * a fresh run from a cut-off resume. */
export function contextBudgetRule(dialect: PromptDialect = PI_DIALECT): string {
  return `- Everything you read stays in your context until the run ends and is re-sent on every turn;
  a run that fills the window merges nothing. A whole read of a 500-line file costs ~5k tokens.
- Check size first (\`wc -l\`) and read files over ~150 lines in ranges: find the lines with
  \`grep -n\`, then read them with ${dialect.readRange}.
- Cap command output with \`head\`/\`tail\`; never dump a file, a log, or a test run. Do not
  re-read what you already saw.
- Issue lookups that do not depend on each other as separate tool calls in the same turn; keep
  dependent steps sequential.
- ${dialect.oversizedOutput}`;
}

/** The process-kill rule every run that may run commands carries, word for word: the run and
 * director rules (full and compact, each adding its own reason), the conflict resolver, and the
 * reviewer. The team's runs and tumwater's own checks share one host, so a kill by pattern
 * reaches them all. On 2026-10-18 a feature run's `pkill -f "dist/test/test-runner.js"; pkill -f
 * "npm run test"` killed two sibling review runs, and a plan run's `pkill -f "npm run test"`
 * killed the coverage run and four lab pi runs (BUGS.md 2026-10-18). Moving pi's prompt from argv
 * to stdin keeps prompt text out of pi's command line; check runs and test runners still match. */
export const KILL_BY_PID_RULE = `Never kill processes by name or pattern (\`pkill\`, \`killall\`,
  \`pgrep … | xargs kill\`): stop only a process you started, by its PID (\`kill $!\` right after
  backgrounding it).`;

/** The test-runner rule every run that may run tests carries: the run and director rules, the
 * conflict resolver, and the reviewer. Project-neutral on purpose — a team works on any codebase
 * (npm, cargo, pytest, a configured check.command), so the rule names no ecosystem's runner as THE
 * right one: it points at the declared check or the framework already in use, and its one example
 * is labeled as a mismatch. A run that does not know the suite's runner guesses one: in the week
 * to 2026-10-05 the team's agents ran `npx vitest` 19 times in tumwater, a node:test repo, and
 * vitest killed the compiled tests mid-run, so no cleanup hook ran (BUGS.md 2026-10-05: ~725 temp
 * run roots abandoned and test children orphaned by one conflict resolver's five runs). Even where
 * a guess cannot do that damage, it wastes turns on a runner that finds no tests. tumwater's own
 * root vitest.config.mjs refuses vitest in this repo; this rule is the half that reaches every
 * project. Stated once so the three prompt families cannot drift. */
export const TEST_RUNNER_RULE = `- Run tests only through the project's declared check or the test framework it already uses —
  never a runner you guessed (say, \`npx vitest\` in a suite written for node:test): a mismatched
  runner finds no tests at best, and can kill them mid-run, leaking processes and temp files.`;

/** The test-oracle rule every run and director prompt carries (commonRules). A test whose
 * expected value comes from the code under test — computed by calling it, or pasted from what it
 * printed — passes whatever that code does, so it pins the very bugs it should catch. The
 * 2026-11-02 audit found such an assertion in ~9% of sampled tests, written by every role at about
 * the same rate, and no review had ever rejected one; review check 3 now asks the same question. */
export const TEST_ORACLE_RULE = `- When you write a test, work out each expected value from the inputs or the contract — never by
  calling the code under test to compute it or pasting what it printed. Pin exact wording only
  where the text is itself the contract (a flag, a file format, a field another program reads).
  Then name one plausible bug in your change (an off-by-one, a swapped branch, a wrong field) and
  confirm, by reading your tests, that one would fail on it.`;

/** The synthetic-load rule every run that may run commands carries, word for word: the run and
 * director rules (full and compact). The bounding sentence is the point — a loader that ends with
 * the command cannot leak. 2026-10-28: seven leaked \`while :; do :; done\` loops from bugfix runs
 * reproducing a load flake stood at PPID 1 loading the shared host (BUGS.md): macOS \`ps -E\`
 * hides the environment of platform binaries like bash, so the end-of-run marker sweep cannot
 * attribute them to a run to reap them. The only reliable prevention is never starting unbounded
 * load in the first place — a leaked platform-binary loader cannot be reaped on macOS by any
 * sweep that exists. */
export const SYNTHETIC_LOAD_RULE = `The host is shared by every run, review, and check on the team,
  and already under load; never add synthetic CPU load (a \`while :; do :; done\` spinner, a
  CPU-spinning node process) to reproduce a load flake unless it ends with the command that starts
  it — a \`timeout\`, or backgrounded and killed with \`kill $!\` before that tool call returns. A
  loader that outlives its command is an orphan no sweep can reliably reap, and loads the host
  every sibling run and check runs on until a \`tumwater doctor\` sweep or a human stops it.`;
