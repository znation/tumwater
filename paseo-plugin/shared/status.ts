/** The `tumwater.status` RPC contract (plans/paseo-plugin.md "Status at a glance", part 4/13):
 * the workspace badges ask for the status rows `tumwater paseo status` answers. The row schema
 * mirrors the JSON src/paseo/paseo-status.ts builds; test/paseo-plugin.test.ts reads this file
 * as text and pins the schema's top-level keys to the keys src/paseo emits, so the two cannot
 * drift. The convention that keeps that check working: the row schema's top-level keys sit one
 * per line at exactly two spaces of indent, nested objects indented four or more. */

import { z } from "zod";
import { defineRpc } from "@getpaseo/plugin";

/** The badge tone vocabulary src/paseo sends; it matches the SDK's `WorkspaceRowBadgeTone`. */
export const toneSchema = z.enum(["success", "warning", "danger", "muted", "info"]);

/** One status row, mirroring `PaseoStatusRow` in src/paseo/paseo-status.ts. */
export const statusRowSchema = z.object({
  cwd: z.string(),
  toplevel: z.string().nullable(),
  state: z.enum(["none", "uninitialized", "running", "restarting", "elsewhere", "down"]),
  elsewhere: z.object({ checkout: z.string(), branch: z.string() }).optional(),
  branch: z.string().nullable(),
  paused: z.boolean(),
  questions: z.number(),
  mainRed: z.boolean(),
  budget: z.object({ spentUsd: z.number(), capUsd: z.number(), resetsAt: z.number() }),
  dashboardUrl: z.string().nullable(),
  badges: z.array(
    z.object({
      icon: z.string(),
      label: z.string(),
      tone: toneSchema,
      accessibilityLabel: z.string(),
    }),
  ),
  usage: z.object({
    windows: z.array(z.object({ label: z.string(), usedPct: z.number(), resetsAt: z.number().nullable() })),
    balances: z.array(
      z.object({
        id: z.string(),
        label: z.string(),
        used: z.number(),
        remaining: z.number(),
        limit: z.number(),
        unit: z.literal("usd"),
        resetsAt: z.number(),
        tone: toneSchema,
      }),
    ),
    details: z.array(z.string()),
  }),
});

/** One status row, as the plugin's modules see it. */
export type StatusRow = z.infer<typeof statusRowSchema>;

/** The RPC: `{ cwds }` in (the directories to ask about), the answer's `checkouts` rows out. */
export const tumwaterStatusContract = defineRpc({
  name: "tumwater.status",
  input: z.object({ cwds: z.array(z.string()) }),
  output: z.object({ rows: z.array(statusRowSchema) }),
});
