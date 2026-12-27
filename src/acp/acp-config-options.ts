/** The two session config options `tumwater acp` advertises (Paseo plugin part 12/13): the
 * `feed` activity-level select part 4b switches through, and `send to` — the role picker that
 * a plain message follows instead of the director. Both live here so the option list the
 * session/new, session/resume and config_option_update answers carry cannot drift; the
 * choices of `send to` follow tumwater.json live (sendToRoleIds re-reads the stat-cached
 * config on every answer and every plain prompt). */

import { loadConfigCached, enabledRoleIds } from "../config/config.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";

/** One `configOptions` entry of the session/new response; part 4b's `feed` switch is the
 * first user, part 12/13's `send to` the second. */
export interface ConfigOption {
  id: string;
  /** Paseo's grouping key: `model` puts the option in Paseo's own model picker (part 1/3). */
  category?: string;
  name: string;
  description: string;
  type: "select" | "boolean";
  currentValue: string;
  options: { value: string; name: string; description: string }[];
}

/** The `feed` select option: the activity level part 4b's feed reads. `merges` is the default;
 * part 4b's level switch answers `session/set_config_option` with the list at the new value. */
export function feedConfigOptions(currentValue = "merges"): ConfigOption[] {
  return [
    {
      id: "feed",
      name: "Activity feed",
      description: "how much of the team's activity the session shows between prompts",
      type: "select",
      currentValue,
      options: [
        { value: "quiet", name: "Quiet", description: "team state changes only" },
        { value: "merges", name: "Merges", description: "state changes, merges and director runs" },
        { value: "all", name: "All", description: "every run as its own card" },
      ],
    },
  ];
}

/** The `send to` option's id: the role picker part 12/13's composer select carries. */
export const SEND_TO_OPTION_ID = "send_to";

/** The roles `send to` offers: `director` first, then the enabled roles from the checkout's
 * tumwater.json (the stat-cached load — a written config change lands on the next read, which
 * is when the server answers or routes the next plain message). A vanished or broken file
 * offers only the director: the picker refuses a guess rather than an unread config. */
export function sendToRoleIds(root: string): string[] {
  const { config } = loadConfigCached(root);
  const enabled = config === undefined ? [] : enabledRoleIds(config);
  return [DIRECTOR_ROLE, ...enabled.filter((r) => r !== DIRECTOR_ROLE)];
}

/** The `send to` select option: the role a plain message follows (part 12/13). The choices
 * are the role ids `sendToRoleIds` reads; `director` is the default and always an option. */
export function sendToConfigOptions(currentValue = DIRECTOR_ROLE, roleIds: string[]): ConfigOption[] {
  return [
    {
      id: SEND_TO_OPTION_ID,
      name: "Send to",
      description: "whose queue a plain message goes to; /prompt <role> still overrides one message",
      type: "select",
      currentValue,
      options: roleIds.map((id) => ({ value: id, name: id, description: "" })),
    },
  ];
}

/** The one agent message a stale `send to` choice earns: the picked role was disabled or
 * removed from tumwater.json, so the message follows the director fallback. */
export function sendToFallbackMessage(lostRole: string): string {
  return `${lostRole} is no longer enabled — plain messages go to the director until you pick another role.`;
}
