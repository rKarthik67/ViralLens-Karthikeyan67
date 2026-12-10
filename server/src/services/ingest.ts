import fs from "node:fs/promises";
import { v4 as uuidv4 } from "uuid";
import { db } from "../db";
import { chunkPages } from "./chunk";
import { embedTexts } from "./embeddings";
import { floatArrayToBuffer } from "./vectorMath";
import { parseFile, UnsupportedFileTypeError, EmptyDocumentError } from "./parse";
import { streamAnswer } from "./llm";

/**
 * Runs fully synchronously within the request that uploaded the file (no
 * background job queue). Fine for the PDF/DOCX sizes a take-home reviewer
 * will actually upload; the first thing to change for larger files or many
 * concurrent uploads would be to move this onto a queue and poll
 * `GET /documents/:id` for status — the status column already exists to
 * support that without a schema change.
 */
export async function ingestDocument(documentId: string, userId: string): Promise<void> {
  const doc = db.prepare("SELECT * FROM documents WHERE id = ?").get(documentId) as any;
  if (!doc) return;

  const tag = `[ingest] ${doc.display_name}`;
  const t0 = Date.now();

  try {
    console.log(`${tag}: parsing (.${doc.original_ext})...`);
    const parsed = await parseFile(doc.stored_path, doc.original_ext);
    console.log(
      `${tag}: ${parsed.pageCount} page(s), ${parsed.charCount.toLocaleString()} chars parsed` +
        (parsed.warning ? ` (warning: ${parsed.warning})` : "")
    );

    const chunks = chunkPages(parsed.pages);
    if (chunks.length === 0) {
      throw new EmptyDocumentError("No usable text could be extracted from this file.");
    }
    console.log(`${tag}: chunked -> ${chunks.length} chunk(s) across ${parsed.pageCount} page(s)`);

    const provider = (process.env.EMBEDDINGS_PROVIDER || "openai").toLowerCase();
    console.log(`${tag}: embedding ${chunks.length} chunk(s) via "${provider}"...`);
    const embedStart = Date.now();
    const vectors = await embedTexts(chunks.map((c) => c.content));
    console.log(`${tag}: embedded in ${Date.now() - embedStart}ms`);

    const insertChunk = db.prepare(
      `INSERT INTO chunks (id, document_id, user_id, chunk_index, page_number, content, embedding)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const insertMany = db.transaction((rows: typeof chunks) => {
      rows.forEach((chunk, idx) => {
        insertChunk.run(
          uuidv4(),
          documentId,
          userId,
          idx,
          chunk.pageNumber,
          chunk.content,
          floatArrayToBuffer(vectors[idx])
        );
      });
    });
    insertMany(chunks);
    console.log(`${tag}: stored ${chunks.length} chunk(s) in SQLite`);

    console.log(`${tag}: generating summary...`);
    const summary = await generateSummary(chunks.map((c) => c.content).join("\n\n"));

    db.prepare(
      `UPDATE documents
       SET status = 'ready', page_count = ?, char_count = ?, chunk_count = ?, summary = ?,
           error_message = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      parsed.pageCount,
      parsed.charCount,
      chunks.length,
      summary,
      parsed.warning || null,
      documentId
    );
    console.log(`${tag}: ready — ${chunks.length} chunk(s), ${parsed.pageCount} page(s), ${Date.now() - t0}ms total`);
  } catch (err) {
    const message =
      err instanceof UnsupportedFileTypeError || err instanceof EmptyDocumentError
        ? err.message
        : `Processing failed: ${err instanceof Error ? err.message : String(err)}`;

    console.error(`${tag}: FAILED — ${message}`);

    db.prepare(
      `UPDATE documents SET status = 'error', error_message = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(message, documentId);
  }
}

/** Best-effort one-line summary so a document list isn't just filenames.
 *  Deliberately swallows errors — a missing summary should never fail ingestion. */
async function generateSummary(fullText: string): Promise<string | null> {
  try {
    const preview = fullText.slice(0, 6000);
    let summary = "";
    for await (const token of streamAnswer(
      "Summarize the following document in one short sentence (max 25 words), plain text, no markdown.",
      preview
    )) {
      summary += token;
    }
    return summary.trim() || null;
  } catch {
    return null;
  }
}

export async function deleteDocument(documentId: string, userId: string): Promise<boolean> {
  const doc = db
    .prepare("SELECT * FROM documents WHERE id = ? AND user_id = ?")
    .get(documentId, userId) as any;
  if (!doc) return false;

  // Chunks (and their embeddings) are removed via ON DELETE CASCADE, but we
  // delete explicitly first so there's no window where the row is gone but
  // the embeddings linger if cascade behavior is ever disabled.
  db.prepare("DELETE FROM chunks WHERE document_id = ?").run(documentId);
  db.prepare("DELETE FROM documents WHERE id = ?").run(documentId);

  await fs.rm(doc.stored_path, { force: true });
  return true;
}
