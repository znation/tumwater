import assert from "node:assert/strict";
import { helpTopic } from "../../src/cli/cli-help.js";
import { oneLine } from "./oracles.js";

/** The keys-only family's shared brace-list parser for the annotation-aware stanza shape:
 * the topics whose help stanzas carry `{ key: value, opt (opt only when …) }` lists —
 * issues (test/cli-issues.test.ts), config (test/cli-config-commands.test.ts), the operator
 * acks (test/cli-operator-commands.test.ts), doctor (test/doctor.test.ts), the report's three
 * --json documents (test/report-cli.test.ts), revert (test/cli-operators-revert.test.ts), land
 * (test/cli-land-command.test.ts) and archive (test/backlog-archive.test.ts). A topic whose
 * stanza format differs keeps its own extraction — the help wording it pins is that topic's
 * contract. The start topic keeps the family's shape and shares one lookup below, whose doc
 * names its readers. */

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
export function parseHelpBraceList(content: string): HelpBraceList {
  const conditional: string[] = [];
  const bare = content.replace(/\(([^)]*)\)/g, (_all: string, group: string) => {
    const named = helpListItemKey(group);
    if (named.length > 0) conditional.push(named);
    return " ";
  });
  const keys = bare.split(",").map(helpListItemKey).filter((key) => key.length > 0);
  return { keys, conditional };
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
  const lists = [...topic.matchAll(/\{([^{}]*)\}/g)];
  assert.ok(
    lists.length === 3,
    `help start carries ${lists.length} brace lists, expected exactly three`,
  );
  const from = topic.indexOf(anchor);
  assert.ok(from !== -1, `the start topic no longer carries its "${anchor}" clause`);
  const match = /\{([^{}]*)\}/.exec(topic.slice(from));
  assert.ok(match, `the "${anchor}" clause carries no brace list`);
  return parseHelpBraceList(match[1]!);
}
