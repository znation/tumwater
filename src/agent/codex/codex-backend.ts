/** The codex adapter for the agent seam (plans/codex-backend.md §4, §5, §6): it shapes one
 * run's argv/stdin/env, translates codex's `exec --json` stream, reads the authoritative
 * rollout after the process exits, and classifies the exit's stderr — everything
 * backend-specific. src/agent/agent-spawn.ts spawns the run and records this run in the session
 * ledger; codex mints its own session id (a thread id, or the resumed record's id) in the
 * stream's `thread.started`, which the runner's stream-mint pass appends to the ledger and
 * `invocation` returns so a later `exec resume` can reach it.
 *
 * Sessions resume by id, out of the team's `CODEX_HOME`. A continue takes the ledger's newest
 * record of this run's kind and resumes only when it is codex's, has this cwd, carries a UUID
 * id, and `findRollout` finds its rollout under the run's home — anything else mints a fresh
 * thread and the existing `handoff` path takes over (design §4). Together with the `resumable`
 * hook, that is every resume point's one rule.
 *
 * Registration lives in src/agent/agent-run.ts beside the pi, claude and opencode adapters; a
 * test selects codex by setting `config.agent = "codex"` on a run. A run carrying a note gets
 * the notes path in its environment (the `tumwater-notes` command on PATH reads it), as the
 * pi and claude adapters do. */

import { loadConfigSafe } from "../../config/config.js";
import { resolvedBackendConfig } from "../../config/config-views.js";
import { backendRunEnv } from "../../process/run-marker.js";
import { resolveBinForBackend, type ResolvedBackendBin } from "../backend-bin.js";
import { teamRootOf, nearestTumwaterRoot } from "../../paths.js";
import { warnEventBestEffort, TUMWATER_SOURCE } from "../../events/events.js";
import { errorMessage } from "../../text/text.js";
import { codexHome, readCodexCatalog, type CodexCatalogEntry } from "./codex-catalog.js";
import type {
  AgentBackend,
  BackendBinConfig,
  AgentExitClassification,
  AgentExitInfo,
  AgentInvocation,
  AgentRunSpec,
} from "../agent-backend.js";
import { resumableSession } from "../session-ledger.js";
import { codexArgs, codexEffort } from "./codex-args.js";
import { codexEnv } from "./codex-env.js";
import { codexHookTrusts } from "./codex-hook-trust.js";
import {
  codexHookArg,
  codexHookTrustArg,
  codexWriteGuardDefinition,
  type CodexHookDefinition,
} from "./codex-write-guard.js";
import { codexKillGuardDefinition } from "./codex-kill-guard.js";
import { THREAD_ID_RE, findRollout, readRolloutLines } from "./codex-rollout.js";
import { codexTranslator, type CodexStreamTranslator } from "./codex-stream.js";

/** The oldest codex CLI the team targets, the sibling of `OPENCODE_MIN_VERSION`
 * (src/agent/opencode/opencode-backend.ts) and `CLAUDE_MIN_VERSION`
 * (src/agent/claude/claude-backend.ts): doctor's `codex version` row fails an installed CLI
 * below this floor (plans/codex-backend.md "Hand steps", H1). 0.170.0 is the oldest CLI
 * confirmed on 2026-11-20 to list `gpt-6.2-sol` in its catalog; 0.163.0, the build the adapter's
 * flags were first proved on, does not (plans/codex-default-models.md finding 4). It stays one
 * floor for every codex model, not a floor per model the way claude has one. */
export const CODEX_MIN_VERSION = "0.170.0";

/** The wall-clock bound `prepare` gives each trust lookup, mirroring lookupCodexHookTrust's
 * own 15 s default (plans/codex-write-guard.md "Trust (parts 4–5)"). Settable so a test can
 * shorten the bound (to 500 ms) without waiting out the real 15 s; a hand run keeps the
 * default. */
let codexTrustLookupTimeoutMs = 15_000;

/** The test seam for the trust lookup bound: a test sets it to 500 ms and returns it to the
 * 15 s default in a finally, so a hanging app-server case stays fast without a config knob. */
export function setCodexTrustLookupTimeoutMs(ms: number): void {
  codexTrustLookupTimeoutMs = ms;
}

/** One resolved guard trust for a (home, definition) key, held for `invocation` to read
 * synchronously (part 6/9 installs the trusted hooks; the kill guard's part adds the second
 * definition to the same cache). `off` records a lookup failure and its reason, `trust` a
 * resolved key and hash. */
type CodexWriteGuardTrust = { kind: "trust"; trust: { key: string; hash: string } } | { kind: "off"; reason: string };

/** The PreToolUse definitions every codex run installs, in order: the write guard's
 * `apply_patch` hook first (its trust key is the first position), then the kill guard's `Bash`
 * hook. One home for both `invocation` and `prepare`, so the set the trust probe installs and
 * the set the run carries can never drift apart. */
function codexGuardDefinitions(): CodexHookDefinition[] {
  return [codexWriteGuardDefinition(), codexKillGuardDefinition()];
}

/** The write-guard trust `prepare` has resolved, keyed by home and hook definition, so one
 * process looks each up at most once and a run's invocation never spawns `app-server` again. */
const writeGuardTrust = new Map<string, CodexWriteGuardTrust>();
/** One in-flight batch resolution per home, so concurrent runs share a single `app-server`
 * instead of starting one each (plans/codex-write-guard.md "Trust (parts 4–5)"; the batch
 * resolves every definition in one start). */
const writeGuardInFlight = new Map<string, Promise<void>>();
/** The homes whose `off` warning has already been logged, so a failed batch lookup warns once
 * per process per home instead of once per definition. */
const writeGuardWarned = new Set<string>();

/** Warn once per process per home that the guards are off. The warning rides the best-effort
 * event feed on the run's root, skipped when there is no root (a hand run's prepared look-up
 * must not mint a `.tumwater`). A `trust` result logs nothing. */
function warnGuardOffOnce(home: string, root: string | undefined, state: CodexWriteGuardTrust): void {
  if (state.kind !== "off") return;
  if (writeGuardWarned.has(home)) return;
  writeGuardWarned.add(home);
  if (root !== undefined) {
    warnEventBestEffort(root, TUMWATER_SOURCE, `codex write guard off: ${state.reason}`);
  }
}

/** The (home, definition) cache key shared by the single-flight and the resolved-trust map. */
function writeGuardKey(home: string | undefined, definition: { matcher: string; command: string; timeout: number }): string {
  return `${home ?? ""}|${JSON.stringify(definition)}`;
}
/** The session this run uses: for a continue, the ledger's newest record of this kind when it
 * is codex's, has this cwd, carries a UUID thread id, and `findRollout` finds its rollout
 * under the run's home; otherwise the run is fresh (no pre-minted id — the stream names it).
 * Returns the id and whether this is a resume, so `invocation` can name it and build `exec
 * resume`. */
function resolveCodexSession(
  run: AgentRunSpec,
  home: string | undefined,
): { sessionId?: string; resumed: boolean } {
  if (run.continueSession && home !== undefined) {
    const record = resumableSession(run.sessionDir, {
      kind: run.kind,
      agent: "codex",
      cwd: run.cwd,
    });
    if (record !== null && THREAD_ID_RE.test(record.id) && findRollout(home, record.id) !== null) {
      return { sessionId: record.id, resumed: true };
    }
  }
  return { resumed: false };
}

/** Classify codex's stderr: the seam's stderr half for a CLI that died before emitting a
 * `turn.failed` (the stream's own failures are classified by the translator). A run the
 * harness killed has its own cause and is never classified here (design finding 12). The
 * codex CLI surfaces login/model/usage failures as stream JSON, so a bare nonzero exit with
 * no stream carries no signal this part has a verdict for — it stays unclassified and the
 * parser's own event-derived flags stand. */
function classifyCodexExit(info: AgentExitInfo): AgentExitClassification {
  if (info.killed) return {};
  return {};
}

/** The agent-backend seam's codex adapter. */
export const codexBackend: AgentBackend = {
  id: "codex",
  label: "Codex",
  defaultBin: "codex",
  binEnv: "TUMWATER_CODEX_BIN",

  resolveBin(config: BackendBinConfig): ResolvedBackendBin {
    return resolveBinForBackend(config, this);
  },

  invocation(run: AgentRunSpec): AgentInvocation {
    // The notes path rides beside the run marker, as the pi and claude adapters' envs do
    // (withNotesPath); from part 2/4 the run saves its note through the `tumwater-notes`
    // command on PATH, so codex configures no MCP server for notes.
    const base = backendRunEnv(run);
    // A team home of its own (`CODEX_HOME`) keeps team sessions and trust entries out of the
    // operator's `~/.codex` (design §4, finding 10); unset `configDir` defaults to the team
    // home under the run's root instead (`codexHome`), so every run's env points at it. The root
    // is `nearestTumwaterRoot`, exactly as `prepare` resolves it: the write guard's trust is
    // keyed by (home, definition), so the two must derive the same home, and teamRootOf's
    // no-ancestor fallback would point a hand run's CODEX_HOME at a `.tumwater` in a shared
    // directory (paths.ts's phantom-root caution) that `prepare` never keyed on.
    const home = codexHome(resolvedBackendConfig(run.config, "codex"), nearestTumwaterRoot(run.sessionDir));
    const env = codexEnv(base, { home });
    const { sessionId, resumed } = resolveCodexSession(run, home);
    const thinking = run.config.thinking;
    // The effort (parts 5/9 and 8/9): ride the thinking level through the decoder, then gate
    // it on the model's cataloged effort levels — a level the model does not list is never
    // sent (codexEffort's `levels` half). No home (no catalog) leaves the value unclamped, as
    // before part 8/9.
    const catalog: Map<string, CodexCatalogEntry> =
      home === undefined ? new Map<string, CodexCatalogEntry>() : readCodexCatalog(home);
    const effort =
      thinking === undefined ? undefined : codexEffort(thinking, catalog.get(run.config.model ?? "")?.levels);
    // The guards' trust (part 6/9 and the kill guard's part): `prepare` resolved it under this
    // run's env and home and stored the definitions' entries keyed by (home, definition), so
    // `invocation` reads them synchronously. ALL definitions trusted or NONE: the hook `-c`
    // value carries every definition as one array and the trust `-c` value every entry as one
    // table (codex is last-wins on the same key), so one definition whose lookup failed leaves
    // the run carrying neither, since an untrusted hook would be skipped silently anyway.
    // tumwater never passes `--dangerously-bypass-hook-trust` (findings 1 and 4).
    const definitions = codexGuardDefinitions();
    const trustArgs: { key: string; hash: string }[] = [];
    let allTrusted = true;
    for (const definition of definitions) {
      const state = writeGuardTrust.get(writeGuardKey(home, definition));
      if (state?.kind !== "trust") {
        allTrusted = false;
        break;
      }
      trustArgs.push(state.trust);
    }
    const guardArgs = allTrusted
      ? ["-c", codexHookArg(definitions), "-c", codexHookTrustArg(trustArgs)]
      : undefined;
    const { args, stdin } = codexArgs({
      model: run.config.model ?? "",
      ...(effort !== undefined ? { effort } : {}),
      ...(resumed && sessionId !== undefined ? { resumeId: sessionId } : {}),
      ...(guardArgs !== undefined ? { guardArgs } : {}),
      args: resolvedBackendConfig(run.config, "codex").args,
      prompt: run.prompt,
    });
    // A resumed run returns its id so the runner's pre-spawn ledger record carries it; a fresh
    // run has none until the stream names it (the runner's stream-mint pass appends it).
    return { args, stdin, env, ...(resumed && sessionId !== undefined ? { sessionId } : {}) };
  },

  async prepare(run: AgentRunSpec): Promise<void> {
    // Resolve the guards' trust under the same env and home invocation will use (the
    // run's CODEX_HOME, plans/codex-write-guard.md "Trust (parts 4–5)"), so the trust an
    // invocation later reads was looked up under the run's own config. One batch lookup
    // resolves every definition — the probe installs the whole set, so one `app-server` start
    // answers every hook — and the entries are single-flighted per home. It never throws a run
    // away: a failed lookup records `off` for every definition (and warns once per home) and
    // the run continues unguarded.
    const root = nearestTumwaterRoot(run.sessionDir);
    const base = backendRunEnv(run);
    const home = codexHome(resolvedBackendConfig(run.config, "codex"), root);
    const env = codexEnv(base, { home });
    const definitions = codexGuardDefinitions();
    const keys = definitions.map((definition) => writeGuardKey(home, definition));
    if (keys.every((key) => writeGuardTrust.has(key))) {
      for (const key of keys) warnGuardOffOnce(home, root, writeGuardTrust.get(key)!);
      return;
    }
    // Single-flight per home: a run whose batch is being resolved (or partially resolved) shares
    // the one in-flight lookup, so concurrent runs start one `app-server`.
    let promise = writeGuardInFlight.get(home);
    if (promise === undefined) {
      promise = (async (): Promise<void> => {
        try {
          const trusts = await codexHookTrusts(root, {
            bin: run.agentBin,
            env,
            cwd: run.cwd,
            definitions,
            timeoutMs: codexTrustLookupTimeoutMs,
          });
          keys.forEach((key, i) => writeGuardTrust.set(key, { kind: "trust", trust: trusts[i]! }));
        } catch (error) {
          const reason = errorMessage(error);
          for (const key of keys) {
            if (!writeGuardTrust.has(key)) writeGuardTrust.set(key, { kind: "off", reason });
          }
        }
      })();
      writeGuardInFlight.set(home, promise);
    }
    await promise;
    if (writeGuardInFlight.get(home) === promise) writeGuardInFlight.delete(home);
    for (const key of keys) {
      const state = writeGuardTrust.get(key);
      if (state !== undefined) warnGuardOffOnce(home, root, state);
    }
  },

  translator() {
    return codexTranslator();
  },

  imageInput(model: string | undefined): boolean {
    // Answer from the model catalog (part 8/9): a model reads images when its catalog entry's
    // `input_modalities` say so; a model missing from the catalog — or a run with no home to
    // read — answers false, the safe direction, so a blind image read is never silently
    // assumed readable. The home is the team's `backends.codex.configDir`, found by walking
    // up from the process's working directory to its `.tumwater` root and loading the config
    // there, the same root the runs' home and account live under (like opencode's cache).
    if (model === undefined) return false;
    const root = teamRootOf(process.cwd());
    const { config } = loadConfigSafe(root);
    const home = codexHome(resolvedBackendConfig(config ?? {}, "codex"), root);
    if (home === undefined) return false;
    return readCodexCatalog(home).get(model)?.images === true;
  },

  resumable(dir: string, opts: { kind: string; agent: string; cwd?: string }): boolean {
    const record = resumableSession(dir, { kind: opts.kind, agent: "codex", cwd: opts.cwd });
    if (record === null || !THREAD_ID_RE.test(record.id)) return false;
    const root = teamRootOf(dir);
    const { config } = loadConfigSafe(root);
    const home = codexHome(resolvedBackendConfig(config ?? {}, "codex"), root);
    if (home === undefined) return false;
    return findRollout(home, record.id) !== null;
  },

  afterRun(run: AgentRunSpec, invocation: AgentInvocation, translator: CodexStreamTranslator): string[] {
    const ct = translator;
    const home = codexHome(resolvedBackendConfig(run.config, "codex"), nearestTumwaterRoot(run.sessionDir));
    const id = invocation.sessionId ?? ct.sessionId?.();
    const fresh = invocation.sessionId === undefined;
    // The rollout is authoritative, so its loss is worth one warning: a fresh run keeps the
    // stream's own usage as a fallback, a resumed run records none (design §5, finding 4).
    const fallback = (): string[] => {
      ct.flagUsagePartial();
      if (!fresh) return [];
      const usage = ct.turnCompletedUsage();
      return usage !== undefined ? [JSON.stringify({ type: "run_usage", ...usage })] : [];
    };
    if (home === undefined || id === undefined) return fallback();
    const rollout = findRollout(home, id);
    if (rollout === null) return fallback();
    // The rollout is read as a bounded tail window, never whole — see readRolloutLines. The
    // stream never exposes the turn id — only the thread id that names the rollout file
    // (real captures' `task_started.turn_id` is a different UUID), so the reader selects the
    // last block, this run's, from the file the thread id located.
    const { lines, switchedTo } = readRolloutLines(rollout, {
      requestedModel: run.config.model ?? "",
    });
    if (lines.length === 0) return fallback();
    // Codex can switch models on a usage limit by itself (finding 24): warn once and record
    // the model that actually ran in the rollout's reading.
    if (switchedTo !== undefined) ct.flagModelSwitched(run.config.model ?? "", switchedTo);
    return lines;
  },

  classifyExit: classifyCodexExit,
};
