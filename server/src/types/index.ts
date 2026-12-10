export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  created_at: string;
}

export type DocumentStatus = "processing" | "ready" | "error";

export interface DocumentRow {
  id: string;
  user_id: string;
  display_name: string;
  normalized_name: string;
  original_ext: string;
  stored_path: string;
  status: DocumentStatus;
  error_message: string | null;
  summary: string | null;
  page_count: number | null;
  char_count: number | null;
  chunk_count: number | null;
  replaced_document_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChunkRow {
  id: string;
  document_id: string;
  user_id: string;
  chunk_index: number;
  page_number: number | null;
  content: string;
  embedding: Buffer;
  created_at: string;
}

export interface ConversationRow {
  id: string;
  user_id: string;
  title: string | null;
  created_at: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  user_id: string;
  role: "user" | "assistant";
  content: string;
  sources_json: string | null;
  created_at: string;
}

export interface Citation {
  index: number;
  documentId: string;
  documentName: string;
  pageNumber: number | null;
  snippet: string;
  relevance: number; // 0-100
}

// Augment Express Request with the authenticated user id.
declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}
