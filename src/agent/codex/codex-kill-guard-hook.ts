/** The PreToolUse hook codex runs before each `Bash` call in a team run (codex-backend.ts
 * installs it through `-c` beside the write guard's `apply_patch` hook):
 * `node codex-kill-guard-hook.js` with codex's hook payload on stdin. To block the command it
 * prints a `deny` decision with the refusal as its reason — the model reads only the reason —
 * and prints nothing to let the command run, exiting 0 either way. Any failure of its own (bad
 * JSON, a throw) prints nothing, so a broken hook lets the command run; the run prompt's
 * kill-by-PID rule (KILL_BY_PID_RULE, src/prompt/prompt-rules.ts) and the run's process-group sweep
 * stay as the backstops. The stdin read and the deny-decision printing are runGuardHook's
 * (src/agent/write-guard.ts), shared with the write guards; only the refusal computation
 * differs, and this rule reads only the command, so the hook takes no argument. */

import { runGuardHook } from "../write-guard.js";
import { codexKillRefusal } from "./codex-kill-guard.js";

runGuardHook(codexKillRefusal);
