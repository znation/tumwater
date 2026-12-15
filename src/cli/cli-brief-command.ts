import path from "node:path";
import { BRIEF_TEXT_MAX_CHARS, readBrief, NO_BRIEF_MESSAGE, renderBrief } from "../brief/brief.js";
import { editBriefText } from "../brief/brief-edit.js";
import { editInEditor } from "../editor.js";
import { promptFileValue, readPromptFileArg } from "./cli-prompt-file.js";
import { FILE_FLAG, JSON_FLAG, rejectUnknownArgs } from "./cli-flag-specs.js";
import { fail, say, sayJson } from "../terminal.js";
import { requireReadyRepo } from "./cli-repo-gate.js";

/** `brief`'s `--edit` flag: open the prompt in `$VISUAL`/`$EDITOR`. */
const EDIT_SPEC = { names: ["--edit"] };

/** `tumwater brief`: show the brief text and the file holding it, or with `--file <path>` to
 * replace it (or with `--edit`, open it in the editor) under the checks init applies and commit
 * that one file, naming the branch it landed on. */
export async function cmdBrief(root: string, args: string[]): Promise<void> {
  rejectUnknownArgs("brief", args, [JSON_FLAG, FILE_FLAG, EDIT_SPEC]);
  await requireReadyRepo(root);
  const json = args.includes("--json");
  const fileIdx = args.indexOf("--file");
  const edit = args.includes("--edit");
  if (edit && fileIdx >= 0) fail("pass --edit or --file, not both");
  const brief = readBrief(root);
  if (brief === null) fail(NO_BRIEF_MESSAGE);
  if (fileIdx < 0 && !edit) {
    if (json) sayJson({ file: brief.file, prompt: brief.prompt, chars: brief.prompt.length, maxChars: BRIEF_TEXT_MAX_CHARS });
    else say(renderBrief(brief));
    return;
  }
  let text: string;
  if (edit) {
    text = editInEditor(brief.prompt, "brief.md", "pass --file <path>");
    if (text.trim() === brief.prompt.trim()) {
      if (json) sayJson({ file: path.basename(brief.file), changed: false, committed: false, branch: null });
      else say("brief unchanged");
      return;
    }
  } else text = readPromptFileArg(promptFileValue(args[fileIdx + 1]));
  const outcome = await editBriefText(root, text);
  if (!outcome.ok) fail(outcome.error);
  const { file: name, changed, committed, branch } = outcome;
  if (json) sayJson({ file: name, changed, committed, branch });
  else if (!changed) say("brief unchanged");
  else say(`brief updated in ${name}${committed ? ` (committed to ${branch})` : ""}`);
}
