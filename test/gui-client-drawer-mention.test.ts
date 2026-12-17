// The dashboard's entry-drawer mention act, joined end to end: the run-act region's
// act === "mention" branch in src/ui/gui/gui-client-run-act.ts resolves the drawer button's
// "file:index" data-arg through entryTarget's lastStatus lookup and hands the draft
// "About “<title>”: " to draftForDirector — here driven over the boot pins' run-act rig
// extended with the view-model region (src/ui/gui/gui-client-model.ts), so the branch calls
// the real splitTitle whose ENTRY_STAMP_RE interpolates src/backlog/backlog-md.ts's
// ENTRY_STAMP_META_SOURCE, and the draft lands in a recording stand-in. Each half was pinned
// elsewhere and never joined: the button's paint in test/gui-client-drawer.test.ts's entrybody
// pins, draftForDirector's own behavior in test/gui-client-composer.test.ts, and the boot
// pins' cancel/retire/edit arms run over an identity splitTitle stand-in and never fire
// mention — so renaming the branch's draftForDirector call, changing the "About “" or "”: "
// wording or either curly quote, breaking entryTarget's null guard or entryTitleAt's
// lastStatus read, or breaking the agreement between the drawer's painted data-arg format and
// entryRef's parse degrades the act with every suite green. This file reddens instead: three
// arms — a stamped plan title (the stamp stripped through the real splitTitle), an unstamped
// bug title (the no-match arm), and a stale index (entryTarget null, the branch skips) — each
// recording the draft handed to the draftForDirector stand-in, with the runActPosts rig's asks
// staying empty on every arm (the act posts nothing). Test-only: it edits no src file.

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope } from "./helpers/gui-client-scope.js";
import { runActPosts } from "./helpers/gui-run-act-scope.js";
import type { RunActAsk, RunActFns } from "./helpers/gui-run-act-scope.js";

// The drawer paints the act's arg as "file:index" (the entry drawer's key); the entrybody
// pins in test/gui-client-drawer.test.ts match the same /data-act='mention' data-arg='plans:1'/
// literal, so the two files together pin the painted-arg ↔ parsed-arg agreement.
const STAMPED_TITLE = "B (planned 2026-12-16 by plan role)";

interface MentionRig {
  runAct(act: string, arg: string): void;
  drafts: string[];
  asks: RunActAsk[];
}

/** The rig: the boot pins' run-act region chain extended with the view-model region, so the
 * branch reaches the real splitTitle — the boot pins' identity splitTitle stand-in is NOT
 * injected here, or the draft would pin the wrong wording. lastStatus seeds the entryTarget
 * lookup; draftForDirector records the text the branch hands it (the act's only side effect);
 * the runActPosts pair stands in for postAction/showFlash so the zero-POST assertion reads
 * the rig's asks. The two regions' top-level declarations are disjoint, so the combined scope
 * builds. */
function mentionRig(lastStatus: Record<string, string[]>): MentionRig {
  const drafts: string[] = [];
  const posts = runActPosts();
  const { runAct } = clientScope<RunActFns>(
    ["run-act", "view-model"], ["runAct"],
    {
      lastStatus,
      draftForDirector: (text: string) => drafts.push(text),
      postAction: posts.postAction,
      showFlash: posts.showFlash,
    },
  );
  return { runAct, drafts, asks: posts.asks };
}

test("the mention act strips the stamp and drafts the About wording with curly quotes", () => {
  const rig = mentionRig({ plans: ["A", STAMPED_TITLE] });
  rig.runAct("mention", "plans:1");
  // entryRef parses "plans:1" to file "plans", index 1 (Number-coerced); entryTitleAt reads
  // lastStatus.plans[1]; splitTitle's regex leading \s* lands the match on the space before
  // the parenthesis, so the sliced title is "B" with no trailing space. The draft deep-equals
  // the exact wording — U+201C and U+201D around the stripped title — recorded exactly once.
  assert.deepEqual(rig.drafts, ["About \u201CB\u201D: "]);
  // The act posts nothing: the rig's asks stay empty.
  assert.deepEqual(rig.asks, []);
});

test("the mention act drafts the verbatim title for an unstamped entry", () => {
  const rig = mentionRig({ bugs: ["C"] });
  rig.runAct("mention", "bugs:0");
  // The splitTitle no-match arm (meta ""): the title rides through verbatim.
  assert.deepEqual(rig.drafts, ["About \u201CC\u201D: "]);
  assert.deepEqual(rig.asks, []);
});

test("the mention act skips a stale index without drafting or posting", () => {
  const rig = mentionRig({ plans: ["A", STAMPED_TITLE] });
  // Index 7 is past the two-entry list: entryTarget answers null (the boot pins' stale-arm
  // idiom for entry-cancel) and the branch skips — no draft, no ask.
  rig.runAct("mention", "plans:7");
  assert.deepEqual(rig.drafts, []);
  assert.deepEqual(rig.asks, []);
});
