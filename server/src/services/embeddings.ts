/**
 * Embeddings — OpenAI text-embedding-3-small (1536 dims) by default.
 *
 * Anthropic has no embeddings endpoint, so embeddings always go through an
 * OpenAI-shaped API regardless of which provider generates chat answers.
 *
 * Two ways to configure where that API call actually goes, picked by
 * EMBEDDINGS_PROVIDER:
 *   - "openai" (default)      → public api.openai.com, OPENAI_API_KEY, Bearer auth.
 *   - "azure-openai"          → your own Azure AI Foundry / Azure OpenAI deployment,
 *                                via AZURE_OPENAI_EMBEDDINGS_ENDPOINT + AZURE_OPENAI_API_KEY
 *                                (api-key header, not Bearer — that's the Azure convention).
 *
 * Why this exists: during development this ran against a company Azure
 * Foundry deployment rather than a personal OpenAI key. Those endpoint URLs
 * and keys live ONLY in server/.env, which is gitignored (see .env.example —
 * it ships with placeholders, never real values). Anyone else running this
 * repo just sets OPENAI_API_KEY and ignores the AZURE_* block entirely.
 */

const EMBEDDING_MODEL = "text-embedding-3-small";
const BATCH_SIZE = 96; // stay comfortably under OpenAI's per-request item limit

export class EmbeddingError extends Error {}

type EmbeddingTarget = { url: string; headers: Record<string, string> };

function resolveTarget(): EmbeddingTarget {
  const provider = (process.env.EMBEDDINGS_PROVIDER || "openai").toLowerCase();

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
      "OPENAI_API_KEY is not set. Embeddings require an OpenAI-shaped key even if you're using Claude for chat answers."
    );
  }
  return {
    url: "https://api.openai.com/v1/embeddings",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  };
}

export async function embedTexts(texts: string[]): Promise<Float32Array[]> {
  if (texts.length === 0) return [];
  const target = resolveTarget();

  const results: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const vectors = await embedBatch(batch, target);
    results.push(...vectors);
  }
  return results;
}

async function embedBatch(batch: string[], target: EmbeddingTarget): Promise<Float32Array[]> {
  const res = await fetch(target.url, {
    method: "POST",
    headers: target.headers,
    body: JSON.stringify({ model: EMBEDDING_MODEL, input: batch }),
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

export async function embedQuery(text: string): Promise<Float32Array> {
  const [vector] = await embedTexts([text]);
  return vector;
}
