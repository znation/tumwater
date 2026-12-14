// Pins docs/cli.md's "Watch the team" table row's three machine-checkable claims against the
// code that emits them, so a changed dashboard default port, a dropped `gui` command, or a
// renamed `start --gui` flag breaks a named case instead of silently stale-ing the row — the
// last unpinned docs/cli.md table row, completing the row-pin wave. Measured 2026-12-13
// against the row's three emitters: the dashboard URL from DEFAULT_DASHBOARD_PORT in
// src/gui/gui-command.ts (its doc comment names both `tumwater gui` without `--port` and the
// `start --gui`/`run --gui` dashboard child as its binders; the child's port forwarding is
// guiChildPlan in src/cli/cli-start-supervisor.ts — behavior pinned by
// test/cli-start-window.test.ts, not re-pinned here); the standalone command from the cmdGui
// export in that same module (banner, port and flag behavior pinned by test/cli-gui.test.ts);
// and the boot-together flag from the `--gui` spec in START_FLAG_SPECS plus its shared
// dashboard-flag vocabulary GUI_FLAG_SPECS in src/cli/cli-flag-specs.ts. The row is read with
// cliDocRowText (test/helpers/doc-claims.ts), which fails by name when the row moves or is
// renamed. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import * as guiCommand from "../src/gui/gui-command.js";
import { START_FLAG_SPECS, GUI_FLAG_SPECS } from "../src/cli/cli-flag-specs.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";

test("the row's dashboard URL is exactly http://127.0.0.1 on DEFAULT_DASHBOARD_PORT", () => {
  const row = cliDocRowText("Watch the team");
  quotedClaim(row, "docs cli.md Watch the team row: the dashboard URL", /http:\/\/127\.0\.0\.1:\d+/);
  const urls = row.match(/http:\/\/127\.0\.0\.1:\d+/g) ?? [];
  assert.deepEqual(
    urls,
    [`http://127.0.0.1:${guiCommand.DEFAULT_DASHBOARD_PORT}`],
    "the row's dashboard URL no longer matches DEFAULT_DASHBOARD_PORT — changing the port without " +
      "updating the row (or dropping the row's URL) breaks this case by design",
  );
});

test("the row states `tumwater gui` runs on its own, and cmdGui still exports that command", () => {
  const row = cliDocRowText("Watch the team");
  quotedClaim(row, "docs cli.md Watch the team row: the standalone `tumwater gui` form", /`tumwater gui` on its own/);
  assert.equal(
    typeof guiCommand.cmdGui,
    "function",
    "src/gui/gui-command.ts no longer exports cmdGui, so the row names a command that no longer " +
      "exists — the same module as DEFAULT_DASHBOARD_PORT",
  );
});

test("the row states `tumwater start --gui` boots the team and the dashboard together, and START_FLAG_SPECS carries the shared --gui spec", () => {
  const row = cliDocRowText("Watch the team");
  quotedClaim(
    row,
    "docs cli.md Watch the team row: the boot-together `tumwater start --gui` form",
    /`tumwater start --gui` to boot the team and the dashboard together/,
  );
  const guiSpec = START_FLAG_SPECS.find((spec) => spec.names.includes("--gui"));
  assert.ok(
    guiSpec,
    "START_FLAG_SPECS no longer carries a --gui spec, so the row names a flag `tumwater start` " +
      "no longer accepts",
  );
  for (const shared of GUI_FLAG_SPECS) {
    assert.ok(
      START_FLAG_SPECS.includes(shared),
      "the dashboard flags `tumwater gui` accepts (GUI_FLAG_SPECS) are no longer shared with " +
        "`tumwater start`, so the two commands' vocabularies can drift",
    );
  }
});
