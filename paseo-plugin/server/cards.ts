/** The ACP transformer (plans/paseo-plugin.md "Cards", part 7/13): adds the `_meta` field that
 * asks the ACP session to send cards, and maps each `_tumwater/card` notification to a timeline
 * plugin item that Paseo's client renders through the card renderers. The pure half — the ask's
 * metadata and the notification mapping — lives in `shared/card-map.ts` (SDK- and zod-free, so
 * the root suite drives it); this shell supplies the SDK types, the card method name, and the
 * data's `JsonValue` cast. */

import type { AcpTransformer, AcpVendorUpdate } from "@getpaseo/plugin/server/acp";
import type { JsonValue } from "@getpaseo/protocol/agent-types";
import { CARD_METHOD } from "../shared/cards.js";
import { CARD_REQUEST_METADATA, mapCardTimelineUpdate } from "../shared/card-map.js";

/** The transformer that asks for cards and maps them to timeline items. */
export function createCardTransformer(): AcpTransformer {
  return {
    /** Ask the session to send cards: `_meta["tumwater.cards"] === 1`. */
    sessionOpen(): { metadata: Readonly<Record<string, JsonValue>> } {
      return { metadata: CARD_REQUEST_METADATA };
    },

    /** Map each `_tumwater/card` notification to a timeline plugin item. */
    notification(
      notification: { method: string; params: JsonValue },
    ): AcpVendorUpdate | readonly AcpVendorUpdate[] | null {
      const update = mapCardTimelineUpdate(
        notification.method,
        CARD_METHOD,
        notification.params,
        Date.now,
      );
      if (update === null) return null;
      return { ...update, item: { ...update.item, data: update.item.data as JsonValue } };
    },
  };
}
