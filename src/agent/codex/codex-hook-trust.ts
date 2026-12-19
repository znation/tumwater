/** How tumwater learns the write guard's trust from codex itself (plans/codex-write-guard.md
 * "Trust (parts 4–5)", findings 2–3): codex runs a session-flag PreToolUse hook only when its
 * `trusted_hash` matches the hash codex computed for the hook's definition, and that hash is
 * opaque — no simple digest of any command or JSON spelling matched (finding 3). So this module
 * asks codex's own `hooks/list` RPC for the hook's `key` and `currentHash`, and caches the
 * answer per build and codex version so a run's argv never spawns `app-server` again. The
 * answer is never hardcoded: the key (`/<session-flags>/config.toml:pre_tool_use:0:0` on
 * 0.163.0) and the hash both come from this lookup.
 *
 * The lookup spawns `app-server` in its own process group under the run's env and a bounded
 * deadline, kills the group whether it succeeds, times out, or fails, and makes no model
 * request and needs no login (an empty `CODEX_HOME` is enough — finding 3). Part 5/9 wires it
 * into a run before the codex adapter's synchronous invocation. */
import { spawn } from "node:child_process";
import { codexHookArg, type CodexHookDefinition } from "./codex-write-guard.js";
import { readJsonFile, writeJsonAtomic } from "../../files/json-files.js";
import { captureCappedOutput, releaseChildHandles, signalTree } from "../../process/process.js";
import { codexHookTrustPath } from "../../paths.js";
import { PACKAGE_JSON, packageVersion } from "../../version.js";

/** One hook trust answer: the codex key for the session-flag PreToolUse hook whose command
 * equals the guard's, and the `sha256:…` hash codex reports for that definition. */
interface CodexHookTrust {
  /** Codex's `hooks/list` key for the hook, e.g. `/<session-flags>/config.toml:pre_tool_use:0:0`
   * on 0.163.0 — read from codex, never hardcoded here. */
  key: string;
  /** The `sha256:…` hash codex computed for the hook's definition — read, never computed. */
  hash: string;
}

/** Everything the lookup needs to ask codex for the hook's trust: which binary to run, under
 * which environment and cwd, and the exact guard definition whose trust is being looked up
 * (its `command` is what identifies the hook in `hooks/list`; its `timeout` changes the hash,
 * so it is part of the cache key below). */
interface CodexHookLookupOptions {
  bin: string;
  env: NodeJS.ProcessEnv;
  cwd: string;
  definition: CodexHookDefinition;
  /** Wall-clock bound for the whole lookup; the group is killed at it. Defaults to 15 s. */
  timeoutMs?: number;
}

/** Everything the batch lookup needs: as above, but for the whole set of hook definitions the
 * run's argv will install (codex-backend.ts passes the write guard's and the kill guard's). The
 * probe installs the SAME set, so the `hooks/list` keys codex reports are the position keys the
 * run's `hooks.state` value matches — a probe that installed only one definition would report
 * the wrong position for a hook that rides second in the run. */
interface CodexHookTrustsOptions {
  bin: string;
  env: NodeJS.ProcessEnv;
  cwd: string;
  /** The installed definition set, in the order the run's `hooks.PreToolUse` value lists them. */
  definitions: CodexHookDefinition[];
  /** Wall-clock bound for the whole lookup; the group is killed at it. Defaults to 15 s. */
  timeoutMs?: number;
}

/** The JSON-RPC request/notification sequence one lookup sends over `app-server`'s stdio: the
 * `initialize` handshake (carrying tumwater's own version), the `initialized` notification,
 * then `hooks/list` for the one cwd. The reply to `id: 2` carries the hooks. */
function hookListMessages(cwd: string): unknown[] {
  const version = packageVersion(PACKAGE_JSON).version;
  return [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "tumwater", version: version ?? "unknown" } },
    },
    { jsonrpc: "2.0", method: "initialized" },
    { jsonrpc: "2.0", id: 2, method: "hooks/list", params: { cwds: [cwd] } },
  ];
}

/** The first hook in `hooks/list`'s `result.data[*].hooks` with `source: "sessionFlags"`,
 * `eventName: "preToolUse"` and `command` exactly the guard definition's (finding 3), or null
 * when none matches. The key and hash are returned as codex reports them. */
function findTrust(
  result: unknown,
  definition: CodexHookLookupOptions["definition"],
): CodexHookTrust | null {
  for (const group of hookGroups(result)) {
    for (const hook of groupHooks(group)) {
      const trust = matchHookTrust(hook, definition);
      if (trust !== null) return trust;
    }
  }
  return null;
}

/** The top-level group list from `hooks/list`'s `result.data`, or `[]` when the result is not
 * an object or has no array `data`. */
function hookGroups(result: unknown): unknown[] {
  if (typeof result !== "object" || result === null) return [];
  const data = (result as Record<string, unknown>).data;
  if (Array.isArray(data)) return data;
  return [];
}

/** One group's hook list from its `hooks` field, or `[]` when the group is not an object or
 * has no array `hooks`. */
function groupHooks(group: unknown): unknown[] {
  if (typeof group !== "object" || group === null) return [];
  const hooks = (group as Record<string, unknown>).hooks;
  if (Array.isArray(hooks)) return hooks;
  return [];
}

/** The trust of one hook when it is the guard's — `source` `sessionFlags`, `eventName`
 * `preToolUse`, `command` exactly the definition's, with string `key` and `currentHash` — or
 * null. */
function matchHookTrust(
  hook: unknown,
  definition: CodexHookLookupOptions["definition"],
): CodexHookTrust | null {
  if (typeof hook !== "object" || hook === null) return null;
  const h = hook as Record<string, unknown>;
  if (h.source !== "sessionFlags" || h.eventName !== "preToolUse") return null;
  if (h.command !== definition.command) return null;
  if (typeof h.key === "string" && typeof h.currentHash === "string") {
    return { key: h.key, hash: h.currentHash };
  }
  return null;
}

/** A short name for a JSON-RPC `error` value, for the rejection message. */
function describeError(error: unknown): string {
  if (typeof error === "string") return error;
  if (typeof error === "object" && error !== null) {
    const message = (error as Record<string, unknown>).message;
    if (typeof message === "string") return message;
  }
  return JSON.stringify(error);
}

/** Cap on the stdout one trust probe may capture. Both probes expect a tiny reply — a version
 * line and a `hooks/list` result — so 1 MiB is orders of magnitude past any real answer (the
 * same bar src/process/bounded-probe.ts's AUTH_CHECK_MAX_OUTPUT_BYTES sets for the credential
 * probes). Without it, a binary whose stdout is a runaway log — or a pipe held open with no EOF
 * by a grandchild — grows the probe's capture buffer until the deadline kills the child, so the
 * `--version` probe would key the trust cache on megabytes of log text and the lookup would hold
 * that buffer for its whole budget. Past the cap the version probe reads as "no answer" (it
 * proves nothing about the build, so nothing may be keyed on it — the existing probe-less rule),
 * and the lookup rejects naming the cap rather than waiting out its deadline. */
export const TRUST_PROBE_MAX_OUTPUT_BYTES = 1024 * 1024;

/** Ask codex for the trust of every definition in one set. Spawns `<bin> -c
 * <codexHookArg(definitions)> app-server` in `cwd` under `env`, in its own process group, sends
 * the JSON-RPC sequence above over stdio, and resolves with one trust per definition, in the
 * definitions' order — the first hook in the reply whose `source` is `sessionFlags`,
 * `eventName` `preToolUse` and `command` exactly that definition's, taking its `key` and
 * `currentHash` as reported.
 *
 * It rejects unless EVERY definition matches: a partial set would leave one hook untrusted and
 * silently skipped at run time, so the run carries neither guard (together-or-neither,
 * INV-CW6). It rejects on a timeout (`timeoutMs`), on the child exiting before the reply, on a
 * JSON-RPC `error`, on stdout passing `TRUST_PROBE_MAX_OUTPUT_BYTES` before the reply, and on
 * codex listing no session-flag PreToolUse hook with a definition's command — the rejection
 * names the missing definition's `matcher`, so a batch whose reply dropped one hook says which.
 * The child's process group is SIGKILLed whether the lookup settles by success, failure, or
 * timeout, so no `app-server` outlives the call. */
function lookupCodexHookTrusts(opts: CodexHookTrustsOptions): Promise<CodexHookTrust[]> {
  const timeoutMs = opts.timeoutMs ?? 15_000;
  return new Promise<CodexHookTrust[]>((resolve, reject) => {
    const child = spawn(opts.bin, ["-c", codexHookArg(opts.definitions), "app-server"], {
      cwd: opts.cwd,
      env: opts.env,
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let settled = false;
    let buffer = "";
    const finish = (err: Error | null, trusts?: CodexHookTrust[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signalTree(child, "SIGKILL");
      releaseChildHandles(child);
      if (err !== null) reject(err);
      else resolve(trusts!);
    };
    const timer = setTimeout(() => {
      finish(new Error(`codex hook trust lookup timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    timer.unref?.();
    const onLine = (line: string) => {
      let msg: unknown;
      try {
        msg = JSON.parse(line);
      } catch {
        return; // A non-JSON-RPC line (a notice, a prompt) is not our reply.
      }
      if (typeof msg !== "object" || msg === null) return;
      const m = msg as Record<string, unknown>;
      if (m.error !== undefined) {
        finish(new Error(`codex hooks/list errored: ${describeError(m.error)}`));
        return;
      }
      if (m.id !== 2) return;
      const trusts = opts.definitions.map((definition) => findTrust(m.result, definition));
      const missing = trusts.findIndex((trust) => trust === null);
      if (missing !== -1) {
        // Name the dropped definition: a batch carries the write guard's and the kill guard's
        // hooks, and "this command" alone leaves the operator to guess which went missing.
        finish(
          new Error(
            `codex listed no session-flag PreToolUse hook with this command (matcher ${JSON.stringify(opts.definitions[missing]!.matcher)})`,
          ),
        );
        return;
      }
      finish(null, trusts as CodexHookTrust[]);
    };
    child.stdout?.setEncoding("utf8");
    let stdoutBytes = 0;
    child.stdout?.on("data", (chunk: string) => {
      // The cap is counted in BYTES (what a pipe delivers), not code units, and checked before
      // the chunk joins `buffer`, so the unbounded growth it prevents is never paid for.
      stdoutBytes += Buffer.byteLength(chunk);
      if (stdoutBytes > TRUST_PROBE_MAX_OUTPUT_BYTES) {
        finish(
          new Error(
            `codex app-server wrote more than ${TRUST_PROBE_MAX_OUTPUT_BYTES} bytes before answering hooks/list`,
          ),
        );
        return;
      }
      buffer += chunk;
      let nl = buffer.indexOf("\n");
      while (nl >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (line.trim() !== "") onLine(line);
        nl = buffer.indexOf("\n");
      }
    });
    child.on("error", (err) => finish(err instanceof Error ? err : new Error(String(err))));
    child.on("close", (code) => {
      if (!settled) {
        finish(
          new Error(`codex app-server exited (code ${code ?? "signal"}) before answering hooks/list`),
        );
      }
    });
    for (const message of hookListMessages(opts.cwd)) {
      try {
        child.stdin?.write(JSON.stringify(message) + "\n");
      } catch {
        // The pipe is gone (a failed spawn); the error handler settles the lookup.
      }
    }
  });
}

/** The trust of ONE definition, via the batch lookup with that definition alone — the shape
 * test/codex-hook-trust.test.ts and the doctor's check use; a run resolves its whole definition
 * set through `codexHookTrusts` so one app-server start answers every hook. */
export function lookupCodexHookTrust(opts: CodexHookLookupOptions): Promise<CodexHookTrust> {
  return lookupCodexHookTrusts({ ...opts, definitions: [opts.definition] }).then((trusts) => trusts[0]!);
}

/** The trimmed output of `<bin> --version`, or "" when the probe fails or prints nothing. It
 * keys the trust cache, so a codex upgrade re-looks-up the guard's trust for the new build.
 * Async (spawn, not spawnSync): a hung binary's probe must not block the event loop — every
 * run's `prepare` awaits this, and a blocking probe would freeze the whole agent while waiting
 * out its deadline. The child's group is killed whether it succeeds or times out, or whether its
 * output passes TRUST_PROBE_MAX_OUTPUT_BYTES — a flooded probe reports "" like a failed one, so
 * the lookup runs honestly and nothing is cached under a key built from the flood. */
function codexVersion(bin: string, env: NodeJS.ProcessEnv, cwd: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn(bin, ["--version"], {
      env,
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
    });
    let done = false;
    const finish = (value: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signalTree(child, "SIGKILL");
      releaseChildHandles(child);
      resolve(value);
    };
    const timer = setTimeout(() => finish(""), timeoutMs);
    timer.unref?.();
    child.stdout?.setEncoding("utf8");
    // captureCappedOutput attaches before the child can emit and counts bytes per stream; the
    // version probe never reads stderr (spawned "ignore"), so only stdout can overflow. An
    // overflow settles "" — the same "this probe proves nothing" fallback as a timeout or a
    // failed spawn — instead of letting megabytes of log text become the cache key.
    const captured = captureCappedOutput(child, TRUST_PROBE_MAX_OUTPUT_BYTES, () => finish(""));
    child.on("error", () => finish(""));
    child.on("close", () => finish(captured.stdout.trim()));
  });
}

/** Whether a cached value is a usable `{key, hash}` entry. */
function isTrust(value: unknown): value is { key: string; hash: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { key?: unknown }).key === "string" &&
    typeof (value as { hash?: unknown }).hash === "string"
  );
}

/** Resolve every guard hook's trust, cached per codex version and hook definition in
 * `.tumwater/state/codex-hook-trust.json` so a run's argv never spawns `app-server` again.
 * Returns one trust per definition, in the definitions' order, rejecting on a failed lookup.
 *
 * The cache key is the trimmed `<bin> --version` output plus `JSON.stringify(definition)`, so
 * a changed codex version, a changed hook command, or a changed `timeout` (which changes the
 * hash, finding 3) each re-look-up; each entry is `{key, hash, checkedAt}`. When EVERY entry
 * hits, no `app-server` starts; otherwise one lookup resolves the whole set and its entries are
 * written atomically together. (A partial hit set still looks up once: the probe installs the
 * whole definition set, so the reply answers every definition anyway.)
 *
 * A probe that failed or ran past its slice reports `""`, and such a probe-less run neither
 * reads nor writes the cache: an entry keyed without a version is a hit for EVERY later
 * probe-less run, so a saturated host could carry one build's `trusted` verdict across a codex
 * upgrade and pass a `trusted_hash` the new build no longer matches (BUGS.md 2026-11-19). A
 * probe that did not answer proves nothing about the build, so nothing may be keyed on it —
 * the lookup runs honestly and its answer is returned uncached.
 *
 * `root` undefined (a hand run with no `.tumwater` root) looks up and caches nothing and never
 * creates a `.tumwater` directory — a hand run once minted a phantom `$TMPDIR/.tumwater` and
 * reddened every suite on the host (plans/codex-write-guard.md "Visibility"). */
export async function codexHookTrusts(
  root: string | undefined,
  opts: CodexHookTrustsOptions,
): Promise<CodexHookTrust[]> {
  const timeoutMs = opts.timeoutMs ?? 15_000;
  if (root === undefined) return lookupCodexHookTrusts(opts);
  const file = codexHookTrustPath(root);
  // The version probe and the app-server lookup share one deadline (timeoutMs): a failed
  // lookup — a hung binary, an app-server that never answers — never delays a run past the
  // bound, and the probe never blocks the event loop (it is async, not spawnSync). The probe
  // is a quick identity read, so its own slice is capped at a third of the deadline — a slow
  // probe never starves the app-server lookup of its budget, and the sum of the two always
  // stays within the one deadline.
  const deadline = Date.now() + timeoutMs;
  const version = await codexVersion(opts.bin, opts.env, opts.cwd, Math.floor(timeoutMs / 3));
  const cacheKeys = opts.definitions.map((definition) => `${version}${JSON.stringify(definition)}`);
  // A probe that reported nothing keys an entry every other probe-less run would match, so
  // that run bypasses the cache in both directions (see the doc comment above).
  const cacheable = version !== "";
  const cache = cacheable ? readJsonFile<Record<string, unknown>>(file) : undefined;
  const hits = cacheable ? cacheKeys.map((cacheKey) => cache?.[cacheKey]) : [];
  if (hits.length === opts.definitions.length && hits.every(isTrust)) {
    return hits.map((hit) => ({ key: hit.key, hash: hit.hash }));
  }
  const trusts = await lookupCodexHookTrusts({
    ...opts,
    timeoutMs: Math.max(1, deadline - Date.now()),
  });
  if (!cacheable) return trusts;
  const next = { ...(cache ?? {}) };
  trusts.forEach((trust, i) => {
    next[cacheKeys[i]!] = { key: trust.key, hash: trust.hash, checkedAt: Date.now() };
  });
  try {
    writeJsonAtomic(file, next);
  } catch {
    // A cache write failure must never fail the lookup whose result it is only persisting.
  }
  return trusts;
}

/** The trust of ONE definition, cached as `codexHookTrusts` caches a set of one — the shape
 * the standalone trust tests and the doctor's check use; a run resolves its whole definition
 * set through `codexHookTrusts` so one app-server start answers every hook. */
export async function codexHookTrust(
  root: string | undefined,
  opts: CodexHookLookupOptions,
): Promise<CodexHookTrust> {
  const [trust] = await codexHookTrusts(root, { ...opts, definitions: [opts.definition] });
  return trust!;
}
