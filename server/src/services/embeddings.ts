/**
 * Embeddings — OpenAI text-embedding-3-small (1536 dims).
 *
 * Anthropic has no embeddings endpoint, so we use OpenAI for this step
 * regardless of which provider generates chat answers (see llm.ts). This is
 * a deliberate two-provider split, not an oversight — documented in README.
 */

const EMBEDDING_MODEL = "text-embedding-3-small";
const BATCH_SIZE = 96; // stay comfortably under OpenAI's per-request item limit

export class EmbeddingError extends Error {}

export async function embedTexts(texts: string[]): Promise<Float32Array[]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new EmbeddingError(
      "OPENAI_API_KEY is not set. Embeddings require an OpenAI key even if you're using Claude for chat answers."
    );
  }
  if (texts.length === 0) return [];

  const results: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const vectors = await embedBatch(batch, apiKey);
    results.push(...vectors);
  }
  return results;
}

async function embedBatch(batch: string[], apiKey: string): Promise<Float32Array[]> {
  const res = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: EMBEDDING_MODEL, input: batch }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new EmbeddingError(`OpenAI embeddings request failed (${res.status}): ${body.slice(0, 300)}`);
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
