import { ENTRY_STAMP_META_SOURCE } from "../../backlog/backlog-md.js";
import { STALL_SOURCE } from "../run-progress-model.js";
import { PROBLEM_EVENTS, PROBLEM_RESULTS, ROUTINE_BUILD_RESULTS, ROUTINE_EVENTS } from "../tone.js";
import { ROLE_RANK_RULES } from "../status-model.js";

/** The dashboard's view model, browser-side — the pure layer between the status payload and
 * what the page shows, with no DOM of its own: each role's phase pill (label, tone, live
 * detail), its last result in words with the tone of its outcome, the role sort order and
 * rank groups, the alerts list with the page's own offline entry, the activity feed's
 * kind/tone classification, the backlog title's trailing "(planned …)" metadata, and the
 * queued prompts in execution order. It is the browser twin of the rules status-model.ts
 * computes server-side; test/gui-client.test.ts pins the copies against each other. Spliced
 * into gui-client.ts's script, reaching its helpers (esc, isActivePhase) through that
 * concatenation. The stamp-metadata pattern is interpolated from backlog-md.ts's
 * ENTRY_STAMP_META_SOURCE — String.raw interpolates substitutions normally — so the
 * browser regex cannot drift from the server twin the tests pin it against. */
export const GUI_CLIENT_MODEL_JS = String.raw`  // view-model:start
  // How a role's phase label (status-model.ts rolePhase) reads here: a status word and tone for
  // its pill, whether it is live work, and the detail the label carried after its first word.
  function phaseInfo(phase) {
    // status-model.ts rolePhase appends one to three " · <streak> ×N" suffixes (no change, cut
    // off, self-check reverted, high friction) to a resting idle cell's label. Strip them so the
    // exact/startsWith matches and the parsed detail see the plain phase; phaseDetailBase
    // re-appends the streaks once itself from the payload's noChangeStreak/cutOffStreak/
    // revertedStreak/frictionStreak, so the GUI renders each exactly once.
    const p = String(phase || "").replace(/ · (?:no change|cut off|self-check reverted|high friction) ×\d+(?: · (?:no change|cut off|self-check reverted|high friction) ×\d+)*$/, "");
    const after = (n) => p.slice(n).replace(/^[\s·,]+/, "");
    if (p.startsWith("director working")) return { key: "working", label: "Working (director)", tone: "blue", live: true, detail: after(16) };
    if (p.startsWith("working")) return { key: "working", label: "Working", tone: "blue", live: true, detail: after(7) };
    if (p.startsWith("reviewing")) return { key: "reviewing", label: "Reviewing", tone: "violet", live: true, detail: after(9) };
    if (p.startsWith("merging")) return { key: "landing", label: "Merging", tone: "orange", live: true, detail: after(7) }; // vocabulary-ok: internal key the row classes and filters match
    if (p.startsWith("waiting to start")) return { key: "awaiting", label: "Waiting to start", tone: "gray", live: false, detail: after(16) ? "for " + after(16) : "" };
    if (p === "failing") return { key: "failing", label: "Failing", tone: "red", live: false, detail: "failed runs in a row" };
    if (p.startsWith("paused")) return { key: "paused", label: "Paused", tone: "amber", live: false, detail: "starts no new runs" };
    if (p === "waiting: budget spent") return { key: "budget", label: "Waiting", tone: "amber", live: false, detail: "budget" };
    if (p === "waiting: daily cap spent") return { key: "cap", label: "Waiting", tone: "amber", live: false, detail: "daily cap" };
    if (p === "waiting: low disk") return { key: "disk", label: "Waiting", tone: "amber", live: false, detail: "low disk" };
    // A self-redeploy's hold (status-model rolePhase via badges.ts restartHoldRolePhase): amber
    // with every other waiting hold (2026-11-12 Option A, the user's answer to the QUESTIONS.md
    // GUI Working/Waiting both blue) — the old blue collided with the live blue working pill.
    // It still ends on its own; that is carried by the label and step detail, not color.
    // (No backticks in this comment: the function sits inside the GUI_CLIENT_MODEL_JS
    // String.raw template, so a backtick would end the template and break the parse.)
    if (p.startsWith("waiting: update — ")) return { key: "update", label: "Waiting", tone: "amber", live: false, detail: "update: " + p.slice(18) };
    if (p === "waiting: bootstrap") return { key: "bootstrap", label: "Waiting", tone: "amber", live: false, detail: "bootstrap" };
    if (p === "waiting: model check") return { key: "modelcheck", label: "Waiting", tone: "amber", live: false, detail: "model check" };
    if (p.startsWith("waiting: maintenance allowance spent")) return { key: "quota", label: "Waiting", tone: "amber", live: false, detail: "maintenance allowance spent this poll" };
    if (p.startsWith("waiting: maintenance allowance used")) return { key: "quota", label: "Waiting", tone: "amber", live: false, detail: "maintenance " + after(35) };
    if (p.startsWith("sleeping")) return { key: "sleeping", label: "Sleeping", tone: "gray", live: false, detail: "" };
    if (p.startsWith("idle: ")) return { key: "idle", label: "Idle", tone: "gray", live: false, detail: p.slice(6) };
    if (p.startsWith("deferred (")) return { key: "deferred", label: "Deferred", tone: "gray", live: false, detail: p.slice(10, -1) };
    if (p === "due") return { key: "queued", label: "Due", tone: "gray", live: false, detail: "starts on the next poll" };
    if (p === "ready for messages") return { key: "waiting", label: "Ready", tone: "gray", live: false, detail: "runs when you send it a message" };
    if (p === "stopped") return { key: "stopped", label: "Stopped", tone: "gray", live: false, detail: "the team is not running" };
    return { key: "other", label: p || "unknown", tone: "gray", live: false, detail: "" };
  }
  // A stalled tool call or a long silence, as the phase label names them (run-progress-model.ts's
  // inFlightDetail) — the cue that a working role may be stuck. The pattern is that module's
  // STALL_SOURCE (interpolated at module build), shared with team-alert-status.ts's server-side
  // matcher so the two cannot drift from the wording the cell renders.
  const STALL = new RegExp(${JSON.stringify(STALL_SOURCE)});
  // A run result (run-outcome.ts RunResult) in words, with the tone of its outcome.
  const RESULT_TONES = {
    changed: "green",
    queued: "indigo",
    no_change: "gray",
    skipped: "gray",
    refused: "amber",
    rejected: "amber",
    review_error: "red",
    merge_conflict: "red",
    merge_blocked: "red",
    error: "red",
    aborted: "amber",
    quiet_killed: "amber",
    user_aborted: "gray",
    withdrawn: "amber",
  };
  function resultInfo(result) {
    const words = result ? eventTypeLabel(result) : "—";
    return { label: capitalize(words), tone: hasOwn(RESULT_TONES, result) ? RESULT_TONES[result] : "gray" };
  }
  // The problem results and the named event sets are tone.ts's lists, interpolated at module
  // build (like STALL above) so the page cannot drift from the server's eventKind.
  const PROBLEM_RESULTS = ${JSON.stringify(PROBLEM_RESULTS)};
  const ROUTINE_BUILD_RESULTS = ${JSON.stringify(ROUTINE_BUILD_RESULTS)};
  // What explains a role's last result: its summary, or — for a problem that carries none — the
  // last error the role recorded.
  const resultWhy = (l) => l.lastSummary || (PROBLEM_RESULTS.includes(l.lastResult) || l.phase === "failing" ? l.lastError || "" : "");
  // role-sort:start
  // Role order — status-model.ts's roleRank/sortRolesByState, the order here too: the running
  // director first (its own live work, outside the maxConcurrent cap it bypasses — BUGS.md
  // 2026-10-06), then live work (working, reviewing, merge), then work waiting in the pipeline,
  // then roles that need attention (failing), then
  // paused, then idle; within a rank the most recent run first, a never-ran role last, ties
  // by name. The phase → rank rules are status-model.ts's ROLE_RANK_RULES (interpolated at
  // module build, like STALL/PROBLEM_RESULTS above), so the literals cannot drift from the
  // server's copy.
  const ROLE_RANK_RULES = ${JSON.stringify(ROLE_RANK_RULES)};
  function roleRank(phase) {
    const p = String(phase || "");
    for (const r of ROLE_RANK_RULES) {
      if (r.active ? isActivePhase(p) : (r.phases || []).includes(p) || (r.prefixes || []).some((x) => p.startsWith(x)))
        return r.rank;
    }
    return 4;
  }
  function sortRoles(roles) {
    return roles.slice().sort((a, b) => {
      const ra = roleRank(a.phase);
      const rb = roleRank(b.phase);
      if (ra !== rb) return ra - rb;
      const ta = a.lastRunEndedAt ?? 0;
      const tb = b.lastRunEndedAt ?? 0;
      if (ta !== tb) return tb - ta;
      return a.role.localeCompare(b.role);
    });
  }
  // role-sort:end
  // The team table's section for each rank. The running director has its own section so it
  // does not join the In-progress rows an operator scans against maxConcurrent; the permit
  // holders (rank 0) and the pipeline waiters (rank 1, labeled "Waiting to start") keep
  // sharing In progress (BUGS.md 2026-10-06).
  const ROLE_GROUPS = [["Director", -1], ["In progress", 0, 1], ["Needs attention", 2], ["Paused", 3], ["Idle", 4]];
  // The payload's alerts (team-alerts.ts teamAlerts — the status-render attention lines
  // use the same list), plus the one only the page can know: that its server stopped answering.
  const OFFLINE_ALERT = { key: "offline", tone: "red", title: "Lost contact with the dashboard server",
    detail: "Retrying every second. Everything below is the last state it reported.", actions: [] };
  function pageAlerts(d, offline) {
    return (offline ? [OFFLINE_ALERT] : []).concat((d && d.alerts) || []);
  }
  const ALERT_ICONS = { offline: "offline", budget: "dollar", fallback: "info", failing: "fail", stuck: "clock",
    build: "refresh", questions: "question", paused: "pause", quiet: "pause", stopped: "info" };
  // needs-you:start
  // Alerts that ask something of the operator (the page title counts them); blue and gray ones
  // are information.
  const NEEDS_YOU = (a) => a.tone === "red" || a.tone === "amber" || a.tone === "indigo";
  const needsYou = (alerts) => alerts.filter(NEEDS_YOU).length;
  // needs-you:end
  // An activity item's kind — its icon and tone, and whether the Notable filter keeps it.
  const ROUTINE_EVENTS = ${JSON.stringify(ROUTINE_EVENTS)};
  const PROBLEM_EVENTS = ${JSON.stringify(PROBLEM_EVENTS)};
  function eventKind(item) {
    if (item.type === "merged") return "landing"; // vocabulary-ok: internal key the row classes and filters match
    if (item.type === "question_posted") return "attention";
    if (item.type === "entry_refused") return "attention";
    if (item.type === "run_end") return PROBLEM_RESULTS.includes(item.result) ? "problem" : "routine";
    if (item.type === "build_check") return ROUTINE_BUILD_RESULTS.includes(item.result) ? "routine" : "problem";
    if (PROBLEM_EVENTS.includes(item.type)) return "problem";
    if (ROUTINE_EVENTS.includes(item.type)) return "routine";
    return "info";
  }
  // A backlog title's trailing "(planned 2026-09-29)"-style note, split off as metadata —
  // the pattern is backlog-md.ts's ENTRY_STAMP_META_SOURCE (interpolated at module
  // load, compiled once here), the same regex team-alert-shared.ts strips through via
  // stripEntryStamp, so a new stamp verb reaches both dashboards from one edit.
  const ENTRY_STAMP_RE = new RegExp(${JSON.stringify(ENTRY_STAMP_META_SOURCE)}, "i");
  function splitTitle(t) {
    const m = ENTRY_STAMP_RE.exec(String(t));
    return m ? { title: String(t).slice(0, m.index), meta: m[1] } : { title: String(t), meta: "" };
  }
  // Queued prompts in execution order — the director's first, then each role's — each with the
  // queue-file address its Cancel button sends (never a list position, so a stale frame can
  // never cancel the wrong prompt).
  function queuedPrompts(d) {
    const out = (d.inboxPrompts || []).map((p, i) => ({ role: "director", preview: p, file: (d.inboxFiles || [])[i] || "",
      queuedAtMs: (d.inboxQueuedAt || [])[i] ?? null, notBeforeMs: (d.inboxNotBefore || [])[i] ?? null,
      chars: (d.inboxChars || [])[i] ?? null }));
    for (const r of Object.keys(d.roleInboxPrompts || {}).sort()) {
      for (const e of d.roleInboxPrompts[r] || []) out.push({ role: r, preview: e.preview, file: e.file, queuedAtMs: e.queuedAtMs ?? null, notBeforeMs: e.notBeforeMs ?? null, chars: e.chars ?? null });
    }
    return out;
  }
  // Which outcome class a run result falls in — the browser copy of src/history/history-data.ts's
  // canonical historyClass rule (the History filter and the Activity Outcome picker both call it).
  function historyClass(result) {
    if (result === "changed" || result === "queued") return "changes";
    if (result === "no_change" || result === "skipped" || result === "user_aborted") return "none";
    if (result === "refused") return "refused";
    return "problems";
  }
  // view-model:end
`;
