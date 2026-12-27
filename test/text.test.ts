import test from "node:test";
import assert from "node:assert/strict";
import { asList, collapseWhitespace, cutSplitsSurrogatePair, errorFirstLine, errorMessage, escapeRegExp, firstTrimmedLineMatching, firstTrimmedLineStartingWith, gotSuffix, isExponentSpelling, isNonBlankString, isNonEmptyString, isPlainDecimal, joinNamedAndMore, joinParenAndMore, joinParts, joinWithMore, naturalList, nonEmptyLines, parseNonNegativeInt, parsePositiveInt, pathTokens, splitCommaList, splitCommaListUnique, squash, stripTerminalControls, textOr, tooLongMessage, trimLeadingBlankLines, trimTrailingBlankLines, truncate, truncateWithNote } from "../src/text/text.js";
import { hasLoneSurrogate } from "./helpers/oracles.js";

// text.ts is the single home of the one-line label semantics every display surface
// (live progress work items, transcript lines/thinking/errors, tool-call descriptions)
// relies on to keep one logical line at or below its column budget. These tests pin the
// documented contract directly instead of only through one indirect case per consumer.

test("gotSuffix names a present value, and nothing for a missing one", () => {
  assert.equal(gotSuffix(undefined), "");
  assert.equal(gotSuffix(null), " (got null)");
  assert.equal(gotSuffix("x"), ' (got "x")');
});

test("collapseWhitespace folds runs of spaces, tabs, and newlines to single spaces", () => {
  assert.equal(collapseWhitespace("  fix   the\n\tzombie streams  "), "fix the zombie streams");
  // A run of mixed whitespace is one space, not several.
  assert.equal(collapseWhitespace("a \t\n b"), "a b");
});

test("nonEmptyLines drops only the empty lines: a trailing newline goes, a whitespace-only line stays", () => {
  assert.deepEqual(nonEmptyLines("a\n\nb\n"), ["a", "b"]);
  assert.deepEqual(nonEmptyLines("a\n   \n\tb\n"), ["a", "   ", "\tb"]);
  assert.deepEqual(nonEmptyLines(""), []);
  assert.deepEqual(nonEmptyLines("\n\n"), []);
});

test("collapseWhitespace keeps existing single spaces and passes through clean text", () => {
  assert.equal(collapseWhitespace("already clean"), "already clean");
  assert.equal(collapseWhitespace("a b c"), "a b c");
});

test("collapseWhitespace yields empty for empty or whitespace-only input", () => {
  assert.equal(collapseWhitespace(""), "");
  assert.equal(collapseWhitespace("   \n\t "), "");
});

test("truncate leaves a string unchanged when it fits, including the exact boundary", () => {
  const s = "hello world";
  assert.equal(truncate(s, s.length), s); // exactly max: no cut
  assert.equal(truncate(s, s.length + 5), s);
  assert.equal(truncate("", 10), "");
});

test("truncate cuts to at most max characters, ellipsis included", () => {
  const out = truncate("hello world", 8); // cut lands after the space: no trim needed
  assert.equal(out, "hello w…");
  assert.equal(out.length, 8);
  assert.match(truncate("x".repeat(100), 32), /^x{31}…$/);
});

test("truncate drops a trailing space the cut leaves behind before appending the ellipsis", () => {
  // The documented behavior: without the trimEnd, labels would show "hello …" with a
  // dangling space — and a refactor that dropped it would be invisible to the fits-case.
  assert.equal(truncate("hello world", 7), "hello…"); // shorter than max is fine
  // A whole run of spaces left by the cut is all dropped, not just one (trimEnd, not a
  // single-char trim).
  assert.equal(truncate("a  b c d e f g h i j k l m n o p q r s t u v w x y z", 4), "a…");
});

test("truncate handles tiny max values without breaking", () => {
  assert.equal(truncate("abc", 1), "…"); // nothing fits but the ellipsis itself
  assert.equal(truncate("abc", 2), "a…");
  assert.ok(truncate("anything at all", 3).length <= 3);
});

test("cutSplitsSurrogatePair is true exactly between an astral character's two code units", () => {
  const s = "ab🎉cd"; // 🎉 (U+1F389) occupies code units 2..3, high 0xD83C then low 0xDF89
  assert.equal(cutSplitsSurrogatePair(s, 0), false); // nothing before index 0
  assert.equal(cutSplitsSurrogatePair(s, 1), false); // plain 'a' / 'b' boundary
  assert.equal(cutSplitsSurrogatePair(s, 2), false); // a 'b' / high-surrogate boundary
  assert.equal(cutSplitsSurrogatePair(s, 3), true); // high / low surrogate: a split
  assert.equal(cutSplitsSurrogatePair(s, 4), false); // low-surrogate / 'c' boundary
  assert.equal(cutSplitsSurrogatePair(s, 6), false); // at and past s.length can't split
  assert.equal(cutSplitsSurrogatePair(s, 7), false);
  // A lone low surrogate at the cut's high side is not a pair.
  assert.equal(cutSplitsSurrogatePair("a\udf89", 1), false);
  // A lone high surrogate at the cut's low side is not a pair.
  assert.equal(cutSplitsSurrogatePair("\ud83cb", 1), false);
  // Whole single astral character: the only split index is 1.
  assert.equal(cutSplitsSurrogatePair("🎉", 0), false);
  assert.equal(cutSplitsSurrogatePair("🎉", 1), true);
  assert.equal(cutSplitsSurrogatePair("🎉", 2), false);
});

test("truncate never splits a surrogate pair (no lone surrogates in clipped labels)", () => {
  // Astral characters (emoji) are two UTF-16 code units; cutting between them would leave a
  // lone high surrogate that terminals render as garbage. The cut backs off and drops the
  // whole character instead, keeping the length invariant.
  const s = "ab🎉cd"; // 🎉 occupies code units 2..3
  assert.equal(truncate(s, 4), "ab…"); // cut at 3 would split the pair → back off to 2
  assert.equal(truncate("🎉", 1), "…"); // nothing but the ellipsis fits
  assert.equal(truncate("🎉x", 2), "…"); // cut at 1 splits the pair → back off to 0
  for (let max = 1; max <= s.length + 2; max++) {
    const out = truncate(s, max);
    assert.ok(out.length <= max, `max ${max}: ${out.length} chars: ${JSON.stringify(out)}`);
    assert.ok(!hasLoneSurrogate(out), `max ${max}: lone surrogate in ${JSON.stringify(out)}`);
  }
});

test("truncate never returns a string longer than max (the display-width invariant)", () => {
  // Every consumer sizes its column budget off this: progress work items (60), transcript
  // lines (120) and thinking (80), tool-call details (32). A result over max would wrap in
  // the GUI and break the one-logical-line-per-visual-line invariant. Sweep realistic
  // label shapes — including whitespace at every possible cut position — across all max.
  const samples = [
    "hello world",
    "a b c d e f g h i j k l m n o p q r s t u v w x y z",
    "ab  cd   ef\tgh\nij", // whitespace at many offsets
    "x".repeat(80),
    "word ".repeat(20).trimEnd(), // every 5th char is a space
  ];
  for (const s of samples) {
    for (let max = 0; max <= s.length + 2; max++) {
      const out = truncate(s, max);
      assert.ok(out.length <= max, `truncate(${JSON.stringify(s.slice(0, 12))}…, ${max}) → ${out.length} chars: ${JSON.stringify(out)}`);
    }
  }
});

test("truncate with a non-positive max fits nothing and returns the empty string", () => {
  // Without the guard, cut = max - 1 is negative and s.slice(0, -n) drops n trailing
  // characters instead of keeping none — truncate("abc", 0) returned "ab…" (3 chars for a 0
  // budget), violating the length invariant every display consumer sizes off.
  assert.equal(truncate("abc", 0), "");
  assert.equal(truncate("a much longer string than the budget", 0), "");
  assert.equal(truncate("abc", -1), "");
  assert.equal(truncate("", 0), "");
});

test("squash collapses whitespace before it bounds the line", () => {
  // Reversed (collapse after truncate) this input would give "a…".
  assert.equal(squash("a\n\n\n\nbcd", 5), "a bcd");
  assert.equal(squash("  x  ", 10), "x");
  const long = squash("first line of text\nsecond line of text\n\nthird line", 20);
  assert.ok(!long.includes("\n"));
  assert.ok(long.length <= 20);
});

test("truncateWithNote passes short text through and appends its marker past the cap", () => {
  assert.equal(truncateWithNote("hello", 5, "PRINCIPLES.md"), "hello"); // exactly at the cap: no cut
  assert.equal(truncateWithNote("hello", 9, "PRINCIPLES.md"), "hello");
  const out = truncateWithNote("hello world", 5, "PRINCIPLES.md");
  assert.equal(out, "hello\n…[PRINCIPLES.md truncated at 5 chars]");
  // The marker names the budget, and the kept prefix is exactly the first `max` characters.
  assert.ok(out.startsWith("hello\n"));
});

test("truncateWithNote never splits a surrogate pair at the cut boundary", () => {
  // The write cap is byte-counted but this read backstop cuts code units; a cut landing
  // between an astral character's high and low surrogate would leave a lone high surrogate
  // that terminals render as garbage. It backs off one unit, keeping the prefix stable.
  const s = "ab🎉cd"; // 🎉 occupies code units 2..3
  assert.match(truncateWithNote(s, 3, "brief text"), /^ab\n…\[brief text truncated at 3 chars\]$/);
  for (let max = 0; max <= s.length + 2; max++) {
    const out = truncateWithNote(s, max, "x");
    assert.ok(!hasLoneSurrogate(out), `max ${max}: lone surrogate in ${JSON.stringify(out)}`);
  }
});

// --- parsePositiveInt / parseNonNegativeInt (the shared numeric core) ---

test("parsePositiveInt accepts plain decimal only — hex, scientific, signed, and padded forms are null", () => {
  assert.equal(parsePositiveInt("1"), 1);
  assert.equal(parsePositiveInt("65535"), 65535);
  for (const raw of ["0x10", "1e3", "+5", "-5", " 5", "5 ", "", "abc", "2.5", "0", "007", "08", "00"]) {
    assert.equal(parsePositiveInt(raw), null, `expected ${JSON.stringify(raw)} to be rejected`);
  }
  // A digit run Number() cannot represent exactly must not read as a valid count. 400 nines
  // overflow to Infinity (the old `n >= 1` guard let it through as an unbounded count);
  // 1e16 is finite but above MAX_SAFE_INTEGER, so its integer value is a lie.
  for (const raw of ["9".repeat(400), "1".repeat(17), String(Number.MAX_SAFE_INTEGER + 1)]) {
    assert.equal(parsePositiveInt(raw), null, `expected over-long ${raw.slice(0, 8)}… to be rejected`);
  }
  assert.equal(parsePositiveInt(String(Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER);
});

test("parseNonNegativeInt accepts plain decimal only and allows zero", () => {
  assert.equal(parseNonNegativeInt("0"), 0);
  assert.equal(parseNonNegativeInt("42"), 42);
  for (const raw of ["0x10", "1e3", "+5", "-5", "-0", " 5", "", "abc", "007", "00"]) {
    assert.equal(parseNonNegativeInt(raw), null, `expected ${JSON.stringify(raw)} to be rejected`);
  }
  for (const raw of ["9".repeat(400), "1".repeat(17)]) {
    assert.equal(parseNonNegativeInt(raw), null, `expected over-long ${raw.slice(0, 8)}… to be rejected`);
  }
});

// isPlainDecimal and isExponentSpelling own the decimal-literal shape rule every numeric-write
// surface reads through (the fractional/general pair: the integer rule is a distinct concern
// pinned by INV-AD4 on parsePositiveInt/parseNonNegativeInt). isPlainDecimal admits only a
// literal the operator typed (25, 12.34, .5, 300); isExponentSpelling refuses the 1e2/0x10
// spellings Number() would silently read as numbers.

test("isPlainDecimal admits only a plain decimal literal the operator typed", () => {
  for (const raw of ["25", "12.34", ".5", "300", "0", "0.5"]) {
    assert.equal(isPlainDecimal(raw), true, `expected ${JSON.stringify(raw)} to be a plain decimal`);
  }
  for (const raw of ["1.", "", "1e2", "0x10", "-5", "+5", " 5", "5 ", "1.2.3", "1 2"]) {
    assert.equal(isPlainDecimal(raw), false, `expected ${JSON.stringify(raw)} to be rejected`);
  }
});

test("isExponentSpelling is true exactly for an exponent Number() reads as a real number", () => {
  for (const raw of ["1e2", "2.5E-3", "4e1", "1E+10", "1e+3", "0e0", "1E0", "1.0e1"]) {
    assert.equal(isExponentSpelling(raw), true, `expected ${JSON.stringify(raw)} to be an exponent`);
  }
  // Degenerate / junk shapes: a plain decimal (no e) is refused by the !isPlainDecimal gate so
  // the two shapes stay mutually exclusive; every other entry fails the whole-string exponent form.
  for (const raw of ["3e", "e5", "1e", "1e+", "1e-", "1.5e2.3", "1e2x", " 1e2", "1e2 ", "25"]) {
    assert.equal(isExponentSpelling(raw), false, `expected ${JSON.stringify(raw)} not to be an exponent`);
  }
});

test("stripTerminalControls removes ESC/C0/C1/DEL and keeps only newline and tab", () => {
  // The exact shapes the bug entry names: an OSC 52 clipboard write and a CSI title change.
  assert.equal(stripTerminalControls("\u001b]52;c;AAAA\u0007clip"), "]52;c;AAAAclip");
  assert.equal(stripTerminalControls("\u001b]0;pwned\u0007title"), "]0;pwnedtitle");
  assert.equal(stripTerminalControls("\u001b[31mred\u001b[0m"), "[31mred[0m");
  // The two layout characters survive; every other C0, DEL, and the C1 block does not.
  assert.equal(stripTerminalControls("a\nb\tc"), "a\nb\tc");
  assert.equal(stripTerminalControls("cr\r\bdel\u007fnel\u0085csi\u009b"), "crdelnelcsi");
});

// (describeToolCall and backendKindPhrase moved with their module to test/phrases.test.ts;
// suggestClosest, didYouMean, and typoSuffix moved with theirs to test/suggest.test.ts)

// pathTokens moved with its function from stage/stage-path-checks.ts to text.ts (the shared text
// layer run-prompt.ts and the staging self-check both import, so neither reaches into the other).
test("pathTokens returns each distinct path-shaped token in order", () => {
  assert.deepEqual(pathTokens("see `src/a/b.ts`, src/a/b.ts and (test/c.test.ts)."), ["src/a/b.ts", "test/c.test.ts"]);
  assert.deepEqual(pathTokens("plain words"), []);
  assert.deepEqual(pathTokens("README.md"), []);
});

// The helpers below back every message and label surface, yet in the suite they were reached
// only through their consumers, so a merge that shifts which branch a consumer hits could move
// a behavior change off any assertion. Pin each one directly, including joinWithMore's
// "+N more" overflow path.

test("textOr keeps strings and finite numbers, and falls back for anything else", () => {
  assert.equal(textOr("hi"), "hi");
  assert.equal(textOr(""), "");
  assert.equal(textOr(42), "42");
  assert.equal(textOr(0), "0");
  assert.equal(textOr(-1.5), "-1.5");
  assert.equal(textOr(undefined), "?");
  assert.equal(textOr(null), "?");
  assert.equal(textOr(NaN), "?");
  assert.equal(textOr(Infinity), "?");
  assert.equal(textOr(true), "?");
  assert.equal(textOr({}), "?");
  assert.equal(textOr([1]), "?");
  assert.equal(textOr(undefined, "n/a"), "n/a");
});

test("errorMessage turns an Error into its message and anything else into its String() form", () => {
  assert.equal(errorMessage(new Error("boom")), "boom");
  assert.equal(errorMessage(new Error("")), "");
  assert.equal(errorMessage("a thrown string"), "a thrown string");
  assert.equal(errorMessage(42), "42");
  assert.equal(errorMessage(null), "null");
  assert.equal(errorMessage(undefined), "undefined");
});

test("escapeRegExp escapes every regex metacharacter so it matches literally", () => {
  assert.equal(escapeRegExp(""), "");
  assert.equal(escapeRegExp("a"), "a");
  // Every metacharacter in the standard escape upper set is backslash-prefixed.
  assert.equal(escapeRegExp(".*+?^${}()|[]\\"), "\\\.\\\*\\\+\\\?\\\^\\\$\\\{\\\}\\(\\)\\\|\\\[\\\]\\\\");
  // A doubled backslash that would otherwise form an escape sequence stays literal.
  assert.equal(escapeRegExp("a.b*c"), "a\\.b\\*c");
  // The escaped form re-matches only the literal text, and word boundaries still work on top.
  assert.match("tag.one", new RegExp(`\\b${escapeRegExp("tag.one")}\\b`));
  assert.doesNotMatch("tagXone", new RegExp(`\\b${escapeRegExp("tag.one")}\\b`));
});

test("errorFirstLine returns the trimmed first line of the error message", () => {
  assert.equal(errorFirstLine(new Error("first line\nsecond line")), "first line");
  assert.equal(errorFirstLine(new Error("  padded\n  second")), "padded");
  assert.equal(errorFirstLine("a thrown string"), "a thrown string");
  assert.equal(errorFirstLine(new Error("single")), "single");
});

test("firstTrimmedLineMatching finds the first trimmed line the predicate accepts", () => {
  const body = "  \n  first non-blank\n\nsecond";
  assert.equal(firstTrimmedLineMatching(body, (l) => l !== ""), "first non-blank");
  assert.equal(firstTrimmedLineMatching(body, (l) => l.startsWith("second")), "second");
  assert.equal(firstTrimmedLineMatching(body, () => false), undefined);
  assert.equal(firstTrimmedLineMatching("  \t ", (l) => l !== ""), undefined);
});

test("firstTrimmedLineStartingWith finds the first trimmed line with a prefix", () => {
  const body = "intro\n  **Refused 2026-10-24 by coverage: too big\nnext";
  assert.equal(firstTrimmedLineStartingWith(body, "**Refused"), "**Refused 2026-10-24 by coverage: too big");
  assert.equal(firstTrimmedLineStartingWith(body, "nope"), undefined);
  assert.equal(firstTrimmedLineStartingWith("plain", "p"), "plain");
});

test("isNonBlankString narrows strings with non-whitespace content", () => {
  assert.equal(isNonBlankString("hi"), true);
  assert.equal(isNonBlankString("  x "), true);
  assert.equal(isNonBlankString(""), false);
  assert.equal(isNonBlankString("   "), false);
  assert.equal(isNonBlankString("\t\n"), false);
  assert.equal(isNonBlankString(0), false);
  assert.equal(isNonBlankString(null), false);
  assert.equal(isNonBlankString(undefined), false);
  assert.equal(isNonBlankString([]), false);
});

test("isNonEmptyString narrows non-empty strings; whitespace is content, unlike isNonBlankString", () => {
  assert.equal(isNonEmptyString("hi"), true);
  assert.equal(isNonEmptyString(" "), true);
  assert.equal(isNonEmptyString("\t\n"), true);
  assert.equal(isNonEmptyString(""), false);
  assert.equal(isNonEmptyString(0), false);
  assert.equal(isNonEmptyString(null), false);
  assert.equal(isNonEmptyString(undefined), false);
  assert.equal(isNonEmptyString([]), false);
});

test("splitCommaList splits, trims, and drops blank pieces in order", () => {
  assert.deepEqual(splitCommaList("a, b ,  ,c"), ["a", "b", "c"]);
  assert.deepEqual(splitCommaList(""), []);
  assert.deepEqual(splitCommaList("  "), []);
  assert.deepEqual(splitCommaList("solo"), ["solo"]);
});

test("splitCommaListUnique keeps the first occurrence of each piece", () => {
  assert.deepEqual(splitCommaListUnique("a,b,a,c,b"), ["a", "b", "c"]);
  assert.deepEqual(splitCommaListUnique("a"), ["a"]);
});

test("asList wraps a string and passes an array through untouched", () => {
  assert.deepEqual(asList("role-a"), ["role-a"]);
  assert.deepEqual(asList(["role-a", "role-b"]), ["role-a", "role-b"]);
  assert.deepEqual(asList([]), []);
});

test("trimLeadingBlankLines and trimTrailingBlankLines drop blank lines in place", () => {
  const lead = ["", " ", "\t", "x", "y"];
  trimLeadingBlankLines(lead);
  assert.deepEqual(lead, ["x", "y"]);

  const allBlank = ["", " "];
  trimLeadingBlankLines(allBlank);
  assert.deepEqual(allBlank, []);

  const trail = ["x", "y", " ", ""];
  trimTrailingBlankLines(trail);
  assert.deepEqual(trail, ["x", "y"]);

  const emptyLead: string[] = [];
  trimLeadingBlankLines(emptyLead);
  assert.deepEqual(emptyLead, []);
});

test("joinParts drops falsy fragments and joins the rest with the separator", () => {
  assert.equal(joinParts(["a", undefined, "b", null, false, "", "c"]), "a; b; c");
  assert.equal(joinParts(["a", "b"], " | "), "a | b");
  assert.equal(joinParts([]), "");
  assert.equal(joinParts([undefined, false, ""]), "");
  assert.equal(joinParts(["only"], ","), "only");
});

test("tooLongMessage names the subject, length, cap, and tail in one sentence", () => {
  assert.equal(tooLongMessage("the brief text", 300, 200, "shorten it"), "the brief text is 300 chars — shorten it to at most 200: shorten it");
});

test("joinWithMore shows the first items and appends +N more when any are left out", () => {
  assert.equal(joinWithMore(["a", "b"], 5), "a, b");
  assert.equal(joinWithMore(["a", "b"], 2), "a, b");
  assert.equal(joinWithMore(["a", "b", "c", "d"], 2), "a, b, +2 more");
  assert.equal(joinWithMore(["a", "b", "c"], 1, " | "), "a | +2 more");
  assert.equal(joinWithMore([], 3), "");
});

test("naturalList joins with ' and ', taking the Oxford comma only when asked", () => {
  assert.equal(naturalList([]), "");
  assert.equal(naturalList(["a"]), "a");
  assert.equal(naturalList(["a", "b"]), "a and b");
  assert.equal(naturalList(["a", "b", "c"]), "a, b and c");
  assert.equal(naturalList(["a", "b", "c"], true), "a, b, and c");
  assert.equal(naturalList(["a", "b"], true), "a and b");
});

test("joinNamedAndMore names up to max items through render, then appends ' and N more'", () => {
  // render also receives the index, so a numbered list can name 1-based positions.
  assert.equal(joinNamedAndMore(["a", "b"], 5, (s) => s), "a, b");
  assert.equal(joinNamedAndMore(["a", "b"], 2, (s) => s), "a, b");
  assert.equal(joinNamedAndMore(["a", "b", "c", "d"], 2, (s) => s), "a, b and 2 more");
  assert.equal(joinNamedAndMore(["p", "q", "r", "s", "t"], 3, (s, i) => `${i + 1}. ${s}`), "1. p, 2. q, 3. r and 2 more");
  assert.equal(joinNamedAndMore([], 3, (s) => s), "");
});

test("joinParenAndMore names up to max items through render, then appends ' (and N more)'", () => {
  // The tail only appears when items were actually left out: length == max adds nothing.
  assert.equal(joinParenAndMore(["a", "b"], 5), "a, b");
  assert.equal(joinParenAndMore(["a", "b"], 2), "a, b");
  assert.equal(joinParenAndMore(["a", "b", "c", "d"], 2), "a, b (and 2 more)");
  assert.equal(joinParenAndMore(["a", "b", "c"], 2, (s) => `#${s}`, "; "), "#a; #b (and 1 more)");
  assert.equal(joinParenAndMore([], 3), "");
});
