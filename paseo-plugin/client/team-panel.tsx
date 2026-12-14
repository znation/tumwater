/** The team panel (plans/paseo-plugin.md "Status at a glance", part 5b/13): a workspace panel
 * where the design's controls actually meet the SDK — the status query the badges share, one
 * `tumwater.control` call per row, `useToast` feedback for every answer, a `Modal` confirmation
 * before Stop, and `navigation.openBrowser` (Electron-only) for the dashboard row. The status
 * query reuses the badges' query key, so one refetch feeds both; after an action the badges
 * catch up on the next refetch, the way the design names. A checkout whose state is `none`
 * renders one line instead of the rows, because the Command Center item that opens this panel
 * has no visibility gate. */

import { useMemo, useState, type ReactElement } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRpc, useWorkspace, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { TEAM_CONTROL_ACTIONS, tumwaterControlContract, type TeamControlAction } from "../shared/control.js";
import { tumwaterStatusContract } from "../shared/status.js";
import { findStatusRow } from "./logic.js";

/** The refetch period the badges use: one status call per row every 10 s. */
const REFRESH_MS = 10_000;

/** The row each control action draws, in menu order. */
const ROW_LABELS: Record<TeamControlAction, string> = {
  pause: "Pause team",
  resume: "Resume team",
  wake: "Wake all roles",
  stop: "Stop team",
  "test-notify": "Send a test notification",
};

/** One panel row: a pressable label. */
function TeamRow(props: { label: string; disabled?: boolean; onPress(): void }): ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.disabled === true}
      onPress={props.onPress}
      style={styles.row}
    >
      <Text style={props.disabled === true ? styles.labelDisabled : styles.label}>{props.label}</Text>
    </Pressable>
  );
}

/** The workspace's team controls, or the `none` line when this checkout holds no team. */
export function TumwaterTeamPanel(props: PluginWorkspacePanelProps): ReactElement {
  const workspace = useWorkspace(props.workspaceId);
  const control = useRpc(tumwaterControlContract);
  const status = useRpc(tumwaterStatusContract);
  const toast = useToast();
  const [busy, setBusy] = useState<TeamControlAction | null>(null);
  const [confirmingStop, setConfirmingStop] = useState(false);
  const directory = workspace?.directory ?? null;
  const cwds = useMemo(() => (directory === null ? [] : [directory]), [directory]);
  const statusQuery = useQuery({
    queryKey: ["tumwater", "status", cwds],
    queryFn: async () => (cwds.length === 0 ? { rows: [] } : await status({ cwds })),
    refetchInterval: REFRESH_MS,
  });
  const row =
    directory === null || statusQuery.data === undefined
      ? undefined
      : findStatusRow(statusQuery.data.rows, directory);

  async function runAction(action: TeamControlAction) {
    if (directory === null) return;
    setBusy(action);
    try {
      const answer = await control({ cwd: directory, action });
      if (answer.ok) toast.show(answer.message);
      else toast.error(answer.message);
    } catch {
      toast.error("the team control call failed");
    }
    setBusy(null);
  }

  if (directory === null || row === undefined) return <View />;
  if (row.state === "none") return <Text style={styles.none}>no team on this checkout</Text>;

  const openBrowser = props.navigation?.openBrowser;
  const dashboardUrl = row.dashboardUrl;
  return (
    <View>
      {TEAM_CONTROL_ACTIONS.map((action) => (
        <TeamRow
          key={action}
          label={ROW_LABELS[action]}
          disabled={busy !== null}
          onPress={() => {
            if (action === "stop") setConfirmingStop(true);
            else void runAction(action);
          }}
        />
      ))}
      {openBrowser !== undefined && dashboardUrl !== null ? (
        <TeamRow
          label="Open dashboard"
          onPress={() => openBrowser({ url: dashboardUrl, workspaceId: props.workspaceId })}
        />
      ) : null}
      <Modal title="Stop the team?" open={confirmingStop} onOpenChange={setConfirmingStop}>
        <Modal.Content>
          <Text>The team finishes current work, then stops — the same path as Ctrl+C.</Text>
          <View style={styles.buttons}>
            <TeamRow label="Cancel" onPress={() => setConfirmingStop(false)} />
            <TeamRow
              label="Stop team"
              onPress={() => {
                setConfirmingStop(false);
                void runAction("stop");
              }}
            />
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: 10 },
  label: { fontSize: 15 },
  labelDisabled: { fontSize: 15, opacity: 0.5 },
  buttons: { flexDirection: "row", gap: 24 },
  none: { paddingVertical: 10 },
});
