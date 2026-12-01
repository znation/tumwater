/** The dispatcher's static import closure: cli.ts promises no command module, no agent backend,
 * no orchestrator on its static path (the per-command modules import lazily inside table rows),
 * and this test pins that promise against the compiled dist/src/cli.js. It follows only static
 * `import … from "./x.js"`, `export … from` and bare `import "./x.js"` specifiers — dynamic
 * `import(…)` calls are the lazy rows and are not followed. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CLI_JS = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const SRC_ROOT = fileURLToPath(new URL("../src", import.meta.url));

function staticSpecifiers(file: string): { spec: string; line: number }[] {
  const source = fs.readFileSync(file, "utf8");
  const out: { spec: string; line: number }[] = [];
  const re = /(?:import|export)\s+(?:[^"']*?from\s+)?["']([^"']+)["']/g;
  for (const m of source.matchAll(re)) {
    const line = source.slice(0, m.index).split("\n").length;
    const spec = m[1]!;
    if (spec.startsWith(".")) out.push({ spec, line });
  }
  return out;
}

test("the dispatcher's static import closure stays repo-gate-and-help only", () => {
  // BFS over static specifiers, recording the chain that first reaches each module.
  const seen = new Map<string, string[]>();
  const queue: { file: string; chain: string[] }[] = [{ file: CLI_JS, chain: ["src/cli.js"] }];
  while (queue.length > 0) {
    const { file, chain } = queue.shift()!;
    if (seen.has(file)) continue;
    seen.set(file, chain);
    for (const { spec } of staticSpecifiers(file)) {
      const target = path.resolve(path.dirname(file), spec);
      if (!fs.existsSync(target)) continue;
      if (!seen.has(target)) queue.push({ file: target, chain: [...chain, path.relative(SRC_ROOT, target)] });
    }
  }
  const modules = [...seen.keys()].map((f) => path.relative(SRC_ROOT, f));
  const offenders: string[] = [];
  for (const f of seen.keys()) {
    const rel = path.relative(SRC_ROOT, f);
    if (rel === "gates/startup-gates.js" || rel === "agent/agent-run.js" || rel.startsWith("orchestrator/") || rel === "operator/operator-intent.js" || rel === "inbox/inbox-submit.js" || rel === "backlog/backlog-question-answer.js") {
      offenders.push(`${rel} (via ${seen.get(f)!.join(" → ")})`);
    }
  }
  for (const rel of ["operator/operator-intent.js", "inbox/inbox-submit.js", "backlog/backlog-question-answer.js"]) {
    if (modules.includes(rel)) offenders.push(`${rel} (via ${seen.get(path.join(SRC_ROOT, rel))!.join(" → ")})`);
  }
  assert.deepEqual(offenders, [], `dispatcher static closure must not hold:\n${offenders.join("\n")}`);
  assert.ok(modules.length <= 65, `dispatcher static closure has ${modules.length} modules (limit 65):\n${modules.join("\n")}`);
});
