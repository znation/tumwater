/** The data half of OpenCode free-ness (plans/opencode-backend.md §7; part 6a/7): a bounded
 * fetch of models.dev's `api.json` — the catalog OpenCode itself caches (finding 10) — a parse
 * that keeps only the providers the config routes through OpenCode, a cache at
 * `.tumwater/state/opencode-models.json` that survives a failed fetch, and
 * `opencodeModelFree` as the one free-ness predicate its consumers read, plus
 * `observeOpencodeRun`, which demotes a catalog-free model an observed run bills for. The
 * consumers live elsewhere: the budget gate, the fallback view and the status badge read
 * `opencodeModelFree` (part 6b/7), the runner calls `observeOpencodeRun` after a run (part
 * 6c/7), and the startup gate seeds the cache the doctor reads (part 7/7). */

import { spawnSync } from "node:child_process";
import { isJsonObject, validEntries } from "../../files/json-object.js";
import { readJsonFile, writeJsonAtomic } from "../../files/json-files.js";
import { cachedByStat, type StatKeyedValue } from "../../files/stat-cache.js";
import { errorMessage } from "../../text/text.js";
import { DAY_MS, isDateInstant } from "../../text/datetime.js";
import { opencodeModelsPath } from "../../paths.js";
import { logEventBestEffort, type HarnessEventInput } from "../../events/events.js";
import { opencodeQualifiedModel } from "./opencode-args.js";

/** models.dev's catalog, the data OpenCode caches in its database `kv` table (finding 10). */
const CATALOG_URL = "https://models.dev/api.json";

/** The fetch bound (finding 10; the plan's 30 s): OpenCode prices from the same endpoint at
 * most once a day, so a slow or wedged network must not hold the team up. */
const CATALOG_FETCH_TIMEOUT_MS = 30_000;

/** How long a fetched cache is trusted before it is refreshed. */
const CATALOG_CACHE_TTL_MS = DAY_MS;

/** One model the config routes through OpenCode: whether it is free (input and output cost both
 * 0 in the catalog) plus the fields its surfaces read (per-M prices for the doctor's OpenCode
 * rows, the context window, image input and the effort levels). `billedAt`, set when a run
 * reports a nonzero cost on a catalog-free model, demotes a free model to priced and is the
 * only field that must survive a cache refresh. */
interface OpencodeCatalogModel {
  /** Input and output cost are both 0 in the catalog. */
  free: boolean;
  /** Input cost per million tokens. */
  inputPerM?: number;
  /** Output cost per million tokens. */
  outputPerM?: number;
  /** `limit.context` — the model's context window. */
  context?: number;
  /** `modalities.input` includes `"image"`. */
  images?: boolean;
  /** The `values` of the `reasoning_options` entries whose `type` is `"effort"` — the thinking
   * levels a variant `#level` may select (finding 9). */
  efforts?: string[];
  /** Set when an observed cost marks this catalog-free model priced (part 6c/7). */
  billedAt?: number;
}

/** The cached catalog: when it was fetched (epoch ms), the `opencode --version` that fetched
 * it (a version change forces a refresh), and the kept models keyed `<provider>/<model>`. */
export interface OpencodeCatalogCache {
  fetchedAt: number;
  cliVersion?: string;
  models: Record<string, OpencodeCatalogModel>;
}

/** Per-catalog cache of the parsed catalog, keyed by the models.json path: the status
 * snapshot and the budget gate both poll it every second while the file changes only when a
 * refresh re-fetches models.dev — and it grows with the models.dev catalog — so an
 * unchanged file costs one stat per poll instead of a re-read plus a JSON.parse and a
 * validation of the whole file (the same stat-keyed contract readOpencodeCache's siblings
 * readCodexCatalog, readPiProviders and readMergeQueue already use). Any write invalidates
 * via dev/ino/mtime/size (stat-cache.cachedByStat's freshness check). */
const catalogCache = new Map<string, StatKeyedValue<OpencodeCatalogCache>>();

/** A structural copy of a parsed catalog, so a caller that mutates its own result (e.g.
 * observeOpencodeRun sets `billedAt` on an entry) never reaches the shared cache entry; the
 * next poll re-derives from the file. The entries are plain data (`efforts` arrays included)
 * so a shallow model-object spread suffices. */
function cloneCache(cache: OpencodeCatalogCache): OpencodeCatalogCache {
  const models: Record<string, OpencodeCatalogModel> = {};
  for (const [key, entry] of Object.entries(cache.models)) {
    models[key] = entry.efforts !== undefined ? { ...entry, efforts: [...entry.efforts] } : { ...entry };
  }
  return { fetchedAt: cache.fetchedAt, cliVersion: cache.cliVersion, models };
}

/** An injectable catalog GET: takes the URL and timeout bound and returns the parsed JSON body,
 * throwing on any failure. The default is node's built-in `fetch`; tests supply a fake so no
 * real network is touched. */
export type CatalogFetch = (url: string, timeoutMs: number) => Promise<unknown>;

const defaultFetch: CatalogFetch = async (url, timeoutMs) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`models.dev catalog ${res.status} ${res.statusText}`);
  return res.json();
};

/** GET models.dev's catalog, bounded at 30 s. Returns the parsed JSON body, or the injected
 * (or default) fetch throws on a failure. So a spare `opencode` binary is never needed just to
 * cable this up; the version check that forces a refresh lives in refreshOpencodeCatalog. */
async function fetchOpencodeCatalog(fetchFn: CatalogFetch = defaultFetch): Promise<unknown> {
  return fetchFn(CATALOG_URL, CATALOG_FETCH_TIMEOUT_MS);
}

/** The catalog root `parseOpencodeCatalog` iterates: models.dev's live api.json puts the provider
 * map at the top level, OpenCode's cached copy wraps that same map under a `body` key. */
function catalogRoot(body: unknown): Record<string, unknown> {
  const root = isJsonObject(body) ? body : {};
  // models.dev's api.json IS the provider map; OpenCode's cached copy wraps that map under `body`.
  const wrapped = root.body;
  return isJsonObject(wrapped) ? wrapped : root;
}

/** The free/priced reads from a per-model cost block: whether it is present and yields two zero
 * per-M prices. A missing cost block is unknown price data, and treating it as $0 is the unsafe
 * direction for a budget gate. */
function modelPricing(m: Record<string, unknown>): {
  costed: boolean;
  free: boolean;
  inputPerM: unknown;
  outputPerM: unknown;
} {
  const cost = isJsonObject(m.cost) ? m.cost : undefined;
  const input = cost?.input ?? 0;
  const output = cost?.output ?? 0;
  return {
    costed: cost !== undefined,
    free: cost !== undefined && input === 0 && output === 0,
    inputPerM: input,
    outputPerM: output,
  };
}

/** The effort levels from a per-model object: the `values` of the `reasoning_options` entries
 * whose `type` is `"effort"`. */
function modelEfforts(m: Record<string, unknown>): unknown[] {
  if (!Array.isArray(m.reasoning_options)) return [];
  return m.reasoning_options.flatMap((r: unknown) =>
    isJsonObject(r) && r.type === "effort" && Array.isArray(r.values) ? (r.values as unknown[]) : [],
  );
}

/** Build one catalog model from an untrusted per-model object, null when it is malformed. */
function catalogModelFrom(m: Record<string, unknown>): OpencodeCatalogModel | null {
  const pricing = modelPricing(m);
  const model: Record<string, unknown> = { free: pricing.free };
  if (pricing.costed) {
    model.inputPerM = pricing.inputPerM;
    model.outputPerM = pricing.outputPerM;
  }
  if (isJsonObject(m.limit) && m.limit.context !== undefined) model.context = m.limit.context;
  if (isJsonObject(m.modalities) && Array.isArray(m.modalities.input)) {
    model.images = m.modalities.input.includes("image");
  }
  const efforts = modelEfforts(m);
  if (efforts.length > 0) model.efforts = efforts;
  return isOpencodeCatalogModel(model) ? model : null;
}

/** Parse models.dev's `api.json` into the models the config routes through OpenCode: always the
 * `opencode` provider, plus every provider named in `providers` (the config's
 * `opencode/<provider>/…` routes — `opencode-go` and so on). The live `GET /api.json` returns
 * the provider map at the top level; OpenCode's cached copy wraps that same map under a `body`
 * key (the 2.0.32 capture in test/fixtures), so both shapes are accepted. Each kept model is
 * keyed `<provider>/<model>`. A model never present yields no entry, so an unknown model is
 * automatically "not free" to opencodeModelFree. The body is untrusted network data: a malformed
 * provider or model is skipped, never thrown on. */
export function parseOpencodeCatalog(body: unknown, providers: readonly string[]): Record<string, OpencodeCatalogModel> {
  const out: Record<string, OpencodeCatalogModel> = {};
  for (const [provider, providerInfo] of Object.entries(catalogRoot(body))) {
    if (provider !== "opencode" && !providers.includes(provider)) continue;
    if (!isJsonObject(providerInfo) || !isJsonObject(providerInfo.models)) continue;
    for (const [id, m] of Object.entries(providerInfo.models)) {
      if (!isJsonObject(m)) continue;
      const model = catalogModelFrom(m);
      if (model !== null) out[`${provider}/${id}`] = model;
    }
  }
  return out;
}

/** True when the catalog says the model is free and no run has marked it billed (part 6c/7).
 * A model missing from the cache, a priced one, and a free one with `billedAt` set are all not
 * free — the safe direction for a budget gate. */
export function opencodeModelFree(cache: OpencodeCatalogCache, model: string): boolean {
  const entry = cache.models[model];
  return entry !== undefined && entry.free && entry.billedAt === undefined;
}

/** The catalog cache key for an opencode run's resolved selector: the `<provider>/<model>`
 * form part 6a/7 keys the cache by. Delegates the bare-gateway-prefix rule to
 * opencode-args.ts's opencodeQualifiedModel (the single home), so the key a run is priced by
 * always matches the id a run is invoked by. */
export function opencodeModelKey(selector: string): string {
  return opencodeQualifiedModel(selector);
}

/** Options for observeOpencodeRun, every moving part injectable so the demo logic is testable
 * with no real event feed. */
interface OpencodeObserveOptions {
  /** The event-feed source (role id) for the `opencode_free_model_billed` event. */
  source: string;
  /** Overrides Date.now, for a deterministic `billedAt` stamp. */
  now?: () => number;
  /** Overrides the event logger (default logEventBestEffort), for tests. */
  log?: (event: HarnessEventInput) => void;
}

/** Demote a catalog-free model the moment a run bills it (part 6c/7): when a run reports a
 * nonzero cost on a model the cache calls free, mark that entry priced (`billedAt`) in the
 * cache and log `opencode_free_model_billed` {model, costUsd} once. A subsequent priced run on
 * the same model sees `billedAt` already set and stays silent, and the next
 * `opencodeModelFree` answer for it is false. A run reporting $0, a priced model, or an
 * unknown model leaves the cache untouched — a $0 run never demotes (missing and priced
 * models are already "not free" to opencodeModelFree). Best-effort like observeClaudeAccount:
 * the caller wraps the write/log in try/catch so an unwritable cache or feed never fails the
 * run that observed it. Returns the cache after the observation, or null when nothing changed. */
export function observeOpencodeRun(
  root: string,
  run: { model: string; costUsd: number },
  opts: OpencodeObserveOptions,
): OpencodeCatalogCache | null {
  const cache = readOpencodeCache(root);
  const entry = cache.models[run.model];
  if (entry === undefined || !entry.free || entry.billedAt !== undefined || run.costUsd <= 0) {
    return null;
  }
  entry.billedAt = opts.now !== undefined ? opts.now() : Date.now();
  writeOpencodeCache(root, cache);
  const log = opts.log !== undefined ? opts.log : (e: HarnessEventInput) => logEventBestEffort(root, e);
  log({ source: opts.source, type: "opencode_free_model_billed", model: run.model, costUsd: run.costUsd });
  return cache;
}

function isOpencodeCatalogModel(value: unknown): value is OpencodeCatalogModel {
  if (!isJsonObject(value) || typeof value.free !== "boolean") return false;
  const numbers = [value.inputPerM, value.outputPerM, value.context];
  if (!numbers.every((n) => n === undefined || (typeof n === "number" && Number.isFinite(n)))) return false;
  // billedAt is a date, not just a number: doctor renders it through `new Date` (the
  // "billed once on …" demotion line), and a hand-edited cache file can carry a finite stamp
  // outside Date's ±8.64e15 range (JSON's `1e16`), which would render as NaN-NaN-NaN. A stamp
  // the Date constructor cannot represent drops the whole entry — an unknown model reads as not
  // free (INV-BV1), the safe direction for the budget gate; keeping it would print NaN.
  if (value.billedAt !== undefined && !(typeof value.billedAt === "number" && isDateInstant(value.billedAt))) {
    return false;
  }
  if (value.images !== undefined && typeof value.images !== "boolean") return false;
  return (
    value.efforts === undefined ||
    (Array.isArray(value.efforts) && value.efforts.every((e) => typeof e === "string"))
  );
}

/** Read the cached catalog, or an empty one (fetchedAt 0, no models) when the file is missing
 * or malformed — the harness's no-data policy, so a torn write reads as "needs a refresh".
 * Exported so the opencode backend's adapter (part 6d/7) and doctor can read the same cache
 * without triggering a network fetch. The synchronous read the sync poll surfaces
 * (pollBudgetGate, collectBudget) use to thread the catalog-cache into their free-ness reads
 * (part 6b/7); the async refresh (which runs once per process at the startup gate) is what
 * fills the file in. Entries that are not well-formed catalog models are dropped, so a foreign
 * entry reads as a model missing from the cache — not free. */
export function readOpencodeCache(root: string): OpencodeCatalogCache {
  const file = opencodeModelsPath(root);
  const cached = cachedByStat(
    catalogCache,
    file,
    file,
    () => {
      // readJsonFile is the shared "missing or torn reads as no data" policy; a torn write
      // or a malformed file reads as an empty cache (fetchedAt 0), exactly as before.
      const existing = readJsonFile<Partial<OpencodeCatalogCache>>(file);
      if (existing !== null && typeof existing.fetchedAt === "number" && isJsonObject(existing.models)) {
        return {
          fetchedAt: existing.fetchedAt,
          cliVersion: typeof existing.cliVersion === "string" ? existing.cliVersion : undefined,
          models: validEntries(existing.models, isOpencodeCatalogModel),
        };
      }
      return { fetchedAt: 0, models: {} };
    },
    cloneCache,
  );
  return cached ?? { fetchedAt: 0, models: {} };
}

/** Persist the catalog cache atomically under `.tumwater/state/`. */
export function writeOpencodeCache(root: string, cache: OpencodeCatalogCache): void {
  writeJsonAtomic(opencodeModelsPath(root), cache);
}

/** Read the installed opencode CLI's version, undefined when it cannot be read (no binary, a
 * timeout, or a spawn failure). A changed version forces a catalog refresh: OpenCode serves from
 * the same models.dev data, so a new CLI may route to providers the old cache does not know.
 * `bin` is the configured opencode binary (default `opencode` on PATH), so the seed probes the
 * same binary the runs spawn. */
function readCliVersion(bin = "opencode"): string | undefined {
  try {
    // SIGKILL, not the default SIGTERM: a child that traps SIGTERM survives the timeout and
    // spawnSync's synchronous block waits it out forever, wedging the refresh that seeds the
    // catalog cache. The timeout's reading (empty stdout) stays the undefined-version fallback.
    const res = spawnSync(bin, ["--version"], {
      stdio: "pipe",
      encoding: "utf8",
      timeout: 5_000,
      killSignal: "SIGKILL",
    });
    const version = res.stdout?.trim();
    return version === undefined || version === "" ? undefined : version;
  } catch {
    return undefined;
  }
}

/** Options for refreshOpencodeCatalog, every moving part injectable so the cache logic is
 * testable with no network and no real CLI. */
interface OpencodeRefreshOptions {
  /** The providers the config routes through OpenCode (`opencode/<provider>/…`), passed to
   * parseOpencodeCatalog. */
  providers: readonly string[];
  /** Overrides the default models.dev fetch. */
  fetch?: CatalogFetch;
  /** Overrides the `opencode --version` probe. */
  cliVersion?: string;
  /** The configured opencode binary to probe for the version (default `opencode` on PATH), so
   * the seed checks the same binary the runs spawn instead of a different one on PATH. */
  cliBin?: string;
  /** Overrides Date.now, for a deterministic age check. */
  now?: () => number;
  /** Called once when a fetch fails but an old cache is kept (part 6a's "logs one warning"),
   * with the fetch failure's cause in the message. */
  warn?: (message: string) => void;
}

/** Whether the cache is missing or older than CATALOG_CACHE_TTL_MS at `now`. The age rule
 * refreshOpencodeCatalog and the poll-driven refresh (newOpencodeCatalogRefresh) share. */
export function opencodeCatalogStale(cache: OpencodeCatalogCache, now: number): boolean {
  return cache.fetchedAt === 0 || now - cache.fetchedAt >= CATALOG_CACHE_TTL_MS;
}

/** Return a cache fresh enough to price by, fetching and persisting when the current one is
 * missing, stale (older than 24 h) or fetched by a different `opencode --version`. A failed
 * fetch keeps the old cache; it logs one warning naming the fetch failure's cause, so the
 * team still prices by the last good data. `billedAt` from the old cache survives a successful
 * refresh (part 6c/7). A failed cache write warns and returns the fetched catalog, so the next
 * start fetches again. */
export async function refreshOpencodeCatalog(root: string, opts: OpencodeRefreshOptions): Promise<OpencodeCatalogCache> {
  const now = opts.now !== undefined ? opts.now() : Date.now();
  const version = opts.cliVersion !== undefined ? opts.cliVersion : readCliVersion(opts.cliBin);
  const current = readOpencodeCache(root);
  const fresh =
    !opencodeCatalogStale(current, now) &&
    (version === undefined || current.cliVersion === version);
  if (fresh) return current;
  let body: unknown;
  try {
    body = await fetchOpencodeCatalog(opts.fetch);
  } catch (err) {
    // The cause is why the operator's models.dev fetch failed (a 5xx, a proxy refusal, a DNS or
    // timeout error); the write-failure warn below already names its cause, so the fetch warn
    // does too. Keeping the cached copy still reads — the team prices by the last good data.
    opts.warn?.(`OpenCode model catalog fetch failed (${errorMessage(err)}); keeping the cached copy`);
    return current.fetchedAt === 0 ? { fetchedAt: 0, cliVersion: version, models: {} } : current;
  }
  const parsed = parseOpencodeCatalog(body, opts.providers);
  for (const key of Object.keys(parsed)) {
    const fresh = parsed[key];
    const old = current.models[key];
    if (fresh !== undefined && old?.billedAt !== undefined) fresh.billedAt = old.billedAt;
  }
  const cache: OpencodeCatalogCache = { fetchedAt: now, cliVersion: version, models: parsed };
  try {
    writeOpencodeCache(root, cache);
  } catch (err) {
    opts.warn?.(`could not save the OpenCode model catalog: ${errorMessage(err)}`);
  }
  return cache;
}
