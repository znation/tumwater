import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { defaultTeamControlDeps, runAcpCommand, type CommandContext } from "../src/acp/acp-commands.js";
import { renderBacklogOverviewText } from "../src/cli/cli-query-commands.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cli } from "./helpers/cli-harness.js";

// One held plan (its Needs review note holds it), one ready plan, one open bug, one open question,
// and one finished plan and one fixed bug for --done. The seam's text must equal the CLI's prose.
const PLANS_MD = `# Plans

## Planned

### Ready plan (planned 2026-12-01 by the plan role)

**Goal.** A plan with nothing holding it.

### Held plan (planned 2026-12-02 by the plan role)

**Goal.** A plan that a review note holds.

**Needs review 2026-12-20 by feature: too large for one run**

## Done

### Old plan (planned 2026-11-01 by the plan role) — done 2026-12-10 by the feature role

**Goal.** A finished plan.
`;

const BUGS_MD = `# Bugs

## Open

### Logs rotate too often (reported 2026-12-03)

**Symptom.** The budget file grows every minute.

## Fixed

### A fixed bug (reported 2026-11-20) — fixed 2026-12-09 by the bugfix role

**Symptom.** Fixed long ago.
`;

const QUESTIONS_MD = `# Questions

## Open

### Which budget default? (asked by feature 2026-12-03)

Pick a default budget for the team.
`;

function seedRoot(): string {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "PLANS.md"), PLANS_MD);
  fs.writeFileSync(path.join(root, "BUGS.md"), BUGS_MD);
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), QUESTIONS_MD);
  return root;
}

const ctxFor = (root: string): CommandContext => ({ root, initialized: true });

/** The CLI's stdout for the flags, minus the trailing newline `say` adds. */
async function cliProse(root: string, ...args: string[]): Promise<string> {
  const r = await cli(root, "backlog", ...args);
  assert.equal(r.code, 0, `tumwater backlog ${args.join(" ")} must exit 0: ${r.stderr}`);
  return r.stdout.replace(/\n$/, "");
}

test("the /backlog seam with no flags answers the CLI's tumwater backlog prose", async () => {
  const root = seedRoot();
  assert.equal(renderBacklogOverviewText(root, []), await cliProse(root));
});

test("the /backlog seam matches the CLI for --ready, --held, --grep and --done -n 1", async () => {
  const root = seedRoot();
  const cases: [string[], string[]][] = [
    [["--ready"], ["--ready"]],
    [["--held"], ["--held"]],
    [["--grep", "budget"], ["--grep", "budget"]],
    [["--done", "-n", "1"], ["--done", "-n", "1"]],
  ];
  for (const [flags, cliArgs] of cases) {
    assert.equal(renderBacklogOverviewText(root, flags), await cliProse(root, ...cliArgs), `flags ${flags.join(" ")}`);
  }
});

test("the /backlog seam's --ready text ends with the hidden-entries note", () => {
  const root = seedRoot();
  assert.match(renderBacklogOverviewText(root, ["--ready"]), /_\(1 held entry hidden; run `tumwater backlog` to see them\)_$/);
});

test("the /backlog reply refuses each rival, read-only, with its sentence", async () => {
  const root = seedRoot();
  const deps = defaultTeamControlDeps();
  const refusals: [string, RegExp][] = [
    ["/backlog --ready --held", /--ready and --held are mutually exclusive: each keeps the entries the other hides/],
    ["/backlog --done --ready", /--ready needs the active list \(finished entries carry no holds\)/],
    ["/backlog --done --held", /--held needs the active list \(finished entries carry no holds\)/],
    ["/backlog -n 2", /-n needs --done \(it limits the finished entries listed\)/],
    ["/backlog --done -n", /-n needs a value/],
    ["/backlog --grep", /backlog --grep needs text \(usage: tumwater backlog --grep <text>\)/],
    ["/backlog --json", /--json answers a data document — the ACP backlog reply is one prose snapshot/],
    ["/backlog --follow", /-f\/--follow repaints a live view — the ACP backlog reply is one prose snapshot/],
    ["/backlog extra", /\/backlog takes --grep <text>, --ready, --held, or --done \[-n <count>\]/],
  ];
  for (const [line, sentence] of refusals) {
    await assert.rejects(() => runAcpCommand(line, ctxFor(root), deps), sentence, line);
  }
});
