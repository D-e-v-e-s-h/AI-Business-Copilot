import { z } from "zod";

/**
 * A deterministic dot-separated path into the customer's raw API response.
 * Array indices are deliberately rejected: the row collection is located by
 * the paths' common prefix at normalization time (see
 * reports/domain/services/field-path.service.ts), so an explicit index would
 * pin the mapping to one row instead of describing the whole section.
 */
export const fieldPathSchema = z
  .string()
  .trim()
  .min(1, "field path is required")
  .max(200)
  .refine((value) => value.split(".").every((segment) => segment.length > 0), {
    message: "field path segments must be non-empty (use dots to separate, e.g. \"data.month\")"
  })
  .refine((value) => !/[[\]]/.test(value), { message: "field path must not contain array indices" });

const labelValueMappingSchema = z.object({ labelField: fieldPathSchema, valueField: fieldPathSchema }).strict();

const nameValueMappingSchema = z.object({ nameField: fieldPathSchema, valueField: fieldPathSchema }).strict();

const nameStockMappingSchema = z.object({ nameField: fieldPathSchema, stockField: fieldPathSchema }).strict();

/**
 * Section-specific by design (Milestone 15 decision): the field names describe
 * what each section actually needs rather than a single generic pair, so the
 * stored configuration is self-describing for the future frontend editor.
 */
export const sectionFieldMappingSchema = z
  .object({
    salesTrend: labelValueMappingSchema.optional(),
    categoryWiseSales: labelValueMappingSchema.optional(),
    topProducts: nameValueMappingSchema.optional(),
    lowStockProducts: nameStockMappingSchema.optional()
  })
  .strict();

export const sectionToolMappingSchema = z
  .object({
    salesTrend: z.string().trim().min(1).max(200).optional(),
    categoryWiseSales: z.string().trim().min(1).max(200).optional(),
    topProducts: z.string().trim().min(1).max(200).optional(),
    lowStockProducts: z.string().trim().min(1).max(200).optional()
  })
  .strict();
