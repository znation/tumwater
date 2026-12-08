/** The `tumwater.search` RPC contract and the attachment source descriptor (plans/paseo-plugin.md
 * "Attachments", part 11b/13): the client registers one attachment source whose `search` names
 * this RPC; the server (server/attachments.ts) answers it with `tumwater paseo search` over the
 * remembered checkouts. The item schema mirrors the `SearchItem` the CLI emits
 * (src/paseo/paseo-search.ts); test/paseo-plugin.test.ts reads this file as text and pins the
 * schema's top-level keys to the fields src/paseo emits, so the two cannot drift. The convention
 * that keeps that check working: the item schema's top-level keys sit one per line at exactly two
 * spaces of indent. */

import { z } from "zod";
import { defineRpc } from "@getpaseo/plugin";

/** One search hit as the attachment picker reads it, mirroring `SearchItem` in
 * src/paseo/paseo-search.ts. The SDK re-validates it as `PluginAttachmentItem` on the wire. */
export const searchItemSchema = z.object({
  id: z.string(),
  identifier: z.string(),
  title: z.string(),
  subtitle: z.string(),
  url: z.string(),
  text: z.string(),
  resourceType: z.string(),
});

/** One search item, as the plugin's modules see it. */
export type SearchAttachmentItem = z.infer<typeof searchItemSchema>;

/** The RPC: `{ query }` in, the merged `{ items }` out — at most ten across every checkout. */
export const tumwaterSearchContract = defineRpc({
  name: "tumwater.search",
  input: z.object({ query: z.string() }),
  output: z.object({ items: z.array(searchItemSchema) }),
});

/** The attachment source the client registers: search runs the `tumwater.search` RPC above, and
 * Paseo fills the composer with the answer's items. */
export const attachmentSourceDescriptor = {
  id: "tumwater",
  title: "Tumwater",
  icon: "history",
  pickerTitle: "Attach from Tumwater",
  searchPlaceholder: "Search runs, plans, bugs and questions",
  search: tumwaterSearchContract,
} as const;
