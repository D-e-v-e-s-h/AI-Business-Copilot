import { AccessControlWorkspace } from "../../../features/access-control/access-control-workspace";

/**
 * Access Control — custom AI roles and their permissions.
 *
 * A thin Server Component: the section holds the selected role, the filters and
 * the unsaved permission selection, so the client boundary starts one level
 * down, in the feature, rather than here.
 */
const AccessControlPage = () => <AccessControlWorkspace />;

export default AccessControlPage;
