/**
 * The config keys the dashboard's Settings view may show and edit: the top-level settings
 * an operator changes often from the browser. Everything else — customRoles, the per-role
 * maps — stays CLI/director territory (the plan's curation decision, 2026-10-02). One
 * constant so handleConfig (GET /api/config) and handleConfigSet (POST /api/config-set)
 * cannot drift apart on what is editable.
 *
 * This is config vocabulary, not HTTP vocabulary — it names which tumwater.json keys are
 * browser-editable — so it lives beside the other config-key lists (config-schema.ts's
 * TOP_LEVEL_KEYS, config-write.ts's per-key validators) rather than in the endpoint module
 * that first consumed it. The run-concurrency knobs (maxConcurrent,
 * maxConcurrentChecks, worktreeSlots) joined the set because
 * tumwater doctor's own contention checks name them for the operator to raise
 * (checkWorktreePool, checkCheckContention); the per-role maps and
 * customRoles still stay CLI/director territory — with one user-directed exception: the two
 * instance roles' counts (`roles.feature.instances`, `roles.bugfix.instances`) also live here,
 * because the dashboard is where the operator sets how many feature and bugfix runs happen at
 * once (2026-10-31). The rest of the per-role maps and
 * customRoles still stay CLI/director territory. The browser side mirrors the set for its labels
 * (ui/gui/gui-client-settings.ts's SETTINGS_KEYS), a manual copy; the GET /api/config test
 * pins the served key set to this list, and the settings test pins the browser copy's keys
 * and order to it.
 */
export const EDITABLE_CONFIG_KEYS = [
  "provider",
  "model",
  "fallback",
  "maxDailyCostUsd",
  // The run-concurrency knobs tumwater doctor's contention checks name for the operator to
  // raise (checkCheckContention) — grouped so the Settings card that shows the advice can apply it.
  "maxConcurrent",
  // The two instance roles' counts: how many feature/bugfix runs may run at once
  // (src/roles/runner-ids.ts's runnerIds). The only per-role keys in this set — validateConfig
  // accepts `instances` for feature and bugfix only.
  "roles.feature.instances",
  "roles.bugfix.instances",
  "maxConcurrentChecks",
  "worktreeSlots",
  "quietHours",
  "notify",
  // The per-backend section (plans/agent-backends.md, part 4a/7): the whole `agents` object is
  // edited here as JSON. The CLI's dotted `backends.<id>.bin`/`.args` merge one field at a time.
  "backends",
  // The declared check (plans/portability.md §6/7, the no-check row): its Settings row is the
  // surfaced remedy for the `no-check` info alert — set `check.command` and the alert clears.
  "check",
  // No-decision mode (GitHub issue #10): the director's decide-instead-of-surface flag — the
  // Settings card's Auto-decide questions row; persisted in tumwater.json, live while running.
  "autoDecide",
  // Maintenance mode (GitHub issue #11): the operator's standing project stance, toggled from the
  // Settings card; parts 2/3 and 3/3 bind it to the feature-role hold and the plan-role prompt.
  "maintenanceMode",
] as const;
