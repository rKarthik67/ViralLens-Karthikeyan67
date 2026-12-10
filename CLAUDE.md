# AI setup notes

This project was built with heavy AI assistance (Claude), used as a build partner rather than
an autocomplete. These are the main instructions I gave it and the guardrails I set, plus one
concrete place it got something wrong and how I caught it — as asked for in the brief.

## Context I gave it up front

- The brief itself (the PDF), read in full before any code — including the six user quotes,
  which I treated as the actual spec. Every non-obvious design decision in README.md traces
  back to one of those quotes, and I asked for that traceability explicitly rather than letting
  the AI pick "reasonable defaults" unexamined.
- My own prior RAG project (Python/FastAPI/ChromaDB) as *prior art to learn from, not to copy*.
  I was explicit that no code or docs from that project should end up in this repo — it's a
  different language and a different (internal, DB-backed) product — but the retrieval patterns
  that had already proven themselves there should carry over as ideas: page/section-aware
  chunking with overlap, a relevance floor instead of a fixed top-k with no quality bar, and
  returning structured citations to the UI instead of only a free-text answer.
- A hard constraint: TypeScript throughout, Next.js + Tailwind + Express, nothing else prescribed.

## Main instructions / prompting approach

- "Decide and defend, don't ask me to pick" — for anything the brief left open (vector store,
  auth method, chunking strategy), I asked for a specific choice plus the one-paragraph reason,
  not a menu of options. That's what's in README's "Decisions & trade-offs" section.
- "Every chunk must know what page it came from, even if that means re-architecting how PDFs are
  read" — this is why PDF parsing chunks *per page* instead of chunking the whole flattened
  document and estimating page numbers afterwards. I pushed back on an early version that
  chunked the whole document as one blob (simpler, but citations would have been file-level
  only, not page-level) — the brief's "I need to see where each answer came from" quote is what
  settled it.
- "Write the failure modes down, don't just make it work" — I asked for the README's risks
  section to be written honestly rather than as a formality, specifically naming PDF table
  extraction as the weakest part of the product rather than glossing over it.
- "Keep secrets out of the repo, and prove it" — once I mentioned I'd be testing locally against
  a company Azure AI Foundry deployment (not a personal API key), I asked for that to be a
  pluggable provider option entirely driven by `server/.env` (gitignored), not hardcoded or
  referenced anywhere in committed source. See `server/src/services/llm.ts` and `embeddings.ts`.

## One place AI was wrong, and how I caught it

While building the chunker (`server/src/services/chunk.ts`), the first version filtered out any
chunk shorter than `MIN_CHUNK_CHARS` (40 characters) unconditionally — the intent was to drop
leftover junk fragments like a stray page number after splitting a long page. That part was
reasonable. What wasn't reasonable: the same filter also dropped a page's *only* chunk if that
page's entire content happened to be short — a title page, a one-line cover note, a short answer
that's the whole point of that page. The code looked fine on inspection; the bug only showed up
as "page 1 is just missing" at runtime, not as anything that would throw.

I didn't eyeball this and move on — I had Claude write a small, dependency-free test
(`server/test/logic.test.mjs`, runnable with plain `node`, no `npm install`) specifically so the
chunking logic could be checked without needing the whole app running. Two of the nine test
cases failed immediately: a short single-paragraph page produced zero chunks instead of one, and
two short pages in a row both vanished entirely. That's what surfaced the bug — not code review,
the test catching an assumption that "short = junk" doesn't hold when short is *all there is*.

The fix: only apply the minimum-length filter when a page produced more than one chunk (i.e.,
only drop a trailing fragment, never a page's sole chunk). All nine tests pass after that change.
This is also why the test file exists in the repo at all rather than being thrown away — it's
small, fast, needs no dependencies, and is exactly the kind of check that catches a model's
confident-but-wrong assumption before a reviewer finds it by asking a question about page 1.

## A follow-up instruction mid-build

After the first working version, I asked Claude what embedding model my prior RAG project used
(`BAAI/bge-base-en-v1.5`, run locally via Python's `sentence-transformers`, no API key) and told
it to make that available here too. It pushed back usefully rather than just wiring an env var to
a string that wouldn't work: Anthropic/OpenAI-shaped HTTP embeddings and a locally-run Python
model are fundamentally different integration points, and a Node/TypeScript backend has no
built-in equivalent to `sentence-transformers`. I asked for the real option — add
`EMBEDDINGS_PROVIDER=local` using `@huggingface/transformers` (the JS/ONNX port of the same model
family) so it's an actual working, offline, no-key path, not a cosmetic one. This is also why
`embedTexts()`/`cosineSimilarity()` don't hardcode a vector dimension anywhere — they were already
dimension-agnostic from the brute-force design, so adding a 768-dim local model next to the
1536-dim OpenAI one needed zero changes to the retrieval code, only to `embeddings.ts` itself.

Later, running the local embeddings model against even a 2-page PDF spiked my laptop's RAM to
100%. I asked why this project couldn't just use the `torch==2.14.1` my prior project depends on
directly. The honest answer: that's not a config gap, it's an architecture wall — PyTorch has no
Node.js bindings at all, so `@huggingface/transformers` is a different runtime (ONNX Runtime)
reimplementing the same model weights, not the same GPU-backed pipeline. I asked for a GPU path
anyway, and got an experimental, admittedly-unverified `EMBEDDINGS_LOCAL_DEVICE=dml` option wired
through ONNX Runtime's DirectML backend with an automatic CPU fallback — reasonable as a stopgap,
but untested in this project's own build (no GPU was available where it was built).

That same day I remembered I already had an embedding model pulled in Ollama
(`qwen3-embedding:8b`) for other local work. That's a strictly better answer than the DirectML
experiment: Ollama already manages its own GPU acceleration as a mature, shipped feature, not
something being wired up for the first time here. So `EMBEDDINGS_PROVIDER=ollama` was added as a
fourth backend, calling a local Ollama server's native `POST /api/embed`, and `server/.env` was
switched to use it as the default for my own local testing. The DirectML option stays in the code
for a machine without Ollama, but it's no longer the recommended local path.

Once both offline backends existed, I asked for a way to flip between them from the UI instead of
editing `server/.env` and restarting every time I wanted to compare them. This needed a decision
I didn't spell out explicitly: should the choice be per-user or global, and in-memory or
persisted? I asked for global + persisted — a one-row override in a new `settings` table, not a
plain variable — reasoning that embedding compatibility is already a server-wide concern (two
different vector spaces can't be compared), so letting users disagree about it independently
would just be confusing, and a restart shouldn't quietly undo a choice you made five minutes
earlier. The switch only ever appears when `EMBEDDINGS_PROVIDER` is itself `local` or `ollama` —
it has no effect on a hosted provider, which still only comes from `server/.env`.

Later I had a second local project (an internal "HPM" assistant, same author) connected in the same
session, and asked for its exact chat UI — colors, fonts, animations — to be adopted here, replacing
the warm editorial palette this repo had been built with. I had Claude read that project's actual
`static/chat.html` (its CSS variables, component classes, and `@keyframes`) rather than work from a
description, specifically so the retheme would be a faithful port, not a vague approximation. The
mechanically interesting part: because `tailwind.config.ts`'s color token *names* (`ink`, `amber`,
`teal`, `rust`, …) were already decoupled from what they meant semantically, the whole repaint was
just repointing those names to new hex values in one file, plus a handful of new `@keyframes` in
`globals.css` — no component's className strings needed to change for the color swap itself, only
for structural polish (gradient bubbles, a relevance bar on citations, a gradient send button) that
went beyond a pure color change.

With a full 48 hours still on the clock, I asked whether OCR for scanned PDFs — already named in the
README as the biggest known gap — was worth building, and specifically ruled out a new cloud
resource (I didn't want to go set up Azure AI Document Intelligence just for this). I asked Claude
to lay out the real trade-off first rather than just start coding: OCR and chunking aren't
competing choices (a confusion I'd had) — OCR only changes how a page's *text* gets produced,
chunking runs identically afterward either way, so the integration point is narrow by construction
(`PageInput { pageNumber, text }` doesn't care where `text` came from). Given a local-only
constraint, it proposed pdfjs-dist + @napi-rs/canvas (prebuilt native binaries, chosen specifically
over node-canvas because that one is notorious for failing to install on Windows without manually
installing Cairo/GTK first) to rasterize pages, and tesseract.js to OCR them — gated behind
`OCR_ENABLED=true`, off by default, so the existing honest behavior (a clear warning instead of a
wrong answer) is unaffected for anyone who doesn't opt in.

The one thing I made sure stayed explicit in the code and docs: this sandbox has no network access,
so none of `@napi-rs/canvas`/`pdfjs-dist`/`tesseract.js` could actually be `npm install`ed and run
here. Every other feature in this repo got both a syntax check and either a logic test or a live
test run; this one only got the syntax check plus a logic test for the one pure, dependency-free
piece (`needsOcr()`'s threshold, in `test/logic.test.mjs`). I had Claude say so directly in `ocr.ts`'s
top comment and in the README risk entry, rather than present it as equally verified — an unverified
feature should look unverified, not get the same confidence markers as one that's actually been run.

## What I didn't have AI do

I didn't have it write a mocked API-level test suite for auth/upload/chat — for a 48-hour scope,
I judged that real end-to-end testing against the running app (per README's Quick start) was a
better use of the time than tests that mock the exact AI calls they're supposed to validate.
