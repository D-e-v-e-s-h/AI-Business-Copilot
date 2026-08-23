import type {
  LabelValueFieldMapping,
  NameStockFieldMapping,
  NameValueFieldMapping
} from "../../../report-settings/domain/entities/report-settings.entity.js";
import type {
  CategorySalesSlice,
  LowStockProduct,
  ReportSectionData,
  SalesTrendPoint,
  TopProduct
} from "../entities/report.entity.js";
import { TOP_PRODUCTS_LIMIT } from "../entities/report.entity.js";
import { resolvePath, resolveRows, toReportLabel, toReportNumber } from "./field-path.service.js";

/**
 * Raw customer API response + the owner's configured sectionFieldMapping
 * → normalized report data. Pure domain logic: no HTTP, no AI, no guessing.
 *
 * Every row must normalize. A single unreadable row fails the whole section
 * rather than being skipped: a bar or pie chart drawn from a silently shortened
 * dataset would misrepresent the business, and Milestone 15's rules say a
 * mapping that "cannot safely produce the required normalized structure" must
 * become "No data available" instead.
 */

type TextualField = "label" | "name";

const normalizePairs = <TRow>(
  response: unknown,
  textPath: string,
  numberPath: string,
  textualField: TextualField,
  numericField: string,
  build: (text: string, numeric: number) => TRow
): ReportSectionData<TRow> => {
  const resolution = resolveRows(response, textPath, numberPath);

  if (!resolution.ok) {
    return { status: "UNAVAILABLE", reason: resolution.reason };
  }

  const [textSuffix, numberSuffix] = resolution.suffixes;
  const rows: TRow[] = [];

  for (const [index, row] of resolution.rows.entries()) {
    const text = toReportLabel(resolvePath(row, textSuffix));

    if (text === null) {
      return {
        status: "UNAVAILABLE",
        reason: `Row ${index} has no readable ${textualField} at "${textPath}".`
      };
    }

    const numeric = toReportNumber(resolvePath(row, numberSuffix));

    if (numeric === null) {
      return {
        status: "UNAVAILABLE",
        reason: `Row ${index} has no numeric ${numericField} at "${numberPath}".`
      };
    }

    rows.push(build(text, numeric));
  }

  if (rows.length === 0) {
    return { status: "UNAVAILABLE", reason: "The application returned no rows for this section." };
  }

  return { status: "AVAILABLE", rows };
};

export const normalizeSalesTrend = (
  response: unknown,
  mapping: LabelValueFieldMapping
): ReportSectionData<SalesTrendPoint> =>
  normalizePairs(response, mapping.labelField, mapping.valueField, "label", "value", (label, value) => ({
    label,
    value
  }));

export const normalizeCategoryWiseSales = (
  response: unknown,
  mapping: LabelValueFieldMapping
): ReportSectionData<CategorySalesSlice> =>
  normalizePairs(response, mapping.labelField, mapping.valueField, "label", "value", (label, value) => ({
    label,
    value
  }));

/**
 * "Top 5 Products", per Architecture_Design.excalidraw: normalize using
 * sectionFieldMapping, sort by the mapped valueField descending, then include
 * the highest five. The customer's API is never assumed to return its products
 * already ranked.
 *
 * The sort is applied to a copy, and `Array.prototype.sort` is stable, so
 * products sharing a value keep the order the API returned them in — the
 * ranking stays deterministic for a given response.
 */
export const normalizeTopProducts = (
  response: unknown,
  mapping: NameValueFieldMapping
): ReportSectionData<TopProduct> => {
  const normalized = normalizePairs<TopProduct>(
    response,
    mapping.nameField,
    mapping.valueField,
    "name",
    "value",
    (name, value) => ({ name, value })
  );

  if (normalized.status === "UNAVAILABLE") {
    return normalized;
  }

  const ranked = [...normalized.rows].sort((a, b) => b.value - a.value);

  return { status: "AVAILABLE", rows: ranked.slice(0, TOP_PRODUCTS_LIMIT) };
};

/** No limit is defined for low stock products, so every returned row is kept. */
export const normalizeLowStockProducts = (
  response: unknown,
  mapping: NameStockFieldMapping
): ReportSectionData<LowStockProduct> =>
  normalizePairs(response, mapping.nameField, mapping.stockField, "name", "stock", (name, stock) => ({
    name,
    stock
  }));
