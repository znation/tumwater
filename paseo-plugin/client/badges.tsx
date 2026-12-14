/** The workspace row badges (plans/paseo-plugin.md "Status at a glance", part 4/13): under each
 * workspace's title in the sidebar, the badges tumwater computed for its checkout — team state,
 * red main, open questions, spend. One React Query per row keyed on that row's workspace
 * directory, refetched every 10 s: the SDK 0.18.2 exposes workspace directories only through
 * the per-reference snapshot hooks (`useWorkspaces` returns refs, and no all-snapshots export
 * exists), so the design's single query over every workspace's directories is not buildable
 * without a hook in a loop — each row polls its own directory, and the RPC still takes many
 * cwds for callers that have them (the usage source does). A row with state `none` renders
 * nothing. */

import { useMemo, type ReactElement } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useRpc,
  useWorkspace,
  type PluginWorkspaceRowBadgeItemProps,
} from "@getpaseo/plugin/client";
import { WorkspaceRowBadge } from "@getpaseo/plugin/client/ui";
import { tumwaterStatusContract } from "../shared/status.js";
import { findStatusRow, lucideName, statusRowDrawsBadges } from "./logic.js";

/** The refetch period the design names: one status call per row every 10 s. */
const REFRESH_MS = 10_000;

/** One workspace row's tumwater badges: its checkout's status row, rendered as the SDK's
 * `WorkspaceRowBadge` line, or nothing while loading, on failure, and for `none`. */
export function TumwaterRowBadge(props: PluginWorkspaceRowBadgeItemProps): ReactElement | null {
  const workspace = useWorkspace(props.workspaceId);
  const invoke = useRpc(tumwaterStatusContract);
  const directory = workspace?.directory ?? null;
  const cwds = useMemo(() => (directory === null ? [] : [directory]), [directory]);
  const status = useQuery({
    queryKey: ["tumwater", "status", cwds],
    queryFn: async () => (cwds.length === 0 ? { rows: [] } : await invoke({ cwds })),
    refetchInterval: REFRESH_MS,
  });
  if (directory === null || status.data === undefined) return null;
  const row = findStatusRow(status.data.rows, directory);
  if (!statusRowDrawsBadges(row)) return null;
  return (
    <>
      {row.badges.map((badge, index) => (
        <WorkspaceRowBadge
          key={`${badge.icon}:${index}`}
          icon={lucideName(badge.icon)}
          label={badge.label}
          tone={badge.tone}
          accessibilityLabel={badge.accessibilityLabel}
        />
      ))}
    </>
  );
}
