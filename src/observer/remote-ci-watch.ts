/** The remote-tracking base ref watch (plans/remote-ci.md, the ci wake-on-push plan). A `git push`
 * updates the local `refs/remotes/<remote>/<base>` ref immediately, so a red push can sit unread
 * for up to two hours while the team is idle — the ci role's own clock
 * (`roles.ci.minRunIntervalSeconds`) is only the fallback. This module reads that ref on the poll
 * (throttled, no network, no GitHub client) and queues one ci wake a few minutes after it moves,
 * once per new sha. */

import type { TumwaterConfig } from "../config/config-schema.js";
import { refSha } from "../git/git.js";
import { requestWake } from "../operator/operator-intent.js";
import { runnerEnabled } from "../roles/runner-ids.js";
import { readRemoteCi } from "./remote-ci.js";
import { remoteCiTarget } from "./remote-ci.js";

/** How often the ref is read (the poll's own 2 s cadence is too eager for a near-static ref). */
export const REMOTE_CI_REF_POLL_MS = 60_000;

/** How long after a ref move the ci wake is scheduled. */
export const REMOTE_CI_WAKE_DELAY_MS = 3 * 60_000;

/** The ref watch's state: when the last poll read the ref, and the sha the watch has
 * already seen. */
export interface RemoteCiRefWatch {
  polledAt: number;
  seenSha?: string;
}

/** The pure decision. With no `prevSeen`, compare `checkedSha ?? refSha` against `refSha` and
 * wake only when they differ (a push that landed while the team was down, recorded in the ledger
 * as the older sha); `seen` always advances to `refSha`, so the next poll does not wake again for
 * the same move. With `refSha === prevSeen`, no wake; otherwise advance to `refSha` and wake
 * unless `refSha === checkedSha` (ci already recorded this sha). */
export function remoteRefWake(
  prevSeen: string | undefined,
  refSha: string,
  checkedSha: string | undefined,
): { seen: string; wake: boolean } {
  if (prevSeen === undefined) {
    const seed = checkedSha ?? refSha;
    return { seen: refSha, wake: seed !== refSha };
  }
  if (refSha === prevSeen) return { seen: prevSeen, wake: false };
  return { seen: refSha, wake: refSha !== checkedSha };
}

/** Poll the remote-tracking base ref at most once per REMOTE_CI_REF_POLL_MS and, when it has
 * moved past what the watch has seen, queue one ci wake a few minutes out. Stamps
 * `state.polledAt` before any await (the pollOrphanReap stamp-first shape). Returns true when a
 * wake was written. */
export async function pollRemoteCiRef(
  root: string,
  config: TumwaterConfig,
  state: RemoteCiRefWatch,
  deps: {
    now?: number;
    readRef?: (ref: string) => Promise<string | null>;
    wake?: (root: string, roles: string[], inMs?: number) => string;
  } = {},
): Promise<boolean> {
  const now = deps.now ?? Date.now();
  // Throttled on the previous poll's stamp (not the freshly stamped one), so a throttled call
  // leaves polledAt alone and a call exactly at the interval boundary reads again.
  if (state.polledAt !== 0 && now - state.polledAt < REMOTE_CI_REF_POLL_MS) return false;
  state.polledAt = now;
  if (!runnerEnabled(config, "ci")) return false;
  const target = await remoteCiTarget(root, config);
  if (!target) return false;
  const readRef = deps.readRef ?? ((ref: string) => refSha(root, ref));
  const ref = `refs/remotes/${target.remote}/${target.branch}`;
  const refShaValue = await readRef(ref);
  if (!refShaValue) return false;
  const entry = readRemoteCi(root);
  const checkedSha = entry?.repo === target.repo ? entry.sha : undefined;
  const { seen, wake } = remoteRefWake(state.seenSha, refShaValue, checkedSha);
  state.seenSha = seen;
  if (!wake) return false;
  const wakeFn = deps.wake ?? requestWake;
  try {
    wakeFn(root, ["ci"], REMOTE_CI_WAKE_DELAY_MS);
  } catch {
    // A failed marker write never ends the poll.
  }
  return true;
}
