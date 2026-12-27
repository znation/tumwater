/** The `/prompt` parser and the `/inbox` ACP command: the queue list (optionally narrowed by
 * `--grep` or `--role`) and its role-scoped cancel, top, bottom and edit verbs. */

import { parseGrepFlag, parseRoleListFlag, rejectRepeatFlag } from "../cli/cli-args.js";
import { PROMPT_GREP_VALUE_ERROR } from "../cli/cli-command-args.js";
import { roleLabel } from "../roles/role-labels.js";
import { cancelRolePrompt } from "../inbox/inbox-cancel.js";
import { editRolePrompt } from "../inbox/inbox-edit.js";
import { movePromptToBottom, movePromptToTop } from "../inbox/inbox-top.js";
import { promptPreview } from "../inbox/inbox.js";
import type { TeamControlDeps } from "./acp-commands.js";
import type { CommandHandler } from "./acp-command-shared.js";
import { positionFromWord, resolveRoleWord, withCliWording } from "./acp-command-shared.js";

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

/** The dequeue race's one line, shared by the four `/inbox` verbs' gone mappings: a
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

/** `/inbox edit <role> <n> <text...>`'s core: the CLI's role-scoped `prompt --edit <n>
 * <text...> --role <id>` without `--expect-id` — the list strips prompt ids by design — mapped
 * to the CLI's own prose: a resolved edit answers sayPromptOutcome's `edited: <preview>` line
 * with the core's own preview, the dequeue race's gone outcome answers the shared gone line,
 * and the core's out-of-range and over-cap throws propagate as the session's error wording. */
export function editInboxAt(root: string, role: string, position: number, text: string): string {
  const outcome = editRolePrompt(root, role, position, text);
  if (outcome.status === "edited") return `edited: ${promptPreview(outcome.newText)}`;
  if (outcome.status === "gone") return inboxGoneLine(position, role);
  // Unreachable: `moved` arises only under the CLI's --expect-id guard, which this surface
  // does not carry. Throw rather than misreport the outcome.
  throw new Error("the edit core answered moved without an --expect-id guard");
}

/** `/inbox`'s reply: the core's prose verbatim — the rendered whole-team queue, the CLI's
 * empty-inbox, empty-scope and no-match lines included — so the handler adds no wording of its
 * own and the ACP view cannot drift from `tumwater prompt --list`. A rest starting `--grep`
 * or `--role` narrows the list: `parseGrepFlag` gives the pattern with the CLI's missing/empty
 * wording (a flag-shaped value stays the literal pattern), then the remaining tokens are walked
 * for `--role <id>[,<id>...]` in any order, each parsed through `parseRoleListFlag` so a
 * missing, empty, unknown or flag-shaped value answers the CLI's `--role` wording; repeated
 * `--grep` or `--role` refuses through `rejectRepeatFlag` and any other token refuses with the
 * usage sentence before the core runs. Four position verbs follow, each addressed by the
 * per-role numbering the listing prints: `cancel <role> <n>` retracts one queued prompt, `top
 * <role> <n>` moves one to the head of its role's queue and `bottom <role> <n>` to its back,
 * each over the CLI's own role-scoped core; `edit <role> <n> <text...>` rewrites one in place,
 * taking the text from the inline words plus any later lines (body lines alone when the inline
 * words are empty). The role word resolves through the CLI's resolver first (an unknown id
 * answers its wording and touches nothing), and any other rest or an empty replacement refuses
 * with the usage sentence before any core runs. */
export const inboxHandler: CommandHandler = async (rest, ctx, deps, bodyLines) => {
  const usage =
    "/inbox takes --grep <text>, --role <id>[,<id>...], cancel <role> <n>, top <role> <n>, bottom <role> <n> or edit <role> <n> <text...>";
  if (rest[0] === "--grep" || rest[0] === "--role") {
    return withCliWording(ctx.root, () => {
      const { rest: remainder, pattern } = parseGrepFlag(rest, PROMPT_GREP_VALUE_ERROR);
      const trailing = [...remainder];
      // parseGrepFlag leaves the parsed flag token in rest; drop that occurrence so only a
      // second --grep counts as a repeat and any other token is a leftover.
      const grepAt = trailing.indexOf("--grep");
      if (grepAt >= 0) trailing.splice(grepAt, 1);
      rejectRepeatFlag(trailing.includes("--grep"), "--grep");
      let roles: string[] | undefined;
      for (let i = 0; i < trailing.length; i++) {
        const word = trailing[i] as string;
        if (word !== "--role") throw new Error(usage);
        rejectRepeatFlag(roles !== undefined, "--role");
        const value = trailing[i + 1];
        roles = parseRoleListFlag(["--role", value ?? ""], deps.knownRoleIds(ctx.root)) ?? undefined;
        i++;
      }
      return deps.listInbox(ctx.root, pattern ?? undefined, roles);
    });
  }
  if (rest.length === 0) return deps.listInbox(ctx.root);
  const [verb = "", word = "", rawPosition = ""] = rest;
  const position = positionFromWord(rawPosition);
  if (verb === "edit") {
    if (rest.length < 3 || position === null) throw new Error(usage);
    const inline = rest.slice(3).join(" ").trim();
    const body = bodyLines.join("\n");
    const text = inline && body ? `${inline}\n${body}` : inline || body;
    if (text.trim() === "") throw new Error(usage);
    const role = await resolveRoleWord(ctx.root, word, deps);
    return deps.editInboxAt(ctx.root, role, position, text);
  }
  if (rest.length !== 3 || position === null || (verb !== "cancel" && verb !== "top" && verb !== "bottom"))
    throw new Error(usage);
  const role = await resolveRoleWord(ctx.root, word, deps);
  if (verb === "cancel") return deps.cancelInboxAt(ctx.root, role, position);
  if (verb === "top") return deps.topInboxAt(ctx.root, role, position);
  return deps.bottomInboxAt(ctx.root, role, position);
};
