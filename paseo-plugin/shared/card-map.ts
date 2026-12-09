/** The pure half of the ACP card transformer (plans/paseo-plugin.md "Cards", part 7/13): the
 * `_meta` ask that makes an ACP session send cards, and the mapping of one `_tumwater/card`
 * notification to the timeline plugin item Paseo's client renders. The SDK shell in
 * server/cards.ts stays thin — this module touches neither the SDK nor zod, so the root suite
 * drives it the way status-rows, usage-report and tumwater-answer are driven. */

/** The extension metadata the transformer sends on session open: it asks the ACP session to
 * send cards (`_meta["tumwater.cards"] === 1`). */
export const CARD_REQUEST_METADATA: Readonly<Record<string, number>> = { "tumwater.cards": 1 };

/** One well-formed card notification mapped to the plugin timeline item the client renders. */
export type CardPluginItem = {
  type: "plugin";
  /** The card's own id, or `kind:now` when the card carries no string `id`. */
  id: string;
  pluginId: "tumwater";
  kind: string;
  version: number;
  /** The card's payload, checked only for presence here; its JSON shape is the schema's. */
  data: unknown;
};

/** Map one ACP notification to the plugin timeline item, or null when it is not a well-formed
 * card: another method, null or non-object params, a missing or non-object `card`, a card
 * without a string `kind`, a numeric `version`, or `data` that is `undefined` (an explicit
 * `null` payload is a card). `now` stamps the fallback id (`kind:now`) for cards without a
 * string `id`. The producer is src/acp/acp-cards.ts's `_tumwater/card` sink; the caller passes
 * its `CARD_METHOD`. */
export function mapCardNotification(
  method: string,
  cardMethod: string,
  params: unknown,
  now: () => number,
): CardPluginItem | null {
  if (method !== cardMethod) return null;
  const paramsRecord = params as { card?: unknown } | null;
  if (paramsRecord === null || typeof paramsRecord !== "object") return null;
  const card = paramsRecord["card"];
  if (card === null || typeof card !== "object") return null;
  const cardRecord = card as { kind?: unknown; version?: unknown; data?: unknown; id?: unknown };
  if (typeof cardRecord["kind"] !== "string") return null;
  if (typeof cardRecord["version"] !== "number") return null;
  if (cardRecord["data"] === undefined) return null;
  const cardId = typeof cardRecord["id"] === "string" ? cardRecord["id"] : undefined;
  return {
    type: "plugin",
    id: cardId ?? `${cardRecord["kind"]}:${now()}`,
    pluginId: "tumwater",
    kind: cardRecord["kind"],
    version: cardRecord["version"],
    data: cardRecord["data"],
  };
}

/** One timeline plugin item's envelope: the SDK update shape Paseo's client reads
 * (`{ type: "timeline", item }`), built here so the envelope is pinned without the SDK. */
export type CardTimelineUpdate = { type: "timeline"; item: CardPluginItem };

/** Map one ACP notification straight to the timeline update the SDK shell returns: the
 * envelope around `mapCardNotification`'s item, or null on any of that function's null arms.
 * The shell in server/cards.ts adds only the `data` JsonValue cast. */
export function mapCardTimelineUpdate(
  method: string,
  cardMethod: string,
  params: unknown,
  now: () => number,
): CardTimelineUpdate | null {
  const item = mapCardNotification(method, cardMethod, params, now);
  if (item === null) return null;
  return { type: "timeline", item };
}
