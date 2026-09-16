"use client";

import { Card } from "@copilot/ui";
import { ApiError } from "@copilot/api-client";

import { toErrorMessage } from "../../hooks/use-application-mutations";

/**
 * The failure states this section shares.
 *
 * Access Control is the first section where a 403 is *partial*. Roles and
 * permissions are two resources with two permission families — a reader may
 * hold `role:view` and not `permission:view`, in which case the role list loads
 * normally and only the matrix is refused. So the access panel names the
 * permission that was actually missing rather than describing the section as a
 * whole, and the two are rendered independently.
 */

const isForbidden = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

export const isNotFound = (error: unknown): boolean => error instanceof ApiError && error.status === 404;

export interface AccessPanelProps {
  /** The backend permission the reader is missing, e.g. "permission:view". */
  permission: string;
  what: string;
}

export const AccessControlAccessPanel = ({ permission, what }: AccessPanelProps) => (
  <Card
    title={`Your role does not include ${permission}`}
    description={`${what} requires the ${permission} permission. An administrator whose role holds it can grant it here.`}
  />
);

export interface AccessControlErrorProps {
  title: string;
  error: unknown;
  permission: string;
  what: string;
}

/**
 * A 403 becomes the access panel naming its own permission; everything else
 * reports the backend's own message, which already carries what went wrong.
 */
export const AccessControlError = ({ title, error, permission, what }: AccessControlErrorProps) =>
  isForbidden(error) ? (
    <AccessControlAccessPanel permission={permission} what={what} />
  ) : (
    <Card title={title} description={toErrorMessage(error)} />
  );
