/**
 * Bounds what may be placed inside an OpenAI prompt — Milestone 33.
 *
 * A vendor-limit concern, and therefore infrastructure rather than domain: the
 * same reasoning that keeps `MAX_INPUTS_PER_REQUEST` inside
 * `openai-tool-embedder.ts` rather than in a module's domain layer. Nothing
 * here encodes a business rule; it encodes how much a model will accept and
 * how much is worth sending it.
 *
 * Milestone 33's transport caps (`MAX_TOOL_EXECUTION_RESPONSE_BYTES` and
 * friends) already bound what this process will *buffer*. This bounds a
 * different resource: what is *sent*, and therefore billed and reasoned over.
 * Neither substitutes for the other — a cap sized to protect memory is far too
 * loose to protect a context window, and a cap tight enough for a context
 * window would refuse OpenAPI documents that are perfectly legitimate.
 */

/**
 * The ceiling on one variable-sized prompt payload.
 *
 * Derived from the default model's context window rather than picked. The rest
 * of a response-generation prompt is already bounded: the system prompt is
 * about 1 KB, `userMessage` is capped at 4 000 characters by the send-message
 * DTO, and `conversationContext` is capped at MAX_CONVERSATION_CONTEXT_MESSAGES
 * (20) — so roughly 87 KB worst case. Adding 128 KB puts the whole prompt near
 * 215 KB, which at the 3-3.5 characters per token that dense JSON runs to is
 * about 62-72k tokens: comfortably inside `gpt-4o-mini`'s 128k window with the
 * full 16 384-token output still available.
 *
 * That headroom is the point. Before this bound an oversized tool result
 * produced a `context_length_exceeded` 400 from OpenAI, which the SDK does not
 * retry — so the turn silently collapsed to the fallback message. The failure
 * is now structurally unreachable.
 *
 * The stronger argument is quality, not cost. 128 KB is on the order of one to
 * three thousand typical business records; a model asked to summarise five
 * thousand rows in a few sentences answers *worse* than one given a thousand.
 * The bound sits where more data stops improving the answer.
 *
 * `OPENAI_MODEL` is configurable and this is justified against its default. A
 * deployment moving to a materially smaller context window should revisit it.
 */
export const MAX_PROMPT_PAYLOAD_BYTES = 128 * 1024;

/**
 * The property a non-structural truncation leaves behind. Deliberately an
 * obvious, non-business name: it appears in a prompt, and the model must read
 * it as machinery rather than as data.
 */
export const TRUNCATED_PREVIEW_KEY = "__truncatedPreview";

export type BoundedPromptPayload = {
  /** Safe to embed: always serializes to valid JSON within the ceiling. */
  value: unknown;
  truncated: boolean;
  /** How many array elements were dropped. Zero when nothing structural could be. */
  omittedItems: number;
};

const serializedBytes = (value: unknown): number => {
  const json = JSON.stringify(value);

  return json === undefined ? 0 : Buffer.byteLength(json, "utf8");
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The largest prefix length that still fits, by binary search.
 *
 * Search rather than a shrink loop because the input may be megabytes: this
 * costs about log2(n) serializations instead of one per dropped element. It
 * relies on a longer prefix never serializing smaller, which holds for JSON
 * arrays.
 */
const fittingPrefixLength = (rebuild: (length: number) => unknown, total: number, maxBytes: number): number => {
  let low = 0;
  let high = total;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if (serializedBytes(rebuild(middle)) <= maxBytes) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return low;
};

/**
 * The last resort, for a value with no array to shorten — a single enormous
 * string or a deep object.
 *
 * The serialized form is sliced as a **string value**, never spliced into the
 * payload as raw JSON: `JSON.stringify` re-escapes the slice, so the result is
 * always well-formed even when the cut lands mid-escape or splits a surrogate
 * pair. Slicing serialized JSON *in place* would produce a payload that no
 * longer parses, which is the one failure mode this whole function exists to
 * avoid.
 *
 * The verify-and-halve loop is needed because escaping can expand a slice —
 * one control character becomes six bytes — so a character count is not a byte
 * count.
 */
const previewOf = (value: unknown, maxBytes: number): Record<string, unknown> => {
  const json = JSON.stringify(value) ?? "";
  let slice = json.slice(0, Math.floor(maxBytes / 2));
  let preview: Record<string, unknown> = { [TRUNCATED_PREVIEW_KEY]: slice };

  while (slice.length > 0 && serializedBytes(preview) > maxBytes) {
    slice = slice.slice(0, Math.floor(slice.length / 2));
    preview = { [TRUNCATED_PREVIEW_KEY]: slice };
  }

  return preview;
};

/**
 * Shrinks a value until its JSON fits `maxBytes`, structurally wherever it can.
 *
 * Three cases, in order of how faithfully they preserve meaning:
 *
 *  1. An array — the overwhelmingly common REST result — keeps a prefix. Rows
 *     are dropped whole, so every row that survives is intact and the number
 *     dropped is reportable.
 *  2. An object keeps its shape and shortens its array-valued properties,
 *     largest first, so one huge collection cannot starve the smaller ones
 *     beside it. This is the `{ data: [...] }` / `{ items: [...] }` shape, and
 *     also the report narrative's four sections.
 *  3. Anything else falls back to a marked string preview.
 *
 * Truncation is never silent: the caller is handed `truncated` and
 * `omittedItems` to put in the prompt, because a model that cannot tell a
 * partial result from a whole one will state totals and "all"/"none" claims
 * over data it was never shown.
 */
export const boundPromptPayload = (
  value: unknown,
  maxBytes: number = MAX_PROMPT_PAYLOAD_BYTES
): BoundedPromptPayload => {
  if (serializedBytes(value) <= maxBytes) {
    return { value, truncated: false, omittedItems: 0 };
  }

  if (Array.isArray(value)) {
    const keep = fittingPrefixLength((length) => value.slice(0, length), value.length, maxBytes);

    return { value: value.slice(0, keep), truncated: true, omittedItems: value.length - keep };
  }

  if (isPlainObject(value)) {
    const working: Record<string, unknown> = { ...value };
    const arrayKeys = Object.keys(working)
      .filter((key) => Array.isArray(working[key]))
      .sort((left, right) => (working[right] as unknown[]).length - (working[left] as unknown[]).length);

    let omittedItems = 0;

    for (const key of arrayKeys) {
      if (serializedBytes(working) <= maxBytes) {
        break;
      }

      const items = working[key] as unknown[];
      const keep = fittingPrefixLength(
        (length) => ({ ...working, [key]: items.slice(0, length) }),
        items.length,
        maxBytes
      );

      working[key] = items.slice(0, keep);
      omittedItems += items.length - keep;
    }

    if (serializedBytes(working) <= maxBytes) {
      return { value: working, truncated: true, omittedItems };
    }
  }

  return { value: previewOf(value, maxBytes), truncated: true, omittedItems: 0 };
};
