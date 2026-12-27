/** The `/doctor` ACP command: the health report the CLI's `tumwater doctor` prints, narrowed by
 * check names and `--problems`. Read-only: the repair flags and the output formats stay on the
 * CLI. */

import { DOCTOR_CHECK_NAMES, type DoctorCheckName } from "../doctor/doctor-check-names.js";
import { typoSuffix } from "../text/suggest.js";
import type { CommandHandler } from "./acp-command-shared.js";

const DOCTOR_USAGE =
  "doctor takes check names and --problems — the repair flags, --list-checks, --grep, --json and -f/--follow stay on the CLI's tumwater doctor";

/** Every check name as its words, longest name first, so a greedy match takes `node binary`
 * before a bare `node`. */
const NAME_WORDS: readonly { name: DoctorCheckName; words: string[] }[] = DOCTOR_CHECK_NAMES
  .map((name) => ({ name, words: name.toLowerCase().split(" ") }))
  .sort((a, b) => b.words.length - a.words.length);

/** The check name starting at `at` among the words, or undefined when none starts there. */
function nameAt(words: readonly string[], at: number): DoctorCheckName | undefined {
  for (const { name, words: nameWords } of NAME_WORDS) {
    if (at + nameWords.length > words.length) continue;
    if (nameWords.every((w, i) => words[at + i] === w)) return name;
  }
  return undefined;
}

/** `/doctor`: every check, or only the named ones (`node binary` and `provider contention` are
 * one name each, matched case-insensitively), with `--problems` for the warn and fail rows
 * alone. Names are deduplicated in the order given. Any other word refuses before the dep runs;
 * a fail row is part of the answer, not an error. */
export const doctorHandler: CommandHandler = async (rest, ctx, deps) => {
  let problems = false;
  const words: string[] = [];
  for (const word of rest) {
    if (word === "--problems") {
      if (problems) throw new Error("--problems may only be given once");
      problems = true;
    } else if (word.startsWith("-")) {
      throw new Error(DOCTOR_USAGE);
    } else {
      words.push(word);
    }
  }
  const lower = words.map((w) => w.toLowerCase());
  const names: DoctorCheckName[] = [];
  for (let at = 0; at < lower.length; ) {
    const name = nameAt(lower, at);
    if (name === undefined) {
      const word = words[at] as string;
      throw new Error(
        `unknown check "${word}"${typoSuffix(word, DOCTOR_CHECK_NAMES)} — /doctor with no check names lists every check by name`,
      );
    }
    if (!names.includes(name)) names.push(name);
    at += name.split(" ").length;
  }
  return deps.doctorReport(ctx.root, names.length === 0 ? undefined : names, problems);
};
