/** The remembered-checkouts document (plans/paseo-plugin.md "Which checkouts the plugin
 * watches", part 3b/13): the plugin's own host-scoped state — one record per team checkout the
 * plugin has seen through a hook, with the Tumwater agent ids and the last cursor stamp —
 * persisted as one JSON file the plugin owns. The Paseo 0.18.2 SDK gives a plugin server only
 * `read()` and `subscribe()` on registered settings (writes are the client's
 * `settings.<id>.write` RPC), so the document the watcher updates lives in a file instead; P5's
 * "one host-scoped settings document, only as the plugin's own state, never shown" still holds.
 * Parsing is forgiving: a missing, unreadable or malformed document reads as the empty one,
 * because the state is disposable — every record is re-learned from the next hook or rebuilt by
 * the user opening a checkout — and a bad file must never stop the plugin. */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** One remembered team checkout. */
export interface CheckoutRecord {
  /** The checkout's git toplevel — the key every other module matches on. */
  cwd: string;
  /** The Paseo workspace the checkout was seen in, when one was. */
  workspaceId?: string;
  /** Tumwater-provider agent ids seen on this checkout, oldest first; the newest is the
   * notification's open target. */
  tumwaterAgentIds: string[];
  /** The newest event stamp the watch child reported, ms — the `--since` a restart resumes from. */
  lastTs?: number;
}

/** The whole document. */
export interface CheckoutsDocument {
  version: number;
  checkouts: CheckoutRecord[];
}

/** The document's only version so far. */
export const CHECKOUTS_DOCUMENT_VERSION = 1;

/** The empty document: no checkouts remembered yet. */
export function emptyCheckoutsDocument(): CheckoutsDocument {
  return { version: CHECKOUTS_DOCUMENT_VERSION, checkouts: [] };
}

/** Read one record's fields, or null when any required field is missing or of the wrong type. */
function parseRecord(value: unknown): CheckoutRecord | null {
  if (value === null || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record["cwd"] !== "string" || record["cwd"] === "") return null;
  const agentIds = Array.isArray(record["tumwaterAgentIds"])
    ? record["tumwaterAgentIds"].filter((id): id is string => typeof id === "string")
    : [];
  const workspaceId = typeof record["workspaceId"] === "string" ? record["workspaceId"] : undefined;
  const lastTs =
    typeof record["lastTs"] === "number" && Number.isFinite(record["lastTs"]) ? record["lastTs"] : undefined;
  const parsed: CheckoutRecord = { cwd: record["cwd"], tumwaterAgentIds: agentIds };
  if (workspaceId !== undefined) parsed.workspaceId = workspaceId;
  if (lastTs !== undefined) parsed.lastTs = lastTs;
  return parsed;
}

/** Validate a parsed JSON value into a document. Anything that is not the shape — a wrong
 * version, a non-array list, a record missing its `cwd` — reads as the empty document; records
 * inside a valid list are kept individually, dropping only the ones that do not parse. */
export function parseCheckoutsDocument(value: unknown): CheckoutsDocument {
  if (value === null || typeof value !== "object") return emptyCheckoutsDocument();
  const doc = value as Record<string, unknown>;
  if (doc["version"] !== CHECKOUTS_DOCUMENT_VERSION) return emptyCheckoutsDocument();
  if (!Array.isArray(doc["checkouts"])) return emptyCheckoutsDocument();
  const checkouts = doc["checkouts"]
    .map(parseRecord)
    .filter((record): record is CheckoutRecord => record !== null);
  return { version: CHECKOUTS_DOCUMENT_VERSION, checkouts };
}

/** The file's text: the document, pretty-printed with a trailing newline. */
export function serializeCheckoutsDocument(doc: CheckoutsDocument): string {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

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
