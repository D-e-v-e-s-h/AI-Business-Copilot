import type { ActivityLogMetadata, ActivityLogMetadataValue } from "../entities/activity-log.entity.js";

/**
 * Milestone 20 decision D4: activity-log metadata must contain only safe,
 * bounded operational context — never credentials, tokens, raw API responses,
 * message content, or request bodies.
 *
 * The primary control is the call site: every trigger passes an explicit,
 * hand-picked object (field *names*, counts, identifiers, enum values). This
 * service is the enforcement layer behind it, so a future call site cannot
 * widen what reaches Firestore by accident:
 *
 *   - only primitives and string arrays survive; objects, nested arrays,
 *     functions, Dates, Buffers and symbols are dropped. A raw API response or a
 *     credentials bag is an object, so it cannot pass at all.
 *   - keys whose name suggests a secret are dropped regardless of value.
 *   - everything is bounded: key count, string length, array length.
 *
 * Dropping rather than throwing is deliberate. Sanitization runs inside the
 * best-effort logging path (decision D5), so raising here would turn a metadata
 * mistake into noise on a business operation that already succeeded.
 */

export const MAX_ACTIVITY_METADATA_KEYS = 12;
export const MAX_ACTIVITY_METADATA_STRING_LENGTH = 200;
export const MAX_ACTIVITY_METADATA_ARRAY_LENGTH = 20;

/**
 * Defence in depth against a key that carries a secret. Deliberately does *not*
 * match a bare "auth", which would also swallow legitimate operational context
 * such as `authenticationType` (an enum naming the scheme, never the secret) —
 * an over-broad pattern that silently eats safe fields teaches call sites to
 * work around it.
 */
const SENSITIVE_KEY_PATTERN =
  /(credential|token|secret|password|passphrase|authorization|api[-_]?key|apikey|access[-_]?key|bearer|cookie|session|signature|private[-_]?key)/i;

const truncate = (value: string): string =>
  value.length > MAX_ACTIVITY_METADATA_STRING_LENGTH ? value.slice(0, MAX_ACTIVITY_METADATA_STRING_LENGTH) : value;

/** Returns the safe form of a value, or `undefined` when it must be dropped. */
const sanitizeValue = (value: unknown): ActivityLogMetadataValue | undefined => {
  if (value === null) {
    return null;
  }

  if (typeof value === "string") {
    return truncate(value);
  }

  // NaN and ±Infinity are excluded: Firestore rejects them, and a metric that
  // is not a real number tells a reader nothing.
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }

  if (typeof value === "boolean") {
    return value;
  }

  if (Array.isArray(value)) {
    // String arrays only — this is what carries "which fields were updated" and
    // "which sections were produced". A mixed or nested array is dropped whole
    // rather than silently filtered, so a caller never sees a partial list it
    // believes is complete.
    if (!value.every((entry): entry is string => typeof entry === "string")) {
      return undefined;
    }

    return value.slice(0, MAX_ACTIVITY_METADATA_ARRAY_LENGTH).map(truncate);
  }

  return undefined;
};

export const sanitizeActivityMetadata = (metadata: Record<string, unknown> | undefined): ActivityLogMetadata => {
  if (!metadata) {
    return {};
  }

  const sanitized: ActivityLogMetadata = {};

  for (const [key, value] of Object.entries(metadata)) {
    if (Object.keys(sanitized).length >= MAX_ACTIVITY_METADATA_KEYS) {
      break;
    }

    if (!key || SENSITIVE_KEY_PATTERN.test(key)) {
      continue;
    }

    const safeValue = sanitizeValue(value);

    if (safeValue !== undefined) {
      sanitized[key] = safeValue;
    }
  }

  return sanitized;
};
