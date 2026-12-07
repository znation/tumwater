/** The `session/update` payload builders the ACP parts share (plans/paseo-acp.md fact 2 and
 * fact 8: every update translates into a Paseo timeline event whether or not a turn is open).
 * Part 4a sends the agent message and the session info update; part 4b's feed and part 5's
 * streamed run build on the mode, config, tool-call and tool-call-update shapes pinned here,
 * so one vocabulary carries the wire and no part hand-rolls a payload the next must match. */

/** One agent text chunk: the timeline card's body. */
export function agentMessageChunk(text: string): {
  sessionUpdate: "agent_message_chunk";
  content: { type: "text"; text: string };
} {
  return { sessionUpdate: "agent_message_chunk", content: { type: "text", text } };
}

/** The session's own frame changes (fact 8: Paseo renders the title). */
export function sessionInfoUpdate(fields: { title?: string }): {
  sessionUpdate: "session_info_update";
  title?: string;
} {
  return { sessionUpdate: "session_info_update", ...fields };
}

/** The mode picker's current id moved (part 4b sends it when liveness or the pause marker
 * changes, whoever made the change). */
export function currentModeUpdate(currentModeId: string): {
  sessionUpdate: "current_mode_update";
  currentModeId: string;
} {
  return { sessionUpdate: "current_mode_update", currentModeId };
}

/** One config option's value moved (part 4b answers `session/set_config_option` with it). */
export function configOptionUpdate(configOptions: unknown[]): {
  sessionUpdate: "config_option_update";
  configOptions: unknown[];
} {
  return { sessionUpdate: "config_option_update", configOptions };
}

/** The command table's current offer (part 6): sent at session open and whenever a command
 * changes which names the session answers. */
export function availableCommandsUpdate(commands: { name: string; description: string; inputHint: string }[]): {
  sessionUpdate: "available_commands_update";
  availableCommands: { name: string; description: string; inputHint: string }[];
} {
  return { sessionUpdate: "available_commands_update", availableCommands: commands };
}

/** The tool-call kinds a standard card renders (fact 9); anything else shows raw input/output. */
export type ToolCallKind = "execute" | "read" | "edit" | "search" | "fetch" | "other";

/** The card statuses fact 9 lists. */
export type ToolCallStatus = "pending" | "in_progress" | "completed" | "failed";

/** A new tool-call card (part 5 opens one per tool call of the director's run). */
export function toolCall(fields: {
  toolCallId: string;
  status: ToolCallStatus;
  kind?: ToolCallKind;
  title?: string;
}): {
  sessionUpdate: "tool_call";
  toolCallId: string;
  status: ToolCallStatus;
  kind?: ToolCallKind;
  title?: string;
} {
  return { sessionUpdate: "tool_call", ...fields };
}

/** A move of an open card (part 5 updates each card as its call progresses). */
export function toolCallUpdate(fields: {
  toolCallId: string;
  status?: ToolCallStatus;
  title?: string;
}): {
  sessionUpdate: "tool_call_update";
  toolCallId: string;
  status?: ToolCallStatus;
  title?: string;
} {
  return { sessionUpdate: "tool_call_update", ...fields };
}
