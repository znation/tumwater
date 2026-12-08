import fs from "node:fs";

/** Monkey-patched fs entry points: fault-injection helpers that simulate the races and
 * surprises real readers must survive (a log rotation rename landing between a reader's stat
 * and its open, a file vanishing mid-read), plus the read-counting spy the cache tests use,
 * and `errnoError` — the synthetic errno throw a test raises when it stubs an fs or process
 * call. Each patch swaps a global fs entry point for the duration of a call — surgery on
 * shared state, so these live together here rather than beside ordinary fixture builders.
 * `patchFsMethod` single-homes that capture/swap/restore contract. */

/** An Error carrying the errno `code`, the shape fs and process calls throw — the synthetic
 * failure a stubbed call raises (the code under test reads it back with src/errno.ts's
 * `errCode`). Lives beside the injection helpers: simulating a failure and planting it are
 * one concern. */
export function errnoError(code: string, message = code): NodeJS.ErrnoException {
  return Object.assign(new Error(message), { code }) as NodeJS.ErrnoException;
}

type FsCall = (...args: unknown[]) => unknown;

/** Swap fs entry point `name` for `wrapper` for the duration of one test phase. `wrapper`
 * receives the bound original so it can inspect or rewrite arguments and fall through, and
 * the returned undo restores it. The one home of the capture/swap/restore contract: the fault
 * helpers below build on it, and the tests that inject a one-off failure import it directly
 * and call the returned undo from their own try/finally (a body-scoped scaffold is theirs, not
 * this helper's). `withCountedReads`, which scopes its patch to a `body` callback and returns
 * a count, deliberately keeps its own try/finally scaffold. */
export function patchFsMethod(name: string, wrapper: (orig: FsCall) => FsCall): () => void {
  const holder = fs as unknown as Record<string, FsCall>;
  const orig = holder[name]!.bind(fs) as FsCall;
  holder[name] = wrapper(orig);
  return () => {
    holder[name] = orig;
  };
}

/** Replace fs entry point `name` with a stub that always throws `err` for the duration of
 * `body`, restoring it afterwards — the body-scoped twin of `patchFsMethod` for the common
 * fault-injection case where the call under test only needs "this fs call fails now". Nested
 * uses restore in LIFO order. `body` runs synchronously — the restore happens when it
 * returns — so an async body that must read under the fault keeps its own patch scaffold. */
export function withThrowingFs<T>(name: string, err: unknown, body: () => T): T {
  const undo = patchFsMethod(name, () => (() => {
    throw err;
  }) as FsCall);
  try {
    return body();
  } finally {
    undo();
  }
}

/** Run `body` with directory `dir` readable and searchable but not writable (mode 0o555), then
 * restore the dir's exact original mode — also when `body` throws or its promise rejects. The
 * capture matters: fixtures land on mkdtemp's 0o700, and a hardcoded restore would leave every
 * use of the dir at a different mode than the caller set. Returns `body`'s result; an async
 * `body` keeps the dir read-only until it settles. Callers skip under root first
 * (`skipIfRoot`), where chmod cannot stop a write. */
export function withReadOnlyDir<T>(dir: string, body: () => T): T {
  const originalMode = fs.statSync(dir).mode & 0o7777;
  fs.chmodSync(dir, 0o555);
  const restore = (): void => fs.chmodSync(dir, originalMode);
  let result: T;
  try {
    result = body();
  } catch (e) {
    restore();
    throw e;
  }
  if (result instanceof Promise) return result.finally(restore) as T;
  restore();
  return result;
}

/** Wrap fs.openSync so the first open of `file` unlinks it instead — simulating a log
 * rotation rename landing between a reader's stat and its open (the race tail readers must
 * survive as "no data", not an ENOENT throw). Returns an undo function. */
export function vanishOnOpen(file: string): () => void {
  let hit = false;
  return patchFsMethod("openSync", (orig) => (p, flags) => {
    if (!hit && p === file) {
      hit = true;
      fs.unlinkSync(file);
    }
    return orig(p, flags);
  });
}

/** The rotation twin of vanishOnOpen where the path comes back before open: on the first
 * open of `file`, rename the old file away and recreate it with `content` (smaller than the
 * original in every use so far), then open — simulating a rotation rename plus a fresh append
 * landing between a reader's stat and its open. Returns an undo function. */
export function recreateSmallerOnOpen(file: string, content: string): () => void {
  let hit = false;
  return patchFsMethod("openSync", (orig) => (p, flags) => {
    if (!hit && p === file) {
      hit = true;
      fs.renameSync(file, file + ".1");
      fs.writeFileSync(file, content);
    }
    return orig(p, flags);
  });
}

/** Make the first fs.renameSync whose source path starts with `target` + ".tmp-" throw instead
 * of renaming — simulating the write failure a tmp+rename writer (writeTextAtomic,
 * writeJsonAtomic) must survive without leaving its tmp remnant behind. `target` is the final
 * file path; the tmp name is derived from it, so the wrapper matches the right write without
 * knowing the pid-suffixed tmp name it will pick. Returns an undo function. */
export function failRenameSyncOn(target: string, message: string): () => void {
  let hit = false;
  return patchFsMethod("renameSync", (orig) => (a, b) => {
    if (!hit && typeof a === "string" && a.startsWith(`${target}.tmp-`)) {
      hit = true;
      throw new Error(message);
    }
    return orig(a, b);
  });
}

/** How many bytes a mid-write death leaves behind when the caller does not name its own. */
const MID_WRITE_PARTIAL_BYTES = 10;

/** Simulate the process dying partway through a file write: the next fs.writeFileSync writes
 * `partial` to whatever destination the writer chose — a plain writer's target, or a
 * tmp+rename writer's tmp — and throws instead of completing, as if the process was killed
 * after the bytes reached the file and before the call returned. When `partial` is omitted the
 * wrapper lands the first `MID_WRITE_PARTIAL_BYTES` of the bytes the caller passed, so the
 * torn file holds a real prefix of the intended content. A plain writer leaves the truncated
 * file at its target; a tmp+rename writer leaves the target untouched and cleans up its tmp.
 * Returns an undo function. */
export function dieMidWrite(partial?: string): () => void {
  let hit = false;
  return patchFsMethod("writeFileSync", (orig) => (p, ...rest) => {
    if (!hit) {
      hit = true;
      orig(p, partial ?? prefixOf(rest[0]));
      throw new Error("killed mid-write");
    }
    return orig(p, ...rest);
  });
}

function prefixOf(data: unknown): string | Uint8Array {
  if (typeof data === "string") return data.slice(0, MID_WRITE_PARTIAL_BYTES);
  if (data instanceof Uint8Array) return data.subarray(0, MID_WRITE_PARTIAL_BYTES);
  return "";
}

/** The readFileSync twin of vanishOnOpen — for readers that stat and then read a small file
 * whole. Returns an undo function. */
export function vanishOnReadFile(file: string): () => void {
  let hit = false;
  return patchFsMethod("readFileSync", (orig) => (p, ...rest) => {
    if (!hit && p === file) {
      hit = true;
      fs.unlinkSync(file);
    }
    return orig(p, ...rest);
  });
}

export function withCountedReads(
  body: (readSoFar: () => number) => void | Promise<void>,
  match: (file: unknown) => boolean = () => true,
): number | Promise<number> {
  let reads = 0;
  // Captured unbound so the restore puts back the exact entry it replaced — a re-bound copy
  // would leave every later test in the process comparing against a function nothing owns.
  const originalReadFileSync = fs.readFileSync;
  (fs as unknown as { readFileSync: unknown }).readFileSync = (...args: unknown[]) => {
    if (match(args[0])) reads += 1;
    return (originalReadFileSync as (...a: unknown[]) => string)(...args);
  };
  const restore = () => {
    (fs as unknown as { readFileSync: unknown }).readFileSync = originalReadFileSync;
  };
  let result: void | Promise<void>;
  try {
    result = body(() => reads);
  } catch (e) {
    // A synchronous throw must not leak the patch into the next test: restore first, then
    // rethrow, the same guarantee withThrowingFs's try/finally keeps.
    restore();
    throw e;
  }
  if (result instanceof Promise) {
    return result.finally(restore).then(() => reads);
  }
  restore();
  return reads;
}
