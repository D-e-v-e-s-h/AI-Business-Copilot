import { OverviewWorkspace } from "../../../features/overview/overview-workspace";

/**
 * Dashboard Overview.
 *
 * A thin Server Component, like every other section page: the tiles hold the
 * queries, so the client boundary starts one level down in the feature rather
 * than here.
 */
const DashboardPage = () => <OverviewWorkspace />;

export default DashboardPage;
