/** The plugin client entry: part 2 registers nothing here; part 4/13 adds the workspace row
 * badges (plans/paseo-plugin.md "Status at a glance"), part 11b/13 the attachment source whose
 * search answers `tumwater.search` (plans/paseo-plugin.md "Attachments"), Command Center items
 * and the dashboard button arrive with part 5, and the card renderers with part 7
 * (plans/paseo-plugin.md "Series"). Client code is React Native — no DOM, no `node:` imports
 * (plans/paseo-plugin.md "Building it in this repository"). */

import type { PluginClientContext } from "@getpaseo/plugin/client";
import { TumwaterRowBadge } from "./client/badges.js";
import { attachmentSourceDescriptor } from "./shared/attachments.js";

export default function contribute(client: PluginClientContext): () => void {
  client.addAttachmentSource(attachmentSourceDescriptor);
  return client.addWorkspaceRowBadgeItem({
    id: "tumwater",
    title: "Tumwater",
    icon: "users",
    Component: TumwaterRowBadge,
  });
}
