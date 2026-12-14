// The session-run skeleton the three adapter smoke scripts (smoke-claude / smoke-codex /
// smoke-opencode) used to carry per script: a logSeq counter and the same hand-built
// runAgent call — cwd, sessionDir, config, kind: "author", and raw/native log-file names
// derived from the counter. makeSessionRunner is their single home; the per-script
// differences (claude's per-call model override, codex's onAgentWarning, the conditional
// signal/notesPath pass-throughs) stay with the caller as options it spreads in, and
// `extra` wins over the skeleton's defaults. Unlike smoke-harness.mjs, this module is
// dist-coupled: the scripts call it after requireDistBuild(), and the runAgent import
// resolves lazily inside the function, so importing this file never needs a build.

import path from "node:path";

/** One smoke run's runAgent builder: every call bumps this runner's log counter and names
 * the run's raw/native log files after it. `extra` carries the per-call options (prompt,
 * sessionName, continueSession, and the caller's conditional pass-throughs) and may
 * override any skeleton key — smoke-codex's write-guard run re-points cwd and sessionDir
 * that way. Used by smoke-claude, smoke-codex and smoke-opencode. */
export async function makeSessionRunner({ root, cwd, sessionDir, config }) {
  const { runAgent } = await import("../dist/src/agent/agent-run.js");
  let logSeq = 0;
  return (extra) => {
    logSeq += 1;
    return runAgent({
      cwd,
      sessionDir,
      config,
      kind: "author",
      rawLogFile: path.join(root, `raw-${logSeq}.jsonl`),
      nativeLogFile: path.join(root, `native-${logSeq}.jsonl`),
      ...extra,
    });
  };
}
