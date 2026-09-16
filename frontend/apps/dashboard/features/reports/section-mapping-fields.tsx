"use client";

import { Input, tokens } from "@copilot/ui";
import type { ReportSectionKey } from "@copilot/types";

import { SECTION_LABELS, type SectionMappingValues } from "./report-settings-request";

export interface SectionMappingFieldsProps {
  section: ReportSectionKey;
  selected: boolean;
  values: SectionMappingValues;
  /** Backend field errors, already stripped of their `body.` prefix. */
  fields: Record<string, string>;
  onToggle: (selected: boolean) => void;
  onChange: (values: SectionMappingValues) => void;
}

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

const FieldError = ({ message }: { message: string | undefined }) =>
  message === undefined ? null : (
    <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.danger }}>{message}</p>
  );

/**
 * One report section: whether it is included, which generated tool supplies its
 * data, and which two fields of that tool's response carry the numbers.
 *
 * **The tool id is typed in rather than picked from a list.** The tool registry
 * is internal to the backend — Milestone 10 deliberately gave it no REST route —
 * so the only place an id is ever returned is the response of
 * `POST /api/integrations/:integrationId/generate-tools`, which the Applications
 * section shows after a generate. Offering a picker here would mean inventing an
 * endpoint, so the field is free text and the hint says where the id comes from.
 *
 * The mapping inputs only appear once the section is selected: the backend
 * requires both mappings for a selected section and ignores them for an
 * unselected one, so showing four disabled pairs would be four ways to type
 * something that is never sent.
 *
 * Errors arrive at two depths and both are rendered. The *use case* reports a
 * missing section as `sectionFieldMapping.<section>`; the *DTO* reports a bad
 * path one level deeper, as `sectionFieldMapping.<section>.<key>`, which is why
 * the descriptor carries the real key names. Reading only the shallower key
 * would leave a blank or malformed path rejected with nothing on screen.
 */
export const SectionMappingFields = ({
  section,
  selected,
  values,
  fields,
  onToggle,
  onChange
}: SectionMappingFieldsProps) => {
  const labels = SECTION_LABELS[section];

  return (
    <div
      style={{
        display: "grid",
        gap: tokens.space(3),
        border: `1px solid ${tokens.color.border}`,
        borderRadius: tokens.radius.md,
        padding: tokens.space(3),
        background: selected ? tokens.color.background : tokens.color.surface
      }}
    >
      <label
        style={{
          display: "flex",
          alignItems: "center",
          gap: tokens.space(2),
          fontFamily: tokens.font.family,
          fontSize: tokens.font.size.md,
          fontWeight: 600
        }}
      >
        <input
          type="checkbox"
          checked={selected}
          onChange={(event) => {
            onToggle(event.target.checked);
          }}
        />
        {labels.title}
      </label>

      {selected ? (
        <>
          <label style={labelStyle}>
            Tool ID
            <Input
              value={values.toolId}
              onChange={(event) => {
                onChange({ ...values, toolId: event.target.value });
              }}
              placeholder="e3b0c44298fc1c14…"
            />
            <p style={hintStyle}>
              The id of the generated tool whose response feeds this section. Generate tools for the application under{" "}
              <strong>Applications</strong> to see the ids.
            </p>
            <FieldError message={fields[`sectionToolMapping.${section}`]} />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: tokens.space(3) }}>
            <label style={labelStyle}>
              {labels.first}
              <Input
                value={values.firstField}
                onChange={(event) => {
                  onChange({ ...values, firstField: event.target.value });
                }}
                placeholder="data.month"
              />
              <FieldError message={fields[`sectionFieldMapping.${section}.${labels.firstKey}`]} />
            </label>

            <label style={labelStyle}>
              {labels.second}
              <Input
                value={values.secondField}
                onChange={(event) => {
                  onChange({ ...values, secondField: event.target.value });
                }}
                placeholder="data.total"
              />
              <FieldError message={fields[`sectionFieldMapping.${section}.${labels.secondKey}`]} />
            </label>
          </div>

          <p style={hintStyle}>
            Dotted paths into that tool&rsquo;s own response, so this section reads your existing API shape without you
            changing it. Array indices are not accepted — a path addresses the shape, not one row of it.
          </p>
          <FieldError message={fields[`sectionFieldMapping.${section}`]} />
        </>
      ) : null}
    </div>
  );
};
