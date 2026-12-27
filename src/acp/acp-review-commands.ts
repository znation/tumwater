/** The `/reviews` ACP command: the post-merge review queue's list (narrowed by --role,
 * --status and --grep), show and accept forms. */

import { parseGrepFlag, parseRoleListFlag, parseStatusFlag, rejectFlagLookingValue, rejectRepeatFlag } from "../cli/cli-args.js";
import { grepValueError } from "../cli/cli-flag-specs.js";
import { parseReviewStatusList, REVIEWS_STATUS_VALUE_ERROR } from "../cli/cli-review-commands.js";
import type { CommandHandler } from "./acp-command-shared.js";
import { positionFromWord, withCliWording } from "./acp-command-shared.js";

const REVIEWS_USAGE =
  "reviews takes --show <n>, --accept <n> [--expect-commit <sha>], or the filters --role <id>[,<id>...], --status <state>[,<state>...] and --grep <text> — /reviews lists the queue, /reviews --show <n> shows one entry in full, /reviews --accept <n> accepts one unreviewed";

/** Rejects a repeated filter flag through rejectRepeatFlag while treating each flag's following
 * token as its value — so a flag-shaped `--grep` value is text, never a rival flag — and refuses
 * any unconsumed token with the usage sentence before any parser or dep runs. */
function validateReviewFilterTokens(rest: string[]): void {
  let seenRole = false;
  let seenStatus = false;
  let seenGrep = false;
  let leftover: string | null = null;
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    if (word === "--role") {
      rejectRepeatFlag(seenRole, "--role");
      seenRole = true;
      i++;
    } else if (word === "--status") {
      rejectRepeatFlag(seenStatus, "--status");
      seenStatus = true;
      i++;
    } else if (word === "--grep") {
      rejectRepeatFlag(seenGrep, "--grep");
      seenGrep = true;
      i++;
    } else if (leftover === null) {
      leftover = word;
    }
  }
  if (leftover !== null) throw new Error(REVIEWS_USAGE);
}

/** `/reviews`: the post-merge review queue as the CLI's one-shot list prints it — optionally
 * narrowed by `--role <id>[,<id>...]`, `--status <state>[,<state>...]` and `--grep <text>` in
 * any order under whole-queue positions — or, with `--show <n>`, the nth entry in full, or,
 * with `--accept <n>`, the nth entry retired as accepted unreviewed over the CLI's own accept
 * core, an optional `--expect-commit <sha>` pinning the position to the entry the list printed.
 * Each answer is the core's prose verbatim; the CLI's filter refusals and the widened usage
 * sentence are thrown. `-f/--follow`, `--json` and `--requeue-dropped --since <day>` stay on
 * the CLI. */
export const reviewsHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.length === 0) return deps.listPostReviews(ctx.root);
  if (rest[0] === "--show") {
    const number = positionFromWord(rest[1]);
    if (rest.length !== 2 || number === null)
      throw new Error("reviews --show takes a review number: /reviews --show <n>");
    return deps.showPostReview(ctx.root, number);
  }
  if (rest[0] === "--accept") {
    const number = positionFromWord(rest[1]);
    if (rest.length === 2 && number !== null) return deps.acceptPostReview(ctx.root, number, undefined);
    if (rest.length === 4 && number !== null && rest[2] === "--expect-commit")
      return withCliWording(ctx.root, () => {
        const expectCommit = rejectFlagLookingValue("--expect-commit", rest[3]) ?? undefined;
        return deps.acceptPostReview(ctx.root, number, expectCommit);
      });
  }
  return withCliWording(ctx.root, () => {
    validateReviewFilterTokens(rest);
    const { rest: grepRest, pattern } = parseGrepFlag(rest, grepValueError("reviews"));
    const roles = parseRoleListFlag(grepRest, deps.knownRoleIds(ctx.root));
    const { raw: statusRaw } = parseStatusFlag(grepRest, REVIEWS_STATUS_VALUE_ERROR);
    const states = statusRaw === null ? null : parseReviewStatusList(statusRaw);
    if (roles === null && states === null && pattern === null) return deps.listPostReviews(ctx.root);
    return deps.listPostReviews(ctx.root, roles ?? undefined, states ?? undefined, pattern ?? undefined);
  });
};
