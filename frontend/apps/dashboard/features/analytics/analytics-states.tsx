"use client";

import { Card } from "@copilot/ui";
import { ApiError } from "@copilot/api-client";

import { toErrorMessage } from "../../hooks/use-application-mutations";

/**
 * The failure states this section shares, in one place because both listings
 * and the detail drawer answer them identically.
 *
 * Analytics is the first dashboard section whose permission a legitimately
 * signed-in user may not hold: `analytics:view` belongs to Super Admin, Admin
 * and Manager only, so Employee, Intern and User reach these pages and are
 * answered 403 by all three routes. That is not a fault to report as an error —
 * nothing is broken and there is nothing to retry — so it renders as a plain
 * panel explaining the role, rather than a toast that disappears or an error
 * boundary that replaces the page.
 */

const isForbidden = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

export const AnalyticsAccessPanel = () => (
  <Card
    title="Your role does not include analytics access"
    description="Viewing analytics requires the analytics:view permission, which is granted to the Super Admin, Admin and Manager roles. An administrator can change this under Access Control."
  />
);

export interface AnalyticsErrorProps {
  title: string;
  error: unknown;
}

/**
 * A 403 becomes the access panel; everything else reports the backend's own
 * message, which already carries what went wrong.
 */
export const AnalyticsError = ({ title, error }: AnalyticsErrorProps) =>
  isForbidden(error) ? <AnalyticsAccessPanel /> : <Card title={title} description={toErrorMessage(error)} />;
