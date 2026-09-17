"use client";

import { Card } from "@copilot/ui";
import { ApiError } from "@copilot/api-client";

import { toErrorMessage } from "../../hooks/use-application-mutations";

/**
 * The read states this section shares.
 *
 * A 403 here is worth handling even though the frozen default permission matrix
 * grants `notification:view`, `notification:update` and `notification:delete` to
 * every role: a **custom** role configured under Access Control can hold any
 * subset of them, so a reader can genuinely arrive without one. The three are
 * independent, which is why only the listing renders an access panel - a
 * missing `notification:delete` is a failed *write*, and that surfaces as the
 * toast its mutation raises, over a list that loaded perfectly well.
 *
 * The delete and mark-read buttons are deliberately **not** hidden behind a
 * local permission check. This dashboard does not mirror the backend's
 * permission vocabulary (the Milestone 48 rule); the backend decides, and its
 * 403 is reported.
 */

const isForbidden = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

export type NotificationFilter = "any" | "unread" | "read";

const NotificationsAccessPanel = () => (
  <Card
    title="Your role does not include notification:view"
    description="Reading notifications requires the notification:view permission. An administrator whose role holds it can grant it under Access Control."
  />
);

/**
 * A 403 becomes the access panel; everything else - a 429 from the post-auth
 * rate limit, a timeout, an unreachable backend - reports the message that came
 * back, which already says what went wrong.
 */
export const NotificationsError = ({ error }: { error: unknown }) =>
  isForbidden(error) ? (
    <NotificationsAccessPanel />
  ) : (
    <Card title="Could not load notifications" description={toErrorMessage(error)} />
  );

/**
 * Filter-aware, because "you have no notifications" over a filtered listing is
 * simply false and sends the reader looking for a bug.
 */
export const emptyMessageFor = (filter: NotificationFilter): string => {
  if (filter === "unread") {
    return "Nothing unread.";
  }

  if (filter === "read") {
    return "Nothing read yet.";
  }

  return "No notifications yet. They are created by the Copilot when an operation finishes — a report generated, tools generated — and never from this page.";
};
