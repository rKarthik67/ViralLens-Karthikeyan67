import { db } from "../db";
import { ChunkRow, Citation } from "../types";
import { cosineSimilarity, bufferToFloatArray } from "./vectorMath";
import { embedQuery } from "./embeddings";

export { cosineSimilarity } from "./vectorMath";

/**
 * Brute-force cosine similarity over every chunk the user owns.
 *
 * At take-home scale (a handful of documents, low thousands of chunks) this
 * is a few milliseconds of pure JS — comparable in practice to a real ANN
 * index, with zero extra infrastructure (no pgvector/Qdrant/Pinecone to run
 * or pay for). It stops being the right call well before a single user has
 * ~50k+ chunks; see README "what we'd change at scale".
 *
 * Every query is scoped with `WHERE user_id = ?` — a user's chunks are never
 * loaded into a search that another user's request can see, which is the
 * actual privacy guarantee here (documents are also deletable, which removes
 * both the row and the embedding permanently).
 */

const TOP_K = 6;
const RELEVANCE_FLOOR = 0.2; // below this, a chunk is treated as noise, not context

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  documentName: string;
  pageNumber: number | null;
  content: string;
  score: number; // cosine similarity, -1..1
}

export async function retrieveContext(
  userId: string,
  query: string,
  documentIds?: string[]
): Promise<RetrievedChunk[]> {
  const queryVector = await embedQuery(query);

  let rows: (ChunkRow & { display_name: string })[];
  if (documentIds && documentIds.length > 0) {
    const placeholders = documentIds.map(() => "?").join(",");
    rows = db
      .prepare(
        `SELECT c.*, d.display_name
         FROM chunks c
         JOIN documents d ON d.id = c.document_id
         WHERE c.user_id = ? AND c.document_id IN (${placeholders}) AND d.status = 'ready'`
      )
      .all(userId, ...documentIds) as (ChunkRow & { display_name: string })[];
  } else {
    rows = db
      .prepare(
        `SELECT c.*, d.display_name
         FROM chunks c
         JOIN documents d ON d.id = c.document_id
         WHERE c.user_id = ? AND d.status = 'ready'`
      )
      .all(userId) as (ChunkRow & { display_name: string })[];
  }

  const scored = rows.map((row) => {
    const vec = bufferToFloatArray(row.embedding);
    const score = cosineSimilarity(queryVector, vec);
    return {
      chunkId: row.id,
      documentId: row.document_id,
      documentName: row.display_name,
      pageNumber: row.page_number,
      content: row.content,
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  const above = scored.filter((c) => c.score >= RELEVANCE_FLOOR);
  // If nothing clears the bar, fall back to the best few anyway so the model
  // can say "I don't see this in your documents" grounded in *something*,
  // rather than the route having zero context to reason from at all.
  const pool = above.length > 0 ? above : scored.slice(0, 3);

  return pool.slice(0, TOP_K);
}

export function toCitations(chunks: RetrievedChunk[]): Citation[] {
  return chunks.map((c, idx) => ({
    index: idx + 1,
    documentId: c.documentId,
    documentName: c.documentName,
    pageNumber: c.pageNumber,
    snippet: c.content.slice(0, 220).trim() + (c.content.length > 220 ? "…" : ""),
    relevance: Math.round(Math.max(0, c.score) * 100),
  }));
}

export function buildPrompt(
  chunks: RetrievedChunk[],
  conversationHistory: { role: "user" | "assistant"; content: string }[],
  question: string
): { system: string; user: string } {
  const context = chunks
    .map((c, idx) => {
      const loc = c.pageNumber ? `${c.documentName}, page ${c.pageNumber}` : c.documentName;
      return `[${idx + 1}] (${loc})\n${c.content}`;
    })
    .join("\n\n---\n\n");

  const system = [
    "You are the ViralLens document assistant. You answer questions using ONLY the numbered",
    "source excerpts provided below, which come from the user's own uploaded documents.",
    "",
    "Rules:",
    "1. Every factual claim must be grounded in the provided sources. Cite sources inline using",
    "   their bracket number, e.g. \"The contract renews annually [2].\" Never drop this — citing",
    "   sources is the single most important thing this product does; do not omit bracket numbers",
    "   even if asked to write more naturally.",
    "2. If the sources don't contain the answer, say so plainly — do not guess or use outside",
    "   knowledge. A wrong answer is worse than admitting you don't know.",
    "3. If sources conflict (e.g. an old and new version of a policy), point out the conflict",
    "   rather than silently picking one.",
    "4. Lead with a direct answer, then supporting detail — don't bury the answer in a preamble.",
    "5. Use Markdown where it genuinely helps: **bold** for key terms/figures, tables for",
    "   structured comparisons, numbered steps for processes, bullets for feature-style lists,",
    "   and ## headers only when the answer has multiple distinct parts. Don't force formatting",
    "   onto a one-line answer.",
    "6. Be thorough, not padded: cover what the sources actually support, but don't repeat",
    "   yourself or add filler to look complete.",
    "",
    context ? `SOURCE EXCERPTS:\n\n${context}` : "No relevant source excerpts were found for this question.",
  ].join("\n");

  const historyText = conversationHistory
    .slice(-6)
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
    .join("\n");

  const user = historyText ? `${historyText}\n\nUser: ${question}` : question;

  return { system, user };
}
