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
import { MAX_RENDERABLE_SECTION_ROWS, TOP_PRODUCTS_LIMIT } from "../entities/report.entity.js";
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

/**
 * Refuses a section that would render unbounded — Milestone 35.
 *
 * Applied to what a section *renders*, after any ranking or slicing has already
 * decided its final rows, so Top 5 Products is never affected by the size of
 * the catalogue it ranked.
 *
 * UNAVAILABLE rather than a shortened row set, by decision: the whole point of
 * the Milestone 15 rule this preserves is that a chart or table drawn from part
 * of the data misrepresents the business, and a trimmed low-stock list would
 * understate a real problem rather than merely showing less of it. The reason
 * text is internal diagnostic only — like every other reason here, it is
 * rendered nowhere and never reaches OpenAI.
 */
const withinRenderableLimit = <TRow>(section: ReportSectionData<TRow>): ReportSectionData<TRow> => {
  if (section.status === "UNAVAILABLE" || section.rows.length <= MAX_RENDERABLE_SECTION_ROWS) {
    return section;
  }

  return {
    status: "UNAVAILABLE",
    reason: `The section returned ${section.rows.length} rows, above the ${MAX_RENDERABLE_SECTION_ROWS}-row rendering limit.`
  };
};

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
  withinRenderableLimit(
    normalizePairs(response, mapping.labelField, mapping.valueField, "label", "value", (label, value) => ({
      label,
      value
    }))
  );

export const normalizeCategoryWiseSales = (
  response: unknown,
  mapping: LabelValueFieldMapping
): ReportSectionData<CategorySalesSlice> =>
  withinRenderableLimit(
    normalizePairs(response, mapping.labelField, mapping.valueField, "label", "value", (label, value) => ({
      label,
      value
    }))
  );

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

  // Applied after the slice, so a large catalogue still ranks: what this
  // section renders is always at most TOP_PRODUCTS_LIMIT rows.
  return withinRenderableLimit({ status: "AVAILABLE", rows: ranked.slice(0, TOP_PRODUCTS_LIMIT) });
};

/**
 * No business limit is defined for low stock products, so every returned row is
 * kept — up to MAX_RENDERABLE_SECTION_ROWS, past which the section is refused
 * rather than trimmed. A shortened low-stock list would understate a real
 * problem, which is worse than reporting no list at all.
 */
export const normalizeLowStockProducts = (
  response: unknown,
  mapping: NameStockFieldMapping
): ReportSectionData<LowStockProduct> =>
  withinRenderableLimit(
    normalizePairs(response, mapping.nameField, mapping.stockField, "name", "stock", (name, stock) => ({
      name,
      stock
    }))
  );
