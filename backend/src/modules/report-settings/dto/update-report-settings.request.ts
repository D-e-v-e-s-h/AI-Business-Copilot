import { z } from "zod";

import { REPORT_DELIVERY_CHANNELS, REPORT_FREQUENCIES } from "../domain/entities/report-settings.entity.js";
import {
  reportTimeSchema,
  selectedSectionsSchema,
  timezoneSchema
} from "./create-report-settings.request.js";
import { sectionFieldMappingSchema, sectionToolMappingSchema } from "./section-field-mapping.schema.js";

/**
 * PATCH: every field optional, but at least one must be present. `applicationId`
 * and `companyId` are deliberately not updatable — the settings document is
 * identified by its application, and the company always comes from the token.
 *
 * `sectionToolMapping`/`sectionFieldMapping` replace the stored mapping wholesale
 * rather than merging key-by-key, so the future frontend can remove a section's
 * mapping by sending the mapping without it.
 */
export const updateReportSettingsRequestSchema = z
  .object({
    isEnabled: z.boolean().optional(),
    reportTime: reportTimeSchema.optional(),
    timezone: timezoneSchema.optional(),
    reportFrequency: z.enum(REPORT_FREQUENCIES).optional(),
    deliveryChannel: z.enum(REPORT_DELIVERY_CHANNELS).optional(),
    selectedSections: selectedSectionsSchema.optional(),
    sectionToolMapping: sectionToolMappingSchema.optional(),
    sectionFieldMapping: sectionFieldMappingSchema.optional()
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, { message: "At least one field must be provided" });

export type UpdateReportSettingsRequest = z.infer<typeof updateReportSettingsRequestSchema>;
