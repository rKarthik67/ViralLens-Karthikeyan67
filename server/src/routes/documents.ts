import { Router } from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { v4 as uuidv4 } from "uuid";
import { db, UPLOADS_DIR } from "../db";
import { requireAuth } from "../middleware/auth";
import { isSupportedExt } from "../services/parse";
import { ingestDocument, deleteDocument } from "../services/ingest";
import { DocumentRow } from "../types";

const router = Router();
router.use(requireAuth);

const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES },
});

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

function toPublicDocument(row: DocumentRow) {
  return {
    id: row.id,
    displayName: row.display_name,
    status: row.status,
    errorMessage: row.error_message,
    summary: row.summary,
    pageCount: row.page_count,
    charCount: row.char_count,
    chunkCount: row.chunk_count,
    replacedDocumentId: row.replaced_document_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

router.get("/", (req, res) => {
  const rows = db
    .prepare("SELECT * FROM documents WHERE user_id = ? ORDER BY created_at DESC")
    .all(req.userId) as DocumentRow[];
  res.json(rows.map(toPublicDocument));
});

router.post("/", upload.single("file"), async (req, res) => {
  const file = req.file;
  if (!file) {
    return res.status(400).json({ error: "No file uploaded." });
  }

  const ext = path.extname(file.originalname).replace(".", "").toLowerCase();
  if (!isSupportedExt(ext)) {
    return res.status(400).json({
      error: `".${ext}" isn't supported. Upload a PDF, DOCX, TXT, MD, or CSV file.`,
    });
  }

  const userId = req.userId!;
  const displayName = file.originalname;
  const normalized = normalizeName(displayName);

  // Versioning policy: uploading a file with the same name as an existing,
  // ready document REPLACES it — old chunks/embeddings are deleted outright
  // before the new file is processed. This directly satisfies "I can't have
  // answers coming from the old one": there is never a moment where both
  // versions are searchable at once. The trade-off (documented in README) is
  // that we don't keep version history — "replace" means gone, not archived.
  const existing = db
    .prepare(
      "SELECT id FROM documents WHERE user_id = ? AND normalized_name = ? AND status != 'processing'"
    )
    .get(userId, normalized) as { id: string } | undefined;

  let replacedDocumentId: string | null = null;
  if (existing) {
    await deleteDocument(existing.id, userId);
    replacedDocumentId = existing.id;
  }

  const documentId = uuidv4();
  const userDir = path.join(UPLOADS_DIR, userId);
  fs.mkdirSync(userDir, { recursive: true });
  const storedPath = path.join(userDir, `${documentId}.${ext}`);
  fs.writeFileSync(storedPath, file.buffer);

  db.prepare(
    `INSERT INTO documents (id, user_id, display_name, normalized_name, original_ext, stored_path, status, replaced_document_id)
     VALUES (?, ?, ?, ?, ?, ?, 'processing', ?)`
  ).run(documentId, userId, displayName, normalized, ext, storedPath, replacedDocumentId);

  // Respond immediately with status=processing; ingestion continues in the
  // background and the client polls GET /documents for status changes.
  res.status(202).json({ id: documentId, status: "processing" });

  ingestDocument(documentId, userId).catch((err) => {
    console.error(`[ingest] unexpected failure for document ${documentId}:`, err);
  });
});

router.delete("/:id", async (req, res) => {
  const ok = await deleteDocument(req.params.id, req.userId!);
  if (!ok) return res.status(404).json({ error: "Document not found." });
  res.json({ ok: true });
});

export default router;
