// Shared harness for the four opt-in smoke scripts (smoke:claude / :opencode / :codex /
// :paseo in package.json): the named-check idiom every one of them prints, and the dotted
// version comparison two of them do. Every script carried byte-identical copies of the parts
// it used; this is their single home. Not a test fixture: these scripts run by hand against
// the compiled build and the real CLIs, which is why nothing here imports from dist/ or node
// built-ins beyond console.

/** A named check that aborts the run on failure, so the first FAIL is the last output. */
export class SmokeFailure extends Error {}

/** The named check every smoke script prints: PASS on a true `ok`, else FAIL — naming
 * `detail` when given — then a SmokeFailure, so the run ends at its first failed check. */
export function check(name, ok, detail = "") {
  if (ok) {
    console.log(`PASS ${name}`);
    return;
  }
  console.log(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  throw new SmokeFailure(name);
}

/** Compare dotted numeric versions; 2.1.295 vs 2.1.280 -> positive. */
export function compareVersions(a, b) {
  const pa = String(a).split(".").map((n) => Number.parseInt(n, 10));
  const pb = String(b).split(".").map((n) => Number.parseInt(n, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}
