/** The ACP image bridge (plans/paseo-acp.md "The prompt turn", part 8/10): the `image` blocks
 * a `session/prompt` carries become the inbox's own image input. Each block's `mimeType` picks
 * the file name the queue saves under (the prompt pipeline names images by extension —
 * `PROMPT_IMAGE_EXTENSIONS`), and a mime the inbox does not read keeps its subtype as the
 * extension so `promptImagesProblem` refuses it with its own "unsupported image type" wording
 * rather than a new one here. A block with no `data` at all is not an attachment (it carries
 * nothing to save) and is skipped, so a textless-but-image-only prompt still reads as empty. */

import type { PromptImageInput } from "../inbox/inbox-attachments.js";

/** The mime types the inbox reads, mapped to the file name each queues under. A mime outside
 * this map keeps its subtype as the extension (`image/tiff` → `image.tiff`) and is refused by
 * `promptImagesProblem` with the inbox's own wording. */
const MIME_NAMES: ReadonlyMap<string, string> = new Map([
  ["image/png", "image.png"],
  ["image/jpeg", "image.jpg"],
  ["image/jpg", "image.jpg"],
  ["image/gif", "image.gif"],
  ["image/webp", "image.webp"],
  ["image/bmp", "image.bmp"],
]);

/** One prompt block narrowed to the shape the ACP wire carries (unknown-safe). */
interface PromptBlock {
  type?: unknown;
  data?: unknown;
  mimeType?: unknown;
}

/** The `image` blocks of a session/prompt that actually carry data — the attachments. A block
 * without `data` is skipped: it carries nothing to save, and a prompt whose only blocks are
 * such stubs still reads as empty text. */
export function imageDataBlocks(prompt: unknown): PromptBlock[] {
  if (!Array.isArray(prompt)) return [];
  return prompt.filter((block): block is PromptBlock =>
    typeof block === "object" && block !== null &&
    (block as { type?: unknown }).type === "image" &&
    typeof (block as { data?: unknown }).data === "string");
}

/** The file name one image block queues under: the mime's mapped name, or the subtype kept
 * as the extension for the inbox's unsupported-type wording to catch. A missing or malformed
 * mime types the block `image` whole, which the extension rule refuses by echoing the name —
 * malformed includes a string that is not an `image/…` mime at all: slicing six characters
 * off `application/pdf` would name the block `image.ationpdf`, nonsense the refusal would
 * echo, so a non-image mime also falls back to the plain `image` name. */
function imageNameFor(mimeType: unknown): string {
  if (typeof mimeType !== "string") return "image";
  const lowered = mimeType.toLowerCase();
  const mapped = MIME_NAMES.get(lowered);
  if (mapped !== undefined) return mapped;
  if (!lowered.startsWith("image/")) return "image";
  const subtype = lowered.slice("image/".length).replace(/[^a-z0-9]/gi, "");
  return subtype === "" ? "image" : `image.${subtype}`;
}

/** The prompt blocks turned into the inbox's image input, one per data-carrying block.
 * Validation (count, extension, base64, size) is `promptImagesProblem`'s job — it runs next,
 * with the inbox's own wording, before anything is queued. */
export function imageDataToInputs(blocks: readonly PromptBlock[]): PromptImageInput[] {
  return blocks.map((block) => ({
    name: imageNameFor(block.mimeType),
    dataBase64: block.data as string,
  }));
}
