import fs from "node:fs";
import path from "node:path";
import { errCode, isErrAbsent } from "../errno.js";
import { cachedByStat, type StatKeyedValue } from "./stat-cache.js";

/** The directory-of-timestamped-files queue convention shared by the director's prompt inbox
 * (inbox.ts) and the durable merge queue (merge-queue.ts): one file per entry, ordered by
 * filename across processes and listed by a directory read. Split out because both queues
 * would otherwise carry their own copy of the listing, naming, and ENOENT-tolerant removal
 * rules — exactly the parts that must not drift between the two. */

/** Per (dir, ext) stat-keyed listing cache: the merge queue and the prompt inboxes are listed
 * repeatedly on polled paths (the orchestrator's per-poll queue interlock, status snapshots,
 * pullcounts), and each listing was a fresh readdir + filename sort. A directory's listing
 * changes only when a file is added, removed, or renamed there — exactly the directory stat
 * events (dev/ino/mtime/size) cachedByStat keys on, verified: an in-place content write does
 * not touch the directory's own mtime/size, so unchanged entry sets serve from one stat per
 * poll instead of re-listing and re-sorting the queue dir each time. Bounded inside
 * cachedByStat so many short-lived roots in tests cannot grow it unbounded. */
const listingCache = new Map<string, StatKeyedValue<string[]>>();

/** Every entry file under `dir` whose name ends in `ext`, oldest first by filename sort. A
 * missing directory reads as an empty queue, like every reader in both queues. */
export function listQueueFiles(dir: string, ext: string): string[] {
  return (
    cachedByStat(
      listingCache,
      `${dir}\u0000${ext}`, // Per (dir, ext): distinct queue dirs and extensions never collide.
      dir,
      () => {
        let entries: string[];
        try {
          entries = fs.readdirSync(dir);
        } catch (err) {
          // The "no queue here" cases — a directory removed between the caller's existence
          // check and this read (ENOENT), or a regular file squatting at the path (ENOTDIR) —
          // read the same empty list a missing directory does, per the contract. Any other
          // error (EACCES: a real but unreadable directory) is a genuine failure the caller
          // must see, never a silently empty queue that would hide queued work.
          if (!isErrAbsent(err)) throw err;
          return [];
        }
        return entries
          .filter((f) => f.endsWith(ext))
          .sort()
          .map((f) => path.join(dir, f));
      },
      (files) => [...files], // A copy: callers may treat the result as their own.
    ) ?? []
  );
}

/** One queue entry's filename: `<stamp>-<seq, 6 digits>-<pid><ext>`. The timestamp orders
 * entries across processes; the per-process counter and pid break ties within one. */
export function queueFileName(stamp: number, seq: number, ext: string): string {
  return `${stamp}-${String(seq).padStart(6, "0")}-${process.pid}${ext}`;
}


/** The epoch-ms stamp queueFileName writes into every entry filename, parsed back out of a
 * listing — the age an entry has waited, read from the name alone with no file content. The
 * leading run must be exactly 13 digits (epoch ms of any instant since 2001-09-09): anything
 * shorter is a hand-placed name the convention does not cover, so `2026-notes.md` reads as
 * unstamped (null) rather than as 2026 ms after the epoch. Returns null for such names, never
 * a guessed date. */
export function queueFileStamp(name: string): number | null {
  const m = /^(\d{13})-/.exec(name);
  return m ? Number(m[1]) : null;
}

/** The stamps (queueFileStamp) of a listing of queue-file paths, in the order given; a
 * hand-placed name with no 13-digit stamp is skipped. Shared by the reorder renames' listing
 * (inbox-top.ts) and the deliverable-stamp read (inbox.ts deliverablePromptStamps). */
export function queueFileStamps(files: readonly string[]): number[] {
  return files.map((f) => queueFileStamp(path.basename(f))).filter((s): s is number => s !== null);
}

/** The queue-file name one stamp below `stamps`' minimum — naming an entry to sort before
 * every listed one, the "move to head" rename both queues share. With no parseable stamps it
 * falls back to just before now (before every hand-placed name). Decrements while the computed
 * name exists on disk, because a concurrent writer may have just taken the name we computed;
 * the pid in queueFileName keeps two concurrent tops' names apart too. `ext` is the queue's own
 * entry extension. The caller hands in its already-listed stamps (parsed with queueFileStamp),
 * not a fresh scan, so the smallest stamp reflects the same read that picked the entry being
 * moved. */
export function lowestStampName(stamps: readonly number[], dir: string, ext: string): string {
  let stamp = (stamps.length > 0 ? Math.min(...stamps) : Date.now()) - 1;
  let file = path.join(dir, queueFileName(stamp, 0, ext));
  while (fs.existsSync(file)) {
    stamp--;
    file = path.join(dir, queueFileName(stamp, 0, ext));
  }
  return file;
}

/** The queue-file name one stamp above `stamps`' maximum — naming an entry to sort after every
 * listed one, the "move to back" rename, the mirror of lowestStampName. The stamp is never below
 * now, so an entry enqueued in a later millisecond still sorts after it. With no parseable stamps
 * it starts at now. Increments while the computed name exists on disk, like lowestStampName's
 * decrement, so a concurrent writer's name is never overwritten. `ext` is the queue's own entry
 * extension. */
export function highestStampName(stamps: readonly number[], dir: string, ext: string): string {
  let stamp = stamps.length > 0 ? Math.max(Date.now(), Math.max(...stamps) + 1) : Date.now();
  let file = path.join(dir, queueFileName(stamp, 0, ext));
  while (fs.existsSync(file)) {
    stamp++;
    file = path.join(dir, queueFileName(stamp, 0, ext));
  }
  return file;
}

/** Remove one queue entry's file, reporting whether it was there: true when removed, false
 * when it had already vanished (ENOENT). Any other error is rethrown. Both queues treat a
 * vanished file as a normal race with a concurrent dequeue/cancel, never as a failure. */
export function removeQueueFile(file: string): boolean {
  try {
    fs.rmSync(file);
    return true;
  } catch (err) {
    if (errCode(err) === "ENOENT") return false;
    throw err;
  }
}
