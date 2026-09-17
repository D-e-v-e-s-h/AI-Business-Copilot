"use client";

import { Fragment, useId, useState } from "react";
import { Button, tokens } from "@copilot/ui";
import type { ActivityLogMetadata, ActivityLogMetadataValue } from "@copilot/types";

/**
 * A row's metadata, behind a per-row expander.
 *
 * Collapsed by default because metadata is bounded but variable: one log
 * carries two keys, the next carries eight, and rendering them all inline would
 * make the table unreadable for the columns that matter on every row.
 *
 * Everything here is **plain text, never Markdown and never HTML** - the
 * Milestone 45 rule. The backend sanitises metadata on the way in, bounding it
 * and stripping secret-shaped keys, and the values it stores are field names,
 * counts, identifiers and enum values; this dashboard still renders them as
 * text rather than interpreting any of it as markup.
 */

/**
 * The value shapes the backend's own type allows, and no more: it is
 * deliberately shallow, so there is no nested object to walk and none is
 * assumed. An absent value reads as a dash rather than as "null", which is a
 * word the reader did not write.
 */
const toDisplayValue = (value: ActivityLogMetadataValue): string => {
  if (value === null) {
    return "—";
  }

  if (Array.isArray(value)) {
    return value.length === 0 ? "—" : value.join(", ");
  }

  return String(value);
};

export interface ActivityLogMetadataCellProps {
  metadata: ActivityLogMetadata;
  /** Names the disclosure for a screen reader, so "Show details" is not the only label on the page. */
  label: string;
}

export const ActivityLogMetadataCell = ({ metadata, label }: ActivityLogMetadataCellProps) => {
  const [isExpanded, setIsExpanded] = useState(false);
  // Stable across renders and unique per row, which is what aria-controls needs.
  const regionId = useId();

  const entries = Object.entries(metadata);

  // A log with no metadata gets no control: a disclosure that opens onto
  // nothing is worse than the dash that says there is nothing.
  if (entries.length === 0) {
    return <span style={{ color: tokens.color.textMuted }}>—</span>;
  }

  return (
    <div style={{ display: "grid", gap: tokens.space(2), maxWidth: "360px" }}>
      <Button
        variant="secondary"
        aria-expanded={isExpanded}
        aria-controls={regionId}
        // The accessible name starts with the visible text, so a speech-input
        // user saying what they can read still activates the right control.
        aria-label={`${isExpanded ? "Hide details" : `Show details (${entries.length})`} for ${label}`}
        onClick={() => {
          setIsExpanded((expanded) => !expanded);
        }}
      >
        {isExpanded ? "Hide details" : `Show details (${entries.length})`}
      </Button>

      {isExpanded ? (
        <dl
          id={regionId}
          style={{
            display: "grid",
            gridTemplateColumns: "auto 1fr",
            gap: `${tokens.space(1)} ${tokens.space(3)}`,
            margin: 0,
            fontSize: tokens.font.size.sm
          }}
        >
          {entries.map(([key, value]) => (
            // A fragment rather than a wrapper, so each dt/dd lands directly in
            // the grid and the two columns stay aligned across every row.
            <Fragment key={key}>
              <dt style={{ color: tokens.color.textMuted, fontWeight: 600 }}>{key}</dt>
              <dd style={{ margin: 0, wordBreak: "break-word" }}>{toDisplayValue(value)}</dd>
            </Fragment>
          ))}
        </dl>
      ) : null}
    </div>
  );
};
