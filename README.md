# ViralLens — Chat With Your Documents

Upload your own documents, ask questions in plain language, get answers that cite the exact page they came from. Built from scratch in TypeScript: Next.js + Tailwind frontend, Express backend, no third-party "chat with your docs" product or template.

## Quick start

Prerequisites: Node.js 20+. That's the only hard one — everything else (which embeddings
provider, which chat/LLM provider, whether to turn on OCR) is pluggable via `server/.env`, with
the full list of options and exact variable names documented in `.env.example`. Two ways to get
a working setup:

- **Hosted, fastest to try (needs API keys):** an `OPENAI_API_KEY` (embeddings, and/or chat) and/or
  an `ANTHROPIC_API_KEY` (chat). `.env.example` defaults to this path.
- **Fully offline, no API keys, no cost:** set `EMBEDDINGS_PROVIDER=ollama` (or `=local`, no
  external service needed at all) and `LLM_PROVIDER=ollama` or `=lmstudio` — needs
  [Ollama](https://ollama.com) or [LM Studio](https://lmstudio.ai) running locally with a model
  already pulled/loaded, nothing else. Mixing hosted and offline across the two is fine too (e.g.
  hosted chat with offline embeddings).

```bash
npm install                       # installs both workspaces (web + server) — also pulls in the
                                   # OCR dependencies (pdfjs-dist, @napi-rs/canvas, tesseract.js);
                                   # they're inert unless you opt into OCR_ENABLED=true later
cp .env.example server/.env       # then edit server/.env: pick your providers, add real keys
npm run dev                       # one command: starts the API (4001) and the web app (3000)
```

Open http://localhost:3000, sign up with any email/password, upload a document, and ask it something.

`server/.env` is gitignored — your real keys never touch the repo. See [Secrets](#secrets--keeping-this-safe-to-share) below.

## How it works

**Upload → parse → chunk → embed → store.** A file is parsed by type (PDF via `pdf-parse` with a custom per-page renderer, DOCX via `mammoth`, TXT/MD/CSV as plain text), split into overlapping chunks *within* page boundaries (so every chunk can be labeled with an exact page number), embedded, and stored in SQLite — one row per chunk, with the embedding as a BLOB. This all happens server-side after upload; the client polls for a status change from `processing` to `ready` (or `error`). The API's terminal output logs each stage as it happens (`[ingest] <file>: parsing...` → `chunked -> N chunks` → `embedding N chunk(s) via "<provider>"...` → `stored...` → `ready`), including a live-updating progress line for whichever embeddings provider is active — handy for watching a slower local/Ollama embedding run instead of staring at a spinner.

If a PDF page comes back with almost no extractable text, that's a sign it's a scanned image rather than real text. By default we just warn (or error, if the whole file is like that) rather than guess. Setting `OCR_ENABLED=true` turns that into an actual fallback: any page under the text threshold gets rendered to an image and OCR'd (`services/ocr.ts`), fully offline, before chunking ever sees it — chunking and embedding downstream don't know or care whether a page's text came from `pdf-parse` or OCR, since both just produce a plain string per page.

Embeddings have four interchangeable backends, picked by `EMBEDDINGS_PROVIDER` in `server/.env`: OpenAI's `text-embedding-3-small` (default, needs `OPENAI_API_KEY`), the same model via an Azure OpenAI/Foundry deployment (`azure-openai`), `ollama` — a locally-running Ollama server's native `/api/embed`, pointed at any embedding model you've pulled (e.g. `qwen3-embedding:8b`) — or `local` — `BAAI/bge-base-en-v1.5` running fully offline via `@huggingface/transformers`, no key or per-call cost at all. `local` is the same embedding model used in my prior RAG project (see CLAUDE.md); it's included so this can be run and tested without any embeddings API key, at the cost of a one-time ~400MB model download and slower CPU-bound embedding (Node has no PyTorch bindings, so this runs over ONNX Runtime, not the GPU-backed `torch` build the prior project used). `ollama` sidesteps that trade-off entirely on a machine that already has Ollama installed, since Ollama manages its own GPU acceleration outside this process. One constraint across all four: each backend produces a different-dimension vector, so switching `EMBEDDINGS_PROVIDER` after documents are already uploaded doesn't retroactively re-embed them — re-upload after switching.

If `EMBEDDINGS_PROVIDER` is set to one of the two no-key options, the sidebar shows an "Offline embeddings model" toggle to flip between `local` and `ollama` live, no server restart — `GET`/`PUT /api/settings/embeddings`, backed by a one-row override in a small `settings` table rather than an in-memory variable, so the choice survives a restart too. It's deliberately global (not per-user): embedding compatibility is a server-wide concern, not something two signed-in users should be able to disagree about independently. The toggle is hidden entirely when `EMBEDDINGS_PROVIDER` is `openai`/`azure-openai` — a hosted provider needs its own real key either way, so there's nothing useful to switch between from the UI.

**Ask → retrieve → answer → cite.** A question is embedded the same way, compared against every chunk the asking user owns via cosine similarity (brute-force, in plain JS — see [Trade-offs](#decisions--trade-offs)), and the top matches above a relevance floor are formatted into a numbered context block. The model is instructed to answer *only* from that context and to cite sources inline by number. The same numbered list is sent to the frontend as structured citations — clicking `[2]` shows the source document, page number, and the exact snippet, so an answer is always checkable, not just plausible.

Chat generation has six interchangeable backends, picked by `LLM_PROVIDER`: Claude direct (`anthropic`, default), GPT direct (`openai`), either one via your own Azure AI Foundry deployment (`azure-anthropic` / `azure-openai`), or a model running on your own machine via `ollama` or `lmstudio` — both OpenAI-compatible local servers, no key needed, with the model name auto-detected from whatever's currently loaded if you don't set one explicitly. All six normalize to the same token stream, so `routes/chat.ts` and the frontend never know which one answered.

**Answer formatting.** The system prompt borrows the good parts of my prior project's response style — lead with a direct answer, use Markdown (bold, headers, tables, lists) only where it genuinely helps, be thorough without padding — rendered client-side by a small hand-written Markdown subset (`components/Markdown.tsx`) rather than pulling in a library for a fixed, known set of formatting the prompt already controls. One thing I deliberately did **not** carry over: that project's prompt explicitly forbids referencing source labels in the answer text ("NEVER reference source filenames, chunk numbers, or [1][2] labels"), because its citations lived in a separate UI panel. Here, inline `[1]`/`[2]` citations *are* the product's core trust mechanism — the brief's whole premise is "I need to see where each answer came from" — so that one rule was inverted instead of copied: citing sources is called out as the single most important instruction in the prompt, not something to hide.

**Isolation.** Every table (`documents`, `chunks`, `conversations`, `messages`) carries a `user_id`, and every query is scoped to the authenticated user's id from their JWT — never from anything the client sends. A user only ever retrieves against their own chunks.

**Visual design.** The UI's color palette, typography, and animation set (dark navy sidebar, blue/purple/green/red accents, Inter throughout, glow/pulse/blink keyframes) are adopted directly from the author's prior NCC project's chat UI, at the author's explicit request — the component structure (sidebar + chat panel, RAG pipeline strip, citation badges) was already built independently to serve the same ideas, so this was a retheme (Tailwind color tokens + a handful of new keyframes) rather than a rebuild. Token *names* in `tailwind.config.ts` (`ink`, `amber`, `teal`, `rust`, …) were kept as-is and just repointed to new hex values, so no component className strings needed touching for the color swap itself.

## Decisions & trade-offs

Each of these maps to something a real user said in the brief.

**"A wrong answer is worse than no answer, and I need to see where each answer came from."** → The system prompt instructs the model to answer only from retrieved context and say so when it can't, and every answer carries structured citations (document, page, snippet, relevance score) rendered as clickable footnote-style tags, not buried in a tooltip. This was the single design priority the rest of the app bends around.

**"My documents are private. Nobody else should ever see them."** → Email/password auth with bcrypt + JWT in an httpOnly cookie; every document/chunk/conversation row is scoped by `user_id`; retrieval queries always filter by the authenticated user, never a client-supplied id. No sharing/collaboration features exist at all — a document belongs to exactly one account.

**"I often upload a newer version of a document. I can't have answers coming from the old one."** → Uploading a file with the same name as an existing document *replaces* it: the old document's chunks and embeddings are deleted outright before the new file is processed, so there's no window where both versions are searchable. The trade-off: "replace" means gone, not versioned — we don't keep history. For a 48-hour scope, "the old one can never be the thing that answers" seemed more important than "let you roll back," and rollback is also a much bigger feature (needs explicit version UI, not just a delete-and-reinsert).

**"When I delete something, I expect it to be gone."** → Delete is immediate and permanent: chunk rows (and their embeddings) and the stored file are removed in the same operation, not soft-deleted or hidden behind a flag.

**"My files are long PDFs full of tables, not neat text."** → Addressed, not solved. `pdf-parse` extracts a text layer per page; tables come through as space-joined text, which keeps simple tables (label/value rows) usable but can scramble multi-column numeric tables where column alignment carries meaning. This is the single biggest known gap — see [Risks](#biggest-risks). A real table parser (e.g. layout-aware extraction, or a vision pass over rendered table images) was out of scope for 48 hours.

**"Half my documents were written by other people. I don't always know what's in them."** → After ingestion, we generate a one-line auto-summary of each document (one extra cheap LLM call) so the document list is browsable without having authored or already read every file.

**"Build it for documents you haven't seen."** → No document-specific logic anywhere — parsing is by file type, not content; chunking is purely structural (paragraph/page boundaries); retrieval is pure vector similarity. Nothing is tuned to a particular test document.

## What we intentionally left out, and why

- **OAuth / social login** — email+password is enough to prove the auth model works; OAuth is a well-understood addition, not an interesting one, for a 48-hour review.
- **A background job queue for ingestion** — processing runs in-process after the upload responds. Fine for the file sizes a reviewer will actually upload; the `status` column already supports polling, so swapping in a real queue later doesn't change the API contract.
- **An external vector database** (pgvector/Qdrant/Pinecone) — brute-force cosine similarity in plain JS over SQLite-stored embeddings. Zero extra infrastructure, a few milliseconds per query at this scale. The first thing to change if a single user's document count got large.
- **OCR on by default** — it exists (`OCR_ENABLED=true`, see below), but ships off: it's slow, pulls in three new dependencies, and the off behavior (a clear warning instead of a silently wrong answer) is already honest. On by default would mean every scanned page costs real seconds on every upload whether you wanted that trade or not.
- **Document sharing / teams** — every document belongs to one account; there's no concept of sharing a document or a conversation with anyone else.
- **Edit/regenerate a sent message, multi-file drag-drop** — straightforward UI polish that didn't affect whether the core retrieval/grounding story worked.

## Biggest risks

1. **PDF table fidelity.** Tables are extracted as flattened text, not structured data. A dense financial or schedule table can lose which value belongs to which row/column, and a wrong-but-confident answer from a mis-read table is the single worst failure mode this product can have, directly contradicting "a wrong answer is worse than no answer."
2. **OCR is opt-in and unverified in this build.** Set `OCR_ENABLED=true` in `server/.env` to attempt OCR (via pdfjs-dist + @napi-rs/canvas + tesseract.js, fully offline, no Python) on pages with little/no real text layer, instead of the default behavior (a clear warning/error, no silently wrong answer). This was built and syntax-checked in an environment with no network access to actually `npm install` these three packages and run them end to end — the first real test of this path is on whoever runs it next. If it doesn't work out of the box, the default (OCR off) is unaffected and still the safe, honest fallback.
3. **Brute-force retrieval doesn't scale past a few thousand chunks per user** — fine for a handful of documents, not fine for someone trying to index an entire shared drive.
4. **Ingestion is synchronous-in-request-lifecycle** — a very large PDF uploaded by a user with many other concurrent uploads could make the Node process busy longer than ideal; there's no queue or concurrency limit yet.
5. **Auth is intentionally minimal** — no email verification, password reset, or rate limiting on login attempts. Fine for a take-home demo, not production-ready as-is.
6. **A rapid re-upload race on the same filename** — two uploads of the same name within the same few seconds could both pass the "replace" check before either finishes, briefly leaving two documents with the same name searchable. Very unlikely in normal single-user use; no locking was added to close it.

## Secrets — keeping this safe to share

- `server/.env` holds all real keys and is gitignored; `.env.example` at the repo root ships with placeholders only and is the only one ever committed.
- Development against this ran partly against a company Azure AI Foundry deployment rather than a personal API key. That's supported via `EMBEDDINGS_PROVIDER=azure-openai` / `LLM_PROVIDER=azure-anthropic`, configured entirely through `server/.env` — the Azure endpoint URLs and keys never appear in any committed file or in source code. Anyone else running this repo just sets `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` and ignores the `AZURE_*` variables entirely.
- Before every push: `git status` to check nothing in `server/.env`, `server/data/`, or `server/uploads/` is staged (all three are gitignored), and a quick `git grep -i "sk-\|api-key"` across tracked files to catch anything that shouldn't be there.

## Project layout

```
server/        Express + TypeScript API
  src/db/            SQLite schema + connection (+ a tiny global `settings` key/value table)
  src/services/      parsing (+ optional OCR fallback), chunking, embeddings, retrieval,
                      LLM streaming, ingestion orchestration, runtime settings overrides
  src/routes/         auth, documents, chat, settings (the offline embeddings switch)
  test/logic.test.mjs  dependency-free tests: chunking, cosine similarity, OCR threshold
web/            Next.js (App Router) + Tailwind frontend
  app/                routes: /, /login, /signup, /app
  components/         DocumentSidebar, ChatPanel, AuthForm, CitationBadge, Markdown,
                      RagPipeline (sidebar pipeline strip), EmbeddingsSwitch
  lib/api.ts          typed fetch client + SSE stream parser
CLAUDE.md       AI tooling notes for this project (prompting approach, one place it was wrong)
```

## Testing

```bash
cd server && node --experimental-strip-types test/logic.test.mjs   # or: npx tsx test/logic.test.mjs
```

Covers the pieces of pure logic that are easy to get subtly wrong and hard to notice by reading: chunking (page boundaries, overlap, short-page handling), cosine similarity ranking, and the OCR page-needs-retrying threshold (`needsOcr()` — the only piece of the OCR feature testable without its three heavy dependencies actually installed). No npm install needed for this — see `test/logic.test.mjs` for why that mattered during development (also in CLAUDE.md).

Everything else (auth, upload, retrieval, streaming chat) is integration-shaped and is exercised by running the app end-to-end locally per Quick start — there's no mocked API-level test suite for it; see CLAUDE.md for why, given the 48-hour scope.
