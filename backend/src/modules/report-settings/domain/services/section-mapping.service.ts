import type {
  ReportSectionKey,
  SectionFieldMapping,
  SectionToolMapping
} from "../entities/report-settings.entity.js";

/**
 * Architecture_Design.excalidraw: "Only enabled sections require a mapping."
 * A selected section is therefore only complete when it has both the toolId
 * that fetches its data and the field mapping that says how to read that
 * data — without either one the report generator could only guess, which is
 * exactly what the mapping exists to prevent.
 *
 * Returns field-level errors in the same `{ "<field>": "<message>" }` shape
 * `validateRequest` produces, so both create and update surface identical
 * VALIDATION_ERROR responses. It runs in the use case rather than in a Zod
 * DTO because PATCH validates the *merged* settings, not the request body.
 */
export const findIncompleteSectionMappings = (
  selectedSections: readonly ReportSectionKey[],
  sectionToolMapping: SectionToolMapping,
  sectionFieldMapping: SectionFieldMapping
): Record<string, string> => {
  const errors: Record<string, string> = {};

  for (const section of selectedSections) {
    if (!sectionToolMapping[section]) {
      errors[`sectionToolMapping.${section}`] = `sectionToolMapping.${section} is required when "${section}" is selected`;
    }

    if (!sectionFieldMapping[section]) {
      errors[`sectionFieldMapping.${section}`] =
        `sectionFieldMapping.${section} is required when "${section}" is selected`;
    }
  }

  return errors;
};
