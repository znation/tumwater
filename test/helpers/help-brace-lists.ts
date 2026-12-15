/** The keys-only family's shared brace-list parser for the annotation-aware stanza shape:
 * the three topics whose help stanzas carry `{ key: value, opt (opt only when …) }` lists —
 * issues (test/cli-issues.test.ts), config (test/cli-config-commands.test.ts) and the
 * operator acks (test/cli-operator-commands.test.ts). A topic whose stanza format differs
 * keeps its own extraction — the help wording it pins is that topic's contract. */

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
