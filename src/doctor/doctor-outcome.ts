/** The doctor report's one-line outcome contract, in its own module so every check module
 * shares the shape and its constructors without a runtime import cycle: doctor-checks.ts
 * value-imports claudeSeamsInUse from doctor-model-checks.ts, so that pair cannot value-import
 * each other. doctor-checks.ts, doctor-project-checks.ts, doctor-activity-checks.ts,
 * doctor-contention-checks.ts,
 * doctor-model-checks.ts, doctor-orphans.ts, doctor-backlog.ts, doctor-holds.ts, and
 * doctor-launch-services.ts all import from here. */

/** One line of the doctor report: a check's verdict plus what it found. "ok" and "warn" never
 * affect the exit code; only "fail" does (the CLI sets process.exitCode = 1 on any fail). */
export interface CheckOutcome {
  level: "ok" | "warn" | "fail";
  detail: string;
}

/** Constructors for the one CheckOutcome shape, so each check names its verdict
 * (`okOutcome(detail)`) instead of repeating the two-field literal. */
export function okOutcome(detail: string): CheckOutcome {
  return { level: "ok", detail };
}

/** The doctor's stand-down on a missing or unreadable tumwater.json: an ok outcome saying
 * there is nothing to verify, because the config check reports the broken file itself. Shared
 * by the three checks that skip their walk when config is unavailable, so the message reads
 * identically across them. */
export function noConfigOutcome(): CheckOutcome {
  return okOutcome("no readable tumwater.json — nothing to verify");
}

/** A warn outcome — the finding the operator should read and act on, without failing a scripted
 * pre-flight (only failOutcome sets the exit code). */
export function warnOutcome(detail: string): CheckOutcome {
  return { level: "warn", detail };
}

/** A fail outcome — the only level that fails `tumwater doctor`'s exit code
 * (cli-doctor-command.ts sets 1 when any check reports it). */
export function failOutcome(detail: string): CheckOutcome {
  return { level: "fail", detail };
}
