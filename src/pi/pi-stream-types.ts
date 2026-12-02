/** The wire contract of the pi stream collector: the two shapes every backend translator and
 * the run-result/usage readers name — `TumwaterKind` (the classification a translator may
 * attach to an error-bearing canonical event) and `RateWindow` (one account rate-limit window
 * a run reported). Extracted from pi-stream.ts the way role-view-types.ts sits beside
 * role-view.ts, so the backends name the contract without importing the parser. Pure types:
 * no logic, no module-level state. */

/** The classification a backend translator may attach to an error-bearing canonical event,
 * replacing the parser's text regexes with the backend's own explicit signal (plans/
 * agent-backends.md "Canonical event stream"). pi's translator emits none and keeps the
 * regexes; claude's sets one from `api_error_status`/`terminal_reason`. */
export type TumwaterKind =
  | "transientRateLimit"
  | "transientBackend"
  | "configError"
  | "contextExceeded"
  | "budgetCapped"
  | "resumeMissing";

/** One account rate-limit window a run reported (a canonical `rate_limit` event). The
 * subscription usage window (plans/agent-backends.md part 6) collects the newest reading per
 * `type`; the parser carries them so the run result does. */
export interface RateWindow {
  /** `rateLimitType` — `five_hour`, plus any longer window an account reports. */
  type: string;
  /** `allowed` | `allowed_warning` | `rejected`. */
  status: string;
  /** Unix-seconds stamp when the window resets, when reported. */
  resetsAt?: number;
  /** Fraction of the window consumed (0–1), when reported. */
  utilization?: number;
  /** The account's overage state word, when reported. */
  overageStatus?: string;
  /** True while the account is spending into overage. */
  isUsingOverage?: boolean;
}
