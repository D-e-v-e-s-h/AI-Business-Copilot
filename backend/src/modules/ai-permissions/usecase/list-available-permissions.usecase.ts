import { AVAILABLE_PERMISSIONS } from "../domain/constants/available-permissions.js";

/**
 * `GET /api/access-control/permissions` — "Get all available AI permissions".
 *
 * The vocabulary is a frozen code constant rather than a collection: the
 * architecture defines no `permissions` catalogue document, and the strings are
 * exactly the ones `requirePermission(...)` is called with, so they cannot be
 * data a company edits. The use case exists so the controller delegates rather
 * than reading a constant itself (frozen rule 22).
 */
export class ListAvailablePermissionsUseCase {
  public async execute(): Promise<readonly string[]> {
    return AVAILABLE_PERMISSIONS;
  }
}
