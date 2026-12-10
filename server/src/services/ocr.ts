/**
 * Optional OCR fallback for scanned/image-only PDF pages — see parse.ts for
 * where this plugs in. OFF BY DEFAULT (OCR_ENABLED=true in server/.env to turn
 * it on): it's slow (real seconds per page) and the existing behavior without
 * it — a clear warning/error instead of a silently wrong answer — is already
 * honest, not broken (see README's "Biggest risks"). This turns that
 * documented gap into working functionality for anyone who opts in and has
 * the CPU time to spare, without changing default behavior for anyone who
 * doesn't.
 *
 * Runs fully offline, no API key, no Python, consistent with the rest of
 * this project's "offline paths stay offline" pattern (see embeddings.ts):
 *   - pdfjs-dist renders a PDF page to a raster image. Rendering needs a 2D
 *     canvas implementation to draw into — @napi-rs/canvas provides that
 *     with prebuilt native binaries, chosen specifically over the more
 *     common `canvas` (node-canvas) package because node-canvas frequently
 *     fails to install on Windows without manually installing Cairo/GTK
 *     first; @napi-rs/canvas ships prebuilt binaries the same way
 *     @huggingface/transformers' onnxruntime-node dependency does.
 *   - tesseract.js OCRs that raster image. First real use downloads ~10-15MB
 *     of English-language OCR data from a CDN once, then runs fully offline.
 *
 * HONESTY NOTE, consistent with how every other limit of this build
 * environment has been flagged throughout this project: the exact
 * pdfjs-dist / @napi-rs/canvas / tesseract.js calls below are written from
 * training knowledge, not verified against a live `npm install` — this
 * sandbox has no network access to actually install these three packages and
 * run them end to end. Every other feature in this repo was at least
 * syntax-checked AND logic-tested; this is the one piece that could only be
 * syntax-checked (see test/logic.test.mjs for the one piece of this file
 * that *is* dependency-free and tested: needsOcr()). If `npm install` or the
 * first real OCR attempt throws an import/API-shape error, that's the first
 * place to look — the integration point is isolated to this one file by
 * design (parse.ts only ever sees plain strings back), so fixing an API
 * mismatch here doesn't ripple anywhere else.
 */

const OCR_LANGUAGE = process.env.OCR_LANGUAGE || "eng";

export function isOcrEnabled(): boolean {
  return (process.env.OCR_ENABLED || "false").toLowerCase() === "true";
}

/** Below this many non-whitespace characters, a PDF page's pdf-parse output
 *  is treated as "no real text layer" and a candidate for OCR. Same spirit
 *  as chunk.ts's MIN_CHUNK_CHARS — a small, named, defensible threshold
 *  instead of a magic number inline. Zero imports, so it's testable with
 *  plain node (see test/logic.test.mjs), same philosophy as chunk.ts. */
export const OCR_PAGE_TEXT_THRESHOLD = 20;

export function needsOcr(pageText: string): boolean {
  return pageText.trim().length < OCR_PAGE_TEXT_THRESHOLD;
}

// Lazily loaded and kept warm for the life of the process, same pattern as
// embeddings.ts's getLocalExtractor() — reloading a worker per request would
// make every OCR'd upload pay the ~10-15MB language-data download/init cost
// repeatedly instead of once.
let workerPromise: Promise<any> | null = null;

async function getWorker(): Promise<any> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import("tesseract.js");
      console.log(`[ocr] loading tesseract.js worker (lang="${OCR_LANGUAGE}")...`);
      const worker = await createWorker(OCR_LANGUAGE);
      console.log("[ocr] tesseract.js worker ready.");
      return worker;
    })().catch((err) => {
      workerPromise = null; // allow retry on next call instead of caching a failure forever
      throw err;
    });
  }
  return workerPromise;
}

/** Exposed for graceful shutdown / tests — not called automatically, since
 *  keeping the worker warm between uploads is the whole point (see above). */
export async function shutdownOcrWorker(): Promise<void> {
  if (!workerPromise) return;
  const worker = await workerPromise.catch(() => null);
  workerPromise = null;
  if (worker) await worker.terminate();
}

/**
 * Renders one PDF page (1-based pageNumber) to a raster image via
 * pdfjs-dist + @napi-rs/canvas, then OCRs it with tesseract.js. Returns the
 * extracted text, or "" if OCR found nothing usable.
 */
async function ocrPdfPage(pdfBuffer: Buffer, pageNumber: number): Promise<string> {
  const { createCanvas } = await import("@napi-rs/canvas");
  // The "legacy" build is the one meant for a plain Node environment (no DOM,
  // no web worker assumptions); the default build assumes a browser.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(pdfBuffer) });
  const doc = await loadingTask.promise;
  const page = await doc.getPage(pageNumber);

  // Rendered at 2x scale for OCR accuracy — tesseract does noticeably better
  // on ~200+ DPI-equivalent renders than on screen-resolution ones.
  const viewport = page.getViewport({ scale: 2.0 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext("2d");

  await page.render({ canvasContext: context as any, viewport }).promise;
  const imageBuffer = canvas.toBuffer("image/png");

  const worker = await getWorker();
  const { data } = await worker.recognize(imageBuffer);
  return (data?.text || "").trim();
}

/**
 * OCRs a set of pages (1-based page numbers) from one PDF, returning a map
 * of pageNumber -> extracted text. A page that fails is logged and simply
 * omitted — never thrown partway through a multi-page document, since OCR is
 * a best-effort enhancement and should never turn an otherwise-readable
 * upload into a failed one.
 */
export async function ocrPdfPages(
  pdfBuffer: Buffer,
  pageNumbers: number[]
): Promise<Map<number, string>> {
  const results = new Map<number, string>();
  for (const pageNumber of pageNumbers) {
    try {
      console.log(`[ocr] page ${pageNumber}: rasterizing + recognizing...`);
      const text = await ocrPdfPage(pdfBuffer, pageNumber);
      console.log(`[ocr] page ${pageNumber}: extracted ${text.length} char(s).`);
      if (text) results.set(pageNumber, text);
    } catch (err) {
      console.warn(
        `[ocr] page ${pageNumber}: failed — ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  return results;
}
