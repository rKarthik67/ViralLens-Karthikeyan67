/**
 * Chat generation — provider-agnostic streaming.
 *
 * LLM_PROVIDER env var picks "anthropic" (default, Claude) or "openai" (GPT).
 * Both branches normalize to the same `AsyncGenerator<string>` of text
 * deltas so routes/chat.ts doesn't need to know which provider is active.
 * Embeddings always use OpenAI regardless of this setting (see embeddings.ts).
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
  if (provider === "openai") {
    yield* streamOpenAI(systemPrompt, userPrompt);
  } else {
    yield* streamAnthropic(systemPrompt, userPrompt);
  }
}

async function* streamAnthropic(systemPrompt: string, userPrompt: string): AsyncGenerator<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new LLMError("ANTHROPIC_API_KEY is not set (LLM_PROVIDER=anthropic).");
  }
  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5";

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
      stream: true,
    }),
  });

  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => "");
    throw new LLMError(`Anthropic request failed (${res.status}): ${body.slice(0, 300)}`);
  }

  for await (const payload of readSSE(res.body)) {
    let event: any;
    try {
      event = JSON.parse(payload);
    } catch {
      continue;
    }
    if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
      yield event.delta.text as string;
    }
    if (event.type === "error") {
      throw new LLMError(`Anthropic stream error: ${JSON.stringify(event.error)}`);
    }
  }
}

async function* streamOpenAI(systemPrompt: string, userPrompt: string): AsyncGenerator<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new LLMError("OPENAI_API_KEY is not set (required for chat when LLM_PROVIDER=openai).");
  }
  const model = process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini";

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      stream: true,
    }),
  });

  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => "");
    throw new LLMError(`OpenAI request failed (${res.status}): ${body.slice(0, 300)}`);
  }

  for await (const payload of readSSE(res.body)) {
    if (payload === "[DONE]") break;
    let event: any;
    try {
      event = JSON.parse(payload);
    } catch {
      continue;
    }
    const delta = event.choices?.[0]?.delta?.content;
    if (delta) yield delta as string;
  }
}
