/** Backlog series parts: the `Series, part i/n` identity of a plan heading and the dependency
 * graph the `requires parts … landed` clauses form among the planned entries. Pure over heading
 * text and entry lists; the hold rules built on them live in backlog-eligibility.ts. */

import { collapseWhitespace } from "../text/text.js";
import { stripEntryStamp, type BacklogEntry } from "./backlog-md.js";
import { isRetiredTitle } from "./backlog.js";

/** The widest `start/of–to/of` range a heading's requires clause may expand to. A plan series
 * has at most a few dozen parts, so any wider span is a typo or a corrupt stamp; bounding it is
 * what keeps the expansion loop finite — past 2^53 `p++` does not even increment, so an unbounded
 * span hangs every reader of the heading (see refsFromMatch). */
const MAX_RANGE_PARTS = 1000;

/** A `series, part i/n` pair: the series name, the part token (`5`, or `2a` for the historical
 * lettered sub-plans) and the total. One shape for both an entry's own series (seriesPart) and
 * a prerequisite ref (requiredParts), so matching them is a field compare. */
export interface PartRef {
  series: string;
  part: string;
  of: number;
}

/** One prerequisite chunk: its refs resolved against `fallbackSeries` (the last series the clause
 * named, or the entry's own when it named none), and the series this chunk names — null when it
 * names none (a bare `parts a/n` inherits the surrounding clause's series). The series keyword
 * `parts`/`part` belongs to neither a named series nor the bare ref, so a trailing one is dropped
 * from a captured name. */
function parseRef(chunk: string, fallbackSeries: string | null): { refs: PartRef[]; named: string | null } {
  const text = chunk.trim().replace(/^parts?\s+/i, "");
  if (text === "") return { refs: [], named: null };
  const m = /^(?:([\s\S]+?)\s+)?([0-9]+[a-z]?)\/(\d+)(?:\s*[–-]\s*(\d+)\/(\d+))?$/i.exec(text);
  if (m === null) return { refs: [], named: null };
  const { named, series } = resolveRefSeries(m[1], fallbackSeries);
  const of = Number(m[3]);
  // Safe-integer, not merely integer: a corrupt heading's `1e20` total would render as
  // `1e+20` in the blocked-by wording every surface prints, so it reads as no ref instead.
  if (series === null || !Number.isSafeInteger(of) || of < 1) return { refs: [], named };
  return { refs: refsFromMatch(series, of, m[2]!, m[4] ?? null), named };
}

/** Whichever series a ref chunk resolves to: a captured name with any trailing `parts`/`part`
 * keyword dropped, or — for a bare `parts a/n` — the clause's last-named series (null when it
 * named none, so a bare ref there resolves to nothing). */
function resolveRefSeries(matchName: string | undefined, fallbackSeries: string | null): { named: string | null; series: string | null } {
  const named = (matchName?.trim() ?? "").replace(/\s+parts?$/i, "");
  if (named !== "") return { named, series: named };
  return { named: null, series: fallbackSeries === "" ? null : fallbackSeries };
}

/** Build the resolved refs for a chunk whose regex matched: the one part, or an inclusive
 * numeric range. The part token arrives verbatim (so `2a` survives); a range is numeric on
 * both ends (the lettered parts never range) and expands to that many single refs. */
function refsFromMatch(series: string, of: number, startText: string, toText: string | null): PartRef[] {
  const start = startText.toLowerCase();
  if (toText === null) return [{ series, part: start, of }];
  // A range is numeric on both ends (the lettered parts never range); expand it inclusively.
  const from = Number(start);
  const to = Number(toText);
  // Both ends must be safe integers and the span must stay under MAX_RANGE_PARTS: a heading is
  // hand-written, so a corrupt or mistyped range (a digit run past Number's precision, where
  // `p++` stops incrementing, or merely a huge legal span) reads as no refs — the same degrade
  // an unparseable clause takes — instead of looping the expansion toward a hang.
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || to < from) return [];
  if (to - from + 1 > MAX_RANGE_PARTS) return [];
  const parts: PartRef[] = [];
  for (let p = from; p <= to; p++) parts.push({ series, part: String(p), of });
  return parts;
}

/** The stable identity of an entry heading: its `(planned …)`/`(done …)` stamp suffix
 * removed through the shared stripEntryStamp, whitespace collapsed, lowercased. Adding a
 * done stamp or a Refused note therefore leaves the key unchanged. */
export function entryKey(title: string): string {
  return collapseWhitespace(stripEntryStamp(title)).toLowerCase();
}

/** The entries indexed by their stable entryKey — the index the merge and refusal comparisons
 * build to match one entry across two revisions of a backlog file. Duplicate keys resolve to
 * the last entry, as Map construction does. */
export function entriesByKey(entries: readonly BacklogEntry[]): Map<string, BacklogEntry> {
  const byKey = new Map<string, BacklogEntry>();
  for (const e of entries) byKey.set(entryKey(e.title), e);
  return byKey;
}

/** An entry's own series and part from its heading, or null when the heading is not a
 * `<Series>, part i/n: …` title. The series is the text before `, part i/n:`. */
export function seriesPart(title: string): PartRef | null {
  const m = /^(.+?),\s*part\s+([0-9]+[a-z]?)\/(\d+)\s*:/i.exec(
    stripEntryStamp(title),
  );
  if (m === null) return null;
  const series = m[1]!.trim();
  if (series === "") return null;
  return { series, part: m[2]!.toLowerCase(), of: Number(m[3]) };
}

/** The one identity a PartRef matches by: lowercased series, verbatim part token. */
export function partKey(series: string, part: string): string {
  return `${series.toLowerCase()}\u0000${part}`;
}

/** The prerequisite-set identities of the still-planned entries — seriesPart(title) of each,
 * keyed by partKey — built once for a batch and reused across every entry judged against it, so
 * judging n entries is n seriesPart parses rather than n² (entryHold rebuilt the set per entry).
 * Series compare case-insensitively and part tokens verbatim, exactly as entryHoldAgainst
 * matches them. */
export function plannedPartKeys(planned: readonly BacklogEntry[]): Set<string> {
  const keys = new Set<string>();
  for (const p of planned) {
    const part = seriesPart(p.title);
    if (part !== null) keys.add(partKey(part.series, part.part));
  }
  return keys;
}

/** The planned parts a cancel released: the 1-based positions and stamp-free titles of the entries
 * in `planned` (read after the cancel) whose requiredParts name the cancelled title's part, by
 * partKey. Only direct dependents count — a part further down the chain is still held by its own
 * prerequisite. [] when the title has no series part, or when another planned entry still carries
 * the same part key, because the dependents are then still held. */
export function plansReleasedBy(planned: readonly BacklogEntry[], cancelledTitle: string): { position: number; title: string }[] {
  const own = seriesPart(cancelledTitle);
  if (own === null) return [];
  const key = partKey(own.series, own.part);
  if (plannedPartKeys(planned).has(key)) return [];
  const released: { position: number; title: string }[] = [];
  planned.forEach((entry, i) => {
    if (requiredParts(entry.title).some((ref) => partKey(ref.series, ref.part) === key)) {
      released.push({ position: i + 1, title: stripEntryStamp(entry.title) });
    }
  });
  return released;
}

/** The note a plan cancel adds for plansReleasedBy's result: "" for none, else the positions and
 * titles of the parts that no longer wait, and the command that cancels one. */
export function releasedPartsNote(parts: readonly { position: number; title: string }[]): string {
  if (parts.length === 0) return "";
  const tail = " — cancel what cannot stand alone with `tumwater plan --cancel <n>`";
  const titles = parts.map((p) => p.title).join("; ");
  if (parts.length === 1) return `plan #${parts[0]!.position} required it and no longer waits on it: ${titles}${tail}`;
  return `plans ${parts.map((p) => `#${p.position}`).join(", ")} required it and no longer wait on them: ${titles}${tail}`;
}

/** The doctor's count of a refusal's stranded dependents: the ascending indexes into `planned` of
 * the entries that require `planned[index]`'s own part, directly or through a chain of parts.
 * Matching is by partKey, as entryHoldAgainst matches. [] when that entry has no series part. A
 * dependency cycle ends the walk, and `index` itself is never listed. */
export function plansWaitingOn(planned: readonly BacklogEntry[], index: number): number[] {
  const root = planned[index];
  const own = root === undefined ? null : seriesPart(root.title);
  if (own === null) return [];
  const dependents = new Map<string, number[]>();
  planned.forEach((entry, i) => {
    if (seriesPart(entry.title) === null) return;
    for (const ref of requiredParts(entry.title)) {
      const key = partKey(ref.series, ref.part);
      dependents.set(key, [...(dependents.get(key) ?? []), i]);
    }
  });
  const seen = new Set<number>([index]);
  const queue = [partKey(own.series, own.part)];
  for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
    for (const i of dependents.get(key) ?? []) {
      if (seen.has(i)) continue;
      seen.add(i);
      const part = seriesPart(planned[i]!.title)!;
      queue.push(partKey(part.series, part.part));
    }
  }
  seen.delete(index);
  return [...seen].sort((a, b) => a - b);
}

/** The prerequisite parts a plan heading's parentheticals name through the clause
 * `requires <ref>((, | and )<ref>)* landed`, with each range (e.g. `parts 1/5–3/5`) expanded.
 * The clause is read across EVERY top-level parenthetical — the trailing one (or an open one when
 * the heading wraps), and any earlier group. An operator-filed heading carries a second trailing
 * group, `(reported by the user <date>)`, so a `(requires … landed)` in the FIRST group is no
 * longer shadowed the way a trailing-only read dropped it (BUGS.md 2026-11-16). Returns [] when
 * the heading has no such clause or the clause does not parse — an agent judges an unparseable
 * clause, exactly as it does today. Only the heading is read, never the body. */
export function requiredParts(title: string): PartRef[] {
  const clause = requiresClause(title);
  if (clause === null) return [];
  const ownSeries = seriesPart(title)?.series ?? null;
  const refs: PartRef[] = [];
  let lastNamed: string | null = null;
  for (const chunk of clause.split(/\s*,\s*|\s+and\s+/i)) {
    const { refs: chunkRefs, named } = parseRef(chunk, lastNamed ?? ownSeries);
    if (named !== null) lastNamed = named;
    refs.push(...chunkRefs);
  }
  return refs;
}

/** The ref text a heading's `requires <refs> landed` clause captures, or null when the heading
 * carries no such clause. Read across every top-level parenthetical in heading order (so a
 * `(requires … landed)` in a first group survives a later appended stamp group — the operator-filed
 * shape — and a wrapped heading's still-open trailing group still counts), taking the first group
 * that holds the clause. requiredParts parses it; planDependencyProblems uses it to spot a clause
 * that parses to nothing. */
function requiresClause(title: string): string | null {
  for (const meta of headingParentheticals(title)) {
    const m = /requires\s+(.+?)\s+landed\b/i.exec(meta); // vocabulary-ok: parses the requires … landed heading syntax
    if (m !== null) return m[1]!;
  }
  return null;
}

/** The inner text of each top-level parenthetical of `line` in order, nesting-aware, plus — when
 * the heading wraps and a group stays open past the line — that group's still-open tail. An
 * operator-filed heading ends in the appended `(reported by the user <date>)` stamp, so a
 * `(requires … landed)` in an earlier group is one of several top-level groups and must still be
 * read (BUGS.md 2026-11-16). A single trailing or open parenthetical yields the same single string
 * the earlier trailing/open read produced, so the common shape is unchanged. A `)` with no group
 * open — a stray closer in the heading text — is ignored, exactly as the sibling
 * `openParenthetical` (backlog-md.ts) ignores it, so the group after it is still read. */
function headingParentheticals(line: string): string[] {
  const groups: string[] = [];
  let start = -1;
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "(") {
      if (depth === 0) start = i + 1;
      depth++;
    } else if (ch === ")" && depth > 0) {
      depth--;
      if (depth === 0 && start !== -1) {
        groups.push(line.slice(start, i));
        start = -1;
      }
    }
  }
  if (depth > 0 && start !== -1) groups.push(line.slice(start));
  return groups;
}

/** A dependency verb followed by a series part ref in a heading's parenthetical — the wording the
 * claim allocator ignores (BUGS.md 2026-10-14: a part headed "blocked by part 1/2 above" was handed
 * out six times while part 1/2 was in flight). planDependencyProblems reports each such ref. */
const MISWORDED_DEPENDENCY_RE = /\b(?:blocked by|blocked on|after|follows|depends on|waits on|waits for|once)\s+(?:the\s+)?(parts?\s+[0-9]+[a-z]?\/[0-9]+)/gi;

/** The mistakes in the planned entries' `requires … landed` clauses that the claim allocator
 * cannot see: `dangling` — a ref naming a part no planned or done heading carries (its hold is
 * void), `unparsed` — titles whose clause yields no refs, and `cycle` — the first dependency cycle
 * among planned `Series, part i/n:` entries as `Series i/n` names in walk order, first name
 * repeated last (a self-reference is a one-hop cycle), or null — and `misworded`: a series part
 * whose heading parenthetical names a still-planned part through a dependency verb ("blocked by
 * part 1/2") with no requires clause holding that part, so the allocator hands it out now.
 * Refused and needs-review entries count like the rest, since their clauses still decide when
 * they unblock. */
export function planDependencyProblems(
  planned: readonly BacklogEntry[],
  doneTitles: readonly string[],
): {
  cycle: string[] | null;
  dangling: Array<{ title: string; ref: string }>;
  unparsed: string[];
  misworded: Array<{ title: string; ref: string }>;
} {
  const known = dependencyKnownParts(planned, doneTitles);
  const { nodes, dangling, unparsed, misworded } = dependencyEntryScan(planned, known);
  return { cycle: firstDependencyCycle(nodes), dangling, unparsed, misworded };
}

/** The part keys that count as known for dangling checks: every still-planned entry's part plus
 * every done title's part — a dangling ref is one no planned or done heading carries. A done
 * title carrying a `retired` stamp (plans, "No duplicate plans" part 1/6) was never built, so
 * it does not count: a `requires … landed` clause naming it is dangling, and the retiring
 * change must point its dependents at the survivor. */
function dependencyKnownParts(
  planned: readonly BacklogEntry[],
  doneTitles: readonly string[],
): Set<string> {
  const known = plannedPartKeys(planned);
  for (const t of doneTitles) {
    if (isRetiredTitle(t)) continue;
    const part = seriesPart(t);
    if (part !== null) known.add(partKey(part.series, part.part));
  }
  return known;
}

/** The misworded refs a still-planned `Series, part i/n:` entry contributes: the series-parts its
 * heading parentheticals name through a dependency verb with no requires clause holding
 * them, each `title`+`ref` deduped against the refs already collected across the whole planned
 * list (a duplicate title contributes one ref, not one per occurrence). */
function miswordedDependencyRefs(
  entry: BacklogEntry,
  own: PartRef,
  refs: readonly PartRef[],
  plannedKeys: ReadonlySet<string>,
  misworded: Array<{ title: string; ref: string }>,
): void {
  const held = new Set(refs.map((ref) => partKey(ref.series, ref.part)));
  for (const meta of headingParentheticals(entry.title)) {
    for (const m of meta.matchAll(MISWORDED_DEPENDENCY_RE)) {
      for (const ref of parseRef(m[1]!, own.series).refs) {
        const key = partKey(ref.series, ref.part);
        if (!plannedKeys.has(key) || held.has(key)) continue;
        const name = `${ref.series} ${ref.part}/${ref.of}`;
        if (!misworded.some((w) => w.title === entry.title && w.ref === name)) misworded.push({ title: entry.title, ref: name });
      }
    }
  }
}

/** The one-pass scan over the planned entries: a clause that parses to no refs pushes its title to
 * `unparsed`, a ref `known` does not carry lands in `dangling`, and each entry with a series part
 * contributes its misworded refs and a graph node whose deps are its required parts' keys. */
function dependencyEntryScan(
  planned: readonly BacklogEntry[],
  known: ReadonlySet<string>,
): {
  nodes: Map<string, { name: string; deps: string[] }>;
  dangling: Array<{ title: string; ref: string }>;
  unparsed: string[];
  misworded: Array<{ title: string; ref: string }>;
} {
  const dangling: Array<{ title: string; ref: string }> = [];
  const unparsed: string[] = [];
  const misworded: Array<{ title: string; ref: string }> = [];
  const plannedKeys = plannedPartKeys(planned);
  const nodes = new Map<string, { name: string; deps: string[] }>();
  for (const entry of planned) {
    const refs = requiredParts(entry.title);
    if (refs.length === 0 && requiresClause(entry.title) !== null) unparsed.push(entry.title);
    for (const ref of refs) {
      if (!known.has(partKey(ref.series, ref.part)))
        dangling.push({ title: entry.title, ref: `${ref.series} ${ref.part}/${ref.of}` });
    }
    const own = seriesPart(entry.title);
    if (own === null) continue;
    miswordedDependencyRefs(entry, own, refs, plannedKeys, misworded);
    nodes.set(partKey(own.series, own.part), {
      name: `${own.series} ${own.part}/${own.of}`,
      deps: refs.map((ref) => partKey(ref.series, ref.part)),
    });
  }
  return { nodes, dangling, unparsed, misworded };
}

/** The first dependency cycle the depth-first walk finds, as `Series i/n` names in walk order with
 * the first name repeated last (a self-reference is a one-hop cycle), or null when the graph is
 * acyclic. The `open`/`done` state map and the walk order decide which cycle reports first. */
function firstDependencyCycle(
  nodes: ReadonlyMap<string, { name: string; deps: string[] }>,
): string[] | null {
  const state = new Map<string, "open" | "done">();
  const stack: string[] = [];
  const visit = (key: string): string[] | null => {
    state.set(key, "open");
    stack.push(key);
    for (const dep of nodes.get(key)!.deps) {
      if (!nodes.has(dep)) continue;
      const seen = state.get(dep);
      if (seen === "open") {
        return [...stack.slice(stack.indexOf(dep)), dep].map((k) => nodes.get(k)!.name);
      }
      if (seen === undefined) {
        const found = visit(dep);
        if (found !== null) return found;
      }
    }
    stack.pop();
    state.set(key, "done");
    return null;
  };
  let cycle: string[] | null = null;
  for (const key of nodes.keys()) {
    if (state.has(key)) continue;
    cycle = visit(key);
    if (cycle !== null) break;
  }
  return cycle;
}

/** The prerequisite refs of `title`'s `requires … landed` clause when none of them is still in
 * `plannedParts` (built by plannedPartKeys), else []. A heading with no parseable clause is never
 * reported, so only a refusal whose named prerequisites have all left `## Planned` reads as
 * possibly stale. */
export function prerequisitesMerged(title: string, plannedParts: ReadonlySet<string>): PartRef[] {
  const refs = requiredParts(title);
  return refs.some((ref) => plannedParts.has(partKey(ref.series, ref.part))) ? [] : refs;
}
