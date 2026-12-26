/** The `/reviews` ACP command: the post-merge review queue's list, show and accept forms. */

import { rejectFlagLookingValue } from "../cli/cli-args.js";
import type { CommandHandler } from "./acp-command-shared.js";
import { positionFromWord, withCliWording } from "./acp-command-shared.js";

/** `/reviews`: the post-merge review queue as the CLI's one-shot list prints it, or — with
 * `--show <n>` — the nth entry in full, or — with `--accept <n>` — the nth entry retired as
 * accepted unreviewed over the CLI's own accept core, an optional `--expect-commit <sha>`
 * pinning the position to the entry the list printed; each answer is the core's prose verbatim,
 * the CLI's three accept refusals thrown. Any other rest refuses with the usage sentence naming
 * the three forms, reading and recording nothing: the CLI's --role/--status/--grep filters,
 * -f/--follow and --json stay in the CLI and the dashboard, which already carry them. */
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
  throw new Error("reviews takes --show <n>, --accept <n> or nothing — /reviews lists the queue, /reviews --show <n> shows one entry in full, /reviews --accept <n> accepts one unreviewed");
};
