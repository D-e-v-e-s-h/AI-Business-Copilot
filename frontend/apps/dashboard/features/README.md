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

The other six sections are not implemented yet.
