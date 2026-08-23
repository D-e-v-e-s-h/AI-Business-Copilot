/**
 * Deterministic resolution of `sectionFieldMapping` paths against a raw customer
 * API response. Nothing here guesses: it only follows the paths the owner
 * explicitly configured.
 *
 * The row collection is located from the two configured paths themselves, via
 * their longest common prefix — which is exactly how the architecture's two
 * documented examples behave:
 *
 *   response `[{ month, total_sales }]`          + "month" / "total_sales"
 *     → common prefix []              → the response root is the row array
 *
 *   response `{ data: [{ month, total_sales }] }` + "data.month" / "data.total_sales"
 *     → common prefix ["data"]        → response.data is the row array
 *
 * Deriving the collection this way guarantees both configured fields are read
 * from the *same* row, which a pair of independently resolved paths could not.
 */

export type FieldPathFailure = { ok: false; reason: string };

export type RowsResolution =
  | { ok: true; rows: unknown[]; suffixes: [string[], string[]] }
  | FieldPathFailure;

const splitPath = (path: string): string[] => path.split(".");

const commonPrefixLength = (a: readonly string[], b: readonly string[]): number => {
  let length = 0;

  while (length < a.length && length < b.length && a[length] === b[length]) {
    length += 1;
  }

  return length;
};

const readProperty = (source: unknown, segment: string): unknown => {
  if (source === null || typeof source !== "object" || Array.isArray(source)) {
    return undefined;
  }

  return (source as Record<string, unknown>)[segment];
};

/**
 * Walks `path` from `root`, returning the value at the end or `undefined` if any
 * segment is missing or lands on a non-object.
 */
export const resolvePath = (root: unknown, path: readonly string[]): unknown =>
  path.reduce<unknown>((current, segment) => (current === undefined ? undefined : readProperty(current, segment)), root);

/**
 * Locates the row array shared by two configured field paths and returns the
 * per-row suffix of each. Both paths must keep at least one segment after the
 * shared prefix, otherwise one of them would name the row itself rather than a
 * field on it.
 */
export const resolveRows = (response: unknown, firstPath: string, secondPath: string): RowsResolution => {
  const first = splitPath(firstPath);
  const second = splitPath(secondPath);
  const prefixLength = commonPrefixLength(first, second);

  if (prefixLength >= first.length || prefixLength >= second.length) {
    return { ok: false, reason: `Field paths "${firstPath}" and "${secondPath}" do not both name a field on a row.` };
  }

  const prefix = first.slice(0, prefixLength);
  const collection = resolvePath(response, prefix);

  if (!Array.isArray(collection)) {
    const location = prefix.length > 0 ? `"${prefix.join(".")}"` : "the response root";

    return { ok: false, reason: `Expected a list of rows at ${location}.` };
  }

  return { ok: true, rows: collection, suffixes: [first.slice(prefixLength), second.slice(prefixLength)] };
};

/**
 * Accepts a finite number, or a string that is entirely a number — customer
 * APIs commonly return monetary and stock values as decimal strings. This is a
 * representation conversion of the field the owner explicitly pointed at, not a
 * guess about which field holds a business metric.
 */
export const toReportNumber = (value: unknown): number | null => {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "string" && /^\s*[+-]?(\d+(\.\d+)?|\.\d+)\s*$/.test(value)) {
    const parsed = Number(value);

    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
};

/**
 * Labels and product names may legitimately arrive as numbers (a month number,
 * a numeric SKU), so those are stringified. Objects, arrays, booleans, null and
 * empty strings are rejected — they cannot render as an axis label or a table cell.
 */
export const toReportLabel = (value: unknown): string | null => {
  if (typeof value === "string") {
    const trimmed = value.trim();

    return trimmed.length > 0 ? trimmed : null;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  return null;
};
