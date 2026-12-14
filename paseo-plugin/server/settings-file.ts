/** The checkouts document's file I/O (part 3b/13): where it lives and how it is read and written.
 * Server-only — it needs Node's fs, which Paseo's shared bundle (shared/) refuses to import; the
 * document's shape and parsing stay in shared/settings.ts. */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  emptyCheckoutsDocument,
  parseCheckoutsDocument,
  serializeCheckoutsDocument,
  type CheckoutsDocument,
} from "../shared/settings.js";

/** The default file: one per host user, under the user's config directory. */
export function defaultCheckoutsFile(): string {
  return path.join(os.homedir(), ".config", "tumwater-paseo", "checkouts.json");
}

/** Read the document at `file`. A missing, unreadable or malformed file reads as the empty
 * document; nothing here throws. */
export function loadCheckoutsDocument(file: string): CheckoutsDocument {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return emptyCheckoutsDocument();
  }
  try {
    return parseCheckoutsDocument(JSON.parse(text));
  } catch {
    return emptyCheckoutsDocument();
  }
}

/** Write the document to `file`, creating the directory when needed — through a tmp+rename, the
 * harness's atomic write (writeAtomic in src/files/files.ts) applied here: the plugin server is
 * a long-lived process Paseo restarts and updates, and a kill landing mid-write would leave the
 * document truncated — which the forgiving loader above then reads as the empty one, silently
 * dropping every remembered checkout and resume stamp. The tmp name carries the pid so a second
 * writer process never collides with this one's; a failed write removes the tmp and rethrows, so
 * the caller (the registry's persist, which logs) sees the failure and the target stays whole. */
export function saveCheckoutsDocument(file: string, doc: CheckoutsDocument): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(tmp, serializeCheckoutsDocument(doc));
    fs.renameSync(tmp, file); // atomic on POSIX — readers never see a partial file
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true }); // a failed write leaves no tmp remnant behind
    } catch {
      // Cleanup must never throw over the failure the caller needs to see.
    }
    throw err;
  }
}
