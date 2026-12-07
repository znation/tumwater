/** The plugin client entry. Part 2 registers nothing here: workspace badges and the usage
 * source arrive with part 4, Command Center items and the dashboard button with part 5, and the
 * card renderers with part 7 (plans/paseo-plugin.md "Series"). Client code is React Native —
 * no DOM, no `node:` imports (plans/paseo-plugin.md "Building it in this repository"). */

import type { PluginClientContext } from "@getpaseo/plugin/client";

export default function contribute(_client: PluginClientContext): () => void {
  return () => {};
}
