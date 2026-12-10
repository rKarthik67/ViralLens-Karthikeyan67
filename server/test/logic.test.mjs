// Zero-dependency sanity tests for the pure logic modules (chunking, cosine
// similarity). Runs with plain Node (no npm install needed) via:
//   node --experimental-strip-types test/logic.test.mjs
// This is intentionally separate from a real test framework — see README
// for why we didn't pull in Jest/Vitest for a 48-hour take-home.

import assert from "node:assert/strict";
import { chunkPages, MAX_CHUNK_CHARS, OVERLAP_CHARS } from "../src/services/chunk.ts";
import { cosineSimilarity } from "../src/services/vectorMath.ts";
// ocr.ts's heavy dependencies (tesseract.js, pdfjs-dist, @napi-rs/canvas) are
// all dynamically imported inside functions, not at module top-level — so
// importing needsOcr()/OCR_PAGE_TEXT_THRESHOLD here doesn't pull any of them
// in, same zero-dependency-testing philosophy as chunk.ts/vectorMath.ts.
import { needsOcr, OCR_PAGE_TEXT_THRESHOLD } from "../src/services/ocr.ts";

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  - ${name}`);
  } catch (err) {
    console.error(`FAIL  - ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

console.log("chunk.ts");

test("short page produces exactly one chunk tagged with its page number", () => {
  const pages = [{ pageNumber: 3, text: "A short paragraph of text." }];
  const chunks = chunkPages(pages);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].pageNumber, 3);
  assert.equal(chunks[0].content, "A short paragraph of text.");
});

test("empty / whitespace-only pages produce no chunks", () => {
  const chunks = chunkPages([{ pageNumber: 1, text: "   \n\n  " }]);
  assert.equal(chunks.length, 0);
});

test("a page longer than MAX_CHUNK_CHARS is split into multiple chunks, all same page", () => {
  const para = "Sentence number restating itself for length. ".repeat(100); // ~4600 chars
  const pages = [{ pageNumber: 5, text: para }];
  const chunks = chunkPages(pages);
  assert.ok(chunks.length > 1, "expected more than one chunk");
  for (const c of chunks) {
    assert.equal(c.pageNumber, 5);
    assert.ok(c.content.length <= MAX_CHUNK_CHARS + OVERLAP_CHARS);
  }
});

test("consecutive chunks overlap so a boundary sentence isn't lost entirely", () => {
  const paragraphs = Array.from({ length: 20 }, (_, i) => `Paragraph ${i}. `.repeat(20));
  const pages = [{ pageNumber: 1, text: paragraphs.join("\n\n") }];
  const chunks = chunkPages(pages);
  assert.ok(chunks.length >= 2);
  const endOfFirst = chunks[0].content.slice(-50);
  assert.ok(
    chunks[1].content.includes(endOfFirst.slice(-20)),
    "expected the tail of chunk 1 to reappear at the start of chunk 2"
  );
});

test("two separate pages never get merged into one chunk", () => {
  const pages = [
    { pageNumber: 1, text: "Page one content." },
    { pageNumber: 2, text: "Page two content." },
  ];
  const chunks = chunkPages(pages);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].pageNumber, 1);
  assert.equal(chunks[1].pageNumber, 2);
});

console.log("retrieval.ts");

test("cosineSimilarity of identical vectors is 1", () => {
  const v = new Float32Array([1, 2, 3, 4]);
  assert.ok(Math.abs(cosineSimilarity(v, v) - 1) < 1e-6);
});

test("cosineSimilarity of orthogonal vectors is 0", () => {
  const a = new Float32Array([1, 0]);
  const b = new Float32Array([0, 1]);
  assert.ok(Math.abs(cosineSimilarity(a, b)) < 1e-6);
});

test("cosineSimilarity of opposite vectors is -1", () => {
  const a = new Float32Array([1, 2, 3]);
  const b = new Float32Array([-1, -2, -3]);
  assert.ok(Math.abs(cosineSimilarity(a, b) - -1) < 1e-6);
});

test("cosineSimilarity ranks a near-duplicate vector above an unrelated one", () => {
  const query = new Float32Array([1, 1, 0, 0]);
  const close = new Float32Array([0.9, 1.1, 0.1, 0]);
  const far = new Float32Array([0, 0, 1, 1]);
  assert.ok(cosineSimilarity(query, close) > cosineSimilarity(query, far));
});

console.log("ocr.ts");

test("a page with no text layer at all needs OCR", () => {
  assert.equal(needsOcr(""), true);
  assert.equal(needsOcr("   \n\n  "), true);
});

test("a page with real text content does not need OCR", () => {
  assert.equal(needsOcr("A normal paragraph of real extracted text content here."), false);
});

test("the threshold is exact — right at the boundary is still OCR, one over is not", () => {
  const atThreshold = "x".repeat(OCR_PAGE_TEXT_THRESHOLD - 1);
  const overThreshold = "x".repeat(OCR_PAGE_TEXT_THRESHOLD);
  assert.equal(needsOcr(atThreshold), true);
  assert.equal(needsOcr(overThreshold), false);
});

console.log(`\n${passed} test(s) passed.`);
