import { AnalyticsWorkspace } from "../../../features/analytics/analytics-workspace";

/**
 * Analytics — the snapshots the scheduled report pipeline records, read-only.
 *
 * A thin Server Component: the section holds the selected application, its
 * filters and the open snapshot, so the client boundary starts one level down,
 * in the feature, rather than here.
 */
const AnalyticsPage = () => <AnalyticsWorkspace />;

export default AnalyticsPage;
