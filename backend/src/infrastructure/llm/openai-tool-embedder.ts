import type { CancellationOptions } from "../../shared/types/cancellation.js";

import type { ToolEmbedder } from "../../modules/ai/tools/domain/ports/tool-embedder.js";

/**
 * Narrow structural interface over the `openai` SDK's embeddings call — mirrors
 * the `ChatCompletionsClient` pattern in `openai-language-model.ts`, so tests
 * can inject a fake without importing `openai` or `config/env.ts`.
 */
export interface EmbeddingsClient {
  embeddings: {
    create(
      params: {
        model: string;
        input: string[];
        dimensions?: number;
      },
      /** Milestone 37 — cancellation only; the M33 timeout/retries stay on the client. */
      options?: { signal?: AbortSignal }
    ): Promise<{ data: Array<{ index: number; embedding: number[] }> }>;
  };
}

/**
 * How many texts go in one request.
 *
 * One Swagger document can yield hundreds of tools, and a single request
 * carrying all of them risks the API's per-request input limits. Chunking keeps
 * each request bounded regardless of document size; the chunks are issued
 * sequentially rather than concurrently, because this runs inside a background
 * backfill or a queue worker where a burst of parallel requests would buy
 * nothing but rate-limit pressure.
 */
const MAX_INPUTS_PER_REQUEST = 96;

export class OpenAiToolEmbedder implements ToolEmbedder {
  public constructor(
    private readonly client: EmbeddingsClient,
    public readonly model: string,
    public readonly dimensions: number
  ) {}

  public async embed(texts: readonly string[], options?: CancellationOptions): Promise<Float32Array[]> {
    if (texts.length === 0) {
      return [];
    }

    const vectors: Float32Array[] = [];

    for (let offset = 0; offset < texts.length; offset += MAX_INPUTS_PER_REQUEST) {
      vectors.push(...(await this.embedChunk(texts.slice(offset, offset + MAX_INPUTS_PER_REQUEST), options)));
    }

    return vectors;
  }

  /**
   * Rejects rather than returning a short or misaligned result. Callers treat a
   * rejection as "vector ranking is unavailable", which is safe; silently
   * returning fewer vectors than texts would instead pair vectors with the
   * wrong tools, which is not.
   */
  private async embedChunk(texts: string[], options?: CancellationOptions): Promise<Float32Array[]> {
    const response = await this.client.embeddings.create(
      {
        model: this.model,
        input: texts,
        dimensions: this.dimensions
      },
      options?.signal ? { signal: options.signal } : undefined
    );

    const data = response?.data;

    if (!Array.isArray(data) || data.length !== texts.length) {
      throw new Error("OpenAI returned an unexpected number of embeddings.");
    }

    // The API documents `index` as the position of the input each embedding
    // corresponds to; sorting by it rather than trusting array order is what
    // guarantees a vector is never attached to the wrong tool.
    const ordered = [...data].sort((left, right) => left.index - right.index);

    return ordered.map((entry, position) => {
      if (entry.index !== position || !Array.isArray(entry.embedding) || entry.embedding.length !== this.dimensions) {
        throw new Error("OpenAI returned a malformed embedding.");
      }

      return Float32Array.from(entry.embedding);
    });
  }
}
