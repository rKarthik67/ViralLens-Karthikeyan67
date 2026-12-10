import fs from "node:fs/promises";
import type { PageInput } from "./chunk";

export interface ParseResult {
  pages: PageInput[];
  pageCount: number;
  charCount: number;
  /** Set when we could extract *some* text but have reason to believe we
   * missed content (e.g. a likely-scanned PDF with almost no text layer). */
  warning?: string;
}

export class UnsupportedFileTypeError extends Error {}
export class EmptyDocumentError extends Error {}

const SUPPORTED_EXT = new Set(["pdf", "docx", "txt", "md", "csv"]);

export function isSupportedExt(ext: string): boolean {
  return SUPPORTED_EXT.has(ext.toLowerCase().replace(/^\./, ""));
}

export async function parseFile(filePath: string, ext: string): Promise<ParseResult> {
  const normalizedExt = ext.toLowerCase().replace(/^\./, "");

  switch (normalizedExt) {
    case "pdf":
      return parsePdf(filePath);
    case "docx":
      return parseDocx(filePath);
    case "txt":
    case "md":
    case "csv":
      return parsePlainText(filePath);
    default:
      throw new UnsupportedFileTypeError(
        `".${normalizedExt}" isn't supported yet. Supported types: PDF, DOCX, TXT, MD, CSV.`
      );
  }
}

async function parsePdf(filePath: string): Promise<ParseResult> {
  // pdf-parse's default behaviour flattens the whole document into one
  // string with no page boundaries. We override `pagerender` so we capture
  // each page's text separately — this is the only reason a citation can
  // say "page 7" instead of just a filename. It is a deliberate trade for
  // slightly more fragile dependency on pdf.js internals (see README risks).
  const pdfParse = (await import("pdf-parse")).default;
  const buffer = await fs.readFile(filePath);

  const pages: string[] = [];
  async function pagerender(pageData: any): Promise<string> {
    const textContent = await pageData.getTextContent();
    const text = textContent.items.map((item: any) => item.str).join(" ");
    pages.push(text);
    return text;
  }

  const data = await pdfParse(buffer, { pagerender });

  const pageInputs: PageInput[] = pages.map((text, idx) => ({
    pageNumber: idx + 1,
    text,
  }));

  const charCount = pageInputs.reduce((sum, p) => sum + p.text.length, 0);
  const pageCount = data.numpages ?? pageInputs.length;

  if (charCount === 0) {
    throw new EmptyDocumentError(
      "No extractable text found. This PDF is likely scanned images rather than real text " +
        "(OCR isn't implemented — see README known limitations)."
    );
  }

  // Heuristic: a PDF with many pages but very little text per page is
  // probably a mix of scanned/photographed pages. We don't block ingestion
  // (partial answers beat none), but we surface it so the user isn't
  // surprised later when a question about page 12 comes back empty.
  const avgCharsPerPage = charCount / Math.max(pageCount, 1);
  const warning =
    pageCount > 2 && avgCharsPerPage < 30
      ? "This PDF has very little extractable text per page — it may be scanned images. " +
        "Answers may be missing content from image-only pages."
      : undefined;

  return { pages: pageInputs, pageCount, charCount, warning };
}

async function parseDocx(filePath: string): Promise<ParseResult> {
  const mammoth = await import("mammoth");
  const { value: text } = await mammoth.extractRawText({ path: filePath });

  if (!text.trim()) {
    throw new EmptyDocumentError("No extractable text found in this DOCX file.");
  }

  // DOCX has no fixed page concept (pagination depends on the viewer/printer),
  // so we treat the whole document as a single logical page. Citations for
  // DOCX sources show the document name without a page number — documented
  // as a known limitation rather than faked with a guessed page count.
  return {
    pages: [{ pageNumber: null, text }],
    pageCount: 1,
    charCount: text.length,
  };
}

async function parsePlainText(filePath: string): Promise<ParseResult> {
  const text = await fs.readFile(filePath, "utf-8");
  if (!text.trim()) {
    throw new EmptyDocumentError("This file is empty.");
  }
  return {
    pages: [{ pageNumber: null, text }],
    pageCount: 1,
    charCount: text.length,
  };
}
