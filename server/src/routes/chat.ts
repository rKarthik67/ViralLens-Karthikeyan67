import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { db } from "../db";
import { requireAuth } from "../middleware/auth";
import { retrieveContext, toCitations, buildPrompt } from "../services/retrieval";
import { streamAnswer, LLMError } from "../services/llm";
import { EmbeddingError } from "../services/embeddings";
import { ConversationRow, MessageRow } from "../types";

const router = Router();
router.use(requireAuth);

router.get("/conversations", (req, res) => {
  const rows = db
    .prepare("SELECT * FROM conversations WHERE user_id = ? ORDER BY created_at DESC")
    .all(req.userId) as ConversationRow[];
  res.json(rows);
});

router.post("/conversations", (req, res) => {
  const id = uuidv4();
  db.prepare("INSERT INTO conversations (id, user_id, title) VALUES (?, ?, NULL)").run(
    id,
    req.userId
  );
  res.status(201).json({ id, user_id: req.userId, title: null });
});

router.delete("/conversations/:id", (req, res) => {
  const result = db
    .prepare("DELETE FROM conversations WHERE id = ? AND user_id = ?")
    .run(req.params.id, req.userId);
  // Messages cascade via ON DELETE CASCADE on messages.conversation_id — deleting
  // the conversation row is enough to remove every message (and nothing else
  // touches documents/chunks, so this never affects uploaded files).
  if (result.changes === 0) {
    return res.status(404).json({ error: "Conversation not found." });
  }
  res.json({ ok: true });
});

router.get("/conversations/:id/messages", (req, res) => {
  const convo = db
    .prepare("SELECT id FROM conversations WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.userId);
  if (!convo) return res.status(404).json({ error: "Conversation not found." });

  const rows = db
    .prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC")
    .all(req.params.id) as MessageRow[];

  res.json(
    rows.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      sources: m.sources_json ? JSON.parse(m.sources_json) : [],
      createdAt: m.created_at,
    }))
  );
});

const messageSchema = z.object({
  content: z.string().min(1).max(4000),
  documentIds: z.array(z.string()).optional(),
});

router.post("/conversations/:id/messages", async (req, res) => {
  const userId = req.userId!;
  const conversationId = req.params.id;

  const convo = db
    .prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?")
    .get(conversationId, userId);
  if (!convo) return res.status(404).json({ error: "Conversation not found." });

  const parsed = messageSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid message." });
  }
  const { content: question, documentIds } = parsed.data;

  // Set up SSE before any slow work, so the client sees the connection open
  // immediately rather than appearing to hang during retrieval.
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const userMessageId = uuidv4();
  db.prepare(
    "INSERT INTO messages (id, conversation_id, user_id, role, content) VALUES (?, ?, ?, 'user', ?)"
  ).run(userMessageId, conversationId, userId, question);

  // First message in a conversation becomes its title (truncated).
  const existingTitle = (convo as ConversationRow).title;
  if (!existingTitle) {
    db.prepare("UPDATE conversations SET title = ? WHERE id = ?").run(
      question.slice(0, 80),
      conversationId
    );
  }

  try {
    const history = (
      db
        .prepare(
          "SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC"
        )
        .all(conversationId) as { role: "user" | "assistant"; content: string }[]
    ).slice(0, -1); // exclude the message we just inserted

    const retrieved = await retrieveContext(userId, question, documentIds);
    const citations = toCitations(retrieved);
    send("sources", citations);

    const { system, user } = buildPrompt(retrieved, history, question);

    let fullAnswer = "";
    for await (const token of streamAnswer(system, user)) {
      fullAnswer += token;
      send("token", token);
    }

    const assistantMessageId = uuidv4();
    db.prepare(
      `INSERT INTO messages (id, conversation_id, user_id, role, content, sources_json)
       VALUES (?, ?, ?, 'assistant', ?, ?)`
    ).run(assistantMessageId, conversationId, userId, fullAnswer, JSON.stringify(citations));

    send("done", { messageId: assistantMessageId });
  } catch (err) {
    const message =
      err instanceof EmbeddingError || err instanceof LLMError
        ? err.message
        : `Something went wrong answering that question: ${
            err instanceof Error ? err.message : String(err)
          }`;
    send("error", { message });
  } finally {
    res.end();
  }
});

export default router;
