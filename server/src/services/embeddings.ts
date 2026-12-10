/**
 * Embeddings — three interchangeable providers, picked by EMBEDDINGS_PROVIDER:
 *
 *   - "openai" (default)  → public api.openai.com, OPENAI_API_KEY, text-embedding-3-small (1536 dims).
 *   - "azure-openai"      → your own Azure AI Foundry / Azure OpenAI deployment, via
 *                           AZURE_OPENAI_EMBEDDINGS_ENDPOINT + AZURE_OPENAI_API_KEY (api-key header).
 *   - "local"             → BAAI/bge-base-en-v1.5 (768 dims) running fully offline via
 *                           @huggingface/transformers (the JS/ONNX port of the same model family
 *                           used by Python's sentence-transformers). No API key, no per-call cost.
 *                           This is the exact embedding model from the author's prior RAG project
 *                           (see CLAUDE.md) — added so local dev/testing doesn't need any key at
 *                           all for this step. First call downloads ~400MB of model weights from
 *                           Hugging Face and caches them under server/.cache — that download needs
 *                           internet once; after that it's fully offline.
 *
 * Anthropic has no embeddings endpoint, so embeddings are always one of the three above
 * regardless of which provider generates chat answers (see llm.ts).
 *
 * IMPORTANT: the three providers produce vectors of different dimensions (1536 for OpenAI,
 * 768 for local/bge). Cosine similarity between a query and a chunk only makes sense if both
 * were embedded by the same provider. Switching EMBEDDINGS_PROVIDER after documents already
 * exist does NOT re-embed them — re-upload existing documents after switching, or retrieval
 * scores will be silently meaningless (not an error, just wrong).
 */

const OPENAI_EMBEDDING_MODEL = "text-embedding-3-small";
const LOCAL_MODEL = "Xenova/bge-base-en-v1.5"; // ONNX port of BAAI/bge-base-en-v1.5
const BATCH_SIZE = 96; // stay comfortably under OpenAI's per-request item limit

export class EmbeddingError extends Error {}

export async function embedTexts(texts: string[]): Promise<Float32Array[]> {
  if (texts.length === 0) return [];
  const provider = (process.env.EMBEDDINGS_PROVIDER || "openai").toLowerCase();

  if (provider === "local") {
    return embedLocalBatched(texts);
  }

  const target = resolveHttpTarget(provider);
  const results: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    results.push(...(await embedHttpBatch(batch, target)));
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

// ── Local (offline, no key) — BAAI/bge-base-en-v1.5 via transformers.js ──

type FeatureExtractionPipeline = (
  input: string | string[],
  options: { pooling: "cls" | "mean" | "none"; normalize: boolean }
) => Promise<{ data: Float32Array; dims: number[] }>;

let localExtractorPromise: Promise<FeatureExtractionPipeline> | null = null;

function getLocalExtractor(): Promise<FeatureExtractionPipeline> {
  if (!localExtractorPromise) {
    localExtractorPromise = (async () => {
      // Dynamically imported so the (fairly large) transformers.js runtime is
      // never loaded into memory unless EMBEDDINGS_PROVIDER=local is actually set.
      const { pipeline } = await import("@huggingface/transformers");
      // dtype: "q8" loads the int8-quantized ONNX weights instead of full fp32 —
      // roughly a quarter of the memory/disk footprint for a small accuracy
      // trade-off. Without a GPU, full fp32 CPU inference of a 768-dim model
      // is heavy enough to be noticeable on a laptop; this was added after it
      // visibly spiked RAM on a real machine during testing (see CLAUDE.md).
      return (await pipeline("feature-extraction", LOCAL_MODEL, {
        dtype: "q8",
      })) as unknown as FeatureExtractionPipeline;
    })().catch((err) => {
      localExtractorPromise = null; // allow retry on next call instead of caching a failure forever
      throw new EmbeddingError(
        `Failed to load local embedding model (${LOCAL_MODEL}). First run needs internet to download ` +
          `model weights from Hugging Face. Original error: ${err instanceof Error ? err.message : String(err)}`
      );
    });
  }
  return localExtractorPromise;
}

async function embedLocalBatched(texts: string[]): Promise<Float32Array[]> {
  const extractor = await getLocalExtractor();
  // bge models were trained/pooled with the [CLS] token (not mean pooling) —
  // matching that here keeps vectors comparable to the original Python
  // sentence-transformers output this same model produces in the NCC project.
  const output = await extractor(texts, { pooling: "cls", normalize: true });
  const hiddenSize = output.dims[output.dims.length - 1];

  const vectors: Float32Array[] = [];
  for (let i = 0; i < texts.length; i++) {
    vectors.push(output.data.slice(i * hiddenSize, (i + 1) * hiddenSize));
  }
  return vectors;
}
