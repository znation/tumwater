/** The process-wide, time-throttled and resolve-once caches, registered once so a fresh
 * in-process `runCli` call starts from the same empty state a fresh process does (the test
 * harness runs eligible CLI commands in-process, so module state shared across calls would
 * leak between runs). Each cache module registers its own reset at module scope; runCli calls
 * `resetProcessCaches()` first. Content-keyed and stat-keyed caches (files/stat-cache.ts,
 * ledgers keyed by path) need nothing: a long-lived orchestrator already relies on them. */
const resets = new Set<() => void>();

/** Register a reset callback. Called once per cache module at module scope. */
export function registerProcessCache(reset: () => void): void {
  resets.add(reset);
}

/** Reset every registered cache. */
export function resetProcessCaches(): void {
  for (const reset of resets) reset();
}
