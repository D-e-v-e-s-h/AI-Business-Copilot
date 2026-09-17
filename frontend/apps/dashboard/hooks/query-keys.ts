import type {
  ListActivityLogsQuery,
  ListAiRolesQuery,
  ListAnalyticsForApplicationQuery,
  ListAnalyticsQuery,
  ListApplicationsQuery,
  ListConversationsQuery,
  ListNotificationsQuery,
  ListReportsQuery
} from "@copilot/types";

/**
 * TanStack Query cache keys, defined in one place so an invalidation after a
 * mutation cannot miss a list because its key was spelled differently at the
 * call site.
 *
 * `applications.lists()` is the prefix every list query shares, so invalidating
 * it clears every page and every status filter at once — which is what a create,
 * a rename or a status change actually affects.
 */
export const queryKeys = {
  applications: {
    all: ["applications"] as const,
    lists: () => [...queryKeys.applications.all, "list"] as const,
    list: (query: ListApplicationsQuery) => [...queryKeys.applications.lists(), query] as const,
    details: () => [...queryKeys.applications.all, "detail"] as const,
    detail: (integrationId: string) => [...queryKeys.applications.details(), integrationId] as const
  },
  conversations: {
    all: ["conversations"] as const,
    lists: () => [...queryKeys.conversations.all, "list"] as const,
    list: (query: ListConversationsQuery) => [...queryKeys.conversations.lists(), query] as const,
    details: () => [...queryKeys.conversations.all, "detail"] as const,
    detail: (conversationId: string) => [...queryKeys.conversations.details(), conversationId] as const
  },
  /**
   * Roles and their permission sets are separate key spaces because they are
   * separate resources with separate permissions: a reader may hold `role:view`
   * without `permission:view`, in which case the role list loads and the matrix
   * does not. Sharing a prefix would tie the two together.
   */
  roles: {
    all: ["roles"] as const,
    lists: () => [...queryKeys.roles.all, "list"] as const,
    list: (query: ListAiRolesQuery) => [...queryKeys.roles.lists(), query] as const,
    details: () => [...queryKeys.roles.all, "detail"] as const,
    detail: (roleId: string) => [...queryKeys.roles.details(), roleId] as const
  },
  permissions: {
    all: ["permissions"] as const,
    /** The vocabulary itself — one list for the whole session. */
    available: () => [...queryKeys.permissions.all, "available"] as const,
    forRole: (roleId: string) => [...queryKeys.permissions.all, "role", roleId] as const
  },
  /**
   * The two listings are separate key spaces because they are separate routes
   * with different shapes — one paginated envelope, one bare array — and no
   * filter in common. Sharing a prefix would let a refetch of one appear to
   * serve the other.
   */
  analytics: {
    all: ["analytics"] as const,
    lists: () => [...queryKeys.analytics.all, "list"] as const,
    list: (query: ListAnalyticsQuery) => [...queryKeys.analytics.lists(), query] as const,
    applications: () => [...queryKeys.analytics.all, "application"] as const,
    application: (applicationId: string, query: ListAnalyticsForApplicationQuery) =>
      [...queryKeys.analytics.applications(), applicationId, query] as const,
    details: () => [...queryKeys.analytics.all, "detail"] as const,
    detail: (analyticsId: string) => [...queryKeys.analytics.details(), analyticsId] as const
  },
  reports: {
    all: ["reports"] as const,
    lists: () => [...queryKeys.reports.all, "list"] as const,
    list: (query: ListReportsQuery) => [...queryKeys.reports.lists(), query] as const
  },
  /**
   * Keyed by `applicationId` rather than by `reportSettingId`, because that is
   * what the read route takes and what a caller has before any settings exist -
   * a `reportSettingId` only comes back once there is a document to have one.
   */
  reportSettings: {
    all: ["report-settings"] as const,
    detail: (applicationId: string) => [...queryKeys.reportSettings.all, applicationId] as const
  },
  /**
   * One namespace, not two. The listing and the `unreadCount` come from the
   * same route, and all four notification writes move both — so there is
   * nothing here to narrow the way a permission save narrows away from the role
   * listing. Narrowing would leave a stale unread count on screen, which is the
   * one number this section exists to show.
   *
   * There is no detail key: `GET /api/notifications/:notificationId` exists and
   * the shared API client covers it, but nothing in this dashboard reads one
   * notification on its own — the listing already carries every field.
   */
  notifications: {
    all: ["notifications"] as const,
    lists: () => [...queryKeys.notifications.all, "list"] as const,
    list: (query: ListNotificationsQuery) => [...queryKeys.notifications.lists(), query] as const
  },
  /**
   * One namespace, and no detail key. `GET /api/activity-logs/:activityLogId`
   * exists and the shared API client covers it, but nothing in this dashboard
   * reads one log on its own: the listing already carries every field, down to
   * the metadata the row expands to show.
   *
   * Nothing invalidates this namespace either - the section is read-only, and
   * the only writer is the backend itself, recording activity as business
   * operations succeed. It refreshes on refetch and on navigation.
   */
  activityLogs: {
    all: ["activity-logs"] as const,
    lists: () => [...queryKeys.activityLogs.all, "list"] as const,
    list: (query: ListActivityLogsQuery) => [...queryKeys.activityLogs.lists(), query] as const
  },
  messages: {
    all: ["messages"] as const,
    /**
     * Every page of one conversation's transcript shares this prefix, so
     * sending a message can invalidate the whole transcript at once — a new turn
     * adds two messages and can therefore change which page anything sits on.
     */
    conversation: (conversationId: string) => [...queryKeys.messages.all, conversationId] as const,
    page: (conversationId: string, page: number | "last") =>
      [...queryKeys.messages.conversation(conversationId), page] as const
  }
} as const;
