import { z } from "zod";

/**
 * Milestone 24 — embedding configuration for Hybrid Tool Search.
 *
 * Declared here rather than inline in `config/env.ts` so it can be validated in
 * tests without importing the environment module, which exits the process on
 * invalid configuration — the same reason `config/queue.ts` exists.
 */
export const DEFAULT_OPENAI_EMBEDDING_MODEL = "text-embedding-3-small";

/**
 * 256 dimensions of `text-embedding-3-small`, requested through the OpenAI
 * `dimensions` parameter. The v3 embedding models are trained so a shortened
 * vector degrades gracefully, and the corpus here is a few hundred short API
 * operation descriptions per application — well within what 256 dimensions
 * separates.
 *
 * Size is the real driver. Vectors are read on every SINGLE_TOOL chat turn, so
 * the stored blob has to stay small: at 1536 dimensions a 100-tool application
 * would carry ~600KB of Float32 (and several times that if it were stored as
 * JSON numbers); at 256 it is ~100KB of base64.
 *
 * The bound is the largest vector any current OpenAI embedding model produces,
 * so a typo cannot configure a dimension count no model can serve.
 */
export const DEFAULT_OPENAI_EMBEDDING_DIMENSIONS = 256;

export const MAX_OPENAI_EMBEDDING_DIMENSIONS = 3072;

export const embeddingDimensionsSchema = z.coerce
  .number()
  .int("OPENAI_EMBEDDING_DIMENSIONS must be a whole number")
  .min(1, "OPENAI_EMBEDDING_DIMENSIONS must be at least 1")
  .max(
    MAX_OPENAI_EMBEDDING_DIMENSIONS,
    `OPENAI_EMBEDDING_DIMENSIONS must not exceed ${MAX_OPENAI_EMBEDDING_DIMENSIONS}`
  )
  .default(DEFAULT_OPENAI_EMBEDDING_DIMENSIONS);

export const embeddingModelSchema = z.string().trim().min(1).default(DEFAULT_OPENAI_EMBEDDING_MODEL);
