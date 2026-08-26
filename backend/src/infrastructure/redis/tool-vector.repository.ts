import type {
  ToolVectorRepository,
  ToolVectorSet
} from "../../modules/ai/tools/domain/repository/tool-vector.repository.js";

/**
 * Milestone 24 — tool embeddings, stored beside the tool set rather than inside
 * it.
 *
 * The key is deliberately separate from Milestone 9/10's
 * `tools:<applicationId>`: the `GeneratedTool` metadata shape is frozen, and
 * that key is read on *every* tool execution, where dragging hundreds of
 * kilobytes of float data through `JSON.parse` would be pure cost for a path
 * that never looks at a vector.
 *
 * The same narrow structural client the other Redis repositories use — no new
 * command surface, no RediSearch, no Redis version floor (Milestone 24
 * decision 1).
 */
const TOOL_VECTORS_KEY_PREFIX = "tool-vectors:";

export interface ToolVectorRedisClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
  del(key: string): Promise<unknown>;
}

/** Wire format. Vectors are base64 rather than JSON numbers: ~4 bytes per dimension instead of ~15. */
type StoredVectorSet = {
  model: string;
  dimensions: number;
  vectors: Record<string, string>;
};

const BYTES_PER_FLOAT = 4;

/**
 * Explicit little-endian encoding rather than a raw `Buffer.from(float32Array)`
 * view, which would inherit the writing host's byte order — a set written on
 * one architecture and read on another would decode as noise, and noise in a
 * similarity score has no symptom other than bad answers.
 */
const encodeVector = (vector: Float32Array): string => {
  const buffer = Buffer.allocUnsafe(vector.length * BYTES_PER_FLOAT);

  for (let index = 0; index < vector.length; index += 1) {
    buffer.writeFloatLE(vector[index]!, index * BYTES_PER_FLOAT);
  }

  return buffer.toString("base64");
};

/** Returns null for anything that is not exactly `dimensions` finite floats. */
const decodeVector = (encoded: string, dimensions: number): Float32Array | null => {
  const buffer = Buffer.from(encoded, "base64");

  if (buffer.length !== dimensions * BYTES_PER_FLOAT) {
    return null;
  }

  const vector = new Float32Array(dimensions);

  for (let index = 0; index < dimensions; index += 1) {
    const value = buffer.readFloatLE(index * BYTES_PER_FLOAT);

    if (!Number.isFinite(value)) {
      return null;
    }

    vector[index] = value;
  }

  return vector;
};

export class RedisToolVectorRepository implements ToolVectorRepository {
  public constructor(private readonly redisClient: ToolVectorRedisClient) {}

  /**
   * A blob that is missing, unparseable, or structurally wrong reads as `null`
   * — "this application has no usable vectors" — which the caller already
   * handles by ranking on keywords alone and scheduling a backfill. Corruption
   * therefore self-heals instead of raising on a chat turn.
   *
   * Individual vectors that fail to decode are dropped rather than failing the
   * whole set: the surviving tools still rank, and the join in
   * `rankToolIdsBySimilarity` treats a missing vector as keyword-only.
   */
  public async get(applicationId: string): Promise<ToolVectorSet | null> {
    const raw = await this.redisClient.get(this.key(applicationId));

    if (!raw) {
      return null;
    }

    let stored: StoredVectorSet;

    try {
      stored = JSON.parse(raw) as StoredVectorSet;
    } catch {
      return null;
    }

    if (
      typeof stored?.model !== "string" ||
      !Number.isInteger(stored?.dimensions) ||
      stored.dimensions <= 0 ||
      typeof stored?.vectors !== "object" ||
      stored.vectors === null
    ) {
      return null;
    }

    const vectors = new Map<string, Float32Array>();

    for (const [toolId, encoded] of Object.entries(stored.vectors)) {
      if (typeof encoded !== "string") {
        continue;
      }

      const vector = decodeVector(encoded, stored.dimensions);

      if (vector) {
        vectors.set(toolId, vector);
      }
    }

    return { model: stored.model, dimensions: stored.dimensions, vectors };
  }

  /** Full-set replacement, matching how the tool set itself is stored. */
  public async save(applicationId: string, vectorSet: ToolVectorSet): Promise<void> {
    const vectors: Record<string, string> = {};

    for (const [toolId, vector] of vectorSet.vectors) {
      vectors[toolId] = encodeVector(vector);
    }

    const stored: StoredVectorSet = {
      model: vectorSet.model,
      dimensions: vectorSet.dimensions,
      vectors
    };

    await this.redisClient.set(this.key(applicationId), JSON.stringify(stored));
  }

  public async removeByApplication(applicationId: string): Promise<void> {
    await this.redisClient.del(this.key(applicationId));
  }

  private key(applicationId: string): string {
    return `${TOOL_VECTORS_KEY_PREFIX}${applicationId}`;
  }
}
