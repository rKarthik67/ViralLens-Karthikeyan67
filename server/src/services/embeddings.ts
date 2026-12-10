/**
 * Embeddings — four interchangeable providers, picked by EMBEDDINGS_PROVIDER:
 *
 *   - "openai" (default)  → public api.openai.com, OPENAI_API_KEY, text-embedding-3-small (1536 dims).
 *   - "azure-openai"      → your own Azure AI Foundry / Azure OpenAI deployment, via
 *                           AZURE_OPENAI_EMBEDDINGS_ENDPOINT + AZURE_OPENAI_API_KEY (api-key header).
 *   - "ollama"             → a locally-running Ollama server serving an embedding model (e.g.
 *                           qwen3-embedding:8b) via its native POST /api/embed endpoint. No API
 *                           key, no per-call cost, and GPU acceleration is handled by Ollama
 *                           itself — this is the recommended offline option on a machine that
 *                           already has Ollama installed, since it sidesteps the RAM/no-GPU
 *                           problems of the "local" transformers.js path below entirely (see
 *                           CLAUDE.md for why that path spiked RAM on a real machine).
 *   - "local"             → BAAI/bge-base-en-v1.5 (768 dims) running fully offline via
 *                           @huggingface/transformers (the JS/ONNX port of the same model family
 *                           used by Python's sentence-transformers). No API key, no per-call cost.
 *                           This is the exact embedding model from the author's prior RAG project
 *                           (see CLAUDE.md) — added so local dev/testing doesn't need any key at
 *                           all for this step. First call downloads ~400MB of model weights from
 *                           Hugging Face and caches them under server/.cache — that download needs
 *                           internet once; after that it's fully offline. Runs on CPU by default;
 *                           EMBEDDINGS_LOCAL_DEVICE=dml is an experimental, unverified attempt at
 *                           GPU acceleration via ONNX Runtime's DirectML backend (falls back to
 *                           CPU automatically on failure) — "ollama" above is the better-tested
 *                           way to get GPU-accelerated local embeddings if Ollama is available.
 *
 * Anthropic has no embeddings endpoint, so embeddings are always one of the four above
 * regardless of which provider generates chat answers (see llm.ts).
 *
 * IMPORTANT: the four providers produce vectors of different dimensions (1536 for OpenAI,
 * 768 for local/bge, 4096 for qwen3-embedding:8b via Ollama). Cosine similarity between a query
 * and a chunk only makes sense if both were embedded by the same provider. Switching
 * EMBEDDINGS_PROVIDER after documents already exist does NOT re-embed them — re-upload existing
 * documents after switching, or retrieval scores will be silently meaningless (not an error,
 * just wrong). The retrieval code (vectorMath.ts) is dimension-agnostic by design, so none of
 * this required any changes outside this file.
 *
 * "local" and "ollama" can also be switched between at runtime from the web UI
 * (Settings route → services/settings.ts), without restarting the server or
 * editing server/.env. That switch only ever toggles between these two
 * no-API-key options — if EMBEDDINGS_PROVIDER is "openai"/"azure-openai",
 * the UI switch is hidden and has no effect; see resolveEffectiveProvider().
 */

import { getLocalEmbeddingsVariantOverride } from "./settings";

const OPENAI_EMBEDDING_MODEL = "text-embedding-3-small";
const LOCAL_MODEL = "Xenova/bge-base-en-v1.5"; // ONNX port of BAAI/bge-base-en-v1.5
const OLLAMA_EMBEDDING_MODEL = "qwen3-embedding:8b";
const BATCH_SIZE = 96; // stay comfortably under OpenAI's per-request item limit
const OLLAMA_BATCH_SIZE = 16; // local server, smaller batches are kinder to it
const LOCAL_BATCH_SIZE = 8; // ONNX Runtime builds one tensor per call — cap it so a big
// file's full chunk list doesn't get embedded in a single giant in-process inference call.
// A bigger file previously meant a bigger single batch with NO cap at all (see the bug this
// constant fixes, documented at embedLocalBatched() below) — that's what was actually
// spiking RAM/crashing the server on larger uploads, not chunking (which is cheap, pure-JS
// string splitting) and not SQLite (storing a vector is a few KB, trivial either way).

export class EmbeddingError extends Error {}

/** Live-updating "N/total embedded..." line on one spot in the terminal, same
 *  spirit as the author's prior project's ingest script (`print(..., end="\r")`).
 *  Only useful when stdout is a real terminal; harmless (just one extra line)
 *  when piped to a log file. Always prints a final newline-terminated line. */
function logBatchProgress(done: number, total: number): void {
  const line = `    embedded ${done}/${total} chunk(s)...`;
  if (process.stdout.isTTY) {
    process.stdout.write(`\r${line}${done >= total ? "\n" : ""}`);
  } else if (done >= total) {
    console.log(line);
  }
}

/** Resolves EMBEDDINGS_PROVIDER plus any UI-set override into the provider
 *  that should actually run. The override only applies when the base config
 *  is already one of the two offline options — switching a hosted provider
 *  into a local one from this code path would silently start loading a
 *  ~400MB model or calling a local server nobody configured a key-less
 *  deployment for, which isn't what the UI switch is for. */
function resolveEffectiveProvider(baseProvider: string): string {
  if (baseProvider !== "local" && baseProvider !== "ollama") return baseProvider;
  return getLocalEmbeddingsVariantOverride() ?? baseProvider;
}

/** What services/ingest.ts logs and what GET /api/settings/embeddings reports
 *  as "active" — the provider that will actually run right now, accounting
 *  for any UI override on top of EMBEDDINGS_PROVIDER. */
export function getActiveEmbeddingsProvider(): string {
  const baseProvider = (process.env.EMBEDDINGS_PROVIDER || "openai").toLowerCase();
  return resolveEffectiveProvider(baseProvider);
}

export async function embedTexts(texts: string[]): Promise<Float32Array[]> {
  if (texts.length === 0) return [];
  const baseProvider = (process.env.EMBEDDINGS_PROVIDER || "openai").toLowerCase();
  const provider = resolveEffectiveProvider(baseProvider);

  if (provider === "local") {
    return embedLocalBatched(texts);
  }

  if (provider === "ollama") {
    return embedOllamaBatched(texts);
  }

  const target = resolveHttpTarget(provider);
  console.log(`    [embeddings] ${provider}/${OPENAI_EMBEDDING_MODEL} — embedding ${texts.length} chunk(s)...`);
  const results: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    results.push(...(await embedHttpBatch(batch, target)));
    logBatchProgress(results.length, texts.length);
  }
  return results;
}

export async function embedQuery(text: string): Promise<Float32Array> {
  const [vector] = await embedTexts([text]);
  return vector;
}

// ── OpenAI / Azure OpenAI (HTTP) ──────────────────────────────────────────

type EmbeddingTarget = { url: string; headers: Record<string, string> };

function resolveHttpTarget(provider: string): EmbeddingTarget {
  if (provider === "azure-openai") {
    const endpoint = process.env.AZURE_OPENAI_EMBEDDINGS_ENDPOINT;
    const key = process.env.AZURE_OPENAI_API_KEY;
    if (!endpoint || !key) {
      throw new EmbeddingError(
        "EMBEDDINGS_PROVIDER=azure-openai requires AZURE_OPENAI_EMBEDDINGS_ENDPOINT and AZURE_OPENAI_API_KEY " +
          "in server/.env (local only — never commit real values)."
      );
    }
    return { url: endpoint, headers: { "api-key": key, "Content-Type": "application/json" } };
  }

  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    throw new EmbeddingError(
      "OPENAI_API_KEY is not set. Set EMBEDDINGS_PROVIDER=local instead if you don't want to use an API key for embeddings."
    );
  }
  return {
    url: "https://api.openai.com/v1/embeddings",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  };
}

async function embedHttpBatch(batch: string[], target: EmbeddingTarget): Promise<Float32Array[]> {
  const res = await fetch(target.url, {
    method: "POST",
    headers: target.headers,
    body: JSON.stringify({ model: OPENAI_EMBEDDING_MODEL, input: batch }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new EmbeddingError(`Embeddings request failed (${res.status}): ${body.slice(0, 300)}`);
  }

  const json = (await res.json()) as {
    data: { embedding: number[]; index: number }[];
  };

  // The API returns results in the same order as the input, but we sort by
  // `index` defensively rather than assume that holds across versions.
  const sorted = [...json.data].sort((a, b) => a.index - b.index);
  return sorted.map((d) => new Float32Array(d.embedding));
}

// ── Ollama (offline, no key) — native /api/embed, e.g. qwen3-embedding:8b ──

async function embedOllamaBatched(texts: string[]): Promise<Float32Array[]> {
  const baseUrl = (process.env.EMBEDDINGS_OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/$/, "");
  const model = process.env.EMBEDDINGS_OLLAMA_MODEL || OLLAMA_EMBEDDING_MODEL;
  console.log(`    [embeddings] ollama/${model} @ ${baseUrl}`);

  const results: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += OLLAMA_BATCH_SIZE) {
    const batch = texts.slice(i, i + OLLAMA_BATCH_SIZE);
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/api/embed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, input: batch }),
      });
    } catch (err) {
      throw new EmbeddingError(
        `Could not reach Ollama at ${baseUrl} (is \`ollama serve\` running?). ` +
          `Original error: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new EmbeddingError(
        `Ollama embeddings request failed (${res.status}): ${body.slice(0, 300)}. ` +
          `Make sure the model is pulled first: \`ollama pull ${model}\`.`
      );
    }

    const json = (await res.json()) as { embeddings?: number[][] };
    if (!json.embeddings || json.embeddings.length !== batch.length) {
      throw new EmbeddingError(
        `Unexpected response shape from Ollama /api/embed — got ${json.embeddings?.length ?? 0} ` +
          `vector(s) for ${batch.length} input(s). Check the Ollama server version/logs.`
      );
    }
    results.push(...json.embeddings.map((vec) => new Float32Array(vec)));
    logBatchProgress(results.length, texts.length);
  }
  return results;
}

// ── Local (offline, no key) — BAAI/bge-base-en-v1.5 via transformers.js ──

type FeatureExtractionPipeline = (
  input: string | string[],
  options: { pooling: "cls" | "mean" | "none"; normalize: boolean }
) => Promise<{ data: Float32Array; dims: number[] }>;

let localExtractorPromise: Promise<FeatureExtractionPipeline> | null = null;

async function loadLocalPipeline(device: string): Promise<FeatureExtractionPipeline> {
  // Dynamically imported so the (fairly large) transformers.js runtime is
  // never loaded into memory unless EMBEDDINGS_PROVIDER=local is actually set.
  const { pipeline } = await import("@huggingface/transformers");
  // dtype: "q8" loads the int8-quantized ONNX weights instead of full fp32 —
  // roughly a quarter of the memory/disk footprint for a small accuracy
  // trade-off. Added after full-fp32 CPU inference of this 768-dim model
  // visibly spiked RAM on a real machine with no GPU path (see CLAUDE.md).
  return (await pipeline("feature-extraction", LOCAL_MODEL, {
    dtype: "q8",
    device: device as any,
  })) as unknown as FeatureExtractionPipeline;
}

function getLocalExtractor(): Promise<FeatureExtractionPipeline> {
  if (!localExtractorPromise) {
    // EXPERIMENTAL — unverified in this project's own testing (no GPU available
    // where this was built). "dml" (DirectML) is the realistic Windows GPU path
    // for ONNX Runtime regardless of GPU vendor (NVIDIA/AMD/Intel) — unlike
    // CUDA, which Node's ONNX binding supports far less reliably than Python's
    // PyTorch binding does. There is no PyTorch-for-Node; this is a genuinely
    // different runtime (ONNX Runtime) running the same model weights, not the
    // same GPU pipeline NCC's Python project uses.
    const requestedDevice = (process.env.EMBEDDINGS_LOCAL_DEVICE || "cpu").toLowerCase();

    localExtractorPromise = (async () => {
      if (requestedDevice !== "cpu") {
        try {
          console.log(`[embeddings] loading local model on device="${requestedDevice}"...`);
          const extractor = await loadLocalPipeline(requestedDevice);
          console.log(`[embeddings] device="${requestedDevice}" initialized OK.`);
          return extractor;
        } catch (err) {
          console.warn(
            `[embeddings] device="${requestedDevice}" failed to initialize — falling back to CPU. ` +
              `(This is the experimental part — if you expected GPU to work, this message is the actual ` +
              `reason it didn't.) Original error: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
      return loadLocalPipeline("cpu");
    })().catch((err) => {
      localExtractorPromise = null; // allow retry on next call instead of caching a failure forever
      throw new EmbeddingError(
        `Failed to load local embedding model (${LOCAL_MODEL}) on CPU too. First run needs internet to ` +
          `download model weights from Hugging Face. Original error: ${err instanceof Error ? err.message : String(err)}`
      );
    });
  }
  return localExtractorPromise;
}

/**
 * BUG FIXED HERE: this used to call `extractor(texts, ...)` once with the
 * *entire* document's chunk list, no matter how many chunks that was. ONNX
 * Runtime builds one tensor for the whole batch it's given, so a bigger file
 * (more chunks) meant a bigger single in-process inference call with no cap
 * at all — that's what was actually spiking RAM/crashing the server on
 * larger uploads (visible to the Next.js dev proxy as "socket hang up" /
 * ECONNRESET once the API process died mid-request), not chunking itself
 * (cheap, pure-JS string splitting, same cost regardless of embeddings
 * provider) and not SQLite storage (a vector is a few KB either way). Now
 * batched the same way embedOllamaBatched() already was.
 */
async function embedLocalBatched(texts: string[]): Promise<Float32Array[]> {
  const alreadyLoaded = localExtractorPromise !== null;
  if (!alreadyLoaded) {
    console.log(`    [embeddings] local/${LOCAL_MODEL} — first call this process, loading model...`);
  }
  const extractor = await getLocalExtractor();
  console.log(`    [embeddings] local/${LOCAL_MODEL} — embedding ${texts.length} chunk(s)...`);
  const t0 = Date.now();

  const vectors: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += LOCAL_BATCH_SIZE) {
    const batch = texts.slice(i, i + LOCAL_BATCH_SIZE);
    // bge models were trained/pooled with the [CLS] token (not mean pooling) —
    // matching that here keeps vectors comparable to the original Python
    // sentence-transformers output this same model produces in the NCC project.
    const output = await extractor(batch, { pooling: "cls", normalize: true });
    const hiddenSize = output.dims[output.dims.length - 1];
    for (let j = 0; j < batch.length; j++) {
      vectors.push(output.data.slice(j * hiddenSize, (j + 1) * hiddenSize));
    }
    logBatchProgress(vectors.length, texts.length);
  }
  console.log(`    [embeddings] local/${LOCAL_MODEL} — done in ${Date.now() - t0}ms`);
  return vectors;
}
