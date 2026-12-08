/** The `tumwater.search` RPC handler (plans/paseo-plugin.md "Attachments", part 11b/13): one
 * `tumwater paseo search --query <text> --cwd <dir>` per remembered checkout, merged into one
 * payload capped at ATTACHMENT_SEARCH_MAX_ITEMS. A checkout whose search fails — a missing
 * binary, a non-zero exit, an answer that is not the search document — contributes no items and
 * never fails the whole search; the answer is what the surviving checkouts returned. */

/** The answer shape `runTumwaterPaseo` in ./tumwater-cli.ts resolves, declared here instead of
 * imported: the root `test:gate` compiles test/** — including test/paseo-plugin.test.ts, which
 * imports this file — and importing ./tumwater-cli.js would pull `@getpaseo/plugin/server`, a
 * dependency installed only under paseo-plugin/node_modules, into that compile. The shape is
 * structural, so `run` stays compatible with the real runner. */
type TumwaterAnswer = { ok: true; value: unknown } | { ok: false; message: string };

/** The merged answer's item cap — the same cap src/paseo/paseo-search.ts puts on one checkout's
 * answer (PASEO_SEARCH_MAX_ITEMS), kept as a number here so the merge is the only place that
 * counts. */
export const ATTACHMENT_SEARCH_MAX_ITEMS = 10;

/** One merged item: the fields the CLI emits, as the plugin's modules see them. */
export interface SearchAttachmentItem {
  id: string;
  identifier: string;
  title: string;
  subtitle: string;
  url: string;
  text: string;
  resourceType: string;
}

/** What the handler needs from the outside: the CLI runner and the remembered checkouts. */
export interface AttachmentSearchDeps {
  run: (args: readonly string[]) => Promise<TumwaterAnswer>;
  cwds: () => readonly string[];
}

/** Search every remembered checkout and merge the items under the cap, in checkout order. An
 * answer that is not `{ contract, items }`, an item missing a string field, or a failed search
 * contributes nothing; nothing here throws at the caller. */
export async function searchAttachments(
  input: { query: string },
  deps: AttachmentSearchDeps,
): Promise<{ items: SearchAttachmentItem[] }> {
  const items: SearchAttachmentItem[] = [];
  for (const cwd of deps.cwds()) {
    if (items.length >= ATTACHMENT_SEARCH_MAX_ITEMS) break;
    const answer = await deps.run(["paseo", "search", "--query", input.query, "--cwd", cwd]);
    for (const item of answerItems(answer)) {
      if (items.length >= ATTACHMENT_SEARCH_MAX_ITEMS) break;
      items.push(item);
    }
  }
  return { items };
}

/** The well-formed items of one search answer, or none when the answer failed or is not the
 * search document; every item must carry the string fields the picker reads. */
function answerItems(answer: TumwaterAnswer): SearchAttachmentItem[] {
  if (!answer.ok) return [];
  const value = answer.value as { items?: unknown } | null;
  if (value === null || typeof value !== "object" || !Array.isArray(value["items"])) return [];
  const items: SearchAttachmentItem[] = [];
  for (const entry of value["items"]) {
    if (entry === null || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const id = record["id"];
    const identifier = record["identifier"];
    const title = record["title"];
    const subtitle = record["subtitle"];
    const url = record["url"];
    const text = record["text"];
    const resourceType = record["resourceType"];
    if (
      typeof id !== "string" ||
      typeof identifier !== "string" ||
      typeof title !== "string" ||
      typeof subtitle !== "string" ||
      typeof url !== "string" ||
      typeof text !== "string" ||
      typeof resourceType !== "string"
    )
      continue;
    items.push({ id, identifier, title, subtitle, url, text, resourceType });
  }
  return items;
}
