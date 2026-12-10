"use client";

import { useRef } from "react";
import type { DocumentItem, Conversation, PipelineStage } from "@/lib/api";
import RagPipeline from "./RagPipeline";
import EmbeddingsSwitch from "./EmbeddingsSwitch";

const STATUS_DOT: Record<DocumentItem["status"], string> = {
  ready: "bg-teal animate-pulse-dot",
  processing: "bg-amber animate-pulse-dot",
  error: "bg-rust",
};

export default function DocumentSidebar({
  documents,
  selectedDocIds,
  onToggleDoc,
  onUpload,
  onDelete,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  userEmail,
  onLogout,
  uploading,
  pipelineStage,
}: {
  documents: DocumentItem[];
  selectedDocIds: Set<string>;
  onToggleDoc: (id: string) => void;
  onUpload: (file: File) => void;
  onDelete: (id: string) => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
  userEmail: string;
  onLogout: () => void;
  uploading: boolean;
  pipelineStage: PipelineStage;
}) {
  const fileInput = useRef<HTMLInputElement>(null);

  return (
    <aside className="flex h-screen w-72 flex-col bg-ink text-paper">
      <div className="px-4 pt-5 pb-3">
        <p className="bg-gradient-to-br from-white to-amber-soft bg-clip-text text-lg font-extrabold tracking-tight text-transparent">
          ViralLens
        </p>
        <p className="text-xs text-paper/50">Chat with your documents</p>
      </div>

      <div className="px-4 pb-3">
        <input
          ref={fileInput}
          type="file"
          accept=".pdf,.docx,.txt,.md,.csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUpload(file);
            e.target.value = "";
          }}
        />
        <button
          onClick={() => fileInput.current?.click()}
          disabled={uploading}
          className="w-full rounded-lg border border-paper/10 bg-white/[0.03] px-3 py-2 text-left text-sm font-medium transition-all hover:border-amber/40 hover:bg-amber/10 hover:text-amber-soft disabled:opacity-50"
        >
          {uploading ? "Uploading…" : "+ Upload a document"}
        </button>
      </div>

      <EmbeddingsSwitch />

      <div className="flex-1 overflow-y-auto px-4">
        <p className="mb-1.5 text-xs text-paper/40">
          Documents {documents.length > 0 && `(${documents.length})`}
        </p>
        <ul className="mb-5 space-y-0.5">
          {documents.length === 0 && (
            <li className="py-2 text-xs text-paper/40">Nothing uploaded yet.</li>
          )}
          {documents.map((doc) => (
            <li
              key={doc.id}
              className="group flex items-start gap-2 rounded px-1.5 py-1.5 hover:bg-white/5"
            >
              <button
                onClick={() => onToggleDoc(doc.id)}
                disabled={doc.status !== "ready"}
                className="mt-1 flex-shrink-0 disabled:opacity-40"
                title={doc.status === "ready" ? "Toggle: answer only from this document" : doc.status}
              >
                <span
                  className={`block h-2.5 w-2.5 rounded-full border ${
                    selectedDocIds.has(doc.id) ? "border-amber bg-amber" : "border-paper/30"
                  }`}
                />
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm" title={doc.displayName}>
                  {doc.displayName}
                </p>
                <div className="flex items-center gap-1.5 text-xs text-paper/40">
                  <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[doc.status]}`} />
                  {doc.status === "processing" && "Processing…"}
                  {doc.status === "ready" &&
                    (doc.summary || `${doc.chunkCount ?? 0} chunks`)}
                  {doc.status === "error" && (doc.errorMessage || "Failed")}
                </div>
              </div>
              <button
                onClick={() => onDelete(doc.id)}
                className="flex-shrink-0 text-xs text-paper/30 opacity-0 hover:text-rust group-hover:opacity-100"
                title="Delete permanently"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>

        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs text-paper/40">Chats</p>
          <button onClick={onNewConversation} className="text-xs text-paper/60 hover:text-amber">
            New chat
          </button>
        </div>
        <ul className="space-y-0.5 pb-4">
          {conversations.map((c) => (
            <li key={c.id} className="group flex items-center gap-1">
              <button
                onClick={() => onSelectConversation(c.id)}
                className={`min-w-0 flex-1 truncate rounded px-1.5 py-1.5 text-left text-sm transition-colors hover:bg-white/5 ${
                  activeConversationId === c.id
                    ? "border-l-2 border-amber bg-amber/10 pl-[5px] text-amber-soft"
                    : "border-l-2 border-transparent text-paper/80"
                }`}
              >
                {c.title || "New conversation"}
              </button>
              <button
                onClick={() => onDeleteConversation(c.id)}
                className="flex-shrink-0 px-1 text-xs text-paper/30 opacity-0 hover:text-rust group-hover:opacity-100"
                title="Delete conversation"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t border-paper/10 pt-3">
        <RagPipeline stage={pipelineStage} />
      </div>

      <div className="flex items-center justify-between border-t border-paper/10 px-4 py-3 text-xs text-paper/50">
        <span className="truncate">{userEmail}</span>
        <button onClick={onLogout} className="hover:text-amber">
          Sign out
        </button>
      </div>
    </aside>
  );
}
