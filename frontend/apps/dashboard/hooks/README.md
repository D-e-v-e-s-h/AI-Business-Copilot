# hooks/

Feature hooks - `useApplications`, `useReports` and friends - which sit between
the pages and TanStack Query on the canvas's dashboard data-flow diagram:

    Page / Client Component -> Feature Hook -> TanStack Query
      -> Shared API Client -> HTTP REST -> Backend API

Empty in Milestone 41 by design: there is no feature to hook up yet.
