/** The pure half of the ACP card transformer (plans/paseo-plugin.md "Cards", part 7/13): the
 * `_meta` ask that makes a session send cards, and the `_tumwater/card` notification mapping
 * the SDK shell in paseo-plugin/server/cards.ts delegates to. Every guard arm and both id
 * forms are driven here without the SDK; the method literal is the wire name the producer
 * (src/acp/acp-cards.ts) sends, and the item shape is the SDK's plugin timeline item the
 * client renders. */

import test from "node:test";
import assert from "node:assert/strict";
import {
  CARD_REQUEST_METADATA,
  mapCardNotification,
  mapCardTimelineUpdate,
} from "../paseo-plugin/shared/card-map.js";

/** The wire method the producer's card sink emits (src/acp/acp-cards.ts's CARD_METHOD). */
const CARD_METHOD = "_tumwater/card";

/** A fixed clock for the fallback id, so no test depends on the wall clock. */
const NOW = 1733600000000;
const now = () => NOW;

/** One notification's params: the producer sends `{ sessionId, card }`; the mapper reads
 * only the card. */
function paramsFor(card: Record<string, unknown>): Record<string, unknown> {
  return { sessionId: "s1", card };
}

test("the session-open ask is `_meta[\"tumwater.cards\"] === 1`", () => {
  assert.deepEqual(CARD_REQUEST_METADATA, { "tumwater.cards": 1 });
});

test("a notification for another method maps to null", () => {
  assert.equal(mapCardNotification("session/update", CARD_METHOD, paramsFor({}), now), null);
});

test("null or non-object params map to null", () => {
  assert.equal(mapCardNotification(CARD_METHOD, CARD_METHOD, null, now), null);
  assert.equal(mapCardNotification(CARD_METHOD, CARD_METHOD, "card", now), null);
});

test("a missing, null, or non-object card maps to null", () => {
  assert.equal(mapCardNotification(CARD_METHOD, CARD_METHOD, {}, now), null);
  assert.equal(mapCardNotification(CARD_METHOD, CARD_METHOD, { card: null }, now), null);
  assert.equal(mapCardNotification(CARD_METHOD, CARD_METHOD, { card: 7 }, now), null);
});

test("a card without a string kind or a numeric version maps to null", () => {
  const ok = { version: 1, data: { text: "hi" } };
  assert.equal(mapCardNotification(CARD_METHOD, CARD_METHOD, paramsFor({ ...ok }), now), null);
  assert.equal(
    mapCardNotification(CARD_METHOD, CARD_METHOD, paramsFor({ kind: "k", version: "1", data: {} }), now),
    null,
  );
});

test("a card whose data is undefined maps to null; an explicit null payload is a card", () => {
  assert.equal(
    mapCardNotification(CARD_METHOD, CARD_METHOD, paramsFor({ kind: "k", version: 1 }), now),
    null,
  );
  const item = mapCardNotification(CARD_METHOD, CARD_METHOD, paramsFor({ kind: "k", version: 1, data: null }), now);
  assert.equal(item?.data, null);
});

test("a well-formed card maps to the tumwater plugin timeline item with its own id", () => {
  const item = mapCardNotification(
    CARD_METHOD,
    CARD_METHOD,
    paramsFor({ id: "card-9", kind: "tumwater-run", version: 2, data: { state: "running" } }),
    now,
  );
  assert.deepEqual(item, {
    type: "plugin",
    id: "card-9",
    pluginId: "tumwater",
    kind: "tumwater-run",
    version: 2,
    data: { state: "running" },
  });
});

test("a card without a string id gets the kind:now fallback id", () => {
  const noId = mapCardNotification(
    CARD_METHOD,
    CARD_METHOD,
    paramsFor({ kind: "tumwater-run", version: 1, data: 0 }),
    now,
  );
  assert.equal(noId?.id, `tumwater-run:${NOW}`);
  const numericId = mapCardNotification(CARD_METHOD, CARD_METHOD, paramsFor({ id: 4, kind: "k", version: 1, data: 0 }), now);
  assert.equal(numericId?.id, `k:${NOW}`);
});

test("the timeline envelope wraps the item whole: the SDK update shape the client reads", () => {
  const update = mapCardTimelineUpdate(
    CARD_METHOD,
    CARD_METHOD,
    paramsFor({ id: "card-9", kind: "tumwater-run", version: 2, data: { state: "running" } }),
    now,
  );
  assert.deepEqual(update, {
    type: "timeline",
    item: {
      type: "plugin",
      id: "card-9",
      pluginId: "tumwater",
      kind: "tumwater-run",
      version: 2,
      data: { state: "running" },
    },
  });
});

test("the envelope's idless card keeps the kind:now fallback inside the wrapper", () => {
  const update = mapCardTimelineUpdate(
    CARD_METHOD,
    CARD_METHOD,
    paramsFor({ kind: "tumwater-run", version: 1, data: null }),
    now,
  );
  assert.deepEqual(update?.item, {
    type: "plugin",
    id: `tumwater-run:${NOW}`,
    pluginId: "tumwater",
    kind: "tumwater-run",
    version: 1,
    data: null,
  });
});

test("every null arm of the mapping nulls the envelope too, never a half-built one", () => {
  for (const [method, params] of [
    ["session/update", paramsFor({ kind: "k", version: 1, data: 0 })],
    [CARD_METHOD, null],
    [CARD_METHOD, { card: 7 }],
    [CARD_METHOD, paramsFor({ kind: "k", version: 1 })],
  ] as const) {
    assert.equal(mapCardTimelineUpdate(method, CARD_METHOD, params, now), null);
  }
});
