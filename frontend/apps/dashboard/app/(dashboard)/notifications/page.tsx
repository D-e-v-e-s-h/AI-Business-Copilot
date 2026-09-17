import { NotificationsWorkspace } from "../../../features/notifications/notifications-workspace";

/**
 * Notifications — the messages the Copilot addressed to the signed-in user.
 *
 * A thin Server Component: the section holds the filter, the page and the
 * confirmation dialogs, so the client boundary starts one level down, in the
 * feature, rather than here.
 */
const NotificationsPage = () => <NotificationsWorkspace />;

export default NotificationsPage;
