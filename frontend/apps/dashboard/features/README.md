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

`access-control/` is the fifth, built in Milestone 48: the company's custom AI
roles, their lifecycle and what each of them grants — the management half of the
RBAC every other section's 403 depends on. **Custom roles only**: the six
predefined roles are immutable backend constants with no document, excluded from
`GET /roles` by the backend itself, and neither their names nor the permission
vocabulary is copied into this frontend. The matrix is built from
`GET /permissions` at runtime, grouped by the prefix before `:`, and saved as a
complete set because the backend replaces rather than merges. There is no
delete, because there is no delete route.

`notifications/` is the sixth, built in Milestone 49: the messages the Copilot
addressed to the signed-in user, read and cleared but never created - the
backend's trigger table is "Internal (Not Exposed)". All six existing routes are
covered and none was added. `unreadCount` is shown **inside this page only** -
no header bell, no sidebar badge, since the canvas's Dashboard Layout names
neither - and it refreshes on refetch, navigation and mutation invalidation:
there is no polling, timer, WebSocket or streaming anywhere in this dashboard.
The two bulk routes act on the reader's whole collection rather than the
filtered page, and both dialogs say so; delete-all is a hard delete and says
that too. `redirectPath` becomes a link only through `toSafeRedirectPath`, which
refuses protocol-relative, backslash, whitespace-bearing and non-relative
values, and renders no link at all rather than a dead one.

`activity-logs/` is the seventh, built in Milestone 50: the permanent audit
trail of what happened in the company, read through the two read-only routes and
never written - logs are recorded by business operations through the internal
`ActivityLogger` port, so this feature has no mutation file at all. The five
filters are the frozen contract's own (`userId`, `action`, `resource`, `from`,
`to`) and they combine; `action` and `resource` render from the backend's closed
enums, so no control can offer a value its strict DTO would reject. They apply
on submit rather than on change, which is the one departure from Milestones 47
and 49: `userId` is free text - there is no users endpoint to build a picker
from - and applying per keystroke would fire a request per character. An
inverted date range is refused before it is sent and reported on the fields,
which does not replace the backend's own 400 on `query.from`. `SYSTEM` is shown
as a system actor rather than as a user id, and a row's `metadata` sits behind a
per-row disclosure, rendered as plain text and never as markup.

`overview/` is the eighth, built in Milestone 51: the `/dashboard` landing page,
and the only section with no route of its own behind it - there is no summary
endpoint and none was added. Six tiles compose the listings the other sections
already run, showing counts that are the backend's own `pagination.total` for
the exact query sent (or notifications' `unreadCount`) and newest-five lists;
nothing is summed, averaged or counted from rows. It defines no cache key space:
each tile calls that section's existing hook, so the mutations those sections own
already invalidate these figures. Five permissions are involved and no default
role holds all of them, so tiles request independently and fail independently - a
403 replaces one tile's body with the permission its routes require, a partial
failure leaves the figures that arrived on screen, and nothing is hidden behind a
local permission check.

The remaining section - Settings - is not implemented, and is blocked on a canvas
decision rather than on effort: it has no backend endpoint, no collection, no DTO
and no `settings:*` permission, and the canvas defines no contract for it.

Milestone 52 added the app's test runner, so these directories now hold
`*.test.ts(x)` files beside the code they cover, as `packages/api-client` and
`apps/widget` do. Five sections carry behaviour tests - notifications, activity
logs, access control, analytics and overview - and the helpers each section
exported pure are covered everywhere they exist. The shared harness lives in
`apps/dashboard/test/`: it stubs `fetch` rather than the API client, so the real
`@copilot/api-client` runs under every assertion. See the frontend README's
**Tests** section.
