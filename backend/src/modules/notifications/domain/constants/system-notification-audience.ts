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

/**
 * "Report Delivery Failed → Notify the owner about delivery failure" — the row
 * the Excalidraw itself marked "Deferred until WhatsApp delivery exists", closed
 * by Milestone 26.
 *
 * That row says "the owner" where the other two system rows name a permission,
 * and the architecture defines no owner: there is no users collection, no owner
 * flag on a company, and `notification_recipients` records observed users
 * without any notion of seniority. The reading applied here is the Notification
 * Recipient Rule's own — "System/scheduled events → resolve recipients from
 * notification_recipients → filter by required permission" — with the permission
 * being the one that governs the thing that failed. Delivery is configured by
 * `report_settings.deliveryChannel` and `deliveryDestination`, so the people who
 * can *read and fix* that configuration are exactly `report-settings:view`.
 *
 * It is therefore the same value as REPORT_NOTIFICATION_PERMISSION, and
 * deliberately a separate constant rather than a reuse of it: the two are the
 * same audience by derivation, not by definition, and a future decision to
 * narrow one must not silently move the other.
 */
export const REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION = "report-settings:view";

/**
 * Where the "Report Generated" notification sends its reader — Milestone 40.
 *
 * The single `redirectPath` the frozen architecture supplies: the Excalidraw's
 * `notifications` sample document carries `"redirectPath": "/reports"`, on this
 * trigger and no other. It sits beside the permission because the two describe
 * the same notification — who receives it, and where it takes them.
 *
 * A **frontend** route, not an API path. It is handed to a browser, and
 * `/api/reports` would send a reader to a JSON document rather than a page.
 *
 * The other four triggers deliberately have no constant here: no route map
 * exists for them, and inventing one would send a reader somewhere that may not
 * exist. They store `null`, exactly as they did before this milestone.
 */
export const REPORT_NOTIFICATION_REDIRECT_PATH = "/reports";
