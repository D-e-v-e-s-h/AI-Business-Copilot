/**
 * Which permission decides who hears about a system/scheduled event —
 * Architecture_Design.excalidraw's notification trigger table, whose Recipient
 * column reads "Users with required report permission" and "Users with required
 * integration permission".
 *
 * Both values are taken from the frozen "Final Permission List"
 * (`available-permissions.ts`), never invented, and both are read the same way:
 * the noun in the Recipient column names a permission namespace, and the *view*
 * permission of that namespace is the audience. "Required integration
 * permission" is `integration:*` → `integration:view`; "required report
 * permission" is `report-settings:*` → `report-settings:view`, the only
 * permissions in the frozen list whose names are about reports at all. Reading
 * the two rows by the same rule is what keeps the mapping from being a judgement
 * call per trigger.
 *
 * `analytics:view` was considered and deliberately *not* chosen for the report
 * trigger. It would have been a semantic reading — the report's output is stored
 * as an analytics snapshot — but it breaks the symmetry above, and it widens the
 * audience to Manager, a role the frozen matrix does not trust with the report
 * configuration it is being told about.
 *
 * Because the check runs through Milestone 7's own `CheckPermissionUseCase`, a
 * company that has re-granted either permission to a custom role gets exactly
 * the audience its own RBAC configuration implies, with no second vocabulary to
 * keep in step.
 *
 * A test pins both strings to `AVAILABLE_PERMISSIONS`, so an audience can never
 * name a permission no role can hold and no `requirePermission` call enforces.
 */

/** "Report Generated → Users with required report permission". */
export const REPORT_NOTIFICATION_PERMISSION = "report-settings:view";

/** "Integration Failed → Users with required integration permission". */
export const INTEGRATION_NOTIFICATION_PERMISSION = "integration:view";
