import { ActivityLogsWorkspace } from "../../../features/activity-logs/activity-logs-workspace";

/**
 * Activity Logs — the permanent audit trail of what happened in the caller's
 * company.
 *
 * A thin Server Component: the section holds the filters, the page and the
 * per-row disclosures, so the client boundary starts one level down, in the
 * feature, rather than here.
 */
const ActivityLogsPage = () => <ActivityLogsWorkspace />;

export default ActivityLogsPage;
