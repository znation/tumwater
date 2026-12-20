/** The one home of JSON-vs-JSONC SYNTAX knowledge: the two conveniences a hand-edited config
 * file commonly carries that strict JSON refuses — line and block comments, and a trailing comma
 * before a closing brace or bracket. `stripJsonc` removes them so a JSONC reader (the operator's
 * OpenCode config) parses; `jsonSlipSuffix` spots which one a strict-JSON reader choked on, so a
 * broken `tumwater.json` says what the operator wrote, not just that it broke.
 *
 * Both walks track double-quoted strings (escapes included), so a `//` in a URL or a `,}` in a
 * note never counts — a reader that ignored strings would eat the rest of that line and answer
 * with a wrong file. The primitives (comment start, whitespace, the three skips, the string-span
 * end, the trailing-comma lookahead) are private here so both walks decide "is this a string?",
 * "is this a comment?", and "does this comma trail?" the same way. */

/** True at `i` when a `//` line comment or a `/*`-style block comment starts there. */
function isCommentStart(src: string, i: number): boolean {
  return src[i] === "/" && (src[i + 1] === "/" || src[i + 1] === "*");
}

/** True when `c` is a JSONC whitespace character. */
function isWhitespace(c: string | undefined): boolean {
  return c === " " || c === "\t" || c === "\n" || c === "\r";
}

/** Advance `j` past a `//` line comment (a caller-supplied position where `src[j] === "/"`
 * and `src[j + 1] === "/"`), not past the terminating newline. */
function skipLineComment(src: string, j: number): number {
  while (j < src.length && src[j] !== "\n") j += 1;
  return j;
}

/** Advance `j` past a `/*`-style block comment (a caller-supplied position where `src[j] ===
 * "/"` and `src[j + 1] === "*"`), ending after its closing two characters. An unterminated
 * comment leaves `j` at `src.length + 2`, overshooting past the end — today's behaviour, kept. */
function skipBlockComment(src: string, j: number): number {
  j += 2;
  while (j < src.length && !(src[j] === "*" && src[j + 1] === "/")) j += 1;
  j += 2;
  return j;
}

/** Advance `j` past one comment, dispatching on the second character: `//` to the line-comment
 * scan, `/*` to the block-comment scan (a caller-supplied position where `isCommentStart`
 * holds). */
function skipComment(src: string, j: number): number {
  return src[j + 1] === "/" ? skipLineComment(src, j) : skipBlockComment(src, j);
}

/** Advance `j` past any whitespace and comments, for a position that is never inside a string.
 * Returns the index of the next significant (non-comment, non-whitespace) character, or
 * `src.length` when the input ends in comments/whitespace. */
function skipWhitespaceAndComments(src: string, j: number): number {
  while (j < src.length) {
    if (isWhitespace(src[j])) {
      j += 1;
    } else if (isCommentStart(src, j)) {
      j = skipComment(src, j);
    } else {
      break;
    }
  }
  return j;
}

/** Advance `i` past a double-quoted string value starting at `i` (`src[i] === '"'`), escapes
 * included: returns the index just past the closing quote, or `src.length` when the string is
 * unterminated. The one home of the escape rule, so a `\\` pair inside a value never ends the
 * span in one walk and not the other. */
function endOfString(src: string, i: number): number {
  let j = i + 1;
  while (j < src.length) {
    if (src[j] === "\\") {
      j += 2;
    } else if (src[j] === '"') {
      return j + 1;
    } else {
      j += 1;
    }
  }
  return src.length;
}

/** The index of the closing character (`}` or `]`) a comma at `i` trails — the next significant
 * character past any whitespace AND any comment — or -1 when it trails nothing. The one home of
 * the trailing-comma lookahead, so a comma then a comment then `}` counts as trailing in both
 * walks. */
function trailingCommaCloserIndex(src: string, i: number): number {
  const j = skipWhitespaceAndComments(src, i + 1);
  return src[j] === "}" || src[j] === "]" ? j : -1;
}

/** Strip comments and trailing commas from a JSONC string so a strict JSON parse succeeds.
 * Walks the string so a `//` or a block-comment opener, and `,}` / `,]`, inside a normal
 * double-quoted string value survive (escape sequences included); comments and trailing
 * commas are removed only outside strings, where they are legal JSONC but not JSON. A
 * trailing comma is dropped when the next significant character — past any whitespace AND
 * any comment — is a closing brace or bracket, so a comma then a comment then `}` strips
 * correctly. */
export function stripJsonc(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"') {
      const end = endOfString(src, i);
      out += src.slice(i, end);
      i = end;
      continue;
    }
    if (isCommentStart(src, i)) {
      i = skipWhitespaceAndComments(src, i);
      continue;
    }
    if (c === "," && trailingCommaCloserIndex(src, i) !== -1) {
      i += 1;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/** The first strict-JSON slip a JSONC-flavoured text holds, as its kind, the position to name,
 * and (for a trailing comma) the closer it precedes; `null` when the text holds neither, which
 * is the common case for any other syntax error. Scans the whole text, so a file whose real
 * error is elsewhere still gets a TRUE statement about what it also contains — the hint never
 * claims to be the parser's reason. */
function findJsonSlip(src: string): { kind: "comment" | "comma"; index: number; closer?: string } | null {
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"') {
      i = endOfString(src, i);
      continue;
    }
    if (isCommentStart(src, i)) return { kind: "comment", index: i };
    if (c === ",") {
      const j = trailingCommaCloserIndex(src, i);
      if (j !== -1) {
        // The closer's position is named, because that is where a strict parser stops too —
        // the two halves of the message then agree on line and column.
        return { kind: "comma", index: j, closer: src[j] };
      }
    }
    i += 1;
  }
  return null;
}

/** The 1-based line and column of `index` in `src`, counted the way the parser's own
 * "(line N column M)" report counts them. */
function lineColumn(src: string, index: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < index; i += 1) {
    if (src[i] === "\n") {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: index - lineStart + 1 };
}

/** The suffix a strict-JSON parse failure carries when the text holds a JSONC slip: ` — strict
 * JSON allows no comments: one starts at line 2 column 3`, or the same shape naming a trailing
 * comma and the closer it precedes. Empty when the text holds neither slip, so every other syntax
 * error keeps the parser's bare report. The clause states the rule, so the fix reads off it — and
 * the caller's message already names the file at its head, so this half stays file-free. */
export function jsonSlipSuffix(text: string): string {
  const slip = findJsonSlip(text);
  if (slip === null) return "";
  const { line, column } = lineColumn(text, slip.index);
  if (slip.kind === "comment") return ` — strict JSON allows no comments: one starts at line ${line} column ${column}`;
  return ` — strict JSON allows no trailing comma before the closing ${slip.closer} at line ${line} column ${column}`;
}
