"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatMessage, DocumentItem, PipelineStage } from "@/lib/api";
import { streamChatMessage } from "@/lib/api";
import { CitationList } from "./CitationBadge";
import { Markdown } from "./Markdown";

export default function ChatPanel({
  conversationId,
  initialMessages,
  scopedDocuments,
  onMessagesSettled,
  onUpload,
  uploading,
  onPipelineStage,
}: {
  conversationId: string;
  initialMessages: ChatMessage[];
  scopedDocuments: DocumentItem[];
  onMessagesSettled: () => void;
  onUpload: (file: File) => void;
  uploading: boolean;
  onPipelineStage: (stage: PipelineStage) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [draft, setDraft] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [streamingSources, setStreamingSources] = useState<ChatMessage["sources"]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMessages(initialMessages);
  }, [conversationId, initialMessages]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, streamingText]);

  async function handleSend() {
    const content = draft.trim();
    if (!content || isStreaming) return;

    setDraft("");
    setError(null);
    setMessages((prev) => [
      ...prev,
      { id: `local-${Date.now()}`, role: "user", content, sources: [], createdAt: new Date().toISOString() },
    ]);
    setIsStreaming(true);
    setStreamingText("");
    setStreamingSources([]);
    onPipelineStage("query");

    const documentIds = scopedDocuments.length > 0 ? scopedDocuments.map((d) => d.id) : undefined;

    let finalText = "";
    let finalSources: ChatMessage["sources"] = [];
    let firstTokenSeen = false;

    await streamChatMessage(conversationId, content, documentIds, {
      onSources: (sources) => {
        finalSources = sources;
        setStreamingSources(sources);
        // Retrieval (embed + search + relevance filtering) all happen as one
        // server-side call before this event — there's no real intermediate
        // signal for those three sub-stages, so they advance together here.
        onPipelineStage("filter");
      },
      onToken: (token) => {
        if (!firstTokenSeen) {
          firstTokenSeen = true;
          onPipelineStage("generate");
        }
        finalText += token;
        setStreamingText((prev) => prev + token);
      },
      onDone: (messageId) => {
        setMessages((prev) => [
          ...prev,
          {
            id: messageId,
            role: "assistant",
            content: finalText,
            sources: finalSources,
            createdAt: new Date().toISOString(),
          },
        ]);
        setStreamingText("");
        setStreamingSources([]);
        setIsStreaming(false);
        onPipelineStage("done");
        onMessagesSettled();
      },
      onError: (message) => {
        setError(message);
        setIsStreaming(false);
        onPipelineStage("idle");
      },
    });
  }

  return (
    <div className="flex h-screen flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-line px-6 py-3">
        <div>
          <p className="text-sm text-ink-soft">
            {scopedDocuments.length > 0
              ? `Answering only from: ${scopedDocuments.map((d) => d.displayName).join(", ")}`
              : "Answering from all of your documents"}
          </p>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-5">
        {messages.length === 0 && !isStreaming && (
          <div className="mx-auto max-w-lg pt-16 text-center">
            <p className="font-serif text-xl text-ink">Ask something about your documents</p>
            <p className="mt-2 text-sm text-ink-soft">
              Every answer links back to the exact page it came from, so you can check it yourself.
            </p>
          </div>
        )}

        <div className="mx-auto max-w-2xl space-y-5">
          {messages.map((m) => (
            <div key={m.id} className={`animate-msg-in ${m.role === "user" ? "flex justify-end" : ""}`}>
              <div
                className={
                  m.role === "user"
                    ? "max-w-md rounded bg-ink px-4 py-2.5 text-sm text-paper"
                    : "max-w-xl"
                }
              >
                {m.role === "user" ? (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed">{m.content}</p>
                ) : (
                  <Markdown text={m.content} />
                )}
                {m.role === "assistant" && <CitationList sources={m.sources} />}
              </div>
            </div>
          ))}

          {isStreaming && (
            <div className="max-w-xl">
              {streamingText === "" ? (
                <div className="flex items-center gap-2 py-0.5">
                  <span className="text-sm italic text-ink-soft">Thinking</span>
                  <span className="flex gap-0.5">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-soft" />
                    <span
                      className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-soft"
                      style={{ animationDelay: "0.15s" }}
                    />
                    <span
                      className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-soft"
                      style={{ animationDelay: "0.3s" }}
                    />
                  </span>
                </div>
              ) : (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {streamingText}
                  <span className="ml-0.5 animate-pulse text-amber">●</span>
                </p>
              )}
              <CitationList sources={streamingSources} />
            </div>
          )}

          {error && (
            <p className="rounded bg-rust-soft px-3 py-2 text-sm text-rust">{error}</p>
          )}
        </div>
      </div>

      <div className="border-t border-line px-6 py-4">
        <div className="mx-auto flex max-w-2xl items-end gap-2">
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
            title="Upload a document"
            className="flex-shrink-0 rounded border border-line bg-panel px-3 py-2 text-sm text-ink-soft transition-colors hover:border-amber hover:text-amber disabled:opacity-50"
          >
            {uploading ? "Uploading…" : "+ Upload"}
          </button>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            rows={1}
            placeholder="Ask about your documents…"
            className="max-h-32 flex-1 resize-none rounded border border-line bg-panel px-3 py-2 text-sm text-ink outline-none focus:border-amber"
          />
          <button
            onClick={handleSend}
            disabled={isStreaming || !draft.trim()}
            className="rounded bg-ink px-4 py-2 text-sm font-medium text-paper transition-colors hover:bg-ink-soft disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
