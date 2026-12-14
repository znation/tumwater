/** The timeline card renderers (plans/paseo-plugin.md "Cards", part 7/13): one component per
 * card kind, registered with `addTimelineRenderer`. Each reads its data from the item the server
 * transformer produced. The question card has an inline Answer field that calls the
 * `tumwater.answer` RPC. */

import { useState, type ReactElement } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useRpc, useAgent, useWorkspace } from "@getpaseo/plugin/client";
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import {
  promptCardLabel,
  runCardStateLabel,
  reviewCardVerdictLabel,
  mergeCardShortSha,
  questionAnswerDisabled,
  questionAnswerRequest,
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

/** The prompt card: the prompt's progress in its own turn. */
export function PromptCard(props: PluginTimelineItemProps): ReactElement {
  const data = props.item.data as unknown as typeof promptCardDataSchema._output;
  const label = promptCardLabel(data.state, data.position);
  return (
    <View style={styles.card}>
      <Text style={styles.kind}>prompt</Text>
      <Text style={styles.text}>{label} — {data.role}</Text>
      {data.source !== undefined && data.run !== undefined && (
        <Text style={styles.detail}>{data.source} #{data.run}</Text>
      )}
    </View>
  );
}

/** The run card: one run, updated in place. */
export function RunCard(props: PluginTimelineItemProps): ReactElement {
  const data = props.item.data as unknown as typeof runCardDataSchema._output;
  const stateLabel = runCardStateLabel(data.state);
  return (
    <View style={styles.card}>
      <Text style={styles.kind}>run</Text>
      <Text style={styles.text}>{data.source} #{data.run} — {stateLabel}</Text>
      {data.summary !== undefined && <Text style={styles.detail}>{data.summary}</Text>}
      {data.error !== undefined && <Text style={styles.error}>{data.error}</Text>}
      {data.costUsd !== undefined && (
        <Text style={styles.detail}>${data.costUsd.toFixed(2)}</Text>
      )}
    </View>
  );
}

/** The review card: the collapsed review gate. */
export function ReviewCard(props: PluginTimelineItemProps): ReactElement {
  const data = props.item.data as unknown as typeof reviewCardDataSchema._output;
  const verdictLabel = reviewCardVerdictLabel(data.verdict);
  return (
    <View style={styles.card}>
      <Text style={styles.kind}>review</Text>
      <Text style={styles.text}>{verdictLabel}</Text>
      {data.reasons.length > 0 && (
        <View>
          {data.reasons.map((reason, i) => (
            <Text key={i} style={styles.detail}>{reason}</Text>
          ))}
        </View>
      )}
    </View>
  );
}

/** The merge card: a merged change. */
export function MergeCard(props: PluginTimelineItemProps): ReactElement {
  const data = props.item.data as unknown as typeof mergeCardDataSchema._output;
  const shortSha = mergeCardShortSha(data.sha);
  return (
    <View style={styles.card}>
      <Text style={styles.kind}>merge</Text>
      <Text style={styles.text}>{shortSha} by {data.role}</Text>
      {data.summary !== undefined && <Text style={styles.detail}>{data.summary}</Text>}
    </View>
  );
}

/** The team card: team state changes. */
export function TeamCard(props: PluginTimelineItemProps): ReactElement {
  const data = props.item.data as unknown as typeof teamCardDataSchema._output;
  return (
    <View style={styles.card}>
      <Text style={styles.kind}>team</Text>
      <Text style={styles.text}>{data.sentence}</Text>
    </View>
  );
}

/** The question card: an open question with an inline Answer field. The Answer button calls
 * the `tumwater.answer` RPC; the card shows the reply and disables itself once answered. */
export function QuestionCard(props: PluginTimelineItemProps): ReactElement {
  const data = props.item.data as unknown as typeof questionCardDataSchema._output;
  const agent = useAgent(props.agentId);
  const workspace = agent ? useWorkspace(agent.workspaceId) : null;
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
      setReply("the answer call failed");
    }
    setBusy(false);
  }

  const disabled = questionAnswerDisabled(data.answered, busy, workspace);

  return (
    <View style={styles.card}>
      <Text style={styles.kind}>question #{data.number}</Text>
      <Text style={styles.text}>{data.title}</Text>
      {data.asker !== null && <Text style={styles.detail}>asked by {data.asker}</Text>}
      {data.answered ? (
        <Text style={styles.answered}>answered</Text>
      ) : (
        <View style={styles.answerRow}>
          <TextInput
            style={styles.input}
            value={decision}
            onChangeText={setDecision}
            placeholder="your decision"
            editable={!disabled}
          />
          <Pressable
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => { void submit(); }}
            style={styles.button}
          >
            <Text style={disabled ? styles.buttonDisabled : styles.buttonText}>Answer</Text>
          </Pressable>
        </View>
      )}
      {reply !== null && <Text style={styles.reply}>{reply}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 8,
    marginVertical: 4,
    borderRadius: 6,
    backgroundColor: "rgba(0,0,0,0.05)",
  },
  kind: {
    fontSize: 11,
    fontWeight: "600",
    textTransform: "uppercase",
    opacity: 0.6,
    marginBottom: 2,
  },
  text: {
    fontSize: 14,
  },
  detail: {
    fontSize: 12,
    opacity: 0.7,
    marginTop: 2,
  },
  error: {
    fontSize: 12,
    color: "#e53e3e",
    marginTop: 2,
  },
  answered: {
    fontSize: 12,
    color: "#38a169",
    marginTop: 4,
  },
  answerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 6,
    gap: 6,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.2)",
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 4,
    fontSize: 13,
  },
  button: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    backgroundColor: "#3182ce",
  },
  buttonText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "600",
  },
  buttonDisabled: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 13,
    fontWeight: "600",
  },
  reply: {
    fontSize: 12,
    marginTop: 4,
    fontStyle: "italic",
  },
});
