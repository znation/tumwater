/** The stream-translator tests' single home for "translate native lines, fold the canonical
 * ones through PiStreamParser" (factored out 2026-12-06): claude-stream.test.ts,
 * codex-stream.test.ts and opencode-stream.test.ts each hand-rolled the same ~10-line fold
 * plus a JSONL `types` reader. `foldTranslated` keeps one copy of the loop; the `finalize`
 * flag mirrors the real runs — opencode's fold passed finalize's flush into the canonical
 * stream, claude's and codex's did not (finalize is optional on StreamTranslator, and
 * whether a killed-stream flush belongs in a test's canonical stream is the test's claim).
 * `parsedLines`/`lineTypes` read a canonical JSONL stream: strict on purpose, like
 * readJson — a canonical line that does not parse must fail the test loudly. */
import { PiStreamParser } from "../../src/pi/pi-stream.js";
import type { StreamTranslator } from "../../src/agent/agent-backend.js";

/** Translate native lines, optionally flush the translator's pending lines at the end, and
 * feed the canonical lines through the parser. The translator stays available to callers
 * that assert on its warnings or session id. */
export function foldTranslated<T extends StreamTranslator>(
  translator: T,
  lines: string[],
  opts: { finalize?: boolean } = {},
): { parser: PiStreamParser; translator: T; canonical: string[] } {
  const parser = new PiStreamParser();
  const canonical: string[] = [];
  for (const line of lines) canonical.push(...translator.translate(line));
  if (opts.finalize) canonical.push(...(translator.finalize?.() ?? []));
  for (const line of canonical) parser.feed(line + "\n");
  return { parser, translator, canonical };
}

/** A canonical JSONL stream as one parsed record per line (codex-stream's `parsed`). */
export const parsedLines = (lines: string[]): Array<Record<string, unknown>> =>
  lines.map((line) => JSON.parse(line) as Record<string, unknown>);

/** The `type` of each canonical JSONL line, in order (the three stream tests' `types`). */
export const lineTypes = (lines: string[]): string[] => parsedLines(lines).map((e) => e.type as string);
