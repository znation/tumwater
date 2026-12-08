/** The search half of the Paseo plugin's interface (plans/paseo-plugin.md "The contract", part
 * 11a/13): `tumwater paseo search --contract <n> --query <text> [--cwd <dir>]…` answers
 * `{ contract, items }` — at most PASEO_SEARCH_MAX_ITEMS items across the given checkouts, each
 * `{ id, identifier, title, subtitle, url, text, resourceType }`, so a human at the CLI and the
 * plugin's attachment source (part 11b/13) read one payload.
 *
 * What is searched, per checkout that has a tumwater.json (one without one — or one that is not
 * a git checkout at all — contributes no items and is never an error):
 * - runs, from the events log read the way `paseo-watch.ts` reads it (readFileSync +
 *   parseEventLine): a run matches when every query token appears in its `"<role> <run>"`
 *   identifier or its summary (the header line `renderRunDetail` prints); its `text` is the
 *   transcript `tumwater history … --transcript` renders (runTranscriptLines over
 *   readRunTranscript).
 * - backlog entries: PLANS.md `## Planned`, BUGS.md `## Open` and QUESTIONS.md `## Open` read
 *   through the backlog's own entry readers, matched by number (the entry's 1-based position in
 *   its section) or words in its heading or body; its `text` is what `--show` prints (the title,
 *   a blank line, then the body — renderShownEntry's shape).
 *
 * `url`: the item's GitHub URL when the checkout's `origin` remote parses through
 * `githubRepoOf` (entries link to their file on `HEAD`, runs to the repo — the event log and pi
 * logs are local and never pushed), else a `file://` URL of the backlog file or events log.
 *
 * Each `text` is cut at PASEO_SEARCH_MAX_TEXT_BYTES (64 KiB) with a truncation note, so one huge
 * transcript cannot flood the plugin. */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { configPath, eventsLogPath } from "../paths.js";
import { parseEventLine } from "../events/event-read.js";
import { readRunDetail } from "../history/run-detail-data.js";
import { renderRunDetail, runTranscriptLines } from "../history/run-detail-render.js";
import { plannedPlanEntries, openBugEntries, openQuestionEntries, type BacklogEntry } from "../backlog/backlog.js";
import { stripEntryStamp } from "../backlog/backlog-md.js";
import { collapseWhitespace } from "../text/text.js";
import { githubRepoOf } from "../observer/remote-ci.js";
import { gitTry } from "../git/git-run.js";
import { repoToplevel } from "../git/git.js";

/** The answer's item cap: at most this many items across all checkouts. */
export const PASEO_SEARCH_MAX_ITEMS = 10;

/** Each item's `text` byte cap: 64 KiB, counted in UTF-8 bytes with the truncation note inside
 * the cap, so the whole field never exceeds PASEO_SEARCH_MAX_TEXT_BYTES. */
export const PASEO_SEARCH_MAX_TEXT_BYTES = 64 * 1024;

/** The note a cut `text` ends with — the reader's sign that content follows on disk. */
export const PASEO_SEARCH_TRUNCATION_NOTE = "\n\n[truncated at 64 KiB]";

/** The resource an item names: a team run, a planned feature, an open bug or an open question. */
type SearchResourceType = "run" | "plan" | "bug" | "question";

/** One search hit, the shape both the CLI's JSON and the plugin's attachment picker read. */
interface SearchItem {
  /** Unique across the answer: the checkout's toplevel plus the item's own key. */
  id: string;
  /** The human reference: `<role> <run>` for a run, `<kind> <position>` for a backlog entry
   * (what `tumwater plan --show <n>` / `tumwater questions answer <n>` take). */
  identifier: string;
  title: string;
  subtitle: string;
  url: string;
  /** The full text, cut at PASEO_SEARCH_MAX_TEXT_BYTES with the truncation note. */
  text: string;
  resourceType: SearchResourceType;
}

/** One (role, run) pair the events log holds — a run_start or run_end event's source and run. */
interface RunKey {
  role: string;
  run: number;
}

/** The backlog sections search walks, in answer order per checkout. */
const ENTRY_SECTIONS: readonly { resourceType: SearchResourceType; file: string; section: string }[] = [
  { resourceType: "plan", file: "PLANS.md", section: "Planned" },
  { resourceType: "bug", file: "BUGS.md", section: "Open" },
  { resourceType: "question", file: "QUESTIONS.md", section: "Open" },
];

/** Read one section's entries through the backlog's own readers (a missing or unreadable file
 * yields [], like every backlog reader). */
function sectionReaders(root: string): { spec: (typeof ENTRY_SECTIONS)[number]; entries: BacklogEntry[] }[] {
  return ENTRY_SECTIONS.map((spec) => ({
    spec,
    entries:
      spec.resourceType === "plan"
        ? plannedPlanEntries(root)
        : spec.resourceType === "bug"
          ? openBugEntries(root)
          : openQuestionEntries(root),
  }));
}

/** The (role, run) pairs the events log holds, in first-seen order: run_start and run_end
 * events parsed with parseEventLine, so a torn line is skipped without failing. A missing or
 * unreadable log holds no runs. */
function runKeys(toplevel: string): RunKey[] {
  let text: string;
  try {
    text = fs.readFileSync(eventsLogPath(toplevel), "utf8");
  } catch {
    return [];
  }
  const keys: RunKey[] = [];
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    const ev = parseEventLine(line);
    if (ev === null) continue;
    if (ev.type !== "run_start" && ev.type !== "run_end") continue;
    if (typeof ev.run !== "number" || !Number.isFinite(ev.run)) continue;
    const key = `${ev.source}#${ev.run}`;
    if (seen.has(key)) continue;
    seen.add(key);
    keys.push({ role: ev.source, run: ev.run });
  }
  return keys;
}

/** The checkout's GitHub `owner/name` from its `origin` remote (null when there is no origin or
 * it is not on github.com) — the remote form githubRepoOf parses, read straight from git config
 * the way remote-ci.ts reads it (a failed git read answers null and never throws). */
async function originGitHubRepo(toplevel: string): Promise<string | null> {
  const raw = await gitTry(toplevel, "config", "--get", "remote.origin.url");
  if (raw === null) return null;
  return githubRepoOf(raw);
}

/** The item `url`: a GitHub URL when the checkout has a GitHub origin — an entry links to its
 * backlog file on HEAD, a run to the repo (the event and pi logs are local, never pushed) —
 * else a `file://` URL of the backlog file or events log on disk. */
function itemUrl(repo: string | null, toplevel: string, file: string | null): string {
  if (repo !== null)
    return file === null ? `https://github.com/${repo}` : `https://github.com/${repo}/blob/HEAD/${file}`;
  return pathToFileURL(file === null ? eventsLogPath(toplevel) : path.join(toplevel, file)).href;
}

/** Cut `text` to PASEO_SEARCH_MAX_TEXT_BYTES UTF-8 bytes at a character boundary, appending the
 * truncation note inside the cap. Text within the cap passes through untouched. Exported so
 * the cut rule is unit-testable directly, the way bounded-output.ts exports its bounders. */
export function clampText(text: string): string {
  if (Buffer.byteLength(text, "utf8") <= PASEO_SEARCH_MAX_TEXT_BYTES) return text;
  const budget = PASEO_SEARCH_MAX_TEXT_BYTES - Buffer.byteLength(PASEO_SEARCH_TRUNCATION_NOTE, "utf8");
  let bytes = 0;
  let end = text.length;
  for (let i = 0; i < text.length; i++) {
    const char = text[i] as string;
    const size = Buffer.byteLength(char, "utf8");
    if (bytes + size > budget) {
      end = i;
      break;
    }
    bytes += size;
  }
  // The loop measures one UTF-16 code unit at a time, so the cut can land between the two
  // halves of a surrogate pair (an emoji): slice(0, end) would then keep a lone half that
  // JSON.stringify escapes as \udXXX. When the last kept code unit is a high half, drop it —
  // a pair is kept whole or dropped whole, and the byte cap only gets looser.
  const lastKept = text.charCodeAt(end - 1);
  if (end > 0 && lastKept >= 0xd800 && lastKept <= 0xdbff) end--;
  return text.slice(0, end) + PASEO_SEARCH_TRUNCATION_NOTE;
}

/** The run items of one checkout: every run whose query tokens all appear in its identifier or
 * summary, its `text` the transcript `--transcript` renders (or the note where there is none). */
function runItems(toplevel: string, tokens: readonly string[], repo: string | null): SearchItem[] {
  const items: SearchItem[] = [];
  for (const { role, run } of runKeys(toplevel)) {
    const detail = readRunDetail(toplevel, role, run);
    if (detail === null) continue;
    const identifier = `${role} ${run}`;
    const summary = renderRunDetail(detail).split("\n")[0] ?? identifier;
    const haystack = `${identifier} ${summary}`.toLowerCase();
    if (!tokens.every((token) => haystack.includes(token))) continue;
    const transcript = runTranscriptLines(toplevel, role, run, detail);
    items.push({
      id: `${toplevel}#run#${role}#${run}`,
      identifier,
      title: identifier,
      subtitle: summary,
      url: itemUrl(repo, toplevel, null),
      text: clampText(transcript.found.length > 0 ? transcript.found.join("\n") : transcript.note),
      resourceType: "run",
    });
  }
  return items;
}

/** The backlog entry items of one checkout: each section's entries matched by number (their
 * 1-based position) or words in heading or body, their `text` what `--show` prints. */
function entryItems(toplevel: string, tokens: readonly string[], repo: string | null): SearchItem[] {
  const items: SearchItem[] = [];
  for (const { spec, entries } of sectionReaders(toplevel)) {
    for (const [index, entry] of entries.entries()) {
      const position = index + 1;
      const title = collapseWhitespace(stripEntryStamp(entry.title));
      const text = entry.body === "" ? title : `${title}\n\n${entry.body}`;
      const haystack = `${title}\n${entry.body}`.toLowerCase();
      const matched = tokens.every((token) => haystack.includes(token) || token === String(position));
      if (!matched) continue;
      items.push({
        id: `${toplevel}#${spec.file}#${position}`,
        identifier: `${spec.resourceType} ${position}`,
        title,
        subtitle: `${spec.file} ## ${spec.section}`,
        url: itemUrl(repo, toplevel, spec.file),
        text: clampText(text),
        resourceType: spec.resourceType,
      });
    }
  }
  return items;
}

/** Search every `--cwd`: resolve it to its git toplevel (a plain directory contributes nothing),
 * skip a checkout with no tumwater.json (uninitialized — not an error), then collect its run,
 * plan, bug and question matches in that order, stopping at PASEO_SEARCH_MAX_ITEMS overall. */
export async function searchItems(cwds: readonly string[], query: string): Promise<SearchItem[]> {
  const tokens = query.toLowerCase().split(/\s+/).filter((token) => token !== "");
  const items: SearchItem[] = [];
  for (const cwd of cwds) {
    if (items.length >= PASEO_SEARCH_MAX_ITEMS) break;
    const toplevel = await repoToplevel(path.resolve(cwd));
    if (toplevel === null || !fs.existsSync(configPath(toplevel))) continue;
    const repo = await originGitHubRepo(toplevel);
    for (const item of [...runItems(toplevel, tokens, repo), ...entryItems(toplevel, tokens, repo)]) {
      items.push(item);
      if (items.length >= PASEO_SEARCH_MAX_ITEMS) break;
    }
  }
  return items;
}
