import { z } from "zod";

import {
  REPORT_DELIVERY_CHANNELS,
  REPORT_FREQUENCIES,
  REPORT_SECTIONS
} from "../domain/entities/report-settings.entity.js";
import { sectionFieldMappingSchema, sectionToolMappingSchema } from "./section-field-mapping.schema.js";

export const reportTimeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "reportTime must be a 24-hour HH:MM value");

/**
 * Validated against the runtime's own IANA database rather than a hand-written
 * list, so "Asia/Kolkata" is accepted and typos are rejected without this
 * module inventing a timezone registry.
 */
export const timezoneSchema = z
  .string()
  .trim()
  .min(1, "timezone is required")
  .refine(
    (value) => {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    },
    { message: "timezone must be a valid IANA timezone name (e.g. Asia/Kolkata)" }
  );

export const selectedSectionsSchema = z
  .array(z.enum(REPORT_SECTIONS))
  .max(REPORT_SECTIONS.length)
  .refine((sections) => new Set(sections).size === sections.length, {
    message: "selectedSections must not contain duplicates"
  });

export const createReportSettingsRequestSchema = z
  .object({
    applicationId: z.string().trim().min(1, "applicationId is required").max(200),
    isEnabled: z.boolean(),
    reportTime: reportTimeSchema,
    timezone: timezoneSchema,
    reportFrequency: z.enum(REPORT_FREQUENCIES),
    deliveryChannel: z.enum(REPORT_DELIVERY_CHANNELS),
    selectedSections: selectedSectionsSchema,
    sectionToolMapping: sectionToolMappingSchema,
    sectionFieldMapping: sectionFieldMappingSchema
  })
  .strict();

export type CreateReportSettingsRequest = z.infer<typeof createReportSettingsRequestSchema>;
