import path from "node:path";
import { readRegularTextOrNull } from "../files/files.js";
import { PRINCIPLES_MAX_CHARS } from "../prompt/principles.js";
import { fail, say, sayJson } from "../terminal.js";
import { JSON_FLAG, rejectUnknownArgs } from "./cli-flag-specs.js";
import { refuseTeamWorkspace } from "./cli-repo-gate.js";

/** `tumwater principles`: print PRINCIPLES.md and its character count against the prompt cap —
 * the read twin of `tumwater brief`. Read-only; no ready-repo gate. The file is printed whole,
 * never truncated — the usage line is the only signal that it exceeds the cap. */
export async function cmdPrinciples(root: string, args: string[]): Promise<void> {
  rejectUnknownArgs("principles", args, [JSON_FLAG]);
  refuseTeamWorkspace(root);
  const raw = readRegularTextOrNull(path.join(root, "PRINCIPLES.md"));
  if (raw === null) fail("no PRINCIPLES.md found — run tumwater init first");
  const text = raw.trim();
  const chars = text.length;
  if (args.includes("--json")) {
    sayJson({ file: "PRINCIPLES.md", text, chars, maxChars: PRINCIPLES_MAX_CHARS });
    return;
  }
  say(`PRINCIPLES.md\nprinciples: ${chars} of ${PRINCIPLES_MAX_CHARS} chars\n${text}`);
}
