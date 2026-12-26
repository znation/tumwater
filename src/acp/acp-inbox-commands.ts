/** The `/prompt` parser and the `/inbox` ACP command: the queue list and its role-scoped
 * cancel, top and bottom verbs. */

import { roleLabel } from "../roles/role-labels.js";
import { cancelRolePrompt } from "../inbox/inbox-cancel.js";
import { movePromptToBottom, movePromptToTop } from "../inbox/inbox-top.js";
import { promptPreview } from "../inbox/inbox.js";
import type { TeamControlDeps } from "./acp-commands.js";
import type { CommandHandler } from "./acp-command-shared.js";
import { positionFromWord, resolveRoleWord } from "./acp-command-shared.js";

/** The `/prompt` target (part 8): the role word and the prompt body a `/prompt <role> <text>`
 * prompt carries, or null when the text is not a `/prompt`. The server takes a complete, valid
 * target into a prompt turn; anything else (a missing role or body, an unavailable session) falls
 * through to `runAcpCommand`, whose `prompt` handler answers the shape error and whose offer
 * check answers the unavailable one. */
interface PromptCommandTarget {
  roleWord: string;
  body: string;
}

/** Split an incoming text into a `/prompt` target — the role word and body, with the body taken
 * from the text after the gap the role word actually occupies — or null when the text does not
 * start with `/prompt`. Validity (an available role, a non-empty body) is not checked here. */
export function parsePromptCommand(text: string): PromptCommandTarget | null {
  const trimmed = text.trim();
  if (!/^\/prompt(\s|$)/.test(trimmed)) return null;
  const words = trimmed.split(/\s+/);
  const roleWord = words[1] ?? "";
  // The offset of the body: `/prompt`, the whitespace that gap actually is (a fixed
  // one-space guess would eat the body's first character on a wider gap), then the role word.
  const consumed = /^\/prompt\s*/.exec(trimmed)![0].length + roleWord.length;
  return { roleWord, body: trimmed.slice(consumed).trim() };
}

/** Resolves a `/prompt` role word with the CLI's own resolver — an unknown id throws with the
 * "unknown role" wording (valid ids plus the typo suggestion), so the server answers it and
 * queues nothing. */
export function resolveAcpPromptRole(root: string, word: string, deps: TeamControlDeps): Promise<string> {
  return resolveRoleWord(root, word, deps);
}

/** The dequeue race's one line, shared by the three `/inbox` verbs' gone mappings: a
 * concurrent dequeue is a normal race, not an error, so the reply names the role that took
 * the prompt — sayPromptGone's sentence, verbatim. */
function inboxGoneLine(position: number, role: string): string {
  return `prompt ${position} is no longer in the inbox — ${roleLabel(role)} already took it`;
}

/** `/inbox cancel <role> <n>`'s core: the CLI's role-scoped `prompt --cancel <n> --role <id>`
 * without `--expect-id` — the list strips prompt ids by design, so an ACP agent has no id to
 * present — mapped to the CLI's own prose: a resolved cancel answers sayPromptOutcome's
 * labelRole-false line, the dequeue race's gone outcome answers the shared gone line. */
export function cancelInboxAt(root: string, role: string, position: number): string {
  const outcome = cancelRolePrompt(root, role, position);
  if (outcome.status === "cancelled") return `cancelled: ${promptPreview(outcome.text)}`;
  if (outcome.status === "gone") return inboxGoneLine(position, role);
  // Unreachable: `moved` arises only under the CLI's --expect-id guard, which this surface
  // does not carry. Throw rather than misreport the outcome.
  throw new Error("the cancel core answered moved without an --expect-id guard");
}

/** `/inbox top <role> <n>`'s core: the CLI's role-scoped `prompt --top <n> --role <id>`
 * without `--expect-id` — the list strips prompt ids by design — mapped to the CLI's own
 * prose: a resolved move answers sayReorderOutcome's labelRole-false "topped" line with the
 * core's own preview, the dequeue race's gone outcome answers the shared gone line. The
 * core's already-first and out-of-range throws propagate as the session's error wording. */
export function topInboxAt(root: string, role: string, position: number): string {
  const outcome = movePromptToTop(root, role, position);
  if (outcome.status === "topped") return `topped: ${outcome.preview}`;
  if (outcome.status === "gone") return inboxGoneLine(position, role);
  // Unreachable: `moved` arises only under the CLI's --expect-id guard, which this surface
  // does not carry. Throw rather than misreport the outcome.
  throw new Error("the top core answered moved without an --expect-id guard");
}

/** `/inbox bottom <role> <n>`'s core: the mirror of topInboxAt over movePromptToBottom — a
 * resolved move answers sayReorderOutcome's labelRole-false "moved to the back" line with
 * the core's own preview, the gone outcome the shared gone line, and the core's already-last
 * and out-of-range throws propagate as the session's error wording. */
export function bottomInboxAt(root: string, role: string, position: number): string {
  const outcome = movePromptToBottom(root, role, position);
  if (outcome.status === "bottomed") return `moved to the back: ${outcome.preview}`;
  if (outcome.status === "gone") return inboxGoneLine(position, role);
  // Unreachable: `moved` arises only under the CLI's --expect-id guard, which this surface
  // does not carry. Throw rather than misreport the outcome.
  throw new Error("the bottom core answered moved without an --expect-id guard");
}

/** `/inbox`'s reply: the core's prose verbatim — the rendered whole-team queue, the CLI's
 * empty-inbox line included — so the handler adds no wording of its own and the ACP view
 * cannot drift from `tumwater prompt --list`. Three position verbs follow, each addressed by
 * the per-role numbering the listing prints: `cancel <role> <n>` retracts one queued prompt,
 * `top <role> <n>` moves one to the head of its role's queue and `bottom <role> <n>` to its
 * back, each over the CLI's own role-scoped core; the role word resolves through the CLI's
 * resolver first (an unknown id answers its wording and moves nothing), and any other rest
 * refuses with the usage sentence before any core runs. */
export const inboxHandler: CommandHandler = async (rest, ctx, deps) => {
  if (rest.length === 0) return deps.listInbox(ctx.root);
  const [verb = "", word = "", rawPosition = ""] = rest;
  const position = positionFromWord(rawPosition);
  if (rest.length !== 3 || position === null || (verb !== "cancel" && verb !== "top" && verb !== "bottom"))
    throw new Error(
      "/inbox takes cancel, top or bottom: /inbox cancel <role> <n>, /inbox top <role> <n> or /inbox bottom <role> <n>",
    );
  const role = await resolveRoleWord(ctx.root, word, deps);
  if (verb === "cancel") return deps.cancelInboxAt(ctx.root, role, position);
  if (verb === "top") return deps.topInboxAt(ctx.root, role, position);
  return deps.bottomInboxAt(ctx.root, role, position);
};
