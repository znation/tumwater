/** The plugin client entry: part 2 registers nothing here; part 4/13 adds the workspace row
 * badges and part 5b/13 the team panel plus its Command Center item (plans/paseo-plugin.md
 * "Status at a glance"), part 11b/13 the attachment source whose search answers
 * `tumwater.search` (plans/paseo-plugin.md "Attachments"), and the card renderers arrive with
 * part 7 (plans/paseo-plugin.md "Series"). Client code is React Native — no DOM, no `node:`
 * imports (plans/paseo-plugin.md "Building it in this repository"). */

import type { PluginClientContext } from "@getpaseo/plugin/client";
import { TumwaterRowBadge } from "./client/badges.js";
import { TumwaterTeamPanel } from "./client/team-panel.js";
import { attachmentSourceDescriptor } from "./shared/attachments.js";

/** The team panel's id: the Command Center item opens it by this name. */
const TEAM_PANEL_ID = "tumwater-team";

export default function contribute(client: PluginClientContext): () => void {
  client.addAttachmentSource(attachmentSourceDescriptor);
  const unregisters = [
    client.addWorkspaceRowBadgeItem({
      id: "tumwater",
      title: "Tumwater",
      icon: "users",
      Component: TumwaterRowBadge,
    }),
    client.addWorkspacePanel({
      id: TEAM_PANEL_ID,
      title: "Tumwater team",
      icon: "users",
      Component: TumwaterTeamPanel,
    }),
    client.addCommandCenterItem({
      id: "tumwater-team-open",
      title: "Tumwater team",
      icon: "users",
      context: "workspace",
      onSelect: (context) => {
        context.openPanel(TEAM_PANEL_ID);
      },
    }),
  ];
  return () => {
    for (const unregister of unregisters) unregister();
  };
}
