import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import { isReservedRoleName } from "../domain/entities/ai-role.entity.js";

/**
 * Milestone 22 decision 5 — the six predefined roles are immutable and are not
 * Firestore documents, so neither `roleName` nor `mappedMainRole` may claim one
 * of their names. Shared by the create and update use cases so the rule has a
 * single definition; the predicate itself stays a pure domain function, and
 * only this application-layer wrapper knows about HTTP status codes.
 *
 * 409 rather than 400: the name is refused because a role already holds it,
 * which is exactly the conflict a duplicate custom name produces.
 */
export const assertRoleNamesNotReserved = (roleName?: string, mappedMainRole?: string): void => {
  if (roleName !== undefined && isReservedRoleName(roleName)) {
    throw new AppError(
      `"${roleName}" is a predefined role name and cannot be used for a custom AI role.`,
      409,
      ERROR_CODES.CONFLICT
    );
  }

  if (mappedMainRole !== undefined && isReservedRoleName(mappedMainRole)) {
    throw new AppError(
      `"${mappedMainRole}" is a predefined role and its permissions cannot be overridden.`,
      409,
      ERROR_CODES.CONFLICT
    );
  }
};
