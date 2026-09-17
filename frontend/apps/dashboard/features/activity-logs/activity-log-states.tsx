"use client";

import { Card } from "@copilot/ui";
import { ApiError } from "@copilot/api-client";

import { toErrorMessage } from "../../hooks/use-application-mutations";

/**
 * The read states this section shares.
 *
 * A 403 is the one worth naming. `activity-log:view` is the single frozen
 * activity-log permission and the frozen matrix grants it to Super Admin and
 * Admin only - so a Manager, an Employee or a custom role configured under
 * Access Control will genuinely arrive here without it, and "Forbidden" alone
 * would leave them guessing which permission to ask for.
 *
 * Nothing in this section is hidden behind a local permission check, following
 * the Milestone 48 rule: this dashboard does not mirror the backend's
 * permission vocabulary. The backend decides, and its answer is reported. That
 * is cheap to honour here, because the section is read-only - there is no
 * button whose 403 would arrive separately from the list.
 */

const isForbidden = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

const ActivityLogsAccessPanel = () => (
  <Card
    title="Your role does not include activity-log:view"
    description="Reading the activity log requires the activity-log:view permission. An administrator whose role holds it can grant it under Access Control."
  />
);

/**
 * A 403 becomes the access panel; everything else - a 400 from the strict query
 * DTO, a 429 from the post-auth rate limit, a timeout, an unreachable backend -
 * reports the message that came back, which already says what went wrong.
 */
export const ActivityLogsError = ({ error }: { error: unknown }) =>
  isForbidden(error) ? (
    <ActivityLogsAccessPanel />
  ) : (
    <Card title="Could not load activity logs" description={toErrorMessage(error)} />
  );
