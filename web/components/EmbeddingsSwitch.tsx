"use client";

import { useEffect, useState } from "react";
import { api, type EmbeddingsSettings } from "@/lib/api";

/**
 * Lets the UI switch which offline embeddings backend is active — the local
 * built-in model (BAAI/bge-base-en-v1.5) vs. a local Ollama model — without
 * restarting the server. Renders nothing if EMBEDDINGS_PROVIDER in
 * server/.env is a hosted provider (openai/azure-openai): that one needs a
 * real API key either way, so there's nothing to switch between.
 */
export default function EmbeddingsSwitch() {
  const [settings, setSettings] = useState<EmbeddingsSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getEmbeddingsSettings()
      .then(setSettings)
      .catch(() => setSettings(null));
  }, []);

  if (!settings || !settings.switchable) return null;

  async function choose(variant: "local" | "ollama") {
    if (!settings || variant === settings.active || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.setEmbeddingsVariant(variant);
      setSettings((prev) => (prev ? { ...prev, active: res.active } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to switch.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="px-4 pb-3">
      <p className="mb-1.5 text-xs text-paper/40">Offline embeddings model</p>
      <div className="flex gap-1.5">
        {settings.options.map((opt) => (
          <button
            key={opt.id}
            onClick={() => choose(opt.id)}
            disabled={saving}
            title={opt.model}
            className={`flex-1 truncate rounded border px-2 py-1.5 text-xs transition-colors disabled:opacity-50 ${
              settings.active === opt.id
                ? "border-amber bg-amber/10 text-amber"
                : "border-paper/20 text-paper/60 hover:border-paper/40"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
      {error ? (
        <p className="mt-1.5 text-xs text-rust">{error}</p>
      ) : (
        <p className="mt-1.5 text-xs text-paper/30">
          Applies to new uploads only — re-upload existing documents to match.
        </p>
      )}
    </div>
  );
}
