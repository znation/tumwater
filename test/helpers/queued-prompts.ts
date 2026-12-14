/** The queued role-prompt texts in a role's inbox, the prompt-id marker line stripped — how a
 * surface test measures the wake prompt a command queues for a role. Queue files are born with
 * their `tumwater:prompt-id` marker (plumbing the dequeued text never shows), so each text goes
 * through stripPromptIdMarker — the store's own strip and the one home of the marker regex —
 * rather than a test-side copy of it. A missing inbox dir reads as no queued texts.
 * Callers: backlog-file-entry.test.ts, gui-endpoints.test.ts,
 * docs-cli-steer-backlog-drawer.test.ts. */
import fs from "node:fs";
import path from "node:path";
import { roleInboxDir } from "../../src/paths.js";
import { stripPromptIdMarker } from "../../src/inbox/prompt-not-before.js";

export function queuedTexts(root: string, role: string): string[] {
  const dir = roleInboxDir(root, role);
  return fs.existsSync(dir)
    ? fs.readdirSync(dir).map((f) => stripPromptIdMarker(fs.readFileSync(path.join(dir, f), "utf8")))
    : [];
}
