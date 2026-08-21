import { createHash } from "node:crypto";

const canonicalize = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }

  if (value !== null && typeof value === "object") {
    const sortedEntries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entryValue]) => [key, canonicalize(entryValue)] as const);

    return Object.fromEntries(sortedEntries);
  }

  return value;
};

/**
 * Deterministic SHA-256 hash of an OpenAPI document's content, independent of key
 * ordering in the source JSON — used to detect whether a Swagger/OpenAPI document
 * has changed (PROJECT_CONTEXT.md Chapter 4: Integration.swaggerHash).
 */
export const computeSwaggerHash = (document: unknown): string =>
  createHash("sha256").update(JSON.stringify(canonicalize(document))).digest("hex");
