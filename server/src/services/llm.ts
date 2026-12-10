/**
 * Chat generation — provider-agnostic streaming.
 *
 * LLM_PROVIDER picks where answers come from:
 *   - "anthropic"     (default) → public api.anthropic.com, ANTHROPIC_API_KEY.
 *   - "openai"                  → public api.openai.com, OPENAI_API_KEY.
 *   - "azure-anthropic"         → Claude via your own Azure AI Foundry deployment
 *                                 (AZURE_CLAUDE_ENDPOINT + AZURE_CLAUDE_API_KEY).
 *   - "azure-openai"            → GPT via your own Azure OpenAI deployment
 *                                 (AZURE_OPENAI_CHAT_ENDPOINT + AZURE_OPENAI_API_KEY).
 *
 * The azure-* modes exist so local development can point at a company Azure
 * Foundry resource instead of a personal API key, without that endpoint URL
 * or key ever being something the public two providers need. Those values
 * live only in server/.env (gitignored) — see .env.example for the
 * placeholder-only version that's safe to commit, and README's security
 * section for how this was verified before pushing.
 *
 * All four branches normalize to the same `AsyncGenerator<string>` of text
 * deltas so routes/chat.ts never needs to know which one is active.
 * Embeddings always use OpenAI-shaped APIs regardless of this setting (see
 * embeddings.ts) — Anthropic has no embeddings endpoint.
 */

export class LLMError extends Error {}

/** Minimal SSE line reader over a fetch Response body. Yields each `data: ` payload. */
async function* readSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload) yield payload;
    }
  }
}

export async function* streamAnswer(
  systemPrompt: string,
  userPrompt: string
): AsyncGenerator<string> {
  const provider = (process.env.LLM_PROVIDER || "anthropic").toLowerCase();
  switch (provider) {
    case "openai":
      yield* streamAnthropicOrOpenAI("openai", systemPrompt, userPrompt);
      break;
    case "azure-anthropic":
      yield* streamAnthropicOrOpenAI("azure-anthropic", systemPrompt, userPrompt);
      break;
    case "azure-openai":
      yield* streamAnthropicOrOpenAI("azure-openai", systemPrompt, userPrompt);
      break;
    default:
      yield* streamAnthropicOrOpenAI("anthropic", systemPrompt, userPrompt);
  }
}

type Provider = "anthropic" | "openai" | "azure-anthropic" | "azure-openai";

function isAnthropicShaped(provider: Provider): boolean {
  return provider === "anthropic" || provider === "azure-anthropic";
}

function resolveChatTarget(provider: Provider): {
  url: string;
  headers: Record<string, string>;
  model: string;
} {
  switch (provider) {
    case "anthropic": {
      const key = process.env.ANTHROPIC_API_KEY;
      if (!key) throw new LLMError("ANTHROPIC_API_KEY is not set (LLM_PROVIDER=anthropic).");
      return {
        url: "https://api.anthropic.com/v1/messages",
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5",
      };
    }
    case "openai": {
      const key = process.env.OPENAI_API_KEY;
      if (!key) throw new LLMError("OPENAI_API_KEY is not set (LLM_PROVIDER=openai).");
      return {
        url: "https://api.openai.com/v1/chat/completions",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        model: process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini",
      };
    }
    case "azure-anthropic": {
      const endpoint = process.env.AZURE_CLAUDE_ENDPOINT;
      const key = process.env.AZURE_CLAUDE_API_KEY;
      if (!endpoint || !key) {
        throw new LLMError(
          "LLM_PROVIDER=azure-anthropic requires AZURE_CLAUDE_ENDPOINT and AZURE_CLAUDE_API_KEY in server/.env (local only)."
        );
      }
      return {
        url: endpoint,
        // Azure AI Foundry expects the Azure-style "api-key" header rather
        // than Anthropic's native "x-api-key" — sending both is harmless and
        // keeps this working if the endpoint ever fronts either style.
        headers: { "api-key": key, "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        model: process.env.AZURE_CLAUDE_MODEL || "claude-sonnet-4-5",
      };
    }
    case "azure-openai": {
      const endpoint = process.env.AZURE_OPENAI_CHAT_ENDPOINT;
      const key = process.env.AZURE_OPENAI_API_KEY;
      if (!endpoint || !key) {
        throw new LLMError(
          "LLM_PROVIDER=azure-openai requires AZURE_OPENAI_CHAT_ENDPOINT and AZURE_OPENAI_API_KEY in server/.env (local only)."
        );
      }
      return {
        url: endpoint,
        headers: { "api-key": key, "Content-Type": "application/json" },
        model: process.env.AZURE_OPENAI_DEPLOYMENT || "gpt-4o-mini",
      };
    }
  }
}

async function* streamAnthropicOrOpenAI(
  provider: Provider,
  systemPrompt: string,
  userPrompt: string
): AsyncGenerator<string> {
  const target = resolveChatTarget(provider);
  const anthropicShaped = isAnthropicShaped(provider);

  const body = anthropicShaped
    ? {
        model: target.model,
        max_tokens: 1024,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
        stream: true,
      }
    : {
        model: target.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        stream: true,
      };

  const res = await fetch(target.url, { method: "POST", headers: target.headers, body: JSON.stringify(body) });

  if (!res.ok || !res.body) {
    const errBody = await res.text().catch(() => "");
    throw new LLMError(`${provider} request failed (${res.status}): ${errBody.slice(0, 300)}`);
  }

  for await (const payload of readSSE(res.body)) {
    if (payload === "[DONE]") break;
    let event: any;
    try {
      event = JSON.parse(payload);
    } catch {
      continue;
    }

    if (anthropicShaped) {
      if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
        yield event.delta.text as string;
      }
      if (event.type === "error") {
        throw new LLMError(`${provider} stream error: ${JSON.stringify(event.error)}`);
      }
    } else {
      const delta = event.choices?.[0]?.delta?.content;
      if (delta) yield delta as string;
    }
  }
}
