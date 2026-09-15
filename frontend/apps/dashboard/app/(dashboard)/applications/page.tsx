import { ApplicationsList } from "../../../features/applications/applications-list";

/**
 * Applications — the dashboard's word for the backend's Integrations.
 *
 * A thin Server Component: the list needs state (page, filter, dialog) so the
 * client boundary starts one level down, in the feature, rather than here.
 */
const ApplicationsPage = () => <ApplicationsList />;

export default ApplicationsPage;
