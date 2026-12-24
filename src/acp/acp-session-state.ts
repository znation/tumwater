/** A session's reattach state (plans/paseo-acp.md "Reattach after idle cleanup", part 9):
 * `.tumwater/state/acp/<sessionId>.json` holds the checkout it opened on, the event-log cursor
 * (byte offset and last event's timestamp), the `feed` level, and the prompt ids the session
 * had queued — written atomically when the cursor advances (at most every 5 s), on feed-level
 * changes and on prompt start/end, so a process Paseo recycles after idle cleanup reloads the
 * session instead of starting over. State files older than 30 days are pruned at session open;
 * `cwd` rides along for the record, and the loader is strict about the id it reads by (a
 * traversal in a wire-supplied session id must never address another path). */

import fs from "node:fs";
import path from "node:path";
import { acpSessionStatePath } from "../paths.js";
import { readJsonFile, writeJsonAtomic } from "../files/json-files.js";
import type { FeedLevel } from "./acp-feed.js";

/** One prompt the session had queued when its process went away: the id the queue file's
 * marker carries (the reattach catch-up matches lifecycle events by it), the role it went to,
 * and the preview shown in the catch-up message. */
export interface AcpPendingPrompt {
  promptId: string;
  role: string;
  preview: string;
}

/** The event-log cursor: the byte offset the follow consumed through and the timestamp of the
 * last event it saw. The offset addresses the current log inode; after a rotation only the
 * timestamp still separates the gap from what was already seen (the catch-up read filters on
 * it across archives). */
export interface AcpCursor {
  offset: number;
  ts: number;
}

/** The on-disk shape of one session's state. */
export interface AcpSessionState {
  cwd: string;
  cursor: AcpCursor;
  feed: FeedLevel;
  pendingPrompts: AcpPendingPrompt[];
  updatedAt: number;
}

/** A session id the agent generates (`tw-` + hex) — the only shape `session/resume` and the
 * state loader accept: the id comes from the wire, and building a path from it must never
 * follow a `..` or an absolute segment out of the state directory. */
export function isAcpSessionId(value: unknown): value is string {
  return typeof value === "string" && /^tw-[0-9a-f]{1,64}$/i.test(value);
}

/** True when `value` is one of the feed levels (the store persists the level verbatim; the
 * loader re-checks it so a hand-edited file cannot plant an unknown level). */
function isLevel(value: unknown): value is FeedLevel {
  return value === "quiet" || value === "merges" || value === "all";
}

/** True when a pending prompt's role is a plain role id the inbox join can hold: the writer
 * only ever stores a resolved role id, so a hand-edited file carrying a separator, a NUL, or a
 * `.`/`..` segment is the traversal the session-id screen exists to refuse — the catch-up read
 * would otherwise join it onto the inbox dir (roleInboxDir) and readdir another directory's
 * queue files. Same shape rule as the queue-file-name guard, minus the extension. */
function isPlainRole(value: string): boolean {
  if (value === "" || value.includes("/") || value.includes("\\") || value.includes("\0")) return false;
  return value !== "." && value !== "..";
}

/** True when a cursor field carries a byte offset or epoch-millisecond stamp the readers can
 * actually use: a non-negative safe integer. A bare `typeof number` lets a hand-edited file
 * plant negatives, fractions or `1e999` (which JSON reads as Infinity), and the reattach gap
 * read compares against them directly (`ev.ts > cursor.ts`): a negative ts counts the team's
 * whole history as the gap, an Infinity ts silently empties it, and a non-integer offset
 * persists into the next process's state. The writer only ever stores real stamps, so the
 * guard rejects nothing legitimate. */
function isCursorStamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** The state a fresh session/open starts from. */
export function initialState(cwd: string, cursor: AcpCursor, feed: FeedLevel): AcpSessionState {
  return { cwd, cursor, feed, pendingPrompts: [], updatedAt: 0 };
}

/** Read one session's state file, or null when there is none to resume: a missing directory or
 * file, an id that is not the agent's own shape, or JSON that does not carry the required
 * fields all read as "unknown session" — the resume path answers one JSON-RPC error for all
 * of them, a malformed pending entry included, rather than distinguishing a corrupt file from
 * an absent one. */
export function loadSessionState(root: string, sessionId: string): AcpSessionState | null {
  if (!isAcpSessionId(sessionId)) return null;
  const raw = readJsonFile<Record<string, unknown>>(acpSessionStatePath(root, sessionId));
  if (raw === null) return null;
  const cursor = raw.cursor;
  const pending = raw.pendingPrompts;
  if (
    typeof raw.cwd !== "string" ||
    typeof cursor !== "object" || cursor === null ||
    !isCursorStamp((cursor as AcpCursor).offset) ||
    !isCursorStamp((cursor as AcpCursor).ts) ||
    !isLevel(raw.feed) ||
    !Array.isArray(pending) ||
    // Every pending entry must carry the three strings the reattach catch-up reads off it
    // (acp-catch-up.ts's pendingLine): an entry missing one would crash the catch-up read
    // (a non-string role reaches path.join) or word "undefined" into the message, so a
    // malformed entry untrusts the whole file like a missing field does. The role must also be
    // a plain id (isPlainRole): a string role carrying a separator or `..` would join out of
    // the inbox dir and the catch-up read another directory's queue files.
    !pending.every((p) =>
      typeof p === "object" && p !== null &&
      typeof (p as AcpPendingPrompt).promptId === "string" &&
      typeof (p as AcpPendingPrompt).role === "string" &&
      isPlainRole((p as AcpPendingPrompt).role) &&
      typeof (p as AcpPendingPrompt).preview === "string")
  ) {
    return null;
  }
  return {
    cwd: raw.cwd,
    cursor: { offset: (cursor as AcpCursor).offset, ts: (cursor as AcpCursor).ts },
    feed: raw.feed,
    pendingPrompts: pending as AcpPendingPrompt[],
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
  };
}

/** Write `state` to its session's file (atomic, parent directory created). */
function saveSessionState(root: string, sessionId: string, state: AcpSessionState): void {
  writeJsonAtomic(acpSessionStatePath(root, sessionId), state);
}

/** Delete state files whose mtime is older than `olderThanDays` days, so a repository's acp
 * directory does not outlive the sessions it describes. A missing directory prunes nothing;
 * an unlink that races a concurrent writer's rename is ignored. Returns how many files went. */
export function pruneSessionStates(root: string, nowMs: number, olderThanDays = 30): number {
  const dir = path.dirname(acpSessionStatePath(root, "x"));
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return 0;
  }
  const cutoff = nowMs - olderThanDays * 24 * 60 * 60 * 1000;
  let pruned = 0;
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const file = path.join(dir, name);
    try {
      const st = fs.statSync(file);
      if (st.mtimeMs < cutoff) {
        fs.unlinkSync(file);
        pruned++;
      }
    } catch {
      // A vanished file or an unreadable stat: nothing to prune here.
    }
  }
  return pruned;
}

/** A session's live state writer: holds the state in memory, persists cursor advances at most
 * every `throttleMs` (the burst a busy log would otherwise write once per event), and flushes
 * immediately for the changes that must not lag — a feed-level switch, a prompt starting or
 * ending, and the final flush when the peer stream ends. The cursor timer is unref'd: the
 * state write must never be the reason a process stays alive. */
export interface SessionStateStore {
  /** The live state (the caller owns it; mutate-and-flush is not the pattern — use the
   * setters below). */
  state(): AcpSessionState;
  /** Record a cursor advance; writes at most every throttle window, the hold landing on a
   * timer so the last advance still reaches disk. */
  saveCursor(cursor: AcpCursor): void;
  /** Persist the live state now. */
  flush(): void;
  /** Change the persisted feed level (immediate write). */
  setFeed(feed: FeedLevel): void;
  /** Record a prompt the session queued (immediate write); an id already listed is replaced. */
  addPending(prompt: AcpPendingPrompt): void;
  /** Drop a prompt the session's turn answered (immediate write); an unknown id is a no-op. */
  removePending(promptId: string): void;
  /** Flush and stop the cursor timer (the peer stream's end). */
  close(): void;
}

/** Open the writer for one session, seeded with `initial` (which is also written immediately —
 * a session that never advances its cursor still has a resumable state file). */
export function openSessionStateStore(
  root: string,
  sessionId: string,
  initial: AcpSessionState,
  opts?: { now?: () => number; throttleMs?: number },
): SessionStateStore {
  const now = opts?.now ?? (() => Date.now());
  const throttleMs = opts?.throttleMs ?? 5_000;
  let state: AcpSessionState = initial;
  let lastWrite = 0;
  /** Whether a cursor advance has been persisted yet: the first one after open writes at once
   * (the feed's seed cursor must reach the file before the next process reads it), and the
   * 5 s throttle governs only the burst that follows. */
  let cursorSaved = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const write = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    state = { ...state, updatedAt: now() };
    lastWrite = now();
    try {
      saveSessionState(root, sessionId, state);
    } catch {
      // An unwritable state directory degrades reattach to "start over" — never a crash.
    }
  };

  write(); // The seed write: a session with no events yet is still resumable.

  return {
    state: () => state,
    saveCursor(cursor: AcpCursor): void {
      state = { ...state, cursor };
      const due = !cursorSaved || now() - lastWrite >= throttleMs;
      if (due) {
        cursorSaved = true;
        write();
        return;
      }
      if (timer === null) {
        timer = setTimeout(() => {
          timer = null;
          write();
        }, throttleMs - (now() - lastWrite));
        timer.unref?.();
      }
    },
    flush(): void {
      write();
    },
    setFeed(feed: FeedLevel): void {
      state = { ...state, feed };
      write();
    },
    addPending(prompt: AcpPendingPrompt): void {
      const rest = state.pendingPrompts.filter((p) => p.promptId !== prompt.promptId);
      state = { ...state, pendingPrompts: [...rest, prompt] };
      write();
    },
    removePending(promptId: string): void {
      if (!state.pendingPrompts.some((p) => p.promptId === promptId)) return;
      state = { ...state, pendingPrompts: state.pendingPrompts.filter((p) => p.promptId !== promptId) };
      write();
    },
    close(): void {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      write();
    },
  };
}
