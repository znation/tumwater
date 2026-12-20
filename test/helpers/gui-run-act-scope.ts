/** The run-act payload-seam rig, one home for the seam files that drive the run-act
 * region's acts (src/ui/gui/gui-client-run-act.ts through clientScope) and feed each
 * branch's ask into the very handler the live server routes it to: the posts-recording
 * stand-in pair the region's postAction/showFlash calls bind to, plus the ask and scope
 * types every such rig shares. Each caller keeps its own scope function — the injection
 * set the loaded region needs varies per arm — and feeds it through the shared servePosted
 * over the handler it pins; what is shared is the record-and-answer rig, the serve idiom,
 * and the ask and scope types. */
import type http from "node:http";
import { captureJson, fakeReq } from "../fakes/fake-res.js";
import { postRecorder, type RecordedAsk } from "./gui-client-scope.js";

/** One recorded ask: the path the region posted and the body it posted — the shared ask
 * type, named for the run-act seam whose rigs record it. */
export type RunActAsk = RecordedAsk;

/** The names a run-act scope hands back: the region's act driver. */
export interface RunActFns {
  runAct(act: string, arg: string): void;
}

/** The posts-recording stand-in pair: `postAction` records { path, body } and paints the
 * answer from the mutable `state.doc` — mirroring the core postAction's two branches, a
 * served { error } document (which the page's postJson turns into apiError's thrown
 * "path failed: HTTP 409 — error") painting flashError's "error: " form and any other
 * document painting done(doc), whose return is recorded as the painted flash — and
 * `showFlash` recording the flash the region paints directly. Set `state.doc` per arm to
 * answer a rig back with the served document itself. */
export function runActPosts(): {
  asks: RecordedAsk[];
  flashes: string[];
  state: { doc: unknown };
  showFlash: (m: string) => void;
  postAction: (path: string, body: unknown, done: (d: unknown) => string) => void;
} {
  const rec = postRecorder();
  const postAction = (path: string, body: unknown, done: (d: unknown) => string): void => {
    rec.asks.push({ path, body });
    const d = rec.state.doc;
    const error = (d as { error?: unknown } | null)?.error;
    if (typeof error === "string") {
      rec.flashes.push("error: " + path + " failed: HTTP 409 — " + error);
      return;
    }
    rec.flashes.push(done(d));
  };
  return { asks: rec.asks, flashes: rec.flashes, state: rec.state, showFlash: rec.showFlash, postAction };
}

/** The serve idiom of the payload-seam files: the recorded ask's body through
 * fakeReq(JSON.stringify(body)) into the very handler the route table names, over
 * captureJson. */
export function servePosted(
  handler: (req: http.IncomingMessage, res: http.ServerResponse, root: string) => Promise<void>,
  root: string,
  body: unknown,
) {
  return captureJson((res) => handler(fakeReq(JSON.stringify(body)), res, root));
}
