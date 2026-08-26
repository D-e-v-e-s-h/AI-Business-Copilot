import { z } from "zod";

import { REPORT_DELIVERY_CHANNELS, REPORT_FREQUENCIES } from "../domain/entities/report-settings.entity.js";
import { findDeliveryDestinationFormatErrors } from "../domain/services/delivery-destination.service.js";
import {
  deliveryDestinationSchema,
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
 *
 * `deliveryDestination` is validated here for shape only. Whether it is
 * *required* depends on the channel the document ends up with, which this body
 * may not mention, so that check belongs to the use case's merged document —
 * exactly as with the section mappings. There is deliberately no way to clear
 * it: a destination-less WHATSAPP setting is precisely what the Excalidraw
 * forbids.
 */
export const updateReportSettingsRequestSchema = z
  .object({
    isEnabled: z.boolean().optional(),
    reportTime: reportTimeSchema.optional(),
    timezone: timezoneSchema.optional(),
    reportFrequency: z.enum(REPORT_FREQUENCIES).optional(),
    deliveryChannel: z.enum(REPORT_DELIVERY_CHANNELS).optional(),
    deliveryDestination: deliveryDestinationSchema.optional(),
    selectedSections: selectedSectionsSchema.optional(),
    sectionToolMapping: sectionToolMappingSchema.optional(),
    sectionFieldMapping: sectionFieldMappingSchema.optional()
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, { message: "At least one field must be provided" })
  // Format only — a malformed number is wrong whatever the stored channel is,
  // so there is no reason to make the client wait for the merge to find out.
  .superRefine((body, context) => {
    for (const [path, message] of Object.entries(findDeliveryDestinationFormatErrors(body.deliveryDestination))) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    }
  });

export type UpdateReportSettingsRequest = z.infer<typeof updateReportSettingsRequestSchema>;
