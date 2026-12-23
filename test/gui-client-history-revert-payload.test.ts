// The History drill-down's revert surface, joined ask-to-handler: the rig's postJson stand-in
// records the two asks histRevertStep posts ("/api/revert", with dryRun: true for the preview and
// without it for the revert), feeds each recorded body through fakeReq into the very handleRevert
// the route table's "POST /api/revert" key runs — over seeded repo roots, through captureJson —
// and answers with the served document the way the live postJson path does: a 2xx document
// resolves, and a non-2xx document rejects with an Error carrying apiError's wrapper shape (the
// path, the status, and the served body's error sentence). Each served document is then asserted
// against the seed's contract and read back through the painted card, so a one-sided path,
// preview-field or message rename reddens this file instead of silently deadening the Revert
// button. test/gui-client-history.test.ts pins the card against hand-built replies and
// test/gui-revert.test.ts pins the handler over seeded repos; neither feeds a recorded ask into
// the handler or the served document back into the rig. Every expected value here derives from
// the seeds, the served documents, or the route table — never from the client's own output alone.

import test from "node:test";
import assert from "node:assert/strict";
import { handleRevert } from "../src/gui/gui-endpoint-commands.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { headSha, makeRepo, seedCommit, sh } from "./fixtures/repo-fixtures.js";
import { clientScope, iconStub } from "./helpers/gui-client-scope.js";

// The regions the drill-down's revert control runs with — the identical list
// test/gui-client-history.test.ts declares locally for its own revert test.
const HISTORY_REGIONS = ["format", "labels", "view-model", "err-message", "history-detail", "history-table"];

// The route table's lookup keys. Building the table reads nothing from the root it is handed —
// every handler is a closure over it — so the keys come from the module the live server imports.
function routeKeys(): string[] {
  return Object.keys(buildGuiRoutes("/tmp/tumwater-history-revert-route-root", null));
}

/** One served document: the status and the parsed JSON body handleRevert answered an ask with. */
interface Served {
  status: number;
  data: unknown;
}

interface RevertRig {
  posts: Array<{ path: string; body: Record<string, unknown> }>;
  served: Served[];
  histDetails: Map<string, Record<string, unknown>>;
  histDetailCardHtml(entry: unknown, key: string): string;
  previewHistRevert(key: string): Promise<void>;
  runHistRevert(key: string): Promise<void>;
}

/** The drill-down rig test/gui-client-history.test.ts's revert test builds — clientScope over the
 * History regions, exporting the revert control's four names — with a postJson stand-in that
 * records each { path, body } and feeds the recorded body through fakeReq(JSON.stringify(body))
 * into handleRevert's default form (the three-argument form the route table's "POST /api/revert"
 * row runs) over captureJson, on the given root, answering with the served document: a 2xx
 * document resolves its JSON body, and a non-2xx document rejects with the Error the live
 * postJson path throws — apiError's wrapper over the status and the body's error sentence,
 * because apiFetch throws apiError over every non-2xx and postJson resolves only 2xx. Each
 * served document is recorded in ask order for the handler-side assertions. */
function revertRig(root: string): RevertRig {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  const served: Served[] = [];
  const scope = clientScope<{
    histDetails: Map<string, Record<string, unknown>>;
    histDetailCardHtml(entry: unknown, key: string): string;
    previewHistRevert(key: string): Promise<void>;
    runHistRevert(key: string): Promise<void>;
  }>(HISTORY_REGIONS, ["histDetails", "histDetailCardHtml", "previewHistRevert", "runHistRevert"], {
    icon: iconStub,
    renderHistory: () => {},
    postJson: (path: string, body: Record<string, unknown>): Promise<unknown> => {
      posts.push({ path, body });
      return serveAsk(path, body);
    },
  });
  async function serveAsk(path: string, body: Record<string, unknown>): Promise<unknown> {
    const { captured, data } = await captureJson((res) => handleRevert(fakeReq(JSON.stringify(body)), res, root));
    const status = captured.status ?? 0;
    served.push({ status, data });
    if (status >= 200 && status < 300) return data;
    const error = (data as { error?: unknown }).error;
    throw new Error(path + " failed: HTTP " + status + (typeof error === "string" ? " — " + error : ""));
  }
  return { posts, served, ...scope };
}

/** The hermetic seed test/gui-revert.test.ts uses: one commit on the template repo's branch,
 * under an unstamped subject, so revertFollowUp's null arm keeps the served message tail-less. */
function seededRepo(): { repo: string; sha: string; primary: string } {
  const repo = makeRepo();
  seedCommit(repo, "file.txt", "content\n", "first work commit");
  return { repo, sha: headSha(repo), primary: sh(repo, "git", "rev-parse", "--abbrev-ref", "HEAD") };
}

test("the drill-down's revert button's asks join the route table's handleRevert over a seeded root", async () => {
  assert.ok(routeKeys().includes("POST /api/revert"), "the route table names the revert lookup key");
  const { repo, sha, primary } = seededRepo();
  const rig = revertRig(repo);
  const { histDetails, histDetailCardHtml, previewHistRevert, runHistRevert } = rig;
  const key = "feature#9";
  histDetails.set(key, { state: "ok", text: "h", revertSha: sha });
  const card = () => histDetailCardHtml(histDetails.get(key), key);
  const short = sha.slice(0, 8);

  // No ask is recorded before a fire, and the preview fire records exactly the ask the route
  // table's key names: the path it dispatches on, and the dry-run step's body — sha and dryRun.
  assert.deepEqual(rig.posts, []);
  await previewHistRevert(key);
  assert.deepEqual(rig.posts, [{ path: "/api/revert", body: { sha, dryRun: true } }]);

  // The preview ask's served document: the seeded commit's own shape — full sha, subject, paths,
  // the pre-revert HEAD, the root's primary branch, applies, clean — and nothing written.
  const preview = rig.served[0];
  assert.ok(preview, "the preview ask was served a document");
  assert.equal(preview.status, 200);
  const previewDoc = preview.data as { ok: boolean; preview: Record<string, unknown> };
  assert.equal(previewDoc.ok, true);
  assert.equal(previewDoc.preview.sha, sha);
  assert.equal(previewDoc.preview.subject, "first work commit");
  assert.deepEqual(previewDoc.preview.paths, ["file.txt"]);
  assert.equal(previewDoc.preview.head, sha);
  assert.equal(previewDoc.preview.primary, primary);
  assert.equal(previewDoc.preview.applies, true);
  assert.equal(previewDoc.preview.dirty, false);
  assert.equal(headSha(repo), sha, "the dry-run wrote nothing — HEAD unmoved");
  assert.equal(sh(repo, "git", "status", "--porcelain"), "");

  // The served preview document answered back into the stand-in, and the painted card's sub-state
  // reads it: the would-revert line, the file list, the applies-cleanly line, the go button.
  assert.ok(card().includes("would revert " + short + " first work commit"));
  assert.ok(card().includes("<li class='mono'>file.txt</li>"));
  assert.ok(card().includes("applies cleanly on " + primary + " (HEAD " + short + "); nothing was written"));
  assert.ok(card().includes("data-hist-revert-go='" + key + "'"));

  // The revert fire records the second ask — the same path, the body without a dryRun field.
  await runHistRevert(key);
  assert.deepEqual(rig.posts, [
    { path: "/api/revert", body: { sha, dryRun: true } },
    { path: "/api/revert", body: { sha } },
  ]);

  // The revert ask's served document: beforeSha the seeded sha, headSha the moved HEAD, the
  // unstamped subject, and the message with no redo tail — plus the root's stamped inverse commit.
  const done = rig.served[1];
  assert.ok(done, "the revert ask was served a document");
  assert.equal(done.status, 200);
  const doneDoc = done.data as { ok: boolean; headSha: string; beforeSha: string; subject: string; message: string };
  const newHead = headSha(repo);
  assert.equal(doneDoc.ok, true);
  assert.equal(doneDoc.beforeSha, sha);
  assert.equal(doneDoc.headSha, newHead);
  assert.notEqual(newHead, sha, "the revert moved HEAD");
  assert.equal(doneDoc.subject, "first work commit");
  assert.equal(doneDoc.message, "main is now " + newHead.slice(0, 8));
  assert.equal(sh(repo, "git", "log", "-1", "--format=%s"), "tumwater(operator): Revert " + short);

  // The served done document answered back, and the painted card's sub-state div reads the served
  // message sentence; the go button no longer rides the card.
  assert.ok(card().includes("<div class='muted'>" + doneDoc.message + "</div>"));
  assert.ok(!card().includes("data-hist-revert-go"));
});

test("the drill-down's revert button paints the served 409 refusal through the live throw path", async () => {
  // A side-branch commit, the checkout returned to the base branch: its sha is off main, so the
  // handler refuses it — the same seed test/gui-revert.test.ts's refusal test uses.
  const repo = makeRepo();
  const base = sh(repo, "git", "rev-parse", "--abbrev-ref", "HEAD");
  sh(repo, "git", "checkout", "-q", "-b", "side");
  seedCommit(repo, "side.txt", "x\n", "side work");
  const sideSha = headSha(repo);
  sh(repo, "git", "checkout", "-q", base);

  const rig = revertRig(repo);
  const { histDetails, histDetailCardHtml, previewHistRevert } = rig;
  const key = "qa#3";
  histDetails.set(key, { state: "ok", text: "h", revertSha: sideSha });
  const card = () => histDetailCardHtml(histDetails.get(key), key);

  // The preview fire records the dry-run ask, and the handler answers 409 with its own wording.
  await previewHistRevert(key);
  assert.deepEqual(rig.posts, [{ path: "/api/revert", body: { sha: sideSha, dryRun: true } }]);
  const refusal = rig.served[0];
  assert.ok(refusal, "the refusal ask was served a document");
  assert.equal(refusal.status, 409);
  const refusalDoc = refusal.data as { error: string };
  assert.match(refusalDoc.error, /is not on /);

  // The stand-in rejected with the Error the live postJson path throws — apiError's wrapper over
  // the status and the served error sentence — and the painted card's err div reads that message:
  // the served sentence and the status ride it, and the fallback never surfaces.
  assert.ok(card().includes("<div class='err'>"));
  assert.ok(card().includes(refusalDoc.error), "the err div reads the served error sentence");
  assert.ok(card().includes("HTTP 409"), "the err div carries the served status");
  assert.ok(!card().includes("the revert failed"), "errMessage preferred the thrown message over the fallback");
});
