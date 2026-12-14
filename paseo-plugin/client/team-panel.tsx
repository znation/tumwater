/** The team panel (plans/paseo-plugin.md "Status at a glance", part 5b/13): a workspace panel
 * that shows the checkout's team at a glance and runs its controls. A status card on top — the
 * team state as a headline, the branch, open questions, main's health and today's spend against
 * the cap — then the controls the state allows, drawn with Paseo's own settings rows so the panel
 * reads like the rest of the app, and the dashboard link. The status query reuses the badges'
 * query key, so one refetch feeds both and an action shows in both on the next refetch. Every
 * color comes from the host theme (plain RN text is black and vanishes in dark themes); the
 * decisions — which headline, which controls, the meter's tone — live in logic.ts and are tested
 * there. A checkout whose state is `none` still renders its headline, because the Command Center
 * item that opens this panel has no visibility gate. */

import { useMemo, useState, type ReactElement } from "react";
import { Pressable, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc, useWorkspace, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import {
  Icon,
  Loading,
  Modal,
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsSection,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { tumwaterControlContract, type TeamControlAction } from "../shared/control.js";
import { tumwaterStatusContract, type StatusRow } from "../shared/status.js";
import { findStatusRow, formatUsd, panelActions, spendMeter, teamHeadline, type PanelTone } from "./logic.js";

/** The refetch period the badges use: one status call per row every 10 s. */
const REFRESH_MS = 10_000;

/** Each control's settings row: what it is, what it does, and its button. */
const CONTROL_ROWS: Record<TeamControlAction, { label: string; hint: string; button: string }> = {
  pause: { label: "Pause the team", hint: "Roles finish their current run, then wait.", button: "Pause" },
  resume: { label: "Resume the team", hint: "Roles pick up work again.", button: "Resume" },
  wake: { label: "Wake all roles", hint: "Start every role's next run now instead of waiting.", button: "Wake" },
  stop: { label: "Stop the team", hint: "Finish current work, then stop — the same path as Ctrl+C.", button: "Stop…" },
  "test-notify": {
    label: "Test notification",
    hint: "Send one notification through Paseo to check they reach you.",
    button: "Send",
  },
};

/** The theme color for a tone. */
function toneColor(theme: PluginTheme, tone: PanelTone): string {
  switch (tone) {
    case "success":
      return theme.colors.statusSuccess;
    case "warning":
      return theme.colors.statusWarning;
    case "danger":
      return theme.colors.statusDanger;
    default:
      return theme.colors.foregroundMuted;
  }
}

/** One fact in the status card's stat row: a small muted label over a value. */
function Stat(props: { theme: PluginTheme; label: string; value: string; tone?: PanelTone; children?: ReactElement }) {
  const { colors } = props.theme;
  return (
    <View style={{ flexGrow: 1, flexBasis: 140, gap: 4 }}>
      <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{props.label}</Text>
      <Text
        style={{
          color: props.tone === undefined ? colors.foreground : toneColor(props.theme, props.tone),
          fontSize: 15,
          fontWeight: "600",
        }}
      >
        {props.value}
      </Text>
      {props.children}
    </View>
  );
}

/** The status card: the headline with its icon, the branch, then questions, main and spend. */
function StatusCard(props: { theme: PluginTheme; row: StatusRow; compact: boolean }): ReactElement {
  const { theme, row } = props;
  const { colors } = theme;
  const headline = teamHeadline(row);
  const meter = spendMeter(row.budget.spentUsd, row.budget.capUsd);
  const accent = toneColor(theme, headline.tone);
  const teamHere = row.state === "running" || row.state === "restarting";
  return (
    <View
      style={{
        backgroundColor: colors.surface1,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: 12,
        padding: props.compact ? 16 : 20,
        gap: 16,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: colors.surface2,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name={headline.icon} size={18} color={accent} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: colors.foreground, fontSize: 17, fontWeight: "600" }}>{headline.title}</Text>
          <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 18 }}>{headline.detail}</Text>
        </View>
        {row.branch !== null ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              paddingHorizontal: 8,
              paddingVertical: 4,
              borderRadius: 6,
              backgroundColor: colors.surface2,
            }}
          >
            <Icon name="GitBranch" size={12} color={colors.foregroundMuted} />
            <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{row.branch}</Text>
          </View>
        ) : null}
      </View>
      {teamHere ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
          <Stat
            theme={theme}
            label="Open questions"
            value={row.questions === 0 ? "None" : String(row.questions)}
            tone={row.questions === 0 ? undefined : "warning"}
          />
          <Stat
            theme={theme}
            label="Main"
            value={row.mainRed ? "Failing checks" : "Passing"}
            tone={row.mainRed ? "danger" : "success"}
          />
          <Stat
            theme={theme}
            label="Spend today"
            value={
              row.budget.capUsd > 0
                ? `${formatUsd(row.budget.spentUsd)} of ${formatUsd(row.budget.capUsd)}`
                : formatUsd(row.budget.spentUsd)
            }
          >
            {row.budget.capUsd > 0 ? (
              <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.surface2, overflow: "hidden" }}>
                <View
                  style={{
                    height: 4,
                    width: `${Math.max(meter.share * 100, meter.share > 0 ? 2 : 0)}%`,
                    backgroundColor: toneColor(theme, meter.tone),
                  }}
                />
              </View>
            ) : undefined}
          </Stat>
        </View>
      ) : null}
    </View>
  );
}

/** The workspace's team: its status card, the controls its state allows, the dashboard. */
export function TumwaterTeamPanel(props: PluginWorkspacePanelProps): ReactElement {
  const { theme, layout } = props;
  const { colors } = theme;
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
      if (answer.ok) toast.show(answer.message, { variant: "success" });
      else toast.error(answer.message);
    } catch {
      toast.error("The team control call failed. See the plugin's logs.");
    }
    setBusy(null);
    void statusQuery.refetch();
  }

  const padding = layout.compact ? 16 : 24;
  const screen = { flex: 1, backgroundColor: colors.surface0 } as const;

  if (statusQuery.isPending || workspace === null) return <Loading />;
  if (row === undefined) {
    return (
      <View style={[screen, { padding, gap: 8, alignItems: "center", justifyContent: "center" }]}>
        <Icon name="CloudOff" size={24} color={colors.foregroundMuted} />
        <Text style={{ color: colors.foreground, fontSize: 15, fontWeight: "600" }}>
          Can't read this team's status
        </Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 13, textAlign: "center", maxWidth: 360 }}>
          tumwater did not answer for this workspace. Check that it is installed on the daemon's
          host and see the plugin's logs.
        </Text>
        <Pressable accessibilityRole="button" onPress={() => void statusQuery.refetch()} style={{ paddingTop: 8 }}>
          <Text style={{ color: colors.accent, fontSize: 14, fontWeight: "600" }}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  const actions = panelActions(row);
  const openBrowser = props.navigation?.openBrowser;
  const dashboardUrl = row.dashboardUrl;
  return (
    <ScrollView style={screen} contentContainerStyle={{ padding, gap: 24, maxWidth: 760, width: "100%" }}>
      <StatusCard theme={theme} row={row} compact={layout.compact} />
      {actions.length > 0 ? (
        <SettingsSection title="Controls">
          <SettingsCard>
            {actions.map((action) => (
              <SettingsAction
                key={action}
                label={CONTROL_ROWS[action].label}
                hint={CONTROL_ROWS[action].hint}
                actionLabel={busy === action ? "Working…" : CONTROL_ROWS[action].button}
                disabled={busy !== null}
                onPress={() => {
                  if (action === "stop") setConfirmingStop(true);
                  else void runAction(action);
                }}
              />
            ))}
          </SettingsCard>
        </SettingsSection>
      ) : null}
      {openBrowser !== undefined && dashboardUrl !== null ? (
        <SettingsSection title="Dashboard">
          <SettingsCard>
            <SettingsAction
              label="Open the dashboard"
              hint={`Runs, reviews, questions and spend in full, at ${dashboardUrl}`}
              actionLabel="Open"
              onPress={() => openBrowser({ url: dashboardUrl, workspaceId: props.workspaceId })}
            />
          </SettingsCard>
        </SettingsSection>
      ) : null}
      <Modal title="Stop the team?" open={confirmingStop} onOpenChange={setConfirmingStop}>
        <Modal.Content>
          <Text style={{ color: colors.foreground, fontSize: 14, lineHeight: 20 }}>
            Every role finishes its current run, then the team stops. Nothing in flight is lost; start
            it again with tumwater start or from a Tumwater agent.
          </Text>
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 12 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setConfirmingStop(false)}
              style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.surface2 }}
            >
              <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setConfirmingStop(false);
                void runAction("stop");
              }}
              style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.statusDanger }}
            >
              <Text style={{ color: colors.accentForeground, fontSize: 14, fontWeight: "600" }}>Stop team</Text>
            </Pressable>
          </View>
        </Modal.Content>
      </Modal>
    </ScrollView>
  );
}
