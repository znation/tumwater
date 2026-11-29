/**
 * The dashboard's flake-quarantine handlers (barrelled into gui/gui-endpoint-commands.ts, which
 * routes to them from src/gui/gui-server.ts): quarantine-release, a POST — the twin of
 * `tumwater quarantine --release <n>`. The dashboard Failures view's per-entry "Release" button
 * and the CLI predicate run the same releaseQuarantinedTest core, so the operator who decides a
 * quarantined test's filed bug is fixed can retire it from the card without opening a terminal.
 * quarantine-show, a GET — the twin of `tumwater quarantine --show <n>`, behind the card's
 * per-row View. The handlers adapt HTTP onto that domain work and touch no socket beyond their
 * own `res`.
 */
import { loadQuarantine, releaseQuarantinedTest } from "../review/known-flakes.js";
import { quarantineEntryAt, quarantineRows, renderQuarantineDetail } from "../review/quarantine-render.js";
import { readPostBody } from "./gui-endpoint-common.js";
import { badRequest, sendJson } from "./gui-http-body.js";
import type http from "node:http";

/** Handle POST /api/quarantine-release: release one quarantined test (the body's `test`), so
 * the review gate no longer excuses its failures. A missing/empty `test` 400s (nothing
 * written); a name not currently quarantined answers ok:false (nothing written); a hit removes
 * it from .tumwater/state/quarantine.json and answers ok:true naming the test. */
export async function handleQuarantineRelease(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  root: string,
): Promise<void> {
  const body = await readPostBody(req, res, "{}");
  if (!body) return;
  const test = typeof body.test === "string" ? body.test : "";
  if (test === "") {
    badRequest(res, "a quarantined test name is required");
    return;
  }
  const ok = releaseQuarantinedTest(root, test);
  sendJson(
    res,
    200,
    ok
      ? { ok: true, message: `released quarantined test: ${test} — the gate no longer excuses it` }
      : { ok: false, message: `not in the flake quarantine: ${test}` },
  );
}

/** Handle GET /api/quarantine-show?test=<path>: the read-only detail of one quarantined test,
 * addressed by its test path (not by position, so a release that renumbers the list cannot point
 * an open card at another entry). A missing or empty `test` 400s; a name not in the quarantine
 * answers 200 ok:false naming it. A hit answers { position, test, text }, where `text` is
 * renderQuarantineDetail's output verbatim, so the browser and `tumwater quarantine --show` cannot
 * drift. Reads quarantine.json only: no write, and no file created when it is absent. */
export function handleQuarantineShow(q: URLSearchParams, res: http.ServerResponse, root: string): void {
  const test = q.get("test") ?? "";
  if (test === "") {
    badRequest(res, "a quarantined test name is required");
    return;
  }
  const entries = loadQuarantine(root);
  const row = quarantineRows(entries).find((r) => r.test === test);
  const entry = row ? quarantineEntryAt(entries, row.position) : null;
  if (!row || !entry) {
    sendJson(res, 200, { ok: false, message: `not in the flake quarantine: ${test}` });
    return;
  }
  sendJson(res, 200, { position: row.position, test, text: renderQuarantineDetail(entry, row.position, Date.now()) });
}
