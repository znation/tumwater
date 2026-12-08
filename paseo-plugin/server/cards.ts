/** The ACP transformer (plans/paseo-plugin.md "Cards", part 7/13): adds the `_meta` field that
 * asks the ACP session to send cards, and maps each `_tumwater/card` notification to a timeline
 * plugin item that Paseo's client renders through the card renderers. */

import type { AcpTransformer, AcpVendorUpdate } from "@getpaseo/plugin/server/acp";
import type { JsonValue } from "@getpaseo/protocol/agent-types";
import { CARD_METHOD } from "../shared/cards.js";

/** The transformer that asks for cards and maps them to timeline items. */
export function createCardTransformer(): AcpTransformer {
  return {
    /** Ask the session to send cards: `_meta["tumwater.cards"] === 1`. */
    sessionOpen(): { metadata: Readonly<Record<string, JsonValue>> } {
      return { metadata: { "tumwater.cards": 1 } };
    },

    /** Map each `_tumwater/card` notification to a timeline plugin item. */
    notification(
      notification: { method: string; params: JsonValue },
    ): AcpVendorUpdate | readonly AcpVendorUpdate[] | null {
      if (notification.method !== CARD_METHOD) return null;

      const params = notification.params as { card?: unknown } | null;
      if (params === null || typeof params !== "object") return null;

      const card = params["card"];
      if (card === null || typeof card !== "object") return null;

      const cardRecord = card as { kind?: unknown; version?: unknown; data?: unknown };
      if (typeof cardRecord["kind"] !== "string") return null;
      if (typeof cardRecord["version"] !== "number") return null;
      if (cardRecord["data"] === undefined) return null;

      const cardId = typeof (card as { id?: unknown })["id"] === "string"
        ? (card as { id: string }).id
        : undefined;
      const item = {
        type: "plugin" as const,
        id: cardId ?? `${cardRecord["kind"]}:${Date.now()}`,
        pluginId: "tumwater",
        kind: cardRecord["kind"],
        version: cardRecord["version"],
        data: cardRecord["data"] as JsonValue,
      };

      return { type: "timeline", item };
    },
  };
}
