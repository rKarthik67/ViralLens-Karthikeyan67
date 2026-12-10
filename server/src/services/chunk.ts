/**
 * Chunking strategy
 * -----------------
 * We chunk per extracted "page" (a real PDF page, or the whole file as one
 * page for formats with no page concept — DOCX/TXT/MD). Chunking inside page
 * boundaries means every chunk can be labeled with an exact page number,
 * which is what lets the UI show "page 7" next to an answer instead of a
 * vague file name. The trade-off: a fact that straddles a page break can end
 * up split across two chunks. We accept that — overlap (see below) reduces
 * how often it matters, and a wrong-but-traceable answer beats a smooth one
 * you can't check.
 *
 * Within a page we split on paragraph breaks first (so we don't cut
 * mid-sentence when we don't have to), then hard-wrap anything still over
 * the max size. Consecutive chunks overlap by OVERLAP_CHARS so a sentence
 * sitting right on a chunk boundary still appears whole in at least one
 * chunk.
 */

export const MAX_CHUNK_CHARS = 1500;
export const OVERLAP_CHARS = 200;
export const MIN_CHUNK_CHARS = 40; // drop near-empty fragments (page numbers, headers)

export interface PageInput {
  pageNumber: number | null;
  text: string;
}

export interface Chunk {
  pageNumber: number | null;
  content: string;
}

function splitLongParagraph(paragraph: string, maxChars: number, overlap: number): string[] {
  if (paragraph.length <= maxChars) return [paragraph];
  const parts: string[] = [];
  let start = 0;
  while (start < paragraph.length) {
    const end = Math.min(start + maxChars, paragraph.length);
    parts.push(paragraph.slice(start, end));
    if (end >= paragraph.length) break;
    start = end - overlap;
  }
  return parts;
}

/** Pack paragraphs into chunks close to maxChars, respecting paragraph boundaries where possible. */
function packParagraphs(
  paragraphs: string[],
  maxChars: number,
  overlap: number
): string[] {
  const chunks: string[] = [];
  let current = "";

  for (const para of paragraphs) {
    const candidate = current ? `${current}\n\n${para}` : para;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }

    // Current chunk is full — flush it, start a new one (carrying a small
    // tail of the previous chunk forward as overlap).
    if (current) {
      chunks.push(current);
      const tail = current.slice(Math.max(0, current.length - overlap));
      current = tail ? `${tail}\n\n${para}` : para;
    } else {
      current = para;
    }

    // The paragraph itself may be longer than maxChars — hard-wrap it.
    if (current.length > maxChars) {
      const wrapped = splitLongParagraph(current, maxChars, overlap);
      chunks.push(...wrapped.slice(0, -1));
      current = wrapped[wrapped.length - 1];
    }
  }

  if (current.trim()) chunks.push(current);
  return chunks;
}

export function chunkPages(pages: PageInput[]): Chunk[] {
  const result: Chunk[] = [];

  for (const page of pages) {
    const normalized = page.text.replace(/\r\n/g, "\n").trim();
    if (!normalized) continue;

    const paragraphs = normalized
      .split(/\n\s*\n+/)
      .map((p) => p.trim())
      .filter(Boolean);

    const pieces = packParagraphs(paragraphs, MAX_CHUNK_CHARS, OVERLAP_CHARS);

    // MIN_CHUNK_CHARS exists to drop tiny leftover fragments (e.g. a trailing
    // page-number artifact after splitting a long page) — it must NOT drop a
    // page's only chunk, or short-but-real content (a title page, a one-line
    // answer, a short cover note) silently disappears from retrieval. See
    // CLAUDE.md for how this was caught: the first version filtered by
    // length unconditionally and ate every short test page.
    for (const piece of pieces) {
      const trimmed = piece.trim();
      if (!trimmed) continue;
      if (pieces.length > 1 && trimmed.length < MIN_CHUNK_CHARS) continue;
      result.push({ pageNumber: page.pageNumber, content: trimmed });
    }
  }

  return result;
}
