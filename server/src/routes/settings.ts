import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { getActiveEmbeddingsProvider } from "../services/embeddings";
import {
  getLocalEmbeddingsVariantOverride,
  setLocalEmbeddingsVariantOverride,
  LocalEmbeddingsVariant,
} from "../services/settings";

const router = Router();
router.use(requireAuth);

// Deliberately global (see db/index.ts's settings table comment), not scoped
// to req.userId — any signed-in user can flip this for the whole server.
// Fine for a 48-hour take-home with one tester; a real multi-tenant product
// would need to decide whether this is an admin-only control instead.
const OFFLINE_OPTIONS: { id: LocalEmbeddingsVariant; label: string; model: string }[] = [
  {
    id: "local",
    label: "Built-in (no setup)",
    model: "BAAI/bge-base-en-v1.5 via @huggingface/transformers, 768-dim",
  },
  {
    id: "ollama",
    label: "Ollama",
    model: `${process.env.EMBEDDINGS_OLLAMA_MODEL || "qwen3-embedding:8b"} via local Ollama server`,
  },
];

router.get("/embeddings", (_req, res) => {
  const baseProvider = (process.env.EMBEDDINGS_PROVIDER || "openai").toLowerCase();
  const switchable = baseProvider === "local" || baseProvider === "ollama";

  res.json({
    baseProvider,
    switchable,
    active: getActiveEmbeddingsProvider(),
    options: switchable ? OFFLINE_OPTIONS : [],
  });
});

router.put("/embeddings", (req, res) => {
  const baseProvider = (process.env.EMBEDDINGS_PROVIDER || "openai").toLowerCase();
  if (baseProvider !== "local" && baseProvider !== "ollama") {
    return res.status(400).json({
      error:
        `EMBEDDINGS_PROVIDER is "${baseProvider}" in server/.env — this switch only applies when ` +
        `it's set to "local" or "ollama" (a hosted provider needs its own real API key either way).`,
    });
  }

  const { variant } = (req.body || {}) as { variant?: string };
  if (variant !== "local" && variant !== "ollama") {
    return res.status(400).json({ error: `"variant" must be "local" or "ollama".` });
  }

  setLocalEmbeddingsVariantOverride(variant);
  res.json({ active: variant });
});

export default router;
