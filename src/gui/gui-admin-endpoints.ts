/**
 * The dashboard's GET settings/admin handlers (src/gui/gui-routes.ts routes to them):
 * prompt-text, doctor, config, config-diff, retire-list, brief, and principles. Each answers
 * its request and touches no socket beyond its own `res`; the domain work lives one layer down
 * (doctor/doctor.js, config/config.js, operator/operator-retire.js), so this module only adapts
 * HTTP onto it.
 * it is barrelled into gui/gui-endpoints.ts beside the other per-family GET endpoint modules.
 */
import { runDoctor } from "../doctor/doctor.js";
import type { DoctorReport } from "../doctor/doctor-checks.js";
import { knownRoleIds, loadConfigSafe, nonDefaultConfigEntries } from "../config/config.js";
import { configuredInstances, runnerEnabled } from "../roles/runner-ids.js";
import type { TumwaterConfig } from "../config/config-schema.js";
import { artifactPhrase, previewRetire } from "../operator/operator-retire.js";
import { EDITABLE_CONFIG_KEYS } from "../config/config-editable-keys.js";
import { BRIEF_TEXT_MAX_CHARS, NO_BRIEF_MESSAGE, readBrief } from "../brief/brief.js";
import { PRINCIPLES_MAX_CHARS } from "../prompt/principles.js";
import { readRegularTextOrNull } from "../files/files.js";
import path from "node:path";
import { readQueuedPromptBody } from "../inbox/inbox-edit.js";
import { listWideScope, queuedListRows } from "../inbox/inbox.js";
import { requireQueueFileName, requireRole } from "./gui-args.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { okGone, sendJson } from "./gui-http-body.js";

/** The role+file pair both queued-prompt GETs (/api/prompt-text, /api/prompt-show) validate
 * identically: an unknown role and a file name failing the shared basename guard each answer
 * 400 through their own guard (requireRole, requireQueueFileName), which send the response
 * themselves — so a null here means "answered, stop". The director is the default role. */
function queuedPromptTarget(
  q: URLSearchParams,
  res: http.ServerResponse,
  root: string,
): { role: string; file: string } | null {
  const roleParam = requireRole(root, res, q.get("role") ?? undefined, true);
  if (roleParam === null) return null;
  const file = requireQueueFileName(res, q.get("file"));
  if (file === null) return null;
  return { role: roleParam ?? DIRECTOR_ROLE, file };
}

/** The Settings GETs' (/api/config, /api/config-diff, /api/retire) one config load: the same
 * load path `tumwater config get` uses (loadConfigSafe, defaults merged in), so a broken or
 * invalid tumwater.json answers all three 500 with validateConfig's message instead of serving
 * a half-empty panel. It sends that 500 itself, so a null here means "answered, stop". */
function loadSettingsConfig(res: http.ServerResponse, root: string): TumwaterConfig | null {
  const { config, error } = loadConfigSafe(root);
  if (config === undefined) {
    sendJson(res, 500, { error });
    return null;
  }
  return config;
}
import type http from "node:http";
/** Handle GET /api/prompt-text?file=<name>[&role=<id>]: one queued prompt's editable body —
 * the text an edit replaces, for the dashboard's per-row edit affordance (PLANS.md
 * 2026-10-11). The prompt is addressed by its queue-file basename (the /api/prompt-cancel
 * address), so a stale poll's snapshot can never read the wrong entry; the not-before deferral
 * marker and the `[image attached: …]` reference block are stripped, both plumbing the edit
 * carries over unchanged. The role is optional (absent reads the director's queue) and
 * validates exactly like /api/transcript; a file name failing the shared
 * requireQueueFileName guard is a user-input error answered 400 with nothing read. A
 * vanished file answers 200 { ok: true, status: "gone" } — the role already dequeued
 * it, which is data for the UI, not a server fault. Reads one file directly, so it works
 * whether or not the team is running. */
export function handlePromptText(q: URLSearchParams, res: http.ServerResponse, root: string): void {
  const target = queuedPromptTarget(q, res, root);
  if (target === null) return;
  const { role, file } = target;
  const text = readQueuedPromptBody(root, role, file);
  if (text === null) {
    okGone(res);
    return;
  }
  sendJson(res, 200, { ok: true, text });
}
/** Handle GET /api/doctor: the same DoctorReport `tumwater doctor --json` prints, so the
 * Settings view's Health check card and the CLI cannot disagree. Read-only — the checks write
 * nothing (runDoctor's own contract) — and it works whether or not the team is running. `run`
 * exists so tests can skip the host probes; a throw reaches the server's outer 500. */
export async function handleDoctor(
  res: http.ServerResponse,
  root: string,
  run: (root: string) => Promise<DoctorReport> = (r: string) => runDoctor(r),
): Promise<void> {
  sendJson(res, 200, await run(root));
}
// One value per curated key: the two dotted instance keys resolve through configuredInstances,
// the one reader of an instance count, so an unset key answers that reader's default
// (DEFAULT_INSTANCES) instead of a fallback written here — the Settings card and the scheduler
// cannot then disagree about what an absent count means. The key's base role is the middle
// segment. Every other key is a top-level record entry, null when the file leaves it unset.
function settingsValue(config: TumwaterConfig, key: string): unknown {
  if (key === "roles.feature.instances" || key === "roles.bugfix.instances")
    return configuredInstances(config, key.split(".")[1] as string);
  return (config as unknown as Record<string, unknown>)[key] ?? null;
}
/** Handle GET /api/config: the Settings view's resolved values for exactly
 * EDITABLE_CONFIG_KEYS — read through the same load path `tumwater config get` uses
 * (loadConfigSafe, defaults merged in), so the page shows what the team would actually
 * load. A broken or invalid tumwater.json answers 500 with validateConfig's message instead
 * of serving a half-empty panel. */
export function handleConfig(res: http.ServerResponse, root: string): void {
  const config = loadSettingsConfig(res, root);
  if (config === null) return;
  const out: Record<string, unknown> = {};
  for (const key of EDITABLE_CONFIG_KEYS) out[key] = settingsValue(config, key);
  sendJson(res, 200, out);
}
/** Handle GET /api/config-diff: the Settings view's "Changed from defaults" card — the resolved
 * settings that differ from the built-in defaults, the same list `tumwater config --diff` prints
 * (nonDefaultConfigEntries), as an array of { key, value } so the card keeps its order. Read
 * through the same load path as /api/config, so a broken or invalid tumwater.json answers the
 * same 500. Read-only. */
export function handleConfigDiff(res: http.ServerResponse, root: string): void {
  const config = loadSettingsConfig(res, root);
  if (config === null) return;
  sendJson(res, 200, { entries: nonDefaultConfigEntries(config).map(([key, value]) => ({ key, value })) });
}
/** Handle GET /api/retire: the Settings view's "Disabled roles" card — every configured,
 * disabled, non-director role, with what `tumwater retire` would remove (previewRetire, so the
 * rails and wording are the CLI's) and the rails' objections. `wouldRemove` is empty when there
 * is nothing to retire (a role disabled with a clean checkout), so the card can also re-enable
 * a role via POST /api/role-enable. Read-only (previewRetire's contract) and works whether or
 * not the team runs; a throw reaches the server's outer 500, an unreadable tumwater.json
 * answers 500 like /api/config. */
export async function handleRetireList(res: http.ServerResponse, root: string): Promise<void> {
  const config = loadSettingsConfig(res, root);
  if (config === null) return;
  const roles = [];
  for (const role of knownRoleIds(config).filter((id) => id !== DIRECTOR_ROLE && !runnerEnabled(config, id))) {
    const { wouldRemove, objections } = await previewRetire(root, role);
    roles.push({ role, wouldRemove, phrases: wouldRemove.map((a) => artifactPhrase(a, role)), objections });
  }
  sendJson(res, 200, { roles });
}
/** Handle GET /api/principles: the same { file, text, chars, maxChars } object the CLI
 * `tumwater principles --json` prints — the dashboard's read-only Principles card. Reads the
 * file straight (not readPrinciples, which truncates for prompt injection) and answers 200 with the
 * trimmed text whole; 404 with the CLI's own sentence when the file is missing. Read-only. */
export function handlePrinciples(res: http.ServerResponse, root: string): void {
  const raw = readRegularTextOrNull(path.join(root, "PRINCIPLES.md"));
  if (raw === null) return sendJson(res, 404, { error: "no PRINCIPLES.md found — run tumwater init first" });
  const text = raw.trim();
  sendJson(res, 200, { file: "PRINCIPLES.md", text, chars: text.length, maxChars: PRINCIPLES_MAX_CHARS });
}
/** Handle GET /api/brief: the brief file's name and the current brief text (what
 * `tumwater brief --json` prints), or 404 when no brief carries a prompt block. */
export function handleBrief(res: http.ServerResponse, root: string): void {
  const brief = readBrief(root);
  if (brief === null) return sendJson(res, 404, { error: NO_BRIEF_MESSAGE });
  sendJson(res, 200, { file: brief.file, prompt: brief.prompt, chars: brief.prompt.length, maxChars: BRIEF_TEXT_MAX_CHARS });
}
/** Handle GET /api/prompt-show?role=<id>&file=<name>: one queued prompt's full text — the
 * browser twin of `tumwater prompt --show <n>`, for the dashboard's Queued-tab View button
 * (PLANS.md 2026-12-02). Reads the same list-shaped row the CLI's --list --json carries, so
 * `position`/`notBeforeMs` cannot drift from --list; the text is the queue body with the
 * `tumwater:not-before` marker stripped and the `[image attached: …]` reference lines kept.
 * A missing row answers the shared gone shape; a name failing the shared basename guard or an
 * unknown role follows /api/prompt-text's 400 rules. */
export function handlePromptShow(q: URLSearchParams, res: http.ServerResponse, root: string): void {
  const target = queuedPromptTarget(q, res, root);
  if (target === null) return;
  const { role, file } = target;
  const row = queuedListRows(root, role, listWideScope(root)).find((r) => r.file === file);
  if (!row) {
    okGone(res);
    return;
  }
  sendJson(res, 200, { ok: true, prompt: row });
}
