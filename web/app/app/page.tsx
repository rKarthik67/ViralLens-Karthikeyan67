"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, type DocumentItem, type Conversation, type ChatMessage, type User, type PipelineStage } from "@/lib/api";
import DocumentSidebar from "@/components/DocumentSidebar";
import ChatPanel from "@/components/ChatPanel";

export default function AppPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<Set<string>>(new Set());
  const [uploading, setUploading] = useState(false);
  const [ready, setReady] = useState(false);
  const [pipelineStage, setPipelineStage] = useState<PipelineStage>("idle");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refreshDocuments = useCallback(async () => {
    const docs = await api.listDocuments();
    setDocuments(docs);
    return docs;
  }, []);

  // Initial load: auth check, then documents + conversations.
  useEffect(() => {
    (async () => {
      try {
        const me = await api.me();
        setUser(me);
        const [docs, convos] = await Promise.all([api.listDocuments(), api.listConversations()]);
        setDocuments(docs);
        setConversations(convos);
        if (convos.length > 0) {
          setActiveConversationId(convos[0].id);
        }
        setReady(true);
      } catch {
        router.replace("/login");
      }
    })();
  }, [router]);

  // Load messages whenever the active conversation changes.
  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      return;
    }
    api.getMessages(activeConversationId).then(setMessages).catch(() => setMessages([]));
  }, [activeConversationId]);

  // Poll document status while anything is still "processing" so upload
  // progress shows up without the user refreshing the page.
  useEffect(() => {
    const hasProcessing = documents.some((d) => d.status === "processing");
    if (hasProcessing && !pollRef.current) {
      pollRef.current = setInterval(refreshDocuments, 2000);
    } else if (!hasProcessing && pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [documents, refreshDocuments]);

  async function ensureConversation(): Promise<string> {
    if (activeConversationId) return activeConversationId;
    const convo = await api.createConversation();
    setConversations((prev) => [convo, ...prev]);
    setActiveConversationId(convo.id);
    return convo.id;
  }

  async function handleUpload(file: File) {
    setUploading(true);
    try {
      await api.uploadDocument(file);
      await refreshDocuments();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this document and everything derived from it? This can't be undone.")) return;
    await api.deleteDocument(id);
    setSelectedDocIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    await refreshDocuments();
  }

  function toggleDoc(id: string) {
    setSelectedDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleNewConversation() {
    const convo = await api.createConversation();
    setConversations((prev) => [convo, ...prev]);
    setActiveConversationId(convo.id);
  }

  async function handleDeleteConversation(id: string) {
    if (!confirm("Delete this conversation? This can't be undone.")) return;
    await api.deleteConversation(id);
    const remaining = conversations.filter((c) => c.id !== id);
    setConversations(remaining);
    if (activeConversationId === id) {
      setActiveConversationId(remaining.length > 0 ? remaining[0].id : null);
    }
  }

  async function handleLogout() {
    await api.logout();
    router.replace("/login");
  }

  if (!ready || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper">
        <div className="flex items-center gap-2 text-sm text-ink-soft">
          <span className="flex gap-0.5">
            <span className="h-1.5 w-1.5 animate-think-bounce rounded-full bg-amber" />
            <span className="h-1.5 w-1.5 animate-think-bounce rounded-full bg-amber" style={{ animationDelay: "0.2s" }} />
            <span className="h-1.5 w-1.5 animate-think-bounce rounded-full bg-amber" style={{ animationDelay: "0.4s" }} />
          </span>
          Loading…
        </div>
      </div>
    );
  }

  const scopedDocuments = documents.filter((d) => selectedDocIds.has(d.id));

  return (
    <div className="flex">
      <DocumentSidebar
        documents={documents}
        selectedDocIds={selectedDocIds}
        onToggleDoc={toggleDoc}
        onUpload={handleUpload}
        onDelete={handleDelete}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={setActiveConversationId}
        onNewConversation={handleNewConversation}
        onDeleteConversation={handleDeleteConversation}
        userEmail={user.email}
        onLogout={handleLogout}
        uploading={uploading}
        pipelineStage={pipelineStage}
      />
      {activeConversationId ? (
        <ChatPanel
          key={activeConversationId}
          conversationId={activeConversationId}
          initialMessages={messages}
          scopedDocuments={scopedDocuments}
          onUpload={handleUpload}
          uploading={uploading}
          onPipelineStage={setPipelineStage}
          onMessagesSettled={() => {
            api.listConversations().then(setConversations);
          }}
        />
      ) : (
        <StartScreen onStart={ensureConversation} />
      )}
    </div>
  );
}

function StartScreen({ onStart }: { onStart: () => Promise<string> }) {
  return (
    <div className="flex h-screen flex-1 items-center justify-center bg-paper">
      <button
        onClick={() => onStart()}
        className="rounded-xl bg-gradient-to-br from-amber to-amber-hover px-5 py-2.5 text-sm font-semibold text-white shadow-[0_2px_8px_rgba(59,130,246,0.3)] transition-all hover:shadow-[0_4px_12px_rgba(59,130,246,0.4)]"
      >
        Start a conversation
      </button>
    </div>
  );
}
