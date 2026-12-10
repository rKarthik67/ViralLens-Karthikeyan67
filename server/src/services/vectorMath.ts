/**
 * Pure vector math — deliberately has zero imports so it can be unit tested
 * with plain Node and no npm install (see test/logic.test.mjs). Everything
 * that touches the database or an HTTP client lives in retrieval.ts instead.
 */

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function floatArrayToBuffer(vec: number[] | Float32Array): Buffer {
  const arr = vec instanceof Float32Array ? vec : new Float32Array(vec);
  return Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
}

export function bufferToFloatArray(buf: Buffer): Float32Array {
  // Copy into a fresh, aligned ArrayBuffer — the BLOB's underlying buffer
  // from better-sqlite3 may not be aligned for Float32Array views.
  const copy = new Uint8Array(buf.length);
  copy.set(buf);
  return new Float32Array(copy.buffer);
}
