/** The no-pattern-kill rule, shared by every backend's tool layer: pi's kill-guard extension
 * (src/pi-extension/kill-guard.ts), claude's Bash PreToolUse hook
 * (src/agent/claude/claude-kill-guard.ts) and codex's Bash PreToolUse hook
 * (src/agent/codex/codex-kill-guard.ts) all ask `patternKillRefusal` for one command's
 * refusal. The rule alone — no backend types — the same staging as the write guard's rule
 * (src/agent/write-guard.ts) reaching pi, claude, codex and opencode from one home.
 *
 * The run prompt already forbids pattern kills (KILL_BY_PID_RULE, src/prompt/prompt-rules.ts):
 * "Never kill processes by name or pattern; stop only a process you started, by its PID
 * (`kill $!`)".
 * But that rule is words, and BUGS.md 2026-10-28 records one agent answering a timed-out test run
 * with `ps aux | grep test-runner | xargs kill` and a `for p in $(ps …) kill` loop, which reached
 * every process-table row the pattern matched — the team's own in-flight checks included — and
 * took them down mid-run. The process table is shared, so none of those kills is provably the
 * runner's own; `kill $!` and the run's exit sweep are the sanctioned way to stop what it started.
 *
 * This is a tool-layer net beside the prompt rule, not a replacement for it. The detection is a
 * heuristic for the common by-pattern shapes — `pkill`/`killall` as a command word, and `ps` or
 * `pgrep` output fed into `kill` via `xargs` or a `$(ps|pgrep)` substitution — and fails open: a
 * missed shape under load still leaves the prompt rule and the run's sweep, and an unexpected
 * failure at the guard lets the call through rather than stopping every command of the run (a
 * broken guard cannot block the team's own checks). */

/** The refusal shown as the tool's error, naming the safe ways to stop a run's own process. */
export const PATTERN_KILL_REFUSAL =
  "kill by pattern is refused: `pkill`/`killall` and `ps`/`pgrep` output fed into `kill` reach every " +
  "process on the host the pattern matches, the team's own checks included. Stop only a process you " +
  "started, by its PID: `kill $!` right after backgrounding it — the run's own processes are reaped " +
  "when the run ends.";

/** A `pkill` or `killall` spelled as a command word, skipping a line that only mentions them
 * (built after `echo`/`grep`/`man` etc.). Preceded by a command boundary so `echo pkill x` and a
 * quoted mention pass while `; pkill x` and `| killall x` are caught. */
const DIRECT_PATTERN_KILL = /(?:^|[;&|(\n])\s*(?:pkill|killall)(?:\s|$)/;

/** `ps` or `pgrep` that reads the process table. */
const READ_PROCESS_TABLE = /\b(?:ps|pgrep)\b/;
/** That table piped into `kill` through `xargs` (the incident's `ps … | … | xargs -r kill`). */
const XARGS_KILL = /\bxargs\b[^\n;]*\bkill\b/;
/** A `$(ps …)` / `$(pgrep …)` substitution that feeds ids to a `kill` (`kill -9 $(pgrep -f npm)`,
 * a `for p in $(ps …)` loop whose body kills). */
const TABLE_SUBSTITUTION = /\$\(\s*(?:ps|pgrep)\b/;

/** The refusal for one shell command, or null to let it run. Exported for tests. */
export function patternKillRefusal(command: unknown): string | null {
  if (typeof command !== "string" || command.trim() === "") return null;
  if (DIRECT_PATTERN_KILL.test(command)) return PATTERN_KILL_REFUSAL;
  const feedsTable = READ_PROCESS_TABLE.test(command);
  const feedsKill =
    XARGS_KILL.test(command) || (TABLE_SUBSTITUTION.test(command) && /\bkill\b/.test(command));
  if (feedsTable && feedsKill) return PATTERN_KILL_REFUSAL;
  return null;
}
