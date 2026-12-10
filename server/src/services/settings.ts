import { db } from "../db";

/**
 * Lets the UI switch which *offline* embeddings backend is active, without a
 * server restart or editing server/.env. Deliberately scoped to just the two
 * no-API-key options (see embeddings.ts) — a hosted provider (openai /
 * azure-openai) is still only configured via EMBEDDINGS_PROVIDER in
 * server/.env, since that one needs a real key and isn't something you'd
 * casually toggle from the UI.
 *
 * Stored as a single row in the `settings` key/value table so the choice
 * survives a server restart (a plain in-memory variable wouldn't).
 */
export type LocalEmbeddingsVariant = "local" | "ollama";

const SETTINGS_KEY = "local_embeddings_variant";

function isValidVariant(value: unknown): value is LocalEmbeddingsVariant {
  return value === "local" || value === "ollama";
}

/** Returns the stored override, or null if the UI has never set one yet
 *  (in which case EMBEDDINGS_PROVIDER from server/.env is still the answer). */
export function getLocalEmbeddingsVariantOverride(): LocalEmbeddingsVariant | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(SETTINGS_KEY) as
    | { value: string }
    | undefined;
  return row && isValidVariant(row.value) ? row.value : null;
}

export function setLocalEmbeddingsVariantOverride(variant: LocalEmbeddingsVariant): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(SETTINGS_KEY, variant);
}
