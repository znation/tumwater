/** The `/report` ACP command: the usage report the CLI's `tumwater report` prints, narrowed by
 * --days, --role and --failures. Read-only: it writes nothing and wakes no role. */

import { parseCountFlag, parseRoleListFlag, rejectRepeatFlag } from "../cli/cli-args.js";
import { REPORT_DEFAULT_DAYS, REPORT_MAX_DAYS } from "../events/event-window.js";
import type { CommandHandler } from "./acp-command-shared.js";
import { withCliWording } from "./acp-command-shared.js";

const REPORT_USAGE =
  "report takes --days <n>, --role <id>[,<id>...] and --failures — --since, --until, --json and -f/--follow stay on the CLI's tumwater report";

/** `/report`: the usage report for the last 14 days, or `--days <n>` (1 to 90) days, narrowed by
 * `--role <id>[,<id>...]`, with `--failures` for the failure digest instead. Each flag at most
 * once, in any order; any other word refuses with the usage sentence before a dep runs. The
 * answer is the dep's text verbatim. */
export const reportHandler: CommandHandler = async (rest, ctx, deps) =>
  withCliWording(ctx.root, () => {
    let seenDays = false;
    let seenRole = false;
    let seenFailures = false;
    let daysWord: string | undefined;
    for (let i = 0; i < rest.length; i++) {
      const word = rest[i] as string;
      if (word === "--days") {
        rejectRepeatFlag(seenDays, "--days");
        seenDays = true;
        daysWord = rest[i + 1];
        i++;
      } else if (word === "--role") {
        rejectRepeatFlag(seenRole, "--role");
        seenRole = true;
        i++;
      } else if (word === "--failures") {
        rejectRepeatFlag(seenFailures, "--failures");
        seenFailures = true;
      } else {
        throw new Error(REPORT_USAGE);
      }
    }
    const days = seenDays ? parseCountFlag("--days", daysWord, REPORT_MAX_DAYS) : REPORT_DEFAULT_DAYS;
    const roles = parseRoleListFlag(rest, deps.knownRoleIds(ctx.root));
    return deps.usageReport(ctx.root, days, roles, seenFailures);
  });
