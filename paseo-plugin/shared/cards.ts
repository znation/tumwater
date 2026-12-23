/** The card schemas (plans/paseo-plugin.md "Cards", part 7/13): one zod schema per card kind,
 * mirroring the `data` shapes that `src/acp/acp-cards.ts`'s builders produce. The server's
 * `AcpTransformer` turns each `_tumwater/card` notification into a timeline plugin item whose
 * `kind` and `data` match one of these schemas; the client's `addTimelineRenderer` registrations
 * use them to validate and type the data each card component receives. */

import { z } from "zod";
import { defineRpc } from "@getpaseo/plugin";

/** The prompt card's data: state, position, role, and the taken run once one has taken it. */
export const promptCardDataSchema = z.object({
  state: z.enum(["queued", "taken", "requeued", "withdrawn", "done"]),
  position: z.number(),
  role: z.string(),
  source: z.string().optional(),
  run: z.number().optional(),
});

/** The run card's data: source, run, state, and the optional result fields. */
export const runCardDataSchema = z.object({
  source: z.string(),
  run: z.number(),
  state: z.enum(["in_progress", "completed", "failed"]),
  result: z.string().optional(),
  summary: z.string().optional(),
  costUsd: z.number().optional(),
  durationMs: z.number().optional(),
  error: z.string().optional(),
});

/** The review card's data: the verdict (null while the gate works) and the reasons. */
export const reviewCardDataSchema = z.object({
  verdict: z.enum(["approve", "reject"]).nullable(),
  reasons: z.array(z.string()),
});

/** The merge card's data: the full sha, the merger's role, the summary and the timestamp. */
export const mergeCardDataSchema = z.object({
  sha: z.string(),
  role: z.string(),
  summary: z.string().optional(),
  ts: z.number(),
});

/** The team card's data: the team state and the sentence every client reads. */
export const teamCardDataSchema = z.object({
  state: z.enum(["running", "paused", "stopped", "restarted", "down", "budget_cap"]),
  sentence: z.string(),
});

/** The question card's data: the question number, its heading, the asker, and whether it has
 * been answered. */
export const questionCardDataSchema = z.object({
  number: z.number(),
  title: z.string(),
  asker: z.string().nullable(),
  answered: z.boolean(),
});

/** The ACP extension notification method that carries one card. */
export const CARD_METHOD = "_tumwater/card";

/** The card format's version: 1 for every kind. */
export const CARD_VERSION = 1;

/** The RPC the question card's Answer button calls: `{ cwd, question, decision, title }` in,
 * `{ ok, message }` out — the same shape the team panel's control contract uses. The server
 * handler runs `tumwater paseo control --action answer --question <n> --decision <text>
 * --expect-title <title>`, so the decision lands only on the question the card displays. */
export const tumwaterAnswerContract = defineRpc({
  name: "tumwater.answer",
  input: z.object({
    cwd: z.string(),
    question: z.number(),
    decision: z.string(),
    title: z.string(),
  }),
  output: z.object({ ok: z.boolean(), message: z.string() }),
});
