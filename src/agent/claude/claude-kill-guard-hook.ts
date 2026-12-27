/** The PreToolUse hook claude runs before each Bash command in a team run
 * (claude-write-guard.ts installs it through `--settings`): `node claude-kill-guard-hook.js` with
 * the hook payload on stdin. To block the command it prints a `deny` decision with the refusal as
 * its reason: the model reads only the reason, where a refusal by exit 2 would also quote the
 * whole hook command. It prints nothing to let the command run. Any failure of its own lets the
 * command run, so a broken hook cannot stop every bash command of a run; the run prompt's
 * kill-by-PID rule (KILL_BY_PID_RULE, src/prompt/prompt-rules.ts) and the run's process-group sweep
 * stay as the backstops. The stdin read and the deny-decision printing are runGuardHook's
 * (src/agent/write-guard.ts), shared with the write guards; only the refusal computation differs,
 * and this rule reads only the command, so the hook takes no argument. */

import { runGuardHook } from "../write-guard.js";
import { claudeKillRefusal } from "./claude-kill-guard.js";

runGuardHook(claudeKillRefusal);
