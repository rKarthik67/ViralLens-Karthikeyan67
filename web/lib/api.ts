export interface User {
  id: string;
  email: string;
}

/**
 * Mirrors the RAG pipeline strip from the author's prior NCC project: five
 * labeled stages that light up as a question is answered. Honest caveat,
 * also true of that project's own backend: there's no real per-stage signal
 * for query/embed/retrieve/filter individually — retrieval runs as one call
 * server-side, so those four advance together the instant the "sources"
 * event arrives, then "generate" lights up on the first streamed token.
 */
export const PIPELINE_STAGES = ["query", "embed", "retrieve", "filter", "generate"] as const;
export type PipelineStage = "idle" | (typeof PIPELINE_STAGES)[number] | "done";

export interface DocumentItem {
  id: string;
  displayName: string;
  status: "processing" | "ready" | "error";
  errorMessage: string | null;
  summary: string | null;
  pageCount: number | null;
  charCount: number | null;
  chunkCount: number | null;
  replacedDocumentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Conversation {
  id: string;
  title: string | null;
  created_at: string;
}

export interface Citation {
  index: number;
  documentId: string;
  documentName: string;
  pageNumber: number | null;
  snippet: string;
  relevance: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: Citation[];
  createdAt: string;
}

export interface EmbeddingsSettings {
  baseProvider: string;
  switchable: boolean;
  active: string;
  options: { id: "local" | "ollama"; label: string; model: string }[];
}

class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    credentials: "include",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body.error || `Request failed (${res.status})`, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  signup: (email: string, password: string) =>
    request<User>("/api/auth/signup", { method: "POST", body: JSON.stringify({ email, password }) }),
  login: (email: string, password: string) =>
    request<User>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => request<{ ok: true }>("/api/auth/logout", { method: "POST" }),
  me: () => request<User>("/api/auth/me"),

  listDocuments: () => request<DocumentItem[]>("/api/documents"),
  deleteDocument: (id: string) => request<{ ok: true }>(`/api/documents/${id}`, { method: "DELETE" }),
  async uploadDocument(file: File): Promise<{ id: string; status: string }> {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/documents", { method: "POST", body: form, credentials: "include" });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new ApiError(body.error || `Upload failed (${res.status})`, res.status);
    }
    return res.json();
  },

  listConversations: () => request<Conversation[]>("/api/conversations"),
  createConversation: () => request<Conversation>("/api/conversations", { method: "POST" }),
  deleteConversation: (id: string) =>
    request<{ ok: true }>(`/api/conversations/${id}`, { method: "DELETE" }),
  getMessages: (conversationId: string) =>
    request<ChatMessage[]>(`/api/conversations/${conversationId}/messages`),

  getEmbeddingsSettings: () => request<EmbeddingsSettings>("/api/settings/embeddings"),
  setEmbeddingsVariant: (variant: "local" | "ollama") =>
    request<{ active: string }>("/api/settings/embeddings", {
      method: "PUT",
      body: JSON.stringify({ variant }),
    }),
};

export interface StreamHandlers {
  onSources?: (sources: Citation[]) => void;
  onToken?: (token: string) => void;
  onDone?: (messageId: string) => void;
  onError?: (message: string) => void;
}

/** Streams a chat answer via SSE. Returns a promise that resolves once the stream ends. */
export async function streamChatMessage(
  conversationId: string,
  content: string,
  documentIds: string[] | undefined,
  handlers: StreamHandlers
): Promise<void> {
  const res = await fetch(`/api/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ content, documentIds }),
  });

  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}));
    handlers.onError?.(body.error || `Request failed (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent = "message";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";

    for (const chunk of chunks) {
      const lines = chunk.split("\n");
      let eventName = "message";
      let data = "";
      for (const line of lines) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (!data) continue;
      const parsed = JSON.parse(data);

      if (eventName === "sources") handlers.onSources?.(parsed as Citation[]);
      else if (eventName === "token") handlers.onToken?.(parsed as string);
      else if (eventName === "done") handlers.onDone?.(parsed.messageId);
      else if (eventName === "error") handlers.onError?.(parsed.message);
    }
  }
}
