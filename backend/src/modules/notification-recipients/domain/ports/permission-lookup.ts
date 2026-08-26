/**
 * The Milestone 7 permission check, as this module needs it.
 *
 * Declared structurally rather than imported from the ai-permissions module so
 * a domain port does not reach into another module's use-case layer — the
 * Milestone 12/14 lookup-port precedent. `CheckPermissionUseCase` satisfies it
 * as-is, which is the point: recipient resolution asks the **same** question,
 * through the **same** cached repository, that `requirePermission` asks on every
 * authorized request. There is one definition of "does this role hold this
 * permission" in the system, and this is not a second one.
 */
export interface PermissionLookup {
  execute(input: { companyId: string; role: string; permission: string }): Promise<boolean>;
}
