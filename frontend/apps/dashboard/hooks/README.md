# hooks/

Feature hooks - `useApplications`, `useReports` and friends - which sit between
the pages and TanStack Query on the canvas's dashboard data-flow diagram:

    Page / Client Component -> Feature Hook -> TanStack Query
      -> Shared API Client -> HTTP REST -> Backend API

`use-applications.ts` and `use-application-mutations.ts` are the first, built in
Milestone 43. `query-keys.ts` holds the TanStack Query cache keys in one place,
so an invalidation after a mutation cannot miss a list because its key was
spelled differently at the call site.
