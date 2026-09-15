# features/

Feature modules for the dashboard's nine sections, per the canvas's monorepo
tree. One directory per feature, each owning its components, its API calls and
its TanStack Query keys.

`applications/` is the first, built in Milestone 43. It is the reference
implementation for the remaining eight: page -> feature hook -> TanStack Query
-> shared API client -> backend, with field-level validation errors rendered
from the backend's own `VALIDATION_ERROR` envelope rather than re-checked here.

The other eight sections are not implemented yet.
