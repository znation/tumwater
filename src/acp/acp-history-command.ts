/** The `/history` ACP command: the completed-run table the CLI's `tumwater history` prints,
 * narrowed by role, count, trailing window, text, result class or model, or grouped as a
 * per-role or per-model tally with `--summary`. Read-only: it writes nothing and wakes no role;
 * `--json` and `-f`/`--follow` stay on the CLI. */

import {
  N_FLAG,
  ROLE_FLAG,
  SUMMARY_FLAG,
  byFlagSpec,
  grepFlagSpec,
  modelFlagSpec,
  rejectUnknownArgs,
  resultFlagSpec,
  sinceFlagSpec,
  untilFlagSpec,
} from "../cli/cli-flag-specs.js";
import {
  HISTORY_BY_VALUE_ERROR,
  HISTORY_GREP_VALUE_ERROR,
  HISTORY_MODEL_VALUE_ERROR,
  HISTORY_RESULT_VALUE_ERROR,
} from "../history/history.js";
import type { CommandHandler } from "./acp-command-shared.js";
import { withCliWording } from "./acp-command-shared.js";

const HISTORY_USAGE =
  "history takes --role <id>[,<id>...], -n <count>, --since <duration>, --until <duration>, --grep <text>, --result <class>[,<class>...], --model <selector>[,...], --summary and --by role|model — --json and -f/--follow stay on the CLI's tumwater history";

/** The flags whose next word is their value: the usage scan skips that word so a flag-shaped
 * value such as `--grep --json` is treated as a pattern, not a refused flag. */
const VALUE_FLAGS: ReadonlySet<string> = new Set(["-n", "--role", "--since", "--until", "--grep", "--result", "--model", "--by"]);

/** `/history`: the CLI's one-shot non-JSON history text for the same arguments. Refuses
 * `--json`, `-f` and `--follow` with the usage sentence first, then validates the remaining
 * flags through rejectUnknownArgs and the CLI's own parsers and wording (via historyReport);
 * every refusal happens before the dep runs. */
export const historyHandler: CommandHandler = async (rest, ctx, deps) =>
  withCliWording(ctx.root, () => {
    for (let i = 0; i < rest.length; i++) {
      const word = rest[i] as string;
      if (VALUE_FLAGS.has(word)) {
        i++;
        continue;
      }
      if (word === "--json" || word === "-f" || word === "--follow") throw new Error(HISTORY_USAGE);
    }
    rejectUnknownArgs("history", rest, [
      N_FLAG,
      sinceFlagSpec("history --since"),
      untilFlagSpec("history --until"),
      grepFlagSpec(HISTORY_GREP_VALUE_ERROR),
      resultFlagSpec(HISTORY_RESULT_VALUE_ERROR),
      modelFlagSpec(HISTORY_MODEL_VALUE_ERROR),
      byFlagSpec(HISTORY_BY_VALUE_ERROR),
      ROLE_FLAG,
      SUMMARY_FLAG,
    ]);
    return deps.historyReport(ctx.root, rest);
  });
