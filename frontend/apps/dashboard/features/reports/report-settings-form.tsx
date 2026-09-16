"use client";

import { useState, type FormEvent } from "react";
import { Button, Input, tokens } from "@copilot/ui";
import type { ReportDeliveryChannel, ReportFrequency, ReportSectionKey } from "@copilot/types";
import { REPORT_DELIVERY_CHANNELS, REPORT_FREQUENCIES, REPORT_SECTIONS } from "@copilot/types";
import { toFieldErrors } from "@copilot/api-client";

import { SectionMappingFields } from "./section-mapping-fields";
import { SECTION_LABELS } from "./report-settings-request";
import type { ReportSettingsFormValues, SectionMappingValues } from "./report-settings-request";

/**
 * Create and edit in one component, because the backend's create and update
 * bodies differ only in which fields are optional.
 *
 * Validation is the backend's. The form checks no shape of its own: the `HH:MM`
 * pattern, the IANA timezone, the E.164 destination, the field-path rules and
 * "every selected section needs both mappings" are all enforced by Zod and the
 * use cases, and duplicating them here would create two sources of truth that
 * drift. What the form does instead is render `error.fields` back against the
 * inputs that produced them — including the two cross-field rules the *use case*
 * raises rather than the DTO, which is why `sectionToolMapping.salesTrend` and
 * friends are addressed by their full path.
 */

const labelStyle = {
  display: "grid",
  gap: tokens.space(1),
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.text
} as const;

const hintStyle = {
  margin: 0,
  fontSize: tokens.font.size.sm,
  color: tokens.color.textMuted
} as const;

const selectStyle = {
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.text,
  background: tokens.color.background,
  padding: `${tokens.space(2)} ${tokens.space(3)}`,
  border: `1px solid ${tokens.color.border}`,
  borderRadius: tokens.radius.sm,
  width: "100%"
} as const;

const FieldError = ({ message }: { message: string | undefined }) =>
  message === undefined ? null : (
    <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.danger }}>{message}</p>
  );

export interface ReportSettingsFormProps {
  mode: "create" | "edit";
  initialValues: ReportSettingsFormValues;
  submitting: boolean;
  error: unknown;
  onSubmit: (values: ReportSettingsFormValues) => void;
  onCancel?: () => void;
}

export const ReportSettingsForm = ({
  mode,
  initialValues,
  submitting,
  error,
  onSubmit,
  onCancel
}: ReportSettingsFormProps) => {
  const [values, setValues] = useState<ReportSettingsFormValues>(initialValues);

  const fields = toFieldErrors(error);

  // Every mapping key that `SectionMappingFields` renders in its own place.
  const sectionMappingKeys = REPORT_SECTIONS.flatMap((section) => [
    `sectionToolMapping.${section}`,
    `sectionFieldMapping.${section}`,
    `sectionFieldMapping.${section}.${SECTION_LABELS[section].firstKey}`,
    `sectionFieldMapping.${section}.${SECTION_LABELS[section].secondKey}`
  ]);

  /**
   * A last resort for a mapping error that lands on neither mapping object's
   * per-section keys — `toFieldErrors` also files every nested message under its
   * bare top-level name, so without this a message at an unanticipated depth
   * would be rejected with nothing on screen. It is suppressed once anything
   * more specific is showing, since that would be the same message twice.
   */
  const mappingFallback = sectionMappingKeys.some((key) => fields[key] !== undefined)
    ? undefined
    : (fields.sectionFieldMapping ?? fields.sectionToolMapping);

  const update = <TKey extends keyof ReportSettingsFormValues>(
    key: TKey,
    value: ReportSettingsFormValues[TKey]
  ): void => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const toggleSection = (section: ReportSectionKey, selected: boolean): void => {
    setValues((current) => ({
      ...current,
      selectedSections: selected
        ? [...current.selectedSections, section]
        : current.selectedSections.filter((entry) => entry !== section)
    }));
  };

  const updateSection = (section: ReportSectionKey, sectionValues: SectionMappingValues): void => {
    setValues((current) => ({
      ...current,
      // Kept even when the section is deselected, so un-ticking and re-ticking
      // does not silently discard what was typed. Only selected sections are
      // ever sent.
      sections: { ...current.sections, [section]: sectionValues }
    }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onSubmit(values);
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: "grid", gap: tokens.space(4), maxWidth: "640px" }}>
      <label style={{ ...labelStyle, display: "flex", alignItems: "center", gap: tokens.space(2) }}>
        <input
          type="checkbox"
          checked={values.isEnabled}
          onChange={(event) => {
            update("isEnabled", event.target.checked);
          }}
        />
        Generate and deliver this report on schedule
      </label>
      <p style={hintStyle}>
        When this is off the settings are kept but no report is produced. The scheduler checks every minute and only
        picks up enabled settings.
      </p>
      <FieldError message={fields.isEnabled} />

      <label style={labelStyle}>
        Report time
        <Input
          type="time"
          value={values.reportTime}
          onChange={(event) => {
            update("reportTime", event.target.value);
          }}
          required
        />
        <p style={hintStyle}>24-hour local time, interpreted in the timezone below rather than the server&rsquo;s.</p>
        <FieldError message={fields.reportTime} />
      </label>

      <label style={labelStyle}>
        Timezone
        <Input
          value={values.timezone}
          onChange={(event) => {
            update("timezone", event.target.value);
          }}
          placeholder="Asia/Kolkata"
          required
        />
        <p style={hintStyle}>An IANA timezone name, e.g. Asia/Kolkata, Europe/London or UTC.</p>
        <FieldError message={fields.timezone} />
      </label>

      <label style={labelStyle}>
        Frequency
        <select
          value={values.reportFrequency}
          onChange={(event) => {
            update("reportFrequency", event.target.value as ReportFrequency);
          }}
          style={selectStyle}
        >
          {REPORT_FREQUENCIES.map((frequency) => (
            <option key={frequency} value={frequency}>
              {frequency}
            </option>
          ))}
        </select>
        <p style={hintStyle}>Daily is the only frequency the architecture defines.</p>
        <FieldError message={fields.reportFrequency} />
      </label>

      <label style={labelStyle}>
        Delivery channel
        <select
          value={values.deliveryChannel}
          onChange={(event) => {
            update("deliveryChannel", event.target.value as ReportDeliveryChannel);
          }}
          style={selectStyle}
        >
          {REPORT_DELIVERY_CHANNELS.map((channel) => (
            <option key={channel} value={channel}>
              {channel}
            </option>
          ))}
        </select>
        <FieldError message={fields.deliveryChannel} />
      </label>

      <label style={labelStyle}>
        WhatsApp number
        <Input
          value={values.deliveryDestination}
          onChange={(event) => {
            update("deliveryDestination", event.target.value);
          }}
          placeholder="+919876543210"
        />
        <p style={hintStyle}>
          One E.164 phone number. Delivery uses a pre-approved Meta template, because a scheduled report always arrives
          outside the 24-hour customer service window.
          {mode === "edit"
            ? " Clearing this box keeps the stored number — the API has no route that removes one."
            : ""}
        </p>
        <FieldError message={fields.deliveryDestination} />
      </label>

      <fieldset
        style={{
          display: "grid",
          gap: tokens.space(3),
          border: `1px solid ${tokens.color.border}`,
          borderRadius: tokens.radius.md,
          padding: tokens.space(4)
        }}
      >
        <legend style={{ fontFamily: tokens.font.family, fontSize: tokens.font.size.md, padding: `0 ${tokens.space(2)}` }}>
          Sections
        </legend>

        <p style={hintStyle}>
          Each selected section needs a tool to read and two fields to read from it. A section whose data will not
          render — too many rows, or a response that does not match its mapping — is marked unavailable in the PDF
          rather than shortened, so the report never understates the business.
        </p>

        {REPORT_SECTIONS.map((section) => (
          <SectionMappingFields
            key={section}
            section={section}
            selected={values.selectedSections.includes(section)}
            values={values.sections[section]}
            fields={fields}
            onToggle={(selected) => {
              toggleSection(section, selected);
            }}
            onChange={(sectionValues) => {
              updateSection(section, sectionValues);
            }}
          />
        ))}

        <FieldError message={fields.selectedSections} />
        <FieldError message={mappingFallback} />
      </fieldset>

      <div style={{ display: "flex", gap: tokens.space(2) }}>
        <Button type="submit" disabled={submitting}>
          {submitting ? "Saving…" : mode === "create" ? "Save report settings" : "Save changes"}
        </Button>
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
};
