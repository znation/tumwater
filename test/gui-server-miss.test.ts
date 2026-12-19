import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { initProject } from "../src/init/init.js";
import { startLocalGui } from "./fixtures/gui-fixtures.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";

// The dispatch-miss answer surface of the dashboard server (src/gui/gui-server.ts's
// startGui): when the route-table lookup finds no `METHOD path` key, the server answers
// one plain-text 404 whose body names the offending target — JSON.stringify-quoted —
// the only diagnostic the operator's flash (through the client's apiError) gets when a
// control 404s. One test fires the real server for all three miss shapes — an unknown
// path, a wrong method on a GET-only route, a raw-socket target the URL parser rejects —
// then the keeps-serving guard. Each expected body is the fire's own target quoted by
// JSON.stringify, computed from the request this test sends, never read back from the
// code under test.

/** Decode a chunked response body to its exact bytes: Node answers the raw-socket miss with
 * Transfer-Encoding: chunked, so the body arrives chunk-framed and the pin must read the
 * decoded body, not the framing. A Content-Length answer needs no decoding and passes
 * through untouched. */
function decodeBody(head: string[], payload: string): string {
  const chunked = head.some((line) => line.toLowerCase().startsWith("transfer-encoding: chunked"));
  if (!chunked) return payload;
  let out = "";
  let rest = payload;
  while (rest.length > 0) {
    const mark = rest.indexOf("\r\n");
    const size = mark < 0 ? Number.NaN : Number.parseInt(rest.slice(0, mark), 16);
    if (!Number.isFinite(size) || size === 0) break;
    out += rest.slice(mark + 2, mark + 2 + size);
    rest = rest.slice(mark + 2 + size + 2);
  }
  return out;
}

test("gui answers a route-table miss with a plain-text 404 naming the offending target", async () => {
  const repo = makeRepo();
  await initProject(repo, "gui miss answer test");
  const { server, base, port } = await startLocalGui(repo);
  try {
    // An unknown path: the answer names the offending path, quoted — the target the
    // request carried, not a bare "not found" and not a JSON {error} body.
    const unknown = await fetch(base + "/nope");
    assert.equal(unknown.status, 404);
    assert.equal(unknown.headers.get("content-type"), "text/plain");
    assert.equal(await unknown.text(), `not found: ${JSON.stringify("/nope")}`);

    // A known path under the wrong method lands in the same branch: /api/salvage is a
    // GET-only key, so a POST misses — and the body must still name the path, the
    // operator's only hint that the path exists and the method failed.
    const post = await fetch(base + "/api/salvage", { method: "POST" });
    assert.equal(post.status, 404);
    assert.equal(post.headers.get("content-type"), "text/plain");
    assert.equal(await post.text(), `not found: ${JSON.stringify("/api/salvage")}`);

    // A target the URL parser rejects: fetch/undici refuse the malformed URL client-side,
    // so a raw socket writes the request line itself (the transport test's idiom). The
    // parse yields no pathname, so the body falls back to the raw req.url — quoted, and
    // the raw target itself, not "/".
    const rawTarget = "http://[";
    const socket = net.connect(port, "127.0.0.1");
    let response = "";
    socket.on("data", (d: Buffer) => {
      response += d.toString("ascii");
    });
    const ended = new Promise<void>((resolve) => socket.on("end", () => resolve()));
    await new Promise<void>((resolve, reject) => {
      socket.once("error", reject);
      socket.write(
        `GET ${rawTarget} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`,
        () => resolve(),
      );
    });
    await ended;
    socket.destroy();
    const split = response.split("\r\n\r\n");
    const headLines = (split[0] ?? "").split("\r\n");
    const statusLine = headLines[0] ?? "";
    assert.match(statusLine, /^HTTP\/1\.1 404/, `expected 404, got: ${statusLine}`);
    const typeLine = headLines
      .slice(1)
      .find((line) => line.toLowerCase().startsWith("content-type:"));
    assert.equal(typeLine, "content-type: text/plain");
    const body = decodeBody(headLines.slice(1), split[1] ?? "");
    assert.equal(body, `not found: ${JSON.stringify(rawTarget)}`);

    // The keeps-serving guard: the miss branch answers the bad request only — a following
    // well-formed GET /api/status still answers 200 after all three misses.
    const status = await fetch(base + "/api/status");
    assert.equal(status.status, 200);
  } finally {
    server.close();
  }
});
