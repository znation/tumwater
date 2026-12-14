/** The ACP card transformer shell EXECUTED (paseo-plugin/server/cards.ts): what
 * `createCardTransformer()` hands the ACP session — the `_meta` ask that makes the session
 * send cards on open, and the mapping of one `_tumwater/card` notification to the timeline
 * plugin item Paseo's client renders. The pure mapping half is pinned in
 * test/paseo-plugin-card-map.test.ts and the tool/card lists are pinned as text in
 * test/paseo-plugin.test.ts, but nothing there runs this shell: if `sessionOpen` dropped the
 * ask or the notification forwarded the wrong method, cards would silently stop rendering in
 * Paseo with every other check still green.
 *
 * Loading the plugin's TS source needs the shared helper's redirects (zod and @getpaseo/*
 * resolve from paseo-plugin/node_modules) — server/cards.ts reaches shared/cards.ts, which
 * imports both at runtime. It also needs a resolution the type stripper will not do for us:
 * server/cards.ts imports its siblings through relative .js specifiers, and node's type
 * stripping resolves exact files — a .js specifier does not fall back to an existing .ts —
 * so this file registers a fallback mapping relative .js specifiers to their .ts siblings.
 * The fallback is inert wherever the .js target exists (the compiled dist imports keep
 * resolving as they always did) and passes every other specifier through untouched, so it
 * composes with the helper's redirects rather than replacing them. Where the plugin's deps
 * are absent or node cannot strip types, the tests skip on `pluginSchemaSkip` instead of
 * failing.
 *
 * Expected values come from the contracts, not from running the code: the ask is the shell's
 * own doc comment (`_meta["tumwater.cards"] === 1`); the card method is the producer's own
 * constant, src/acp/acp-cards.ts's `CARD_METHOD`; the timeline envelope `{ type: "timeline",
 * item }` and the item's fields are shared/card-map.ts's documented update shape. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerHooks } from "node:module";
import { loadPluginSource, pluginSchemaSkip } from "./helpers/plugin-schema-source.js";
import { CARD_METHOD } from "../src/acp/acp-cards.js";

/** Map relative .js specifiers to their .ts siblings when the .js target does not exist —
 * the one resolution node's type stripping does not do for TypeScript sources. Registered
 * after the helper's import, so this hook runs first in the chain and anything it does not
 * claim (zod, @getpaseo/*, bare and built-in specifiers, every dist-based import) falls
 * through to the helper's redirects unchanged. */
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.endsWith(".js") &&
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      typeof context.parentURL === "string" &&
      context.parentURL.startsWith("file:")
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const tsSibling = path.resolve(parentDir, `${specifier.slice(0, -".js".length)}.ts`);
      if (!fs.existsSync(path.resolve(parentDir, specifier)) && fs.existsSync(tsSibling))
        return nextResolve(`${specifier.slice(0, -".js".length)}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

/** The shape the tests execute, typed by hand: the loader's specifier is computed, so tsc
 * types the module `any`. */
interface CardTransformer {
  sessionOpen(): { metadata: Readonly<Record<string, unknown>> };
  notification(notification: { method: string; params: unknown }): unknown;
}
interface CardsModule {
  createCardTransformer(): CardTransformer;
}

const cardsModule = await loadPluginSource<CardsModule>("server/cards.ts");

test("the transformer's sessionOpen asks the ACP session to send cards", { skip: pluginSchemaSkip }, () => {
  const transformer = cardsModule?.createCardTransformer();
  // The shell's own contract: `_meta["tumwater.cards"] === 1` on session open.
  assert.deepEqual(transformer?.sessionOpen(), { metadata: { "tumwater.cards": 1 } });
});

test("the transformer maps the producer's card notification to the timeline item", { skip: pluginSchemaSkip }, () => {
  const transformer = cardsModule?.createCardTransformer();
  // A well-formed card as the producer's `_tumwater/card` sink sends it: a string id, so the
  // mapped item's id is the card's own, and a data payload the shell passes through as-is.
  const update = transformer?.notification({
    method: CARD_METHOD,
    params: { card: { kind: "team", version: 1, id: "card-7", data: { state: "running" } } },
  });
  assert.deepEqual(update, {
    type: "timeline",
    item: {
      type: "plugin",
      id: "card-7",
      pluginId: "tumwater",
      kind: "team",
      version: 1,
      data: { state: "running" },
    },
  });
});

test("the transformer returns null for a notification that is not the card method", { skip: pluginSchemaSkip }, () => {
  const transformer = cardsModule?.createCardTransformer();
  // Card-shaped params on another method still map to nothing: the method is the gate, so the
  // shell must forward the notification's own method, not decide from the payload.
  assert.equal(
    transformer?.notification({ method: "session/update", params: { card: { kind: "team", version: 1, id: "x", data: {} } } }),
    null,
  );
});
