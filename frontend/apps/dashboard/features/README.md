# features/

Feature modules for the dashboard's nine sections, per the canvas's monorepo
tree. One directory per feature, each owning its components, its API calls and
its TanStack Query keys.

`applications/` is the first, built in Milestone 43. It is the reference
implementation for the remaining eight: page -> feature hook -> TanStack Query
-> shared API client -> backend, with field-level validation errors rendered
from the backend's own `VALIDATION_ERROR` envelope rather than re-checked here.

`chat/` is the second, built in Milestone 44: application selector, conversation
list with rename/archive/soft-delete, a paginated transcript landed on its
newest page, and a composer. One turn is one request and one answer — no
streaming, no WebSocket and no polling.

`reports/` is the third, built in Milestone 46: a filtered, paginated listing of
the PDFs the scheduled pipeline has produced, an authenticated blob download,
and the per-application report settings that schedule them. Report settings has
no route of its own because the canvas's tree names nine sections and
`report-settings/` is not one of them.

`analytics/` is the fourth, built in Milestone 47: the pre-calculated snapshots
the scheduled report pipeline writes, read through the three read-only routes
and never written. Two modes because the backend has two listings — a paginated
company-wide one with no filters, and a per-application one that takes a date
range and a cap and returns a bare array with no total to page by. Metrics render
generically from whatever `metrics[]` contains, as stat rows and CSS-only
comparison bars; no charting dependency is used anywhere in this dashboard.

The other five sections are not implemented yet.
