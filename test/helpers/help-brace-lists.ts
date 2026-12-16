import assert from "node:assert/strict";
import { helpTopic } from "../../src/cli/cli-help.js";
import { oneLine } from "./oracles.js";

/** The keys-only family's shared brace-list helpers for the annotation-aware stanza shape:
 * `{ key: value, opt (opt only when …) }` lists. topicBraceLists extracts a topic's lists in
 * help order behind one loud count guard; its readers are test/cli-issues.test.ts,
 * test/cli-config-commands.test.ts, test/cli-operator-commands.test.ts, test/doctor.test.ts,
 * test/report-cli.test.ts, test/cli-operators-revert.test.ts, test/cli-land-command.test.ts,
 * test/backlog-archive.test.ts, test/cli-brief-command.test.ts, and the start lookup below,
 * whose doc names its readers.
 * parseHelpBraceList, this module's own single-list parser, is called by topicBraceLists and
 * the start lookup. A topic whose stanza format differs keeps its own extraction — the help
 * wording it pins is that topic's contract: logs', notify's, retire's, reviews', diff's,
 * quarantine's and role's token shapes each differ. */

/** One parsed brace list: `keys` in list order with the annotation groups stripped, and
 * `conditional` naming the keys the (...) groups carry. */
export interface HelpBraceList {
  keys: string[];
  conditional: string[];
}

/** Reduce one brace-list item to its leading identifier: the text before the first `:`, quote
 * or whitespace, so `status:"set"|"unchanged"` yields `status` and spaced items still yield
 * bare names. */
function helpListItemKey(item: string): string {
  return item.trim().split(/[\s:"]/)[0]!;
}

/** Parse one brace list's content: (...) annotation groups are stripped while the key each
 * names rides `conditional`; the remainder splits on commas and every item reduces to its
 * leading identifier. */
function parseHelpBraceList(content: string): HelpBraceList {
  const conditional: string[] = [];
  const bare = content.replace(/\(([^)]*)\)/g, (_all: string, group: string) => {
    const named = helpListItemKey(group);
    if (named.length > 0) conditional.push(named);
    return " ";
  });
  const keys = bare.split(",").map(helpListItemKey).filter((key) => key.length > 0);
  return { keys, conditional };
}

/** The topic's brace lists in help order, parsed with this module's annotation-aware parser,
 * loud on a count other than `expected` — a stanza rewording that breaks the extraction fails
 * here, never passing silently. `label` names the topic in the count message; callers index the
 * returned lists per clause. Readers: test/cli-config-commands.test.ts,
 * test/cli-issues.test.ts, test/cli-operator-commands.test.ts, test/doctor.test.ts,
 * test/cli-land-command.test.ts, test/cli-operators-revert.test.ts,
 * test/backlog-archive.test.ts, test/report-cli.test.ts, test/cli-brief-command.test.ts,
 * and the start lookup below. */
export function topicBraceLists(topicText: string, expected: number, label: string): HelpBraceList[] {
  const lists = [...topicText.matchAll(/\{([^{}]*)\}/g)].map((match) => parseHelpBraceList(match[1]!));
  assert.ok(
    lists.length === expected,
    `${label} carries ${lists.length} brace lists, expected ${expected}`,
  );
  return lists;
}

/** The start topic's --json brace list one clause carries: the topic's three brace lists are
 * parsed with this module's annotation-aware parser — loud on a count other than three, so a
 * stanza rewording that breaks the extraction fails here, never passing silently — and the
 * clause's own list is the first {…} span at or after its anchor, so a list that moved across
 * clauses is never mistaken for another document's. Readers: test/cli-start-once.test.ts,
 * test/cli-start-window.test.ts and test/start-detach.test.ts; their runs go through the `run`
 * alias, and helpTopic("run") is helpTopic("start") (test/help.test.ts pins the alias). */
export function startClauseList(anchor: string): HelpBraceList {
  const topic = oneLine(helpTopic("start")!);
  // The count guard: the topic still carries exactly three lists — the parsed result is
  // discarded because the anchored lookup below picks the clause's own list, which is not
  // necessarily any whole-topic index.
  topicBraceLists(topic, 3, "help start");
  const from = topic.indexOf(anchor);
  assert.ok(from !== -1, `the start topic no longer carries its "${anchor}" clause`);
  const match = /\{([^{}]*)\}/.exec(topic.slice(from));
  assert.ok(match, `the "${anchor}" clause carries no brace list`);
  return parseHelpBraceList(match[1]!);
}
