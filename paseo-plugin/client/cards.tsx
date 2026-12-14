/** The timeline card renderers (plans/paseo-plugin.md "Cards", part 7/13): one component per
 * card kind, registered with `addTimelineRenderer`. Each reads its data from the item the server
 * transformer produced and draws it in one shared card frame — an icon and a small kind label
 * over the card's line and its details — with every color from the host theme, so the cards read
 * in light and dark themes alike. The question card has an inline Answer field that calls the
 * `tumwater.answer` RPC. */

import { useState, type ReactElement, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc, useAgent, useWorkspace } from "@getpaseo/plugin/client";
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import {
  promptCardLabel,
  runCardStateLabel,
  reviewCardVerdictLabel,
  mergeCardShortSha,
  questionAnswerDisabled,
  questionAnswerRequest,
  stateTone,
  type PanelTone,
} from "./logic.js";
import {
  promptCardDataSchema,
  runCardDataSchema,
  reviewCardDataSchema,
  mergeCardDataSchema,
  teamCardDataSchema,
  questionCardDataSchema,
  tumwaterAnswerContract,
} from "../shared/cards.js";

/** The theme color for a tone; `muted` is the theme's secondary text. */
function toneColor(theme: PluginTheme, tone: PanelTone): string {
  if (tone === "success") return theme.colors.statusSuccess;
  if (tone === "warning") return theme.colors.statusWarning;
  if (tone === "danger") return theme.colors.statusDanger;
  return theme.colors.foregroundMuted;
}

/** The frame every card shares: icon and kind label, an optional status on the right, then the
 * card's body. */
function CardFrame(props: {
  theme: PluginTheme;
  icon: string;
  kind: string;
  status?: { label: string; tone: PanelTone } | undefined;
  children: ReactNode;
}): ReactElement {
  const { colors } = props.theme;
  return (
    <View
      style={{
        marginVertical: 4,
        padding: 12,
        gap: 6,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name={props.icon} size={14} color={colors.foregroundMuted} />
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, fontWeight: "600", flex: 1 }}>
          {props.kind}
        </Text>
        {props.status !== undefined ? (
          <Text style={{ color: toneColor(props.theme, props.status.tone), fontSize: 12, fontWeight: "600" }}>
            {props.status.label}
          </Text>
        ) : null}
      </View>
      {props.children}
    </View>
  );
}

/** The card's main line. */
function Line(props: { theme: PluginTheme; children: ReactNode }): ReactElement {
  return <Text style={{ color: props.theme.colors.foreground, fontSize: 14, lineHeight: 20 }}>{props.children}</Text>;
}

/** A secondary line under the main one. */
function Detail(props: { theme: PluginTheme; tone?: PanelTone; children: ReactNode }): ReactElement {
  const color = props.tone === undefined ? props.theme.colors.foregroundMuted : toneColor(props.theme, props.tone);
  return <Text style={{ color, fontSize: 13, lineHeight: 18 }}>{props.children}</Text>;
}

/** The prompt card: the prompt's progress in its own turn. */
export function PromptCard(props: PluginTimelineItemProps): ReactElement {
  const data = props.item.data as unknown as typeof promptCardDataSchema._output;
  const label = promptCardLabel(data.state, data.position);
  return (
    <CardFrame theme={props.theme} icon="MessageSquare" kind={`Prompt to ${data.role}`} status={{ label, tone: stateTone(data.state) }}>
      {data.source !== undefined && data.run !== undefined ? (
        <Detail theme={props.theme}>
          Picked up by {data.source} run #{data.run}
        </Detail>
      ) : null}
    </CardFrame>
  );
}

/** The run card: one run, updated in place. */
export function RunCard(props: PluginTimelineItemProps): ReactElement {
  const data = props.item.data as unknown as typeof runCardDataSchema._output;
  const stateLabel = runCardStateLabel(data.state);
  return (
    <CardFrame
      theme={props.theme}
      icon="Play"
      kind={`${data.source} run #${data.run}`}
      status={{ label: stateLabel, tone: stateTone(data.state) }}
    >
      {data.summary !== undefined ? <Line theme={props.theme}>{data.summary}</Line> : null}
      {data.error !== undefined ? (
        <Detail theme={props.theme} tone="danger">
          {data.error}
        </Detail>
      ) : null}
      {data.costUsd !== undefined ? <Detail theme={props.theme}>Cost ${data.costUsd.toFixed(2)}</Detail> : null}
    </CardFrame>
  );
}

/** The review card: the collapsed review gate. */
export function ReviewCard(props: PluginTimelineItemProps): ReactElement {
  const data = props.item.data as unknown as typeof reviewCardDataSchema._output;
  const verdictLabel = reviewCardVerdictLabel(data.verdict);
  return (
    <CardFrame
      theme={props.theme}
      icon="ShieldCheck"
      kind="Review"
      status={{ label: verdictLabel, tone: stateTone(data.verdict ?? "in_progress") }}
    >
      {data.reasons.map((reason, i) => (
        <Detail key={i} theme={props.theme}>
          {reason}
        </Detail>
      ))}
    </CardFrame>
  );
}

/** The merge card: a merged change. */
export function MergeCard(props: PluginTimelineItemProps): ReactElement {
  const data = props.item.data as unknown as typeof mergeCardDataSchema._output;
  const shortSha = mergeCardShortSha(data.sha);
  return (
    <CardFrame theme={props.theme} icon="GitMerge" kind={`Merged by ${data.role}`} status={{ label: shortSha, tone: "success" }}>
      {data.summary !== undefined ? <Line theme={props.theme}>{data.summary}</Line> : null}
    </CardFrame>
  );
}

/** The team card: team state changes. */
export function TeamCard(props: PluginTimelineItemProps): ReactElement {
  const data = props.item.data as unknown as typeof teamCardDataSchema._output;
  return (
    <CardFrame theme={props.theme} icon="Users" kind="Team">
      <Line theme={props.theme}>{data.sentence}</Line>
    </CardFrame>
  );
}

/** The question card: an open question with an inline Answer field. The Answer button calls
 * the `tumwater.answer` RPC; the card shows the reply and disables itself once answered. */
export function QuestionCard(props: PluginTimelineItemProps): ReactElement {
  const { theme } = props;
  const { colors } = theme;
  const data = props.item.data as unknown as typeof questionCardDataSchema._output;
  const agent = useAgent(props.agentId);
  // Hooks run unconditionally: an unknown ref reads as null, the same as no agent.
  const workspace = useWorkspace(agent?.workspaceId ?? "");
  const answer = useRpc(tumwaterAnswerContract);
  const [decision, setDecision] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState(null as string | null);

  async function submit() {
    const request = questionAnswerRequest(data.number, decision, workspace);
    if (request === null) return;
    setBusy(true);
    try {
      const result = await answer(request);
      setReply(result.message);
    } catch {
      setReply("The answer call failed. See the plugin's logs.");
    }
    setBusy(false);
  }

  const disabled = questionAnswerDisabled(data.answered, busy, workspace);

  return (
    <CardFrame
      theme={theme}
      icon="CircleHelp"
      kind={`Question #${data.number}${data.asker !== null ? ` from ${data.asker}` : ""}`}
      status={data.answered ? { label: "Answered", tone: "success" } : { label: "Open", tone: "warning" }}
    >
      <Line theme={theme}>{data.title}</Line>
      {data.answered ? null : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 }}>
          <TextInput
            style={{
              flex: 1,
              color: colors.foreground,
              backgroundColor: colors.surface0,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              fontSize: 14,
            }}
            value={decision}
            onChangeText={setDecision}
            placeholder="Your decision"
            placeholderTextColor={colors.foregroundMuted}
            editable={!disabled}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Answer question ${data.number}`}
            disabled={disabled}
            onPress={() => {
              void submit();
            }}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 8,
              backgroundColor: colors.accent,
              opacity: disabled ? 0.5 : 1,
            }}
          >
            <Text style={{ color: colors.accentForeground, fontSize: 14, fontWeight: "600" }}>
              {busy ? "Sending…" : "Answer"}
            </Text>
          </Pressable>
        </View>
      )}
      {reply !== null ? <Detail theme={theme}>{reply}</Detail> : null}
    </CardFrame>
  );
}
