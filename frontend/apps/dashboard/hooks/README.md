# hooks/

Feature hooks - `useApplications`, `useReports` and friends - which sit between
the pages and TanStack Query on the canvas's dashboard data-flow diagram:

    Page / Client Component -> Feature Hook -> TanStack Query
      -> Shared API Client -> HTTP REST -> Backend API

`use-applications.ts` and `use-application-mutations.ts` are the first, built in
Milestone 43. `query-keys.ts` holds the TanStack Query cache keys in one place,
so an invalidation after a mutation cannot miss a list because its key was
spelled differently at the call site.

`use-reports.ts`, `use-report-settings.ts` and `use-report-mutations.ts` were
added in Milestone 46. `useReportSettings` is the one hook that resolves a
backend 404 to a value rather than an error: for that route "this application
has never been configured" is the starting state of every application, and the
UI answers it with a create form.

`use-analytics.ts` and `use-analytics-api.ts` were added in Milestone 47. All
three of its hooks are reads and none has a mutation to invalidate it: analytics
documents are written by the scheduled report pipeline, so a snapshot appears
when a job runs rather than when the dashboard does anything.

`use-roles.ts`, `use-access-control-api.ts` and `use-role-mutations.ts` were
added in Milestone 48. `useRole` exists for a reason beyond the detail header:
it is where a selection that no longer resolves surfaces its 404, which is how
the workspace recovers. `use-role-mutations.ts` is the first to keep a `CONFLICT`
out of the toast as well as a `VALIDATION_ERROR` — a reserved name, a duplicate
name and a duplicate active mapping are all fixable in the field the person is
looking at.

`use-notifications.ts`, `use-notifications-api.ts` and
`use-notification-mutations.ts` were added in Milestone 49.
`use-notification-mutations.ts` is the one file here that toasts *every* failure:
elsewhere a `VALIDATION_ERROR` is suppressed because a form renders it against
its field, but this section has no form, so suppressing one would lose it. It is
also the only one that invalidates from `onError` - a 404 means the row is
already gone, `onSuccess` never runs, and the listing still has to catch up.

`use-activity-logs.ts` and `use-activity-logs-api.ts` were added in Milestone 50
and are the first pair here with no mutation file at all: the backend exposes
two reads and no write, because logs are recorded by business operations through
the internal `ActivityLogger` port. Nothing invalidates `queryKeys.activityLogs`,
and the namespace has no detail key - the listing already carries every field,
including the metadata a row expands to show.

`use-dashboard-overview.ts` was added in Milestone 51 and adds no query key and
no API-client method of its own: it composes the hooks above with fixed queries -
five `useApplications` counts at `limit=1`, one per status plus the unfiltered
total - so the overview's requests land in the existing namespaces and stay
correct without an invalidation of their own. Its `applicationId`-to-name
resolver reuses the identical query Reports, Analytics and the chat selector run,
so TanStack deduplicates it, and it is best-effort: a row falls back to the raw
id rather than waiting on a permission the reader may not hold.
