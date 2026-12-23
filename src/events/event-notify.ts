import { spawn } from "node:child_process";
import type { TumwaterConfig } from "../config/config-schema.js";
import { loadConfigSafe } from "../config/config.js";
import { subscribeEvents, TUMWATER_SOURCE, warnEventBestEffort, warningMessage, type HarnessEvent } from "./events.js";
import { formatEvent } from "./event-format.js";
import { errorMessage, stripTerminalControls } from "../text/text.js";
import { childEnv } from "../process/process.js";

/** The operator notify hook: one configured shell command
 * (tumwater.json's `notify`) that the orchestrator runs whenever a notable event fires — the
 * push channel beside the pull-based dashboards and `tumwater logs`.
 *
 * Scope, stated plainly: the notifier subscribes via subscribeEvents (src/events/events.ts), which
 * only sees events THIS process logs. Every allowlisted type but `supervisor_exit` is logged by
 * the orchestrator's own process (budget-gates.ts, gate-polls.ts → streak-gates.ts,
 * role-cap-gates.ts and disk-gates.ts, src/baseline/main-red.ts, src/team/team-polls.ts,
 * merge-slot.ts, merge-questions.ts, src/review/post-merge-review-settle.ts (the runner's
 * settlePostReviewOutcome and the merge drain's fileDroppedReview), src/github/issue-scan.ts
 * (polled by src/orchestrator/orchestrator-poll.ts),
 * src/redeploy/redeployer.ts). `supervisor_exit` is logged by the supervisor after the
 * orchestrator is gone, so src/cli/cli-start-supervisor.ts pages it directly with notifyTeamDown;
 * events appended by
 * operator CLI commands go straight to the file and are out of scope by design.
 *
 * One knob, an opinionated fixed allowlist, no per-event selection — a command that can post
 * anywhere (a desktop notification, a webhook, a phone push) composes it with the environment
 * the harness hands it: TUMWATER_EVENT_TYPE, TUMWATER_EVENT_SOURCE, and TUMWATER_EVENT_MESSAGE
 * (the exact line `tumwater logs` renders, via formatEvent). */
export const NOTIFY_EVENT_TYPES = [
  "budget_warning", // daily spend crossed 80% of the cap, gate still open — time to raise it or fix the fallback before the page below
  "role_cap_warning", // one role's own daily spend crossed 80% of its cap, still running — time to raise it before the page below
  "budget_paused", // spend cap hit with no usable free fallback — roles are stopped
  "budget_fallback", // cap reached with a usable cost-free fallback configured — roles keep running on it; the page budget_paused gives when there is none
  "role_streak_paused", // the error-streak circuit breaker auto-paused a role
  "role_cap_paused", // the role's own daily cost cap is reached — it stops starting runs
  "disk_low", // free space on the worktrees volume dropped below diskHoldGB — new work is held
  "rate_limit_hold", // provider-failure hold — that provider's roles start no new runs until it re-opens
  "main_red_hold", // main's own check is red — roles keep authoring, and the ci healer is handed the failing tests
  "remote_ci_failed", // GitHub Actions failed on a pushed main the ci role cannot see itself — one page per sha turning failed
  "merge_failed", // the merge slot finished without merging a change
  "review_dropped", // a post-merge review gave up at the failure limit — its commit stays on main unreviewed, the safety net gone
  "restart_blocked", // the self-redeploy for main is blocked and latched — the team is stuck behind it
  "question_posted", // a merge posted a new QUESTIONS.md ## Open entry — only a human can answer it
  "entry_refused", // a refusal note merged — the entry is held until a human or the director releases it
  "github_issues_unavailable", // the issues mirror went dark — gh missing, logged out or unable to list after it was usable; a human act to fix
  "supervisor_exit", // the supervisor gave up — the team is down; paged from the supervisor process by notifyTeamDown, since no orchestrator is left to hear it
] as const satisfies readonly HarnessEvent["type"][];

// `lesson_groomed` (the steward's cross-role lesson edit, plans/shared-lessons.md "Shared
// design") is deliberately not on the list: grooming visibility rides the event log, not the
// operator's pager — a groomed lesson is routine curation, not a hold or a failure.

type NotifyEventType = (typeof NOTIFY_EVENT_TYPES)[number];

/** Same-type events within this gap spawn the command at most once per gap: a burst of
 * `merge_failed` events pages once at once and once more when the gap ends, carrying the newest
 * held event and how many were held. Keyed per type, so one type's page never suppresses
 * another's. */
export const NOTIFY_MIN_GAP_MS = 60_000;

/** The suffix a held burst's page carries: how many of the type's events the page stands for,
 * beyond the newest one, and where the rest are listed. One home shared by the notifier's spawn
 * and the Paseo watcher's held notify line, so the two page a burst with the same words. */
export function notifyBurstSuffix(type: string, heldCount: number): string {
  return heldCount > 1
    ? ` (and ${heldCount - 1} more ${type} event(s) in the same minute; \`tumwater logs\` lists them)`
    : "";
}

/** The per-type gap as a shared state machine: one page now when a type's gap has passed, the
 * newest of a type's in-gap events held and paged when the gap ends with a count of the others
 * held with it. Both pagers run on it — the orchestrator's notifier below and the Paseo watcher
 * (`tumwater paseo watch`, src/paseo/paseo-watch.ts) — so the two surfaces cannot drift on
 * what a burst pages as. Pure state plus the injected clock and scheduler; the only effect is
 * the `page` callback. */
interface NotifyGapGateOptions {
  minGapMs: number;
  /** The gap's clock — a test seam; production reads the wall clock. */
  now: () => number;
  /** Runs `fn` after `delayMs` and returns a cancel function — a test seam; production uses an
   * unref'd timer so a held page never keeps the process alive. */
  schedule: (fn: () => void, delayMs: number) => () => void;
  /** Delivers one page: `heldCount` is how many events the page stands for (1 pages an event
   * now; more pages the newest held event with the others' count). Return false when the page
   * was NOT dispatched (the notifier's no-command case): the gate then leaves the type's clock
   * untouched, so the cleared-command event is not credited as a page. */
  page: (type: string, event: HarnessEvent, heldCount: number) => boolean;
}

interface NotifyGapGate {
  /** Feed one event of `type`: pages it now when the gap has passed (superseding anything
   * held for the type), or holds the newest in-gap event and schedules its page at gap end. */
  offer(type: string, event: HarnessEvent): void;
  /** Cancel the held pages' timers and deliver each held page now — the notifier's dispose. */
  flushAll(): void;
}

/** Build the per-type gap gate over the injected clock and scheduler: an event past the gap
 * pages now and supersedes anything still held for the type; one in the gap holds and pages at
 * gap end with the others' count. A type's clock moves only when `page` reports the page was
 * dispatched, so an undelivered page is not credited as one. */
export function createNotifyGapGate(options: NotifyGapGateOptions): NotifyGapGate {
  const lastSpawnAt = new Map<string, number>();
  const pending = new Map<string, { event: HarnessEvent; held: number; cancel: () => void }>();
  const flush = (type: string): void => {
    const entry = pending.get(type);
    if (!entry) return;
    pending.delete(type);
    if (options.page(type, entry.event, entry.held)) lastSpawnAt.set(type, options.now());
  };
  return {
    offer(type, event) {
      const at = options.now();
      const last = lastSpawnAt.get(type);
      if (last !== undefined && at - last < options.minGapMs) {
        const held = pending.get(type);
        if (held) {
          held.event = event;
          held.held += 1;
        } else {
          pending.set(type, {
            event,
            held: 1,
            cancel: options.schedule(() => flush(type), last + options.minGapMs - at),
          });
        }
        return;
      }
      // Past the gap: this event pages now and supersedes anything still held for the type.
      pending.get(type)?.cancel();
      pending.delete(type);
      if (options.page(type, event, 1)) lastSpawnAt.set(type, at);
    },
    flushAll() {
      for (const [type, entry] of [...pending]) {
        entry.cancel();
        flush(type);
      }
    },
  };
}

/** The notifier's handle: `update(liveConfig)` applies a freshly polled config (a live
 * `config set notify` edit takes effect on the next poll, no restart), `dispose` unsubscribes
 * from the event feed (the orchestrator's finally block). */
interface Notifier {
  update(config: Pick<TumwaterConfig, "notify">): void;
  dispose(): void;
}

/** The child environment the notify hook runs with: the three TUMWATER_EVENT_* variables over
 * the harness's own environment. One home for the variable names, shared by the notifier's
 * spawn and the `tumwater notify --test` diagnostic (src/events/notify-test.ts), so the two
 * cannot drift on what a hook sees. */
export function notifyCommandEnv(type: string, source: string, message: string): NodeJS.ProcessEnv {
  return childEnv({
    TUMWATER_EVENT_TYPE: type,
    TUMWATER_EVENT_SOURCE: source,
    TUMWATER_EVENT_MESSAGE: message,
  });
}

/** What every notify-hook failure warning starts with. The writers below build their messages
 * from it and `isNotifyFailure` recognizes them by it, so the doctor reader and the writer
 * share one definition. */
const NOTIFY_FAILURE_PREFIX = "notify command ";

/** True for a warning that spawnNotifyCommand logged for a failed page. */
export function isNotifyFailure(ev: HarnessEvent): boolean {
  const message = warningMessage(ev);
  if (message === null) return false;
  return ev.source === TUMWATER_SOURCE && message.startsWith(NOTIFY_FAILURE_PREFIX);
}

/** The warning for a notify hook that did not exit cleanly, or undefined for exit code 0.
 * Pure, so the wording is testable without a spawn. */
export function notifyExitWarning(
  type: string,
  code: number | null,
  signal: NodeJS.Signals | null,
): string | undefined {
  if (code === 0) return undefined;
  const hint = "check it with `tumwater notify --test`";
  if (code === null) return `${NOTIFY_FAILURE_PREFIX}was killed by ${signal} paging ${type} — ${hint}`;
  return `${NOTIFY_FAILURE_PREFIX}exited with code ${code}${notifyExitGloss(code)} paging ${type} — ${hint}`;
}

/** The sh launch-failure gloss for a notify hook that could not start: 127 is sh's "command
 * not found", 126 its "found but not executable" — most often the configured `notify` command
 * is a typo or an uninstalled/non-executable binary, so a bare "code 127" hides the fix the
 * gloss names. Shared by the notifier's warning (notifyExitWarning above) and `tumwater
 * notify --test`'s diagnostic (src/events/notify-test.ts) so both surfaces name the same fix
 * for a hook that cannot launch. Any other code gets no gloss. */
export function notifyExitGloss(code: number): string {
  return code === 127 ? " (command not found)" : code === 126 ? " (found but not executable)" : "";
}

/** Spawn the notify command for one event: detached with stdio ignored, so it outlives the
 * caller, and never awaited. A failed spawn or a nonzero exit is one warning, never a throw. */
function spawnNotifyCommand(root: string, command: string, event: HarnessEvent, suffix = ""): void {
  try {
    const child = spawn(command, [], {
      shell: true,
      env: notifyCommandEnv(event.type, event.source, stripTerminalControls(formatEvent(event)) + suffix),
      stdio: "ignore",
      detached: true,
    });
    child.unref();
    // The shell itself could not start (spawn failed asynchronously — e.g. the command line
    // exceeds the OS arg limit): one warning names it and the listener keeps working. A
    // command that starts but exits nonzero is reported by the exit listener below.
    child.on("error", (err) => {
      warnEventBestEffort(root, TUMWATER_SOURCE, `${NOTIFY_FAILURE_PREFIX}could not start: ${err.message}`);
    });
    // After unref() this listener does not keep the process alive: a hook that outlives the
    // caller logs nothing.
    child.on("exit", (code, signal) => {
      const message = notifyExitWarning(event.type, code, signal);
      if (message) warnEventBestEffort(root, TUMWATER_SOURCE, message);
    });
  } catch (err) {
    warnEventBestEffort(root, TUMWATER_SOURCE, `${NOTIFY_FAILURE_PREFIX}could not start: ${errorMessage(err)}`);
  }
}

/** Page the configured notify command for the team going down. The supervisor process calls
 * this directly, because the orchestrator generation that runs newNotifier is already gone.
 * Reads the command fresh from tumwater.json; a missing or invalid file or an absent `notify`
 * returns silently (the team-down cause may be that very file), and there is no throttle —
 * the supervisor exits right after this one event. */
export function notifyTeamDown(root: string, event: HarnessEvent): void {
  const { config } = loadConfigSafe(root);
  const command = config?.notify;
  if (typeof command !== "string" || command === "") return;
  spawnNotifyCommand(root, command, event);
}

/** The production default scheduler for the gap gate's `schedule` seam: an unref'd timer, so a
 * held page (or a Paseo watch's held line) never keeps the process alive on its own — the same
 * rule the ACP activity feed's watcher follows. */
export function defaultSchedule(fn: () => void, delayMs: number): () => void {
  const timer = setTimeout(fn, delayMs);
  timer.unref();
  return () => clearTimeout(timer);
}

/** Subscribe to this process's event feed and spawn the configured command for allowlisted
 * events. Fire-and-forget: the spawn is never awaited from the poll loop — the command runs
 * detached with stdio ignored, so it outlives whatever the orchestrator does next. A nonzero
 * exit or kill is logged as one warning and the page is not retried. `"warning"` is
 * deliberately not on the allowlist, so a failure warning can never recurse into another
 * spawn. A same-type event inside the gap is held, not dropped: the newest one is paged when
 * the gap ends (or at `dispose`), with a count of the others held with it. */
export function newNotifier(
  root: string,
  minGapMs: number = NOTIFY_MIN_GAP_MS,
  /** The throttle's clock — a test seam; production reads the wall clock. */
  now: () => number = Date.now,
  /** Runs `fn` after `delayMs` and returns a cancel function — a test seam; the production
   * default is `defaultSchedule`, an unref'd timer. */
  schedule: (fn: () => void, delayMs: number) => () => void = defaultSchedule,
): Notifier {
  let command: string | undefined;
  const gate = createNotifyGapGate({
    minGapMs,
    now,
    schedule,
    page(type, event, heldCount) {
      if (typeof command !== "string" || command === "") return false;
      spawnNotifyCommand(root, command, event, notifyBurstSuffix(type, heldCount));
      return true;
    },
  });
  const unsubscribe = subscribeEvents((event: HarnessEvent) => {
    if (typeof command !== "string" || command === "") return;
    if (!NOTIFY_EVENT_TYPES.includes(event.type as NotifyEventType)) return;
    gate.offer(event.type, event);
  });
  return {
    update(config) {
      command = config.notify;
    },
    dispose() {
      unsubscribe();
      gate.flushAll();
    },
  };
}
