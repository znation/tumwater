import {
  MODEL_TIERS,
  BACKOFF_KEYS,
  BOOTSTRAP_KEYS,
  CHECK_KEYS,
  GITHUB_ISSUES_KEYS,
  REVIEW_KEYS,
  TOP_LEVEL_KEYS,
} from "./config-schema.js";
import { isHarnessCodexConfigKey } from "../agent/codex/codex-args.js";
import { isJsonObject } from "../files/json-object.js";
import { expandHomeTilde } from "../files/files.js";
import os from "node:os";
import path from "node:path";
import { isNonBlankString, isNonEmptyString, tooLongMessage } from "../text/text.js";
import { typoSuffix } from "../text/suggest.js";
import { PREFILL_REASON } from "../text/phrases.js";
import { parseQuietHours } from "../scheduling/quiet-hours.js";
import { isBackendId } from "./config-model-selector.js";
import {
  AT_LEAST_ONE,
  type NumberRule,
  checkBooleanField,
  checkKnownKeys,
  checkModelTripleField,
  checkNumberField,
  NON_NEGATIVE_INTEGER,
  checkObjectSection,
  codexConfigKey,
  checkStringArrayField,
  checkStringField,
  NON_NEGATIVE,
  NON_NEGATIVE_OR_DISABLED,
  DOLLAR_CAP,
  DURATION_NON_NEGATIVE,
  DURATION_OR_DISABLED,
  DURATION_POSITIVE,
  POSITIVE,
  POSITIVE_INTEGER,
  show,
  typeName,
  type ModelShape,
} from "./config-field-checks.js";
import {
  checkEntryBackend,
  checkRetiredSelector,
  checkSelectorHalves,
} from "./config-selector-checks.js";
import { validateAgentsBlock } from "./config-validation-agents.js";
import {
  validateFallbackBlock,
  validateModelBlock,
} from "./config-validation-model.js";
import { validateRolesAndCrossField } from "./config-validation-roles.js";

/** The GitHub issues mirror's scan clock (githubIssues.scanIntervalMinutes): a whole number of
 * minutes, at least 15, so the mirror never polls GitHub faster than the clock allows. */
const SCAN_INTERVAL_MINUTES: NumberRule = {
  ok: (n) => Number.isInteger(n) && n >= 15,
  what: "a whole number of minutes, at least 15",
};

/** Schema validation for tumwater.json: validateConfig, the gate every load and save passes
 * through (config.ts's load/save, config-write-whole.ts's budget editing and
 * config-request.ts's director config requests), judged against the key allow-lists and
 * value shapes that live beside the types
 * they mirror in config-schema.ts. Split out of config.ts — which keeps defaultConfig and the
 * read side (load/save/cache, per-role views) — because this is a self-contained concern:
 * it depends only on the schema, the role catalog (allRoleIds), and message wording, not on
 * any persistence. The generic check machinery those rules share — message rendering, the
 * unknown-key and known-role guards, the NumberRule table, and the per-field type checkers —
 * lives in config-field-checks.ts; this module is the section-by-section rules plus the
 * cross-field checks, and the one export gate (validateConfig) for them. */

/** Validate tumwater.json values, so a typo fails fast with an actionable message instead
 * of misbehaving at runtime — e.g. a non-numeric runTimeoutSeconds becomes NaN and kills
 * every pi run instantly, a non-numeric logMaxBytes rotates the event log on every write, an
 * unknown role id (a misspelled entry under `roles`) spawns a phantom role that errors every
 * run, and an unknown key is silently ignored so the intended setting never takes effect.
 * Collects every problem so one edit can fix them all; throws a single Error listing them.
 * `label` names the file in the thrown messages — validateConfig also gates the tracked
 * example template, whose problems must not be misreported as tumwater.json's.
 *
 * Called on two shapes: the raw file before defaults are filled in (load's first pass, the
 * example template — per-key rules there keep their precise messages, naming exactly what
 * the file holds), and the fully merged config (load's second pass, saveConfig,
 * applyConfigRequest) — the shape that actually runs, so cross-field rules that depend on
 * defaults are judged here, where both sides of the comparison are always present.
 */
export function validateConfig(raw: unknown, label = "tumwater.json", rawFile = false): void {
  if (!isJsonObject(raw)) {
    throw new Error(`${label} must be a JSON object (got ${typeName(raw)})`);
  }
  const problems: string[] = [];

  // The generic checkers from config-field-checks.ts, bound to this pass's problems array so
  // the section rules below read as direct field checks.
  const checkString = (
    obj: Record<string, unknown>,
    prefix: string,
    key: string,
    allowEmpty = true,
  ): void => checkStringField(problems, obj, prefix, key, allowEmpty);
  const checkModelTriple = (
    obj: Record<string, unknown>,
    prefix: string,
    modelShape?: ModelShape,
  ): void => checkModelTripleField(problems, obj, prefix, modelShape);
  const checkNumber = (
    obj: Record<string, unknown>,
    prefix: string,
    key: string,
    rule: NumberRule,
  ): void => checkNumberField(problems, obj, prefix, key, rule);
  const checkBoolean = (obj: Record<string, unknown>, prefix: string, key: string): void =>
    checkBooleanField(problems, obj, prefix, key);
  const checkStringArray = (obj: Record<string, unknown>, prefix: string, key: string): void =>
    checkStringArrayField(problems, obj, prefix, key);
  // The prefill-capped prompt length check shared by a custom role's `task` and a role's
  // `instructions`: both ride into every run's prefill, so both are capped with the same
  // tooLongMessage shape and PREFILL_REASON and cannot drift. A non-string never trips it —
  // the blank/empty validity is the caller's concern (isNonBlankString for task, checkString
  // for instructions). `max` is the field's own cap constant.
  const checkPromptLength = (label: string, value: unknown, max: number): void => {
    if (typeof value === "string" && value.length > max)
      problems.push(tooLongMessage(label, value.length, max, PREFILL_REASON));
  };
  // claude's and codex's per-backend config dir (plans/notes-command.md "Keeping funes out
  // of team runs" and plans/codex-backend.md §4): a leading `~` expands; the value must be an
  // absolute path after expansion, or claude would resolve a relative CLAUDE_CONFIG_DIR (and
  // codex a relative CODEX_HOME) from the run's cwd and write transcripts somewhere
  // unexpected. Only claude and codex accept the key, so it is inert nowhere else.
  const checkBackendConfig = (entry: Record<string, unknown>, prefix: string): void => {
    checkString(entry, `${prefix}.`, "configDir", false);
    if (isNonEmptyString(entry.configDir))
      if (!path.isAbsolute(expandHomeTilde(entry.configDir, os.homedir())))
        problems.push(
          `${prefix}.configDir must be an absolute path after ~ expansion (got ${show(entry.configDir)})`,
        );
  };

  // codex's `-c <key>=…` / `--config <key>=…` passthrough (plans/codex-backend.md §2/§3): a
  // key tumwater sets on every run (HARNESS_CODEX_CONFIG_KEYS) — or one the write guard owns,
  // `hooks` / `hooks.<…>` (part 3/9) — is appended AFTER the harness's own `-c` and Codex's
  // parser is last-wins, so it would silently override the model, effort, sandbox mode,
  // telemetry or the write guard the harness resolved. The standalone-flag screen above
  // (reservedPassthroughFlag + checkReservedArgs) splits on `=` and cannot see a separate
  // `-c` token, so codex gets its own arity-aware scan of the key. Any other key is the
  // operator's own and passes.
  const checkCodexConfigKeys = (entry: Record<string, unknown>, prefix: string): void => {
    const args = entry.args as unknown[];
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (typeof arg !== "string") continue;
      const key = codexConfigKey(arg, typeof args[i + 1] === "string" ? (args[i + 1] as string) : undefined);
      if (key !== undefined && isHarnessCodexConfigKey(key))
        problems.push(
          `${prefix}.args[${i}] ${show(arg)} passes the config key ${key}, which tumwater manages — drop it or use another key`,
        );
    }
  };

  const r = raw; // Narrowed to an object by isJsonObject above.
  checkKnownKeys(r, TOP_LEVEL_KEYS, label, problems);
  // The top level's `model` may be a selector string or a map by tier (plans/model-tiers.md);
  // provider/thinking validate as before. A string selector that parses to an empty provider
  // or model half is reported separately (checkSelectorHalves).
  // The backend a selector with no `backend` of its own resolves to (retired-spelling checks).
  const topBackend = typeof r.backend === "string" ? r.backend : "pi";
  // The backend a tier's primary resolves to, which that tier's fallback steps inherit.
  const tierBackend = (tier: string): string => {
    // A tier left out of the map takes the `default` entry, as resolveTopTier does.
    const e = isJsonObject(r.model) ? (r.model[tier] ?? r.model.default) : undefined;
    return isJsonObject(e) && typeof e.backend === "string" ? e.backend : topBackend;
  };
  // A string or list `fallback` serves every tier, each inheriting its own tier's backend, so it
  // is checked against each distinct one; the same message from two backends is reported once.
  const eachTierBackend = (check: (backend: string, out: string[]) => void): void => {
    const out: string[] = [];
    for (const b of new Set(MODEL_TIERS.map(tierBackend))) check(b, out);
    for (const m of new Set(out)) problems.push(m);
  };
  // The retired spelling doubled a backend id as the provider namespace, so a `provider` that IS
  // a backend id other than `pi` on a section that otherwise runs on pi is the old back-compat
  // form: configForRole still resolves the section to pi and hands the bare provider name to
  // pi, which has no such provider — reject it with the edit the step check names (write the
  // backend beside the model, drop the provider). checkRetiredSelector covers the no-provider
  // spellings; this catches the pair a provider in scope used to make valid.
  const checkLegacyProvider = (provider: unknown, at: string, backend: string): void => {
    if (typeof provider === "string" && isBackendId(provider) && provider !== "pi" && backend === "pi")
      problems.push(
        `${at}provider "${provider}" is the retired backend namespace but this section runs on pi — write backend: "${provider}" beside the model and drop the provider`,
      );
  };
  // A section that carries its own model/backend pair — `review` and a custom role's entry —
  // runs the same five checks: the model-triple shape, the empty-selector-half screen
  // (checkSelectorHalves), the entry's backend resolution (checkEntryBackend), and the
  // retired-spelling plus legacy-provider pair checks against the resolved provider/backend.
  // The two blocks differ only in their config label (`at`, with a trailing dot, and `atBase`,
  // without one), so they share this one sequence and the problem order cannot drift.
  const checkModelTripleEntry = (o: Record<string, unknown>, at: string, atBase: string): void => {
    checkModelTriple(o, at, "tier-name");
    checkSelectorHalves(o, at, "model", o.provider ?? r.provider, problems);
    checkEntryBackend(o, atBase, problems);
    if ((o.provider ?? r.provider) === undefined)
      checkRetiredSelector(`${atBase}.model`, o.model, typeof o.backend === "string" ? o.backend : topBackend, problems);
    checkLegacyProvider(o.provider ?? r.provider, at, typeof o.backend === "string" ? o.backend : topBackend);
  };
  // The top-level scalar limits, the disk reclaim/hold relationship, and the autoRestart and
  // autoDecide flags.
  const checkScalarLimits = (): void => {
    checkNumber(r, "", "maxConcurrent", POSITIVE_INTEGER);
    checkNumber(r, "", "mergeBatchMax", POSITIVE_INTEGER);
    checkNumber(r, "", "maxConcurrentChecks", POSITIVE_INTEGER);
    checkNumber(r, "", "worktreeSlots", POSITIVE_INTEGER);
    checkNumber(r, "", "minRunIntervalSeconds", DURATION_NON_NEGATIVE);
    checkNumber(r, "", "runTimeoutSeconds", DURATION_POSITIVE);
    checkNumber(r, "", "quietTimeoutSeconds", DURATION_OR_DISABLED);
    checkNumber(r, "", "toolCallStallSeconds", DURATION_OR_DISABLED);
    // Per-model overrides for the unanswered-request threshold: a map of model selector keys
    // ( `<provider>/<model>`, matching the pending target the watchdog and the state cell
    // share) to a duration in seconds. A value outside the duration bound reports like the
    // other second-count keys; a key that is not a provider/model selector can never match the
    // target pi names and would be a silently inert override, so it is a load error like the
    // unknown-role caps. Iterating the object keeps the message naming the exact key.
    checkObjectSection(r, "unansweredStallSeconds", problems, (map) => {
      for (const [model, value] of Object.entries(map)) {
        if (!model.includes("/"))
          problems.push(
            `unansweredStallSeconds.${model} must name a provider/model selector like "omlx/Qwen3.8-27B-MLX-oQ4e-mtp" (got ${show(model)})`,
          );
        if (!DURATION_OR_DISABLED.ok(value as number))
          problems.push(
            `unansweredStallSeconds.${model} must be ${DURATION_OR_DISABLED.what} (got ${show(value)})`,
          );
      }
    });
    checkNumber(r, "", "logMaxBytes", POSITIVE);
    checkNumber(r, "", "sessionRetentionDays", NON_NEGATIVE_OR_DISABLED);
    checkNumber(r, "", "maxDailyCostUsd", DOLLAR_CAP);
    // Work ratio 1a/4: the maintenance allowance ratio is a number of 0 or more (a larger value
    // effectively disables the cap, so there is no separate off switch).
    checkNumber(r, "", "maintenancePerWorkMerge", NON_NEGATIVE);
    // Disk floor (plans/disk-floor.md, part 1/4): 0 disables the hold, so only a negative
    // value or a non-number is a problem.
    checkNumber(r, "", "diskHoldGB", NON_NEGATIVE);
    // Pressure reclaim (plans/disk-floor.md, part 2/4): 0 disables it; a nonzero threshold must
    // sit at or above the hold floor, or reclaim would trigger only after the hold already
    // engaged. Both fields' own type checks report non-numbers above, so this rebukes only a
    // valid number pair.
    checkNumber(r, "", "diskReclaimGB", NON_NEGATIVE);
    // Idle reclaim (plans/disk-floor.md, part 3/4): 0 disables it, so only a negative value or a
    // non-number is a problem.
    checkNumber(r, "", "worktreeIdleReclaimHours", NON_NEGATIVE);
    if (
      typeof r.diskHoldGB === "number" &&
      typeof r.diskReclaimGB === "number" &&
      r.diskReclaimGB !== 0 &&
      r.diskReclaimGB < r.diskHoldGB
    ) {
      problems.push(
        `diskReclaimGB (${show(r.diskReclaimGB)}) must be at least diskHoldGB (${show(r.diskHoldGB)}) unless it is 0 (disabled)`,
      );
    }
    checkNumber(r, "", "thrashTurns", NON_NEGATIVE);
    checkNumber(r, "", "thrashMinutes", NON_NEGATIVE);

    checkBoolean(r, "", "autoRestart");
    checkBoolean(r, "", "autoDecide");
    checkBoolean(r, "", "maintenanceMode");
  };
  // New-project bootstrap (plans/work-ratio.md, "New-project bootstrap"): an absent section
  // means no bootstrap. `untilPlansDone` is a count of plans that must reach `## Done`, so it is
  // an integer of at least 1 — 0 or a fraction can never be reached and would hold the
  // maintenance roles forever.
  const checkBootstrap = (): void => {
    checkObjectSection(r, "bootstrap", problems, (o) => {
      checkKnownKeys(o, BOOTSTRAP_KEYS, "bootstrap", problems);
      checkNumber(o, "bootstrap.", "untilPlansDone", POSITIVE_INTEGER);
    });
  };
  // The GitHub issues mirror (plans/github-issues.md): an absent section means the defaults.
  // `scanIntervalMinutes` is a whole number of minutes, at least 15, so a scan never runs
  // faster than the clock allows; `authors` is one of the two values the mirror knows; and
  // `mirrorLabel` is a non-empty label with no comma, since GitHub's label list is comma-split.
  const checkGithubIssues = (): void => {
    checkObjectSection(r, "githubIssues", problems, (o) => {
      checkKnownKeys(o, GITHUB_ISSUES_KEYS, "githubIssues", problems);
      checkBoolean(o, "githubIssues.", "enabled");
      checkBoolean(o, "githubIssues.", "close");
      checkNumber(o, "githubIssues.", "scanIntervalMinutes", SCAN_INTERVAL_MINUTES);
      if ("authors" in o && o.authors !== "collaborators" && o.authors !== "anyone") {
        const authorsValues = ["collaborators", "anyone"];
        const typo = typeof o.authors === "string" ? typoSuffix(o.authors, authorsValues) : "";
        problems.push(
          `githubIssues.authors must be "collaborators" or "anyone" (got ${show(o.authors)})${typo}`,
        );
      }
      checkString(o, "githubIssues.", "mirrorLabel", false);
      if (typeof o.mirrorLabel === "string" && o.mirrorLabel.includes(","))
        problems.push(`githubIssues.mirrorLabel must not contain a comma (got ${show(o.mirrorLabel)})`);
    });
  };
  // Quiet hours (src/scheduling/quiet-hours.ts): the value is off when empty or absent, and
  // otherwise must parse as "HH:MM-HH:MM" — parseQuietHours's message is the one actionable
  // wording, so validateConfig and `config set` cannot drift apart on what a valid window is.
  const checkQuietAndNotify = (): void => {
    if ("quietHours" in r) {
      const parsed = parseQuietHours(r.quietHours);
      if (!parsed.ok) problems.push(parsed.error);
    }

    // The operator notify hook (src/events/event-notify.ts): absent or empty string means off,
    // otherwise the value is the shell command the orchestrator runs on notable events — so it
    // must be a string when present, and an empty string stays valid (it is how `config set
    // notify ""` clears the hook). A whitespace-only value joins the blank-command class
    // the check section's own rule names: sh runs a blank command line to exit 0, so
    // the hook would post nothing while reporting success — the team-down page lost.
    if ("notify" in r && typeof r.notify !== "string") {
      problems.push(
        `notify must be a string (the shell command to run on notable events, empty string disables; got ${show(r.notify)})`,
      );
    } else if ("notify" in r && typeof r.notify === "string" && r.notify !== "" && r.notify.trim() === "") {
      problems.push(
        `notify must not be whitespace-only — a blank command exits 0 without posting anything (use "" to disable, got ${show(r.notify)})`,
      );
    }
  };
  // The project's own verification command (plans/portability.md §6/7): a blank command is the
  // same silent-ignore class as a blank agentBin — the operator named a check, so an empty or
  // whitespace-only value must fail validation, not silently fall back to npm detection.
  const checkCheckSection = (): void => {
    checkObjectSection(r, "check", problems, (o) => {
      checkKnownKeys(o, CHECK_KEYS, "check", problems);
      checkString(o, "check.", "command", false);
      // gateCommand is a string like command, but blank means off: falling back from it runs
      // the FULL check at the gate — the stronger check, never a silently weaker one.
      checkString(o, "check.", "gateCommand");
      // mergeCommand likewise: an absent key falls back to the gate command (Fast merge
      // "Defaults"), and a blank string makes the legacy merge-command reading undefined. No
      // in-lock build check runs since parts 4l/3 and 4m/3.
      checkString(o, "check.", "mergeCommand");
      // rerunCommand likewise: blank is off, and its callers fall back to the full check.
      checkString(o, "check.", "rerunCommand");
      checkString(o, "check.", "cwd");
      checkNumber(o, "check.", "timeoutSeconds", DURATION_POSITIVE);
      // The main watch's full-check cadence (Hourly full check, part 2b/4): a whole number of
      // minutes; 0 restores one full run per new code head.
      checkNumber(o, "check.", "fullIntervalMinutes", NON_NEGATIVE_INTEGER);
    });
  };
  // The idleBackoff section block.
  const checkIdleBackoff = (): void => {
    checkObjectSection(r, "idleBackoff", problems, (o) => {
      checkKnownKeys(o, BACKOFF_KEYS, "idleBackoff", problems);
      checkNumber(o, "idleBackoff.", "initialSeconds", DURATION_NON_NEGATIVE);
      checkNumber(o, "idleBackoff.", "factor", AT_LEAST_ONE);
      checkNumber(o, "idleBackoff.", "maxSeconds", DURATION_NON_NEGATIVE);
    });
  };
  // The review section block: known keys, enabled, exemptPaths and their shape, the model
  // triple entry and timeoutSeconds.
  const checkReview = (): void => {
    checkObjectSection(r, "review", problems, (o) => {
      checkKnownKeys(o, REVIEW_KEYS, "review", problems);
      checkBoolean(o, "review.", "enabled");
      checkStringArray(o, "review.", "exemptPaths");
      // An exemption pattern is matched against a repo-relative path (exemptions.ts), so a
      // pattern shaped like something git never emits can never match: the diff it was meant
      // to exempt gets a model review anyway, and the operator never learns the pattern was
      // inert. Reject the shapes git paths never take — an absolute path, a "./" prefix, a
      // ".." segment, or a trailing "/" — the blank-entry rule above applied to the pattern's
      // shape instead of its emptiness. Each message names the position so one edit fixes it.
      if (Array.isArray(o.exemptPaths)) {
        (o.exemptPaths as unknown[]).forEach((p, i) => {
          if (!isNonBlankString(p)) return; // Already reported by checkStringArray.
          let fix: string | null = null;
          if (p.startsWith("/") || p.startsWith("./")) {
            fix = 'must be repo-relative — drop the leading "/" or "./"';
          } else if (p.split("/").includes("..")) {
            fix = 'must not contain a ".." segment — patterns match repo-relative paths';
          } else if (p.endsWith("/")) {
            fix = 'must name files, not a directory — drop the trailing "/" (e.g. "docs/**")';
          }
          if (fix) problems.push(`review.exemptPaths[${i}] ${fix} (got ${show(p)})`);
        });
      }
      checkModelTripleEntry(o, "review.", "review");
      checkNumber(o, "review.", "timeoutSeconds", DURATION_POSITIVE);
    });
  };
  validateModelBlock(r, problems, { checkModelTriple, checkString, topBackend, checkLegacyProvider });
  validateAgentsBlock(r, problems, rawFile, {
    checkString,
    checkStringArray,
    checkKnownKeys,
    checkBackendConfig,
    checkCodexConfigKeys,
  });
  checkScalarLimits();
  checkBootstrap();
  checkQuietAndNotify();
  checkCheckSection();
  checkIdleBackoff();
  checkReview();
  checkGithubIssues();

  validateFallbackBlock(r, problems, {
    checkModelTriple,
    checkLegacyProvider,
    tierBackend,
    eachTierBackend,
  });

  validateRolesAndCrossField(r, problems, {
    checkString,
    checkBoolean,
    checkNumber,
    checkPromptLength,
    checkModelTripleEntry,
  });

  if (problems.length > 0) {
    throw new Error(`invalid ${label}:\n  - ${problems.join("\n  - ")}`);
  }
}
