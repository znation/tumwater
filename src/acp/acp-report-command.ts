/** The `/report` ACP command: the usage report the CLI's `tumwater report` prints, narrowed by
 * --days or a trailing --since/--until window, --role and --failures. Read-only: it writes
 * nothing and wakes no role. */

import { failRivalShapes, parseCountFlag, parseRoleListFlag, parseSinceUntilFlags, rejectRepeatFlag } from "../cli/cli-args.js";
import { REPORT_DEFAULT_DAYS, REPORT_MAX_DAYS, REPORT_SINCE_MAX_MS } from "../events/event-window.js";
import type { CommandHandler } from "./acp-command-shared.js";
import { withCliWording } from "./acp-command-shared.js";

const REPORT_USAGE =
  "report takes --days <n>, --since <duration>, --until <duration>, --role <id>[,<id>...] and --failures — --json and -f/--follow stay on the CLI's tumwater report";

/** `/report`: the usage report for the last 14 days, or `--days <n>` (1 to 90) days, or a
 * trailing `--since <duration>` window (at most 7 days) bounded above by `--until <duration>`,
 * narrowed by `--role <id>[,<id>...]`, with `--failures` for the failure digest instead. Each
 * flag at most once, in any order; `--since` and `--days` are rival shapes and refuse the CLI's
 * sentence, and any other word refuses with the usage sentence before a dep runs. The answer is
 * the dep's text verbatim. */
export const reportHandler: CommandHandler = async (rest, ctx, deps) =>
  withCliWording(ctx.root, () => {
    let seenDays = false;
    let seenRole = false;
    let seenFailures = false;
    let seenSince = false;
    let seenUntil = false;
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
      } else if (word === "--since") {
        rejectRepeatFlag(seenSince, "--since");
        seenSince = true;
        i++;
      } else if (word === "--until") {
        rejectRepeatFlag(seenUntil, "--until");
        seenUntil = true;
        i++;
      } else {
        throw new Error(REPORT_USAGE);
      }
    }
    const { sinceMs, untilMs } = parseSinceUntilFlags(rest, "report", REPORT_SINCE_MAX_MS);
    const roles = parseRoleListFlag(rest, deps.knownRoleIds(ctx.root));
    if (sinceMs !== null) {
      if (seenDays) failRivalShapes("report --since", "--days", "--days counts whole local days; --since totals a trailing window");
      return deps.usageReportSince(ctx.root, sinceMs, untilMs, roles, seenFailures);
    }
    const days = seenDays ? parseCountFlag("--days", daysWord, REPORT_MAX_DAYS) : REPORT_DEFAULT_DAYS;
    return deps.usageReport(ctx.root, days, roles, seenFailures);
  });
