"use client";

import { useId, type FormEvent } from "react";
import { Button, Input, tokens } from "@copilot/ui";
import { ACTIVITY_ACTIONS, ACTIVITY_RESOURCES } from "@copilot/types";

import {
  hasActiveFilters,
  isActivityAction,
  isActivityResource,
  type ActivityLogFilters
} from "./activity-log-filters";

/**
 * The five filters the frozen contract defines - by user, by action, by
 * resource, by date range - and nothing else. There is no free-text search box
 * and no status filter: the backend accepts neither, and its DTO is `.strict()`,
 * so either would be a 400 rather than a narrower page.
 *
 * The filters are applied on **submit** rather than on every change, which is
 * the one way this section departs from Milestones 47 and 49. Those sections
 * filter with selects and dates alone, where a change is a complete intention;
 * this one has a free-text `userId`, and applying on change would fire a request
 * per keystroke against a paginated administrative read. One model for all five
 * is clearer than two, and a real `<form>` means Enter applies from any field.
 *
 * `userId` is a text input because there is no users endpoint to populate a
 * picker. The architecture defines no users collection, and inventing a
 * dropdown would mean inventing the data behind it.
 */

const labelStyle = {
  display: "grid",
  gap: tokens.space(1),
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.text
} as const;

const controlStyle = {
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.text,
  background: tokens.color.background,
  padding: `${tokens.space(2)} ${tokens.space(3)}`,
  border: `1px solid ${tokens.color.border}`,
  borderRadius: tokens.radius.sm,
  width: "100%",
  boxSizing: "border-box"
} as const;

export interface ActivityLogFilterBarProps {
  /** The draft the reader is editing, which is not yet the query. */
  filters: ActivityLogFilters;
  /** The filters currently behind the listing on screen. */
  applied: ActivityLogFilters;
  /** Set when the draft range is inverted; the submit was refused and nothing was sent. */
  rangeError: string | null;
  isFetching: boolean;
  onChange: (filters: ActivityLogFilters) => void;
  onApply: () => void;
  onClear: () => void;
}

export const ActivityLogFilterBar = ({
  filters,
  applied,
  rangeError,
  isFetching,
  onChange,
  onApply,
  onClear
}: ActivityLogFilterBarProps) => {
  const rangeErrorId = useId();

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onApply();
  };

  // "Clear" is offered against what is *applied*, not against the draft: a
  // cleared draft over a filtered listing still needs a way back to everything.
  const clearable = hasActiveFilters(applied) || hasActiveFilters(filters);

  return (
    <form
      onSubmit={handleSubmit}
      style={{ display: "grid", gap: tokens.space(3), fontFamily: tokens.font.family }}
      aria-label="Filter activity logs"
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: tokens.space(3)
        }}
      >
        <label style={labelStyle}>
          User ID
          <Input
            value={filters.userId}
            placeholder="usr_001"
            // Never `type="search"`: this is an exact-match filter on the id the
            // backend stores, not a search over anything.
            onChange={(event) => {
              onChange({ ...filters, userId: event.target.value });
            }}
          />
        </label>

        <label style={labelStyle}>
          Action
          <select
            value={filters.action}
            style={controlStyle}
            onChange={(event) => {
              const next = event.target.value;
              // Rendered from the backend's own closed enum, so the guard can
              // only fail for the empty "any" option.
              onChange({ ...filters, action: isActivityAction(next) ? next : "" });
            }}
          >
            <option value="">Any action</option>
            {ACTIVITY_ACTIONS.map((action) => (
              <option key={action} value={action}>
                {action}
              </option>
            ))}
          </select>
        </label>

        <label style={labelStyle}>
          Resource
          <select
            value={filters.resource}
            style={controlStyle}
            onChange={(event) => {
              const next = event.target.value;
              onChange({ ...filters, resource: isActivityResource(next) ? next : "" });
            }}
          >
            <option value="">Any resource</option>
            {ACTIVITY_RESOURCES.map((resource) => (
              <option key={resource} value={resource}>
                {resource}
              </option>
            ))}
          </select>
        </label>

        <label style={labelStyle}>
          From
          <input
            type="date"
            value={filters.from}
            style={controlStyle}
            aria-invalid={rangeError !== null}
            aria-describedby={rangeError === null ? undefined : rangeErrorId}
            onChange={(event) => {
              onChange({ ...filters, from: event.target.value });
            }}
          />
        </label>

        <label style={labelStyle}>
          To
          <input
            type="date"
            value={filters.to}
            style={controlStyle}
            aria-invalid={rangeError !== null}
            aria-describedby={rangeError === null ? undefined : rangeErrorId}
            onChange={(event) => {
              onChange({ ...filters, to: event.target.value });
            }}
          />
        </label>
      </div>

      {rangeError === null ? null : (
        <p role="alert" id={rangeErrorId} style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.danger }}>
          {rangeError}
        </p>
      )}

      <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
        Dates are whole UTC days and both ends are included. Filters combine.
      </p>

      <div style={{ display: "flex", gap: tokens.space(2), flexWrap: "wrap" }}>
        <Button type="submit" disabled={isFetching}>
          Apply filters
        </Button>
        {clearable ? (
          <Button variant="secondary" disabled={isFetching} onClick={onClear}>
            Clear filters
          </Button>
        ) : null}
      </div>
    </form>
  );
};
