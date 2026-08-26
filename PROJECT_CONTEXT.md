# AI Business Copilot — Frozen Project Context

## Purpose
This document is the textual implementation reference for the AI Business Copilot backend.

Chapters 1–9 are frozen. Do not redesign them during implementation unless a genuine technical issue requires a change. If a change is required, explain the issue and proposed change before implementing it.

The detailed visual architecture is maintained separately in the project's Excalidraw file.

## Backend Implementation Progress

- Milestone 1 — Node.js / TypeScript / Express Foundation: initialized the private npm backend, TypeScript configuration, Express app, JSON parsing, and server startup.
- Milestone 2 — Configuration and Environment Handling: added dotenv loading and Zod validation for runtime environment variables, including port and service configuration.
- Milestone 3 — Firestore and Redis Infrastructure: added centralized Firebase Admin/Firestore initialization and a lazy Redis client under infrastructure.
- Milestone 4 — Shared Error Handling: added typed error codes, `AppError`, centralized Express error middleware, and the standard API error response format.
- Milestone 5 — Zod Validation Infrastructure: added reusable request validation middleware; strict validation for body, query, and params; validated data through `request.validated`; centralized `VALIDATION_ERROR` handling; field-level validation errors; and validation middleware tests.
- Milestone 6 — JWT Authentication Middleware: added reusable main-application Bearer-token verification with the configured JWT secret, expiration and required identity-claim checks, validated `req.user` identity data, centralized `UNAUTHORIZED` responses, and authentication middleware tests. Login, refresh tokens, and authorization/RBAC remain separate future work.
- Milestone 7 — Authorization / RBAC: added reusable `requirePermission(permission)` enforcement middleware (`shared/middleware/authorize.middleware.ts`) that runs after `authenticateJwt` and depends only on a `PermissionChecker` use-case interface, never on Firestore/Redis directly. Added the `ai-permissions` module's domain repository interface and `CheckPermissionUseCase` (application layer), a Firestore-backed `PermissionRepository` implementation (permanent source of truth, reading `ai_roles`/`ai_permissions`), and a Redis `CachedPermissionRepository` cache-aside decorator (cache hit/miss, fail-open to Firestore on cache errors) — composed in a lazily-imported `modules/ai-permissions/index.ts` composition root so the enforcement path is only wired to real infrastructure at request time. When Firestore has no document for one of the six default roles, the repository falls back to the frozen permission matrix compiled into code (`domain/constants/default-permission-matrix.ts`); custom roles have no fallback and must exist in Firestore. Role/permission CRUD management APIs were intentionally not built (future module). Added tests covering allowed/denied permission checks, 403 Forbidden, authentication-failure 401 (unchanged from Milestone 6), Redis cache hit/miss, and default-role fallback.
- Milestone 8 — Integration Module: implemented the basic `integrations` module end-to-end following Route → Controller → Use Case → Domain/Repository Interface → Infrastructure Repository → Firestore, using the Integration field set from `Architecture_Design.excalidraw` (authoritative over the older PROJECT_CONTEXT.md field list, per user decision) — `integrationId, companyId, applicationName, applicationType, baseApiUrl, swaggerUrl, authenticationType, credentials (encrypted), injectSettings, settingsPath, swaggerHash, status, lastSyncedAt, createdAt, updatedAt`. Added: the `Integration` domain entity and `IntegrationRepository`/`ConnectionTester` interfaces; eight use cases (create, list, get by id, update, activate, deactivate, get status, test connection); strict Zod request DTOs (`create-integration.request.ts`, `update-integration.request.ts`, plus query/params schemas) with a shared `credentials.schema.ts` validating BEARER/API_KEY/OAUTH2 credential shapes against `authenticationType`, and separate response DTOs that omit internal-only fields (`swaggerHash`, raw `credentials` — only a `hasCredentials` boolean is exposed); a Firestore-backed `IntegrationRepository` implementation that encrypts credentials with AES-256-GCM (`infrastructure/crypto/credentials-cipher.ts`, key from `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY`) before writing and decrypts on read, so no other layer ever sees ciphertext; and a basic fetch-based `HttpConnectionTester` (`infrastructure/api-client/`) used only for `test-connection` (reachability + credential check against `baseApiUrl` — no Swagger/OpenAPI parsing, no OAuth2 token exchange, both explicitly out of scope). All 8 routes are mounted at `/api/integrations` behind `authenticateJwt` → `requirePermission(...)` → Zod validation, using the frozen `integration:*` permissions (Super Admin + Admin full access; Manager limited to `integration:view`, which also covers the status endpoint since no separate permission exists for it). `companyId` is always taken from `req.user`, never trusted from the request body/params. Duplicate `applicationName` within a company returns 409 CONFLICT (create and rename-via-update). `validateRequest` was widened to accept `z.ZodTypeAny` (not just `z.AnyZodObject`) so DTOs using `superRefine` for cross-field rules (e.g. `settingsPath` required when `injectSettings` is true; `credentials` shape must match `authenticationType`) still work, while preserving auto-`.strict()` for plain object schemas. `app.ts` now mounts the integration routes and the error middleware was moved to run after routes (it was previously registered before any routes existed, which would have silently missed their errors). Added 91 total passing tests (68 new) covering DTO validation, all 8 use cases, RBAC per operation, tenant isolation (company-scoped 404s), encryption round-trip, and the HTTP connection tester. Swagger/OpenAPI parsing, tool generation, the Tool Registry, and the Swagger change-detection cron remain out of scope (Milestone 9+).
- Milestone 9 — Swagger Validation & Tool Generation: added `POST /api/integrations/:integrationId/generate-tools` (permission `integration:generate-tools`, already in the frozen matrix from Milestone 7), implementing the excalidraw "Integration Sequence Diagram" generate-tools flow: Download Swagger → Validate OpenAPI → Generate LangGraph Tools → Store Tools (Redis) → Generate Swagger Hash → Update Integration (Status = ACTIVE). New domain services (pure, framework-free): `openapi-document.service.ts` — `parseOpenApiDocument()` validates a downloaded document is a supported OpenAPI 3.x specification via a loose/passthrough Zod schema (unlike our own request DTOs, unknown third-party OpenAPI fields are tolerated, not rejected; Swagger 2.0 is explicitly rejected with a distinguishing message), and `extractOperations()` walks `paths` to pull out method/path/operationId (synthesized when absent)/summary/parameters (inline parameters only — `$ref` parameters are skipped; `requestBody` becomes a synthetic `body` parameter) — full JSON-schema-level OpenAPI compliance validation is out of scope; `swagger-hash.service.ts` — `computeSwaggerHash()` produces a deterministic SHA-256 hash via recursive key-sorting, independent of source key order; `tool-generator.service.ts` — builds `GeneratedTool` objects (toolId, toolName, description, endpoint, method, parameters, keywords, applicationId — the frozen Tool Registry metadata shape) with keywords derived from tokenizing the tool name/description. New ports: `SwaggerFetcher` (implemented by fetch-based `HttpSwaggerFetcher`, JSON-only, 10s timeout, no auth header injection — swagger documents are treated as publicly fetchable) and `ToolCacheRepository` (implemented by `RedisToolCacheRepository`, storing tools as a JSON-serialized value under `tools:<integrationId>` with no TTL, since Redis is the only home for generated tools and they must survive restarts per the frozen "do not regenerate tools merely because the server restarted" rule). `GenerateToolsUseCase` composes these ports, translating any download/validation failure into `400 VALIDATION_ERROR` (the closest fit in the frozen error-code set; no external-dependency-specific code exists) and any missing integration into `404 NOT_FOUND`; on success it updates `swaggerHash`, `status: ACTIVE`, `lastSyncedAt`, and `updatedAt` on the Integration — no other Integration fields are touched. Reused the existing `IntegrationRepository`, JWT/RBAC/Zod middleware, and controller/DTO conventions from Milestone 8 without modification. Added 39 new tests (130 total) covering valid/invalid/unsupported-version OpenAPI documents, unknown-field tolerance, operation/parameter extraction (including `$ref`-skipping and synthesized operationIds), deterministic hashing (key-order independence), tool generation, Swagger download failure (non-2xx, invalid JSON, unreachable host), Redis/JSON cache round-tripping, the full use case pipeline, and RBAC/auth/validation through the route. Tool Registry query/search APIs, LangGraph workflow/chat, tool execution, the Swagger change-detection cron, and activity-log/notification automation remain out of scope (Milestone 10+).
- Milestone 10 — Tool Registry: built the reusable Tool Registry for tools generated in Milestone 9, at `modules/ai/tools/` — the Architecture_Design.excalidraw backend directory tree places `tools/` under `modules/ai/` (not a standalone module, not under `integrations/`), and per the Excalidraw-priority rule that placement governs. No REST API/controller/routes were added: neither the excalidraw's Integration API table nor PROJECT_CONTEXT.md Chapter 5's "Important API areas" list defines any Tool Registry endpoint — the excalidraw explicitly describes it as consumed internally ("LangGraph...first queries the Tool Registry, finds the best match, and then loads that tool from Redis"), so building routes would have been inventing an undefined API; this module is domain/use-case/infrastructure only, mirroring the ai-permissions module's precedent. Added: a `Tool` domain type (`domain/entities/tool.entity.ts`) that is a pure re-export of Milestone 9's `GeneratedTool` — not a redesign; a `ToolRegistryRepository` interface whose methods (`registerTools`, `listByApplication`, `getById`, `search`, `removeByApplication`) are all scoped to a single `applicationId`, never global, matching Chapter 8's "Tool Security" rule that a tool must never be resolved outside its owning application; five use cases — `RegisterToolsUseCase` (also satisfies "replace/update", since a full-set overwrite is the same operation as initial registration), `ListToolsForApplicationUseCase`, `GetToolByIdUseCase` (returns `null` rather than throwing — there is no HTTP boundary here to justify an AppError/status-code taxonomy), `SearchToolsUseCase` (basic keyword-substring/method filtering — explicitly not the hybrid keyword+vector search or OpenAI tool selection described for LangGraph, which remains Milestone 11+ work), and `RemoveToolsForApplicationUseCase` (available for a future integration-lifecycle cascade; not wired into Milestone 8's deactivate/update flows automatically, since no such cascade is defined by the architecture). Infrastructure: `RedisToolRegistryRepository` (`infrastructure/redis/tool-registry.repository.ts`) stores tools as a JSON array under the exact same `tools:<applicationId>` Redis key Milestone 9's `RedisToolCacheRepository` already uses — proven by a test that writes via Milestone 9's repository and reads via Milestone 10's on a shared fake Redis client — so this is the same Redis storage extended with by-id lookup/search/removal, not a second storage system; no Milestone 9 file was modified. Added 21 new tests (151 total) covering register/replace, list, get-by-id (including cross-application isolation), search (method, keyword, combined, and no-filter), remove, the Milestone 9 key-compatibility guarantee, and each use case's delegation to its repository.
- Milestone 11 — LangGraph AI Workflow: built the core LangGraph workflow at `modules/ai/graph/` (Excalidraw backend directory tree: `modules/ai/graph/`), consumed internally like Milestone 10's Tool Registry — no chat/WebSocket route exists yet, so this module has no controller/routes; the future Chat module is its caller. Added the real `openai` and `@langchain/langgraph`/`@langchain/core` packages (Chapter 2's frozen AI stack) plus required env vars `OPENAI_API_KEY` (required) and `OPENAI_MODEL` (optional, default `gpt-4o-mini`) in `config/env.ts` and `.env.example`, per explicit user sign-off — no key is logged, committed, or read by any test. Domain layer (framework-free): a trimmed `GraphState` type (Chapter 8's frozen shape minus `conversationId`/`conversationContext`, since conversation persistence/history has no Conversation/Message module yet, and minus `toolResults`, since this milestone binds but does not execute tools) with `IntentType` kept as the full frozen `NO_TOOL | SINGLE_TOOL | MULTI_TOOL` union though only the first two are ever produced (MULTI_TOOL stays reserved for V2, per Chapter 8); an `AiLanguageModel` port (analyzeIntent, selectTool, extractParameters, generateResponse — no `openai` import) and an `AiWorkflowPort` (no `@langchain/langgraph` import) so `RunAiWorkflowUseCase` never touches either package directly (Milestone 11 rule 7 / Chapter 10); a `ToolSearchPort` shaped exactly like Milestone 10's `SearchToolsUseCase.execute`, so the composition root wires that real use case straight through — no hybrid/vector search; two pure domain services, `findMissingRequiredParameters` (Chapter 8: "must not guess missing business-critical parameters") and `isFinalResponseValid` (Chapter 8: "do not use another LLM call merely for this lightweight validation" — checks non-empty and no leaked tool id/endpoint/credential-shaped text). Infrastructure: `OpenAiLanguageModel` (`infrastructure/llm/openai-language-model.ts`) implements the port via `chat.completions.create` with JSON-mode prompts for the three structured calls, plain text for response generation, and takes a narrow `ChatCompletionsClient` structural interface (not the real SDK type) so tests never construct a real client; `LangGraphAiWorkflow` (`infrastructure/llm/langgraph-ai-workflow.ts`) implements the workflow using a real `@langchain/langgraph` `StateGraph`: Intent Analysis → (SINGLE_TOOL) Tool Registry search → OpenAI Tool Selection → Parameter Extraction → Parameter Validation → Response Generation → Response Validation, with retry bounded by `MAX_RESPONSE_RETRIES = 2` (Chapter 8's frozen `MAX_RETRIES`) before falling back to a safe generic message — every node that hits an unrecoverable error (OpenAI failure, registry failure) sets that same fallback and short-circuits the remaining nodes rather than cascading further LLM calls, so the workflow itself practically never throws once given a non-empty `userMessage`. Actually executing the selected tool against the integration's `baseApiUrl` (API Client → Main Application API) was explicitly deferred by user decision — this milestone selects, extracts parameters for, and binds a tool, but does not call it. `RunAiWorkflowUseCase` (`modules/ai/graph/usecase/run-ai-workflow.usecase.ts`) validates `userMessage` is non-blank (400 VALIDATION_ERROR) and translates any non-`AppError` workflow failure to 500 INTERNAL_SERVER_ERROR, the closest fit in the frozen error-code set. Composition root (`modules/ai/graph/index.ts`) follows the established lazy-composition-root pattern (only it and `infrastructure/llm/openai-client.ts` import `config/env.ts`), wiring `OpenAiLanguageModel` + Milestone 10's `getSearchToolsUseCase()` into `LangGraphAiWorkflow`. Added 32 new tests (183 total, all mocked — no test imports `config/env.ts` or the real `openai`/`@langchain/langgraph` clients) covering both pure validators, the OpenAI adapter's JSON parsing/error paths, the use case's input validation and error translation, and the full compiled graph end-to-end: NO_TOOL and SINGLE_TOOL happy paths, missing-required-parameter (asks instead of guessing), no Tool Registry candidates, OpenAI selecting none of the candidates, intent-analysis failure (graceful fallback, no cascading calls), response-validation retry-then-succeed, retry-exhaustion fallback, and retry triggered by a leaked tool endpoint in the generated text.

- Milestone 12 — Chat: exposed the Milestone 11 LangGraph workflow over HTTP at `modules/chat/`, implementing the excalidraw's frozen `POST /api/chat/applications/:applicationId/messages` route only (no other Chat REST API table rows — conversation/message CRUD has no backing module yet). Route: `authenticateJwt()` → `requirePermission("chat:conversation:create")` (only frozen chat permission that fits "send a message"; all roles have it) → `validateRequest` (Zod: `sendMessageRequestSchema` — `message: string`, 1–4000 chars, strict; `applicationIdParamsSchema` — non-empty route param, strict) → `sendChatMessageController`. `companyId`/`userId` are always taken from `req.user`, never the body. `SendChatMessageUseCase` first calls `ApplicationLookup` (Milestone 8's `GetIntegrationUseCase`, wired in via a structural port) to confirm `applicationId` is a real Integration owned by the requesting company — 404 NOT_FOUND otherwise, satisfying "applicationId must be validated and scoped correctly" — then calls `AiWorkflowRunner` (Milestone 11's `RunAiWorkflowUseCase`, wired in via a structural port) and returns `{ message: <finalResponse> }`; throws 500 if the workflow ever returns a null response. Both ports keep `@langchain/langgraph`/`openai` out of the use case (rule 7). No Conversation/Message Firestore documents are created; no WebSocket, streaming, or persistence was added. Added 19 new tests (202 total): DTO validation, use case (application-lookup gating, 404/500 propagation), and full route E2E (JWT/RBAC/validation ordering, tenant-scoped input, 404 propagation).
- Milestone 13 — Analytics: implemented the read-only `analytics` module at `modules/analytics/`, exposing exactly the three endpoints in Architecture_Design.excalidraw's frozen "ANALYTICS APIs" table — `GET /api/analytics`, `GET /api/analytics/:analyticsId`, `GET /api/analytics/application/:applicationId?from=&to=&limit=` — no create/update/delete API is defined anywhere in the architecture. The `analytics` Firestore collection ("pre-calculated analytics... a snapshot of the business at a particular time") is populated by the out-of-scope Reports/cron pipeline (Chapter 6 "Daily Analytics Report": charts, PDF, WhatsApp delivery — Milestone 16+); this module only reads those documents, never computes or writes metrics. Domain: `Analytics` entity (`analyticsId, companyId, applicationId, date, metrics: AnalyticsMetric[], aiSummary, status, createdAt, updatedAt`, matching the excalidraw's example document exactly — `status` is left as an untyped `string` since no status enum is defined anywhere for this collection, unlike Integration's `PENDING/ACTIVE/INACTIVE/FAILED`); `AnalyticsRepository` interface (`findById`, `listByCompany`, `listByApplication`). Three use cases: `ListAnalyticsUseCase`/`GetAnalyticsUseCase` (mirror `ListIntegrationsUseCase`/`GetIntegrationUseCase`'s pagination and tenant-scoped-404 patterns exactly), and `ListAnalyticsForApplicationUseCase` (validates `from <= to` when both are given, 400 VALIDATION_ERROR otherwise — the one business rule not explicit in the excalidraw but implied by "date range" filtering). Infrastructure: `FirestoreAnalyticsRepository` (`infrastructure/firestore/repository/analytics.repository.ts`) follows `FirestoreIntegrationRepository`'s narrow-structural-client-interface pattern, extended with `">="/"<="` where-operators for the application endpoint's date-range filter; in-memory pagination/sorting (newest-date-first) for the expected-small per-company/per-application document count. All three routes require `authenticateJwt()` → `requirePermission("analytics:view")` (frozen matrix: Super Admin/Admin/Manager only) → `validateRequest`; `companyId` is always taken from `req.user`; the list-all endpoint paginates per Chapter 9's standard `page/limit` convention, while the application endpoint exposes only the excalidraw-defined `from/to/limit` query params (no `page`, matching the excalidraw's endpoint signature exactly) and returns a plain array with no `pagination` block. Added 22 new tests (224 total) covering both use cases' delegation/validation, tenant isolation and 404s, Firestore repository pagination/date-range/tenant/application scoping, and full route E2E (JWT 401 before RBAC, RBAC 403, Zod 400 for bad pagination/date params, 404 propagation, and application-scoped filtering). PDF/chart generation, scheduled reports, WhatsApp delivery, and AI-generated summaries remain explicitly out of scope (Reports module, Milestone 16+).

- Milestone 14 — Tool Execution: completed the deferred "API Client → Main Application API" path, keeping it internal (no execute-tool REST route, no new RBAC permission). Added `ToolExecutorPort` in the Tool Registry module's domain (`modules/ai/tools/domain/ports/tool-executor.ts`) rather than under `ai/graph`, so both Chat/LangGraph and the future Reports module can reuse it without depending on LangGraph, plus an `IntegrationLookup` port shaped like `GetIntegrationUseCase.execute` (the Chat module's `ApplicationLookup` precedent) for the tenant-scoped Integration lookup. `ExecuteToolUseCase` implements Chapter 8's "Tool Security" chain — resolve the tool application-scoped through the Milestone 10 registry, re-check `tool.applicationId`, validate required parameters, resolve the owning Integration (404 for a missing/cross-company application), require `status: ACTIVE`, then execute — and returns a `ToolExecutionResult` instead of throwing, since every caller must still answer the user when a call fails. Pure domain services carry the logic: `tool-request-builder.service.ts` (OpenAPI `{path}` substitution, query/header/cookie placement, the Milestone 9 synthetic `body` parameter as a JSON body, `baseApiUrl` path-prefix-preserving URL join, and credential/content-type header names reserved **case-insensitively** so a Swagger-declared `authorization` parameter cannot override, duplicate, or prefix the Integration credential — HTTP header names are case-insensitive and `fetch` comma-joins case-variant duplicates) and `tool-execution-policy.service.ts` (frozen error policy: stop on 400/401/403/404, retry 429/500/502/503/504, bounded by `MAX_TOOL_EXECUTION_RETRIES = 2` → at most 3 attempts, no infinite loop; transport failures with no HTTP status — timeout, connection refused — are retried too, a deliberate accepted extension of the status-code-only policy that changes which failures retry, never the bound). `HttpToolExecutor` (`infrastructure/api-client/`) is transport only — fetch, 10s timeout, JSON-or-text body parsing — and never throws. Milestone 8's authentication logic was extracted from `HttpConnectionTester` into a shared `integrations/domain/services/integration-authentication.service.ts` and reused by both paths: NONE/BEARER/API_KEY are supported; **OAUTH2 is explicitly refused before any request is made, failing closed in both `ExecuteToolUseCase` and `HttpToolExecutor`** so a future direct caller of the executor (Reports) cannot silently send an unauthenticated request — the architecture defines no OAuth2 token exchange (grant type, request encoding, caching/refresh), so no access token can be obtained without inventing that flow. `findMissingRequiredParameters` moved from `ai/graph` to `ai/tools` (it reasons purely over tool metadata and is now needed by both the graph node and the executor). In the workflow: `GraphState` regained the frozen `toolResults` field (plus a `toolExecutionFailed` flag), a `toolExecution` node was added between Parameter Validation and Response Generation, and Parameter Validation now branches "Missing → Ask User / Valid → API Client" so a tool is never executed with a guessed parameter; a failed call is recorded in `errors` and handed to Response Generation so the user still gets an answer. `ResponseGenerationInput` now carries `toolResults` + `toolExecutionFailed` (a boolean, never the raw error, so no internal detail reaches OpenAI). Added 51 new tests (275 total) covering the auth helper, the request builder, the retry policy, `HttpToolExecutor` against a real local HTTP server (success, each stopping status without retry, retry-then-succeed, retry exhaustion, unreachable host, non-JSON body, unfilled path template), `ExecuteToolUseCase` (tool security, cross-application isolation, missing parameters, tenant 404, non-ACTIVE integration, OAUTH2 refusal), and the graph's execution path. Reports, `report_settings`, WhatsApp, scheduling, hybrid/vector tool search, and conversation persistence remain out of scope. **[Later amended by Milestone 18, decision D2: executable integration statuses are now ACTIVE + FAILED; INACTIVE and PENDING remain blocked. The ACTIVE-only rule described above is the behaviour as shipped in this milestone.]**

- Milestone 15 — Reports: built on-demand report generation across two modules, matching the Excalidraw backend tree (`modules/report-settings/` and `modules/reports/`). **`sectionFieldMapping` was added to the `report_settings` collection by explicit user decision** and is now recorded in `Architecture_Design.excalidraw` (collection fields, an explanatory note, and a rewritten Report Generation Flow); it maps the customer's *existing* API response fields to each section's required data, so customers never modify their APIs and the backend never guesses which field is a business metric. Its shape is section-specific and frozen: `salesTrend`/`categoryWiseSales` → `{labelField, valueField}`, `topProducts` → `{nameField, valueField}`, `lowStockProducts` → `{nameField, stockField}`. **Report Settings** implements the Excalidraw's full "REPORT SETTINGS APIs" table — `POST /api/report-settings`, `GET /api/report-settings/:applicationId`, `PATCH /api/report-settings/:reportSettingId` — with `report-settings:view` on the read and `report-settings:update` on both mutations, because the frozen matrix defines no `report-settings:create` (same precedent as M8's status endpoint reusing `integration:view`); `companyId` always comes from the token, one settings document exists per application (409 CONFLICT on duplicate), and the domain rule "only enabled sections require a mapping" is validated against the *merged* result in the use case so PATCH cannot select an unmapped section. **Reports** (`GenerateReportUseCase`) implements the Excalidraw flow — Report Settings → resolve `sectionToolMapping` → application-scoped Tool Registry lookup → M14 Tool Execution → raw API response → apply `sectionFieldMapping` → normalize/validate → charts + AI narratives → PDFKit → Store Analytics — and is internal-only (no REST route, no permission: the architecture defines neither), returning a `SKIPPED`/`GENERATED` result that models the flow's "Is Report Enabled? → No → Skip" branch. Normalization is deterministic and guess-free: `field-path.service.ts` locates the row collection from the two configured paths' **longest common prefix** (so `"month"`/`"total_sales"` reads an array root and `"data.month"`/`"data.total_sales"` reads `response.data` — the architecture's two documented examples), which guarantees both fields come from the same row; values accept finite numbers and fully-numeric strings, labels accept non-empty strings and finite numbers, and **any unreadable row fails the whole section** rather than being skipped, since a chart drawn from a silently shortened dataset would misrepresent the business. A section becomes "No data available" — never a guess — when it is unselected, unmapped, mapped to another application's tool, unreachable, or unnormalizable. **Top 5 Products follows the rule the Excalidraw now states explicitly** ("Normalize using sectionFieldMapping, sort by valueField descending, then include the highest 5 products"): the ranking is performed here, on a copy of the normalized rows, and the customer API is never assumed to return products pre-sorted — ties keep the API's order (`Array.prototype.sort` is stable), so the ranking is deterministic for a given response. The other three sections are never reordered. M14 is reused unchanged through narrow ports (`ToolExecutionPort`/`ToolLookupPort` shaped like `ExecuteToolUseCase`/`GetToolByIdUseCase`), so no HTTP, authentication, credential, retry, or tenant logic is duplicated; the Tool Registry is untouched. `ChartJsChartRenderer` (Chart.js + chartjs-node-canvas) renders the Sales Trend bar and Category Wise Sales pie to PNGs; `PdfKitReportRenderer` writes the six Excalidraw sections in order (PDFKit is loaded via `createRequire` because its `exports` map sends a bare ESM `import` to the browser build, which throws on standard fonts). `OpenAiReportNarrator` reuses the M11 `ChatCompletionsClient` structural interface and receives **only normalized rows** — no toolIds, endpoints, credentials, or execution-error text; an unavailable section arrives as an empty array — and degrades to a neutral fallback rather than failing the report. The four sections are resolved **concurrently** (`Promise.all` over exactly four calls — bounded by construction, and only selected + fully mapped sections issue a call at all); each is failure-isolated, so a failing tool, a rejecting port, a failed chart render, or an unavailable OpenAI degrades only its own part while the rest of the report is still produced. M13's Analytics gained one write plus one scoped read (`AnalyticsRepository.save` / `findByApplicationAndDate` + `SaveAnalyticsSnapshotUseCase`, internal, no new route); the frozen `metrics: {key,label,value:number}[]` shape is preserved by storing **scalar roll-ups only** (sums for the two value series, counts for the two tables, unavailable sections omitted rather than recorded as a misleading zero), with full per-section detail living in the PDF — the M13 entity fields and read APIs are unchanged. The snapshot is **idempotent per application + date** ("Each document represents analytics for one date"): a re-run reuses the existing `analyticsId` and `createdAt` and moves only `updatedAt`, so repeated generation never creates duplicate documents for the read APIs to return twice; the lookup is company- *and* application-scoped, so one tenant's re-run can never overwrite another's. `GenerateReportUseCase` validates the report date with a pure domain service (`isValidReportDate`, no Zod/HTTP in the internal use case) before any tool call or persistence, rejecting non-existent calendar dates like `2026-13-01` / `2026-02-30` and malformed values like `26-01-01` — the value lands in `Analytics.date`, which the M13 read APIs range-filter by plain string comparison. The PDF is returned as a Buffer and not persisted: delivery and storage are later work. Added 156 new tests (431 total) covering field-path resolution, all four normalizers (including Top 5 ranking of unsorted, numeric-string, tied, and negative values), section/tool resolution, tenant and cross-application isolation, report-settings DTOs/use cases/repository/routes, roll-up metrics, report-date validation, snapshot idempotency, concurrent and independently-failing sections, real PNG chart rendering, real PDF output asserted by decoding the written text, mocked-OpenAI narratives, and failure handling. WhatsApp delivery, cron/BullMQ scheduling, activity logs, notifications, and WebSockets remain out of scope. Note: PROJECT_CONTEXT.md Chapter 4's older Report Settings field list (`sections, status, time, method`) is superseded by the Excalidraw's field set, per the standing Excalidraw-priority rule.

- Milestone 16 — BullMQ / Cron Jobs: added scheduled background report generation — `Scheduler → Get Active Report Settings → check enabled/time/timezone/frequency → Enqueue Report Job → BullMQ Worker → GenerateReportUseCase (M15) → Generated/Skipped` — reusing M15 whole through a narrow `ReportGeneratorPort`; no tool execution, authentication, retry, normalization, chart or PDF logic is duplicated. **Cross-tenant scheduler access** was added by explicit user decision as a single deliberate exception: `ReportSettingsRepository.listEnabledAcrossCompanies()` (Firestore `where("isEnabled","==",true)`) plus the internal `ListActiveReportSettingsUseCase` — no controller, route, DTO or permission reaches it, every existing company-scoped method is unchanged, and each returned document keeps its own `companyId`/`applicationId`/`reportSettingId`. Before generating, `RunReportJobUseCase` re-reads the settings through the company-scoped `ReportSettingsLookupPort` (404 for another tenant) and requires the resolved `reportSettingId` to match the queued one, so a job whose setting/application relationship no longer holds is never generated. Scheduling logic is pure domain code (`reports/domain/services/report-schedule.service.ts`): `resolveZonedMoment` reads the local date and time-of-day through `Intl.DateTimeFormat` in the setting's **own IANA timezone** (never the server's, and DST-correct since no offset arithmetic is performed), and `isReportDue` returns due only when the setting is enabled, its `reportFrequency` is `DAILY` (the only value the architecture defines), and the local time has reached `reportTime`; an unusable timezone or `reportTime` makes that one setting not-due instead of throwing. The report date is the **local** calendar date (`YYYY-MM-DD`), which can differ from the server's UTC date. The comparison is "at or after `reportTime`" so a scheduler that was down at the exact minute still produces that day's report — but a setting whose `updatedAt` falls after today's `reportTime` **in its own timezone** is not back-filled: enabling a report at 22:00 with `reportTime` 08:00 runs the next local day, while an outage (which never rewrites `updatedAt`) still catches up. An unreadable `updatedAt` never blocks a report. **Duplicate prevention is BullMQ's own job-id uniqueness** — `report-<reportSettingId>-<reportDate>` (`buildReportJobId`), deliberately **colon-free** because BullMQ rejects custom ids containing `:` except through a legacy branch its source marks for removal — with finished jobs retained 48h so the id stays reserved for that report date in every timezone; no second persistence mechanism was introduced. A run that exhausted its retries is the one job an existing id does not block: `BullMqReportQueue` replaces a job still in the `failed` state after a **1-hour recovery cooldown** (far longer than the worker's ~90s retry window, so recovery can never become a retry loop), reusing the same payload so the report date stays fixed; queued, running and completed jobs are never touched. **Job payloads are the four identifiers only** (`reportSettingId, companyId, applicationId, reportDate`); `parseReportJobPayload` rejects a payload with any missing, blank or extra field, so credentials, tokens, raw API responses and user information can neither be queued nor processed. Retries are bounded at `attempts: 3` (one attempt + the frozen `MAX_RETRIES = 2`) with exponential backoff; because the queued `reportDate` is fixed at scheduling time, a retry re-enters M15's application+date-idempotent analytics snapshot and updates that day's document rather than creating a duplicate. A report that cannot be queued is isolated to that tenant, counted, and returned in the scan result's `failures` (identifiers and a reason only), which the scheduler processor logs through the existing `console` mechanism — so a systematic enqueue failure is visible instead of silent; quiet ticks log nothing. Infrastructure: `infrastructure/queue/report-queue.ts` (constants, the `BullMqReportQueue` adapter and the worker processors, all against a narrow structural queue interface — no BullMQ import, so tests need no Redis) and `infrastructure/queue/client.ts` (real `Queue`/`Worker` construction on the **existing** ioredis client, not a second Redis system). Report-worker concurrency is the validated `REPORT_WORKER_CONCURRENCY` env var (`config/queue.ts`: integer, default **1**, hard-capped at 20 so outbound concurrency can never be unbounded); the scheduler tick stays serial. `jobs/report.job.ts` registers a BullMQ job scheduler (`upsertJobScheduler`, cron `* * * * *`) so a fleet produces one scan per minute in total rather than one per instance, and starts both workers; it reaches the Reports composition root through a **runtime import** (the authorization-middleware pattern), so startup wires only queues and workers — the M15 graph (chart canvas, PDFKit, OpenAI, Firestore) is built when a job first needs it, and a failure there fails that job, not the API. `server.ts` starts the jobs after `listen` and closes them on shutdown, logging rather than failing the API if the queue is unreachable; both workers log `failed` and `error` events. Added 81 new tests (512 total, no Redis required) covering zoned moment/DST/invalid timezones, `reportTime` parsing, due/not-due, DAILY-only frequency, local report-date calculation, the no-back-fill rule and outage catch-up, the cross-tenant query and its tenant-identifier preservation, colon-free/deterministic job ids, enqueueing, duplicate prevention (same date, next date, concurrent race, waiting/active/completed states), failed-job recovery and its cooldown, payload minimality, per-tenant failure isolation and its logging, worker-concurrency configuration and defaults, lazy per-job construction, payload rejection, tenant/application mismatch refusal, worker execution, and failure propagation for retry. WhatsApp delivery, activity logs, notifications, `analytics.job.ts` and `cleanup.job.ts` (no behaviour is defined for the latter two anywhere) remain out of scope.

- Milestone 17 — Testing and Integration Verification: no new business functionality. The milestone proved that the M1–M16 modules work across their boundaries and that the implementation follows the frozen architecture, and it corrected two places where the shipped HTTP behaviour did not match the frozen Chapter 9 error contract. **Two conformance fixes** (approved before implementation; neither extends the architecture — Chapter 9 already specified the correct behaviour and the code deviated from it, so `Architecture_Design.excalidraw` was not modified): (1) `shared/middleware/error.middleware.ts` now translates body-parser failures — which are thrown by `express.json()` before any route or Zod schema is reached, and so previously fell through to the 500 branch and were logged as "Unexpected application error." — into the standard `400 VALIDATION_ERROR` envelope, with the body-parser `type` carried in `error.fields.body`; the translated set is `entity.parse.failed`, `entity.verify.failed`, `entity.too.large`, `request.aborted`, `request.size.invalid`, `parameters.too.many`, `charset.unsupported`, `encoding.unsupported`. `entity.too.large` is deliberately included: body-parser raises it as 413, which is not in the frozen status set, and an oversized body is still invalid request data. (2) `app.ts` gained a terminal not-found handler registered after the routes and before the error middleware, so an unmatched path returns the standard `404 NOT_FOUND` envelope instead of Express's built-in HTML error page — previously the one 404 a client could not parse like every other error. A path that is unmatched *beneath* a mounted router still returns 401, because each router registers `authenticateJwt()` with `.use()` across its whole mount point; that is intentional and now asserted, since it stops an unauthenticated caller from probing which sub-paths exist. **Integration coverage added** (43 tests, 555 total, no existing test modified and no duplicate unit tests): the audit found that although each module and adapter was well covered, *no test imported `src/app.ts`, any real `*.routes.ts`, or any composition root* — every HTTP test rebuilt its middleware chain by hand, so a wrong mount path, a typo'd permission string or a missing middleware in a real route file would have failed nothing; and every cross-module seam was tested with fakes on both sides, so no test proved the real modules fit together. `test/app.routes.test.ts` runs against the real `app.ts` and real route files: it asserts by router-stack introspection that the mounted method+path set is exactly the frozen Excalidraw API surface (16 routes — an executable "no unintended routes" check), that each route carries exactly `requirePermission → validateRequest → controller` behind a router-level `authenticateJwt`, and that all 16 routes answer an unauthenticated request with the standard 401 envelope — all with no infrastructure, since authentication runs before any controller can reach a composition root. `test/chat-flow.integration.test.ts` wires the real `SendChatMessageUseCase` → `GetIntegrationUseCase` → `RunAiWorkflowUseCase` → `LangGraphAiWorkflow` (real `StateGraph`) → `SearchToolsUseCase` → `RedisToolRegistryRepository` → `ExecuteToolUseCase` → `HttpToolExecutor` → a real local `node:http` customer API, faking only the `AiLanguageModel` (OpenAI cannot be called from a test), Redis and Firestore; it covers NO_TOOL, SINGLE_TOOL, missing-required-parameter (asserting the customer API received *zero* requests), cross-application tool isolation, retry-then-fail on 503 (exactly 3 attempts) and stop-without-retry on 404, tenant 404 before the workflow runs, a non-ACTIVE integration, response-validation rejecting and regenerating an answer that leaked a tool endpoint, and that the user's JWT is never forwarded outbound while credentials stay encrypted at rest. `test/report-flow.integration.test.ts` runs the real M15 pipeline including real M14 tool execution, real Chart.js rendering and a real PDFKit document (asserted by its `%PDF-` header), faking only the narrator, and then **reads the resulting snapshot back through the real M13 `GetAnalyticsUseCase`, `ListAnalyticsUseCase` and `ListAnalyticsForApplicationUseCase`** — the report→analytics boundary nothing previously covered; it also covers Top 5 ranking from an unsorted six-row response, unselected/unmapped sections, cross-application mappings, one unreachable tool degrading only its own section, an unnormalizable row failing its whole section and being omitted from the roll-ups, scalar roll-up values, application+date idempotency, and tenant isolation in both directions. `test/scheduled-report-flow.integration.test.ts` closes the M16 handoff: the real `ScheduleDueReportsUseCase` → real `BullMqReportQueue` → a fake BullMQ client → the real `createReportJobProcessor` → real `RunReportJobUseCase` → the real `GenerateReportUseCase`, proving the payload the scheduler writes is the one the worker parses; it covers due/not-due on a fixed clock, payload minimality (exactly the four identifiers, rejecting a padded payload carrying a token), the worker's tenant/application re-validation, duplicate prevention across repeated ticks and across the next local day, bounded `attempts: 3` retries with the report date fixed in the payload so a retry updates that day's idempotent snapshot, failed-job recovery gated by the one-hour cooldown, running/completed jobs never being replaced, and per-tenant enqueue-failure isolation with identifier-only logging. Shared fakes live in `test/helpers/` (in-memory Firestore and Redis behind the repositories' own narrow structural interfaces, a real local HTTP server, entity fixtures, and the shared real report stack); helper files are not matched by the `*.test.ts` glob, and all new test files are flat in `test/` matching the existing convention. No emulator, no external service and no new dependency was introduced. **Architecture audit (read-only, passed):** zero framework/infrastructure imports inside any `usecase/` or `domain/` directory; `infrastructure/` imported only by the seven composition roots and `jobs/report.job.ts`; `config/env.ts` reachable only through composition roots, infrastructure clients, `server.ts` and `report.job.ts` (so `app.ts` imports with no environment configured at all); exactly 16 REST routes matching the Excalidraw tables with every permission drawn from the frozen list; Tool Registry, Tool Execution and report generation still internal; the reports module contains no HTTP, credential or retry code (every such mention is a comment), so M15 genuinely reuses M14 and M16 genuinely reuses M15; and all twelve `console.*` sites log fixed strings or `error.message`, never payloads or credentials. **[Later amended by Milestone 18, decision D2: executable integration statuses are now ACTIVE + FAILED; INACTIVE and PENDING remain blocked. The ACTIVE-only rule described above is the behaviour as shipped in this milestone.]**

- Milestone 18 — Swagger Change Detection / Sync: implemented `Architecture_Design.excalidraw`'s "Swagger Change Detection Flow Diagram" as a scheduled BullMQ pipeline — `Cron Job (every 6 hours) → Get All Syncable Integrations (ACTIVE + FAILED) → Download Swagger/OpenAPI → Validate Swagger → Generate Swagger Hash → Compare with Stored Hash → [Hash Same → Update lastSyncedAt → Stop] / [Hash Changed → Generate LangGraph Tools → Store Tools (Redis) → Update Swagger Hash → Update lastSyncedAt]` — reusing M9's generation logic, M10's Redis tool storage and M16's queue/cron patterns whole, with **no REST endpoint, no new permission, and no change to M15 report behaviour**; the single deliberate Milestone 14 change is the execution status rule described under D2 below. Eleven decisions (A–K) were approved before implementation; the Excalidraw was updated by the user (not by this milestone) to widen the scan step to "Get All Syncable Integrations (ACTIVE + FAILED)" and to add the note "ACTIVE integrations are synchronized normally. FAILED integrations are retried on subsequent sync cycles. INACTIVE and PENDING integrations are excluded. A successful sync restores FAILED → ACTIVE." — resolving a conflict raised and settled before coding, because decision E's "a later successful sync restores ACTIVE" is unreachable under an ACTIVE-only scan. **Deterministic tool IDs (decision A)** replace M9's `randomUUID()`: `computeToolId(applicationId, method, path)` = `tool-` + the first 32 hex characters of `sha256(applicationId + newline + METHOD + newline + normalizedPath)`, where normalization trims whitespace, collapses duplicate slashes, forces one leading slash and drops a trailing slash — path *template variable names* are deliberately preserved (`/products/{id}` and `/products/{productId}` declare different required parameters, so they are genuinely different tools). This is load-bearing rather than cosmetic: `report_settings.sectionToolMapping` stores toolIds, and an unattended regeneration with random ids would silently invalidate every mapped report section, rendering "No data available" with nothing logged and nothing for the owner to see. The id is scoped by applicationId, so the Tool Registry's application isolation is unaffected. **Reconciliation (decision D) stays full-set replacement** — the regenerated set overwrites the application's `tools:<applicationId>` Redis key wholesale; unchanged operations are identified by their deterministic ids, added operations receive new ones, deleted operations simply disappear. No per-operation diff engine and no Swagger snapshot storage were built. **Shared pipeline (decision I):** `SwaggerToolPipeline` (`modules/integrations/usecase/swagger-tool-pipeline.ts`) splits the flow at exactly the seam both callers need — `load()` does download → validate → hash and returns the parsed document *with* its hash; `generateAndStore()` does extract → build → store. That split is what lets the sync decide *after* hashing whether to regenerate **without downloading the document twice** (asserted by a test). `GenerateToolsUseCase` keeps its exact previous behaviour and its three-port constructor (composing the pipeline internally, so no existing test changed): an explicit user "Generate Tools" always regenerates and never consults the stored hash. **`SwaggerSyncUseCase`** re-reads the integration tenant-scoped (404 for another company), skips any integration no longer ACTIVE/FAILED (deactivated between scan and run — the owner's newer intent wins, and nothing is fetched or written), then compares hashes: **unchanged → update `lastSyncedAt`, regenerate nothing** (frozen rules 12/13); **changed, or `swaggerHash === null` → regenerate** — decision K's initial synchronization, so an ACTIVE integration that was activated without ever running Generate Tools gets a usable first tool set instead of being treated as "no change". **Status and timestamps (decisions B/E):** a successful sync — changed or unchanged — sets `status: "ACTIVE"` and advances `lastSyncedAt`, which is also what restores a previously FAILED integration; a failure sets `status: "FAILED"` and leaves `lastSyncedAt` **untouched**, so stale tools never look freshly checked, and leaves the previously generated tools in place so chat and reports keep working while the customer's Swagger host is down. `FAILED` was previously declared but assigned nowhere; it is now visible through the existing `GET /api/integrations/:integrationId/status`. A failure to write the FAILED marker never masks the original error. No `lastCheckedAt` field and no additional status values or failure fields were added, so **no Firestore schema change was required**. **Scheduling (decisions C/F/J):** `jobs/swagger-sync.job.ts` registers a BullMQ job scheduler on cron `0 */6 * * *` (`upsertJobScheduler`, so a fleet produces one scan per cycle in total) and starts both workers, reaching the integrations composition root through a **runtime import** like `report.job.ts`, so startup wires only queues and workers. Duplicate prevention is BullMQ's own job-id uniqueness with a **time-bucket id**, `swagger-sync-<integrationId>-<floor(epochMs / 6h)>` (colon-free and never all-digits, for the same BullMQ reasons M16 documented; `SWAGGER_SYNC_BUCKET_MS` is asserted equal to the cron cadence), since a sync has no report-date analogue; finished jobs are retained 24h so the id stays reserved for its window. Retries are `attempts: 3` (one attempt plus the frozen `MAX_RETRIES = 2`) with exponential backoff, and a retry is safe because a sync is idempotent by construction — an unchanged hash regenerates nothing and a changed hash rebuilds the same deterministic set from the same document. Unlike M16 there is deliberately **no failed-job recovery branch**: the next window is at most six hours away and the integration is already visibly FAILED, so recovery would add a mechanism with nothing left to fix. `SWAGGER_SYNC_WORKER_CONCURRENCY` (default 1, min 1, max 20) follows the M16 config pattern — `config/queue.ts` was refactored into one `workerConcurrencySchema(variableName, maximum)` factory so both variables share the validator while each keeps error messages naming its own variable (the existing M16 config test is unchanged and still passes). **Tenant isolation:** `IntegrationRepository.listSyncableAcrossCompanies()` is the one integration query that is not company-scoped (M16's `listEnabledAcrossCompanies` precedent) — internal-only, no controller/route/DTO/permission reaches it, every other method stays company-scoped, and it is implemented as one `==` query per syncable status rather than an `in` query so the repository's narrow structural Firestore client interface stays unchanged. The queue payload is **`companyId` + `integrationId` only** (narrower than M16's four fields — the Swagger URL, hash and credentials are all re-resolved at execution time), and `parseSwaggerSyncJobPayload` rejects any missing, blank or extra field, so a payload carrying a token is never processed. **Swagger fetching remains unauthenticated** (decision G): `HttpSwaggerFetcher` was not modified, and a protected Swagger endpoint fails through the M18 failure path rather than through an invented authentication mechanism. Activity Log and Notification steps of the flow are **deferred** (decision H), exactly as M9 deferred the same two steps of the manual flow. `infrastructure/queue/client.ts` gained the two sync queues and workers, and `closeQueues` was split into `closeReportQueues`/`closeSwaggerSyncQueues` so stopping one background feature never tears down the other's queues; `server.ts` starts and stops both independently, logging rather than failing the API if either queue is unreachable. Added 85 new tests (640 total, still no Redis, no emulator and no external service): deterministic tool ids (stability across regeneration, application/method/path sensitivity, normalization, renamed path parameters, surviving/added/deleted operations); the sync use case (unchanged-no-regeneration, changed-regeneration, initial sync on a null hash, FAILED on download/validation/storage failure with `lastSyncedAt` preserved, FAILED → ACTIVE recovery, skip-when-deactivated, cross-company 404 with nothing fetched, single-download, and the original error surviving a failed FAILED-marker write); the scan (payload minimality asserted against credential/URL/hash strings, per-tenant identifiers, injected clock, duplicates, per-tenant failure isolation and log-safe failure shape); the queue (deterministic/colon-free/window-bucketed ids, bucket-equals-cadence, retention-exceeds-window, strict payload parsing, bounded attempts, duplicate collapse within a window and re-queue in the next, lazy processor construction, worker payload rejection before any sync is attempted, and identifier-only scheduler logging); the Firestore cross-tenant query (ACTIVE+FAILED across companies, PENDING/INACTIVE excluded, tenant identifiers preserved, credentials decrypted); the new config variable; and a full `swagger-sync-flow.integration.test.ts` running the real scan → real `BullMqSwaggerSyncQueue` → fake BullMQ client → real processor → real `RunSwaggerSyncJobUseCase` → real `SwaggerSyncUseCase` → real `FirestoreIntegrationRepository` (in-memory Firestore) → real `HttpSwaggerFetcher` against a **real local `node:http` Swagger host** → real `RedisToolCacheRepository`, reading tools back through the real `RedisToolRegistryRepository` the workflow and reports actually use — covering initial sync, unchanged second cycle, changed regeneration with a **mapped toolId still resolving afterwards**, deleted-operation removal, failure marking with the previous tools left intact, FAILED→ACTIVE recovery on the next cycle, INACTIVE/PENDING exclusion, cross-tenant scanning with per-company scoping in both directions, duplicate collapse within a cycle, the Swagger request carrying **no credentials and no user token**, credentials staying encrypted at rest across the sync, and tools never being written outside the owning application's registry key. **Execution status rule (decision D2, resolved during the M18 pre-commit review):** the final review found that Milestone 18 made `FAILED` reachable for the first time (it was declared but assigned nowhere before), which silently activated Milestone 14's `status !== "ACTIVE"` gate in `ExecuteToolUseCase` — so a single failed Swagger sync would have suspended Chat tool execution and blanked every scheduled report section for that application until the next cycle. That consequence was a side effect rather than an intended rule: the M14 comment above the gate explicitly assumed "generate-tools always leaves a usable integration ACTIVE, so this only blocks explicitly disabled ones". By explicit user decision the gate now separates *owner intent* from *synchronization health* through a new domain predicate `isExecutableIntegrationStatus` (`EXECUTABLE_INTEGRATION_STATUSES = ["ACTIVE", "FAILED"]`): **PENDING and INACTIVE still block execution before any outbound request** (tools were never generated / the owner switched the application off), while **ACTIVE and FAILED permit it**, because FAILED records only that the last Swagger synchronization failed — not that the customer's business API is unreachable — and the tools in Redis remain the last known-good set. The set coincides with `SYNCABLE_INTEGRATION_STATUSES` today but is deliberately kept independent: one decides what the scheduler scans, the other what may be called outbound. M18's own FAILED recovery behaviour is unchanged (failure still sets FAILED, FAILED is still scanned, a successful sync still restores ACTIVE), and every other Milestone 14 guarantee — application-scoped tool resolution, tenant isolation, required-parameter validation, credential handling and the OAUTH2 fail-closed refusal — is untouched and re-asserted by regression tests for a FAILED integration. WhatsApp delivery, activity logs, notifications, conversation persistence, WebSockets, vector search, MULTI_TOOL, `analytics.job.ts` and `cleanup.job.ts` remain out of scope.

- Milestone 19 — Conversation & Message Persistence: completed the frozen Chat flow (`Architecture_Design.excalidraw` "Chat Flow Diagram" / Chapter 6 "Chat") by storing conversations and messages, and implemented the seven remaining rows of the excalidraw's Chat API table. **No schema or flow change was required, so `Architecture_Design.excalidraw` was not modified.** Fourteen decisions (D1–D14) were approved before implementation. Two new Firestore collections, both top-level and both with the excalidraw's field set (authoritative over PROJECT_CONTEXT.md Chapter 4's shorter lists, the Milestone 8 precedent): `conversations` (`conversationId, companyId, applicationId, userId, title, status, lastMessageAt, createdAt, updatedAt`) and `messages` (`messageId, conversationId, companyId, applicationId, userId, senderType, content, contentType, status, toolsUsed, metadata, createdAt`) — messages are their own collection rather than a subcollection, since the excalidraw lists them alongside `conversations` and every message carries its own `conversationId`. Enum values, which the architecture only illustrated by example, were fixed by decision: conversation `ACTIVE | ARCHIVED | DELETED`, sender `USER | AI`, content type `TEXT | MARKDOWN` (user messages are stored `TEXT`, generated answers `MARKDOWN`), message status `PENDING | COMPLETED | FAILED`. **Module layout follows the excalidraw backend tree**: `modules/chat/conversation/` and `modules/chat/message/` as sibling submodules, each with its own domain/usecase/dto/controller/routes; the Milestone 12 send-message files under `modules/chat/` were left where they are, and their routers mount the two sub-routers so `authenticateJwt()` is applied once. **Ownership is user-level, not company-level**: conversations belong to exactly one user, every repository read is scoped by `companyId` + `userId` (enforced in the repository, not only in the use case), and the send path additionally requires the conversation's `applicationId` to match the route — a conversation owned by another user, another company, another application, or one that was soft-deleted all produce an identical `404 NOT_FOUND`, so nothing can be probed apart. `GetConversationUseCase` is the single place the rule lives; update/archive/delete and both message use cases resolve through it. **Persistence stayed in the Chat use cases, not in LangGraph**, resolving the one place the frozen documents disagreed: the LangGraph diagram draws "Save Message"/"Update Conversation" as graph nodes, while Chapter 8 "Responsibility Separation" says "Chat Service handles database operations and conversation retrieval" — the Chapter 8 text governs, so no persistence node was added and the graph stays framework- and database-free. `GraphState` regained the frozen `conversationId` and `conversationContext` fields (plus `AiWorkflowInput` and `ResponseGenerationInput`); `conversationContext` is typed as a minimal local `ConversationContextMessage = { senderType, content }` rather than Chapter 8's `Message[]`, because importing the Chat entity into `modules/ai/graph` would point a dependency at the graph's own caller. Chapter 8's "fetch recent/relevant conversation messages" was fixed at the **20 most recent messages**, oldest first, excluding the just-saved user message (which is already passed as `userMessage`). Conversation titles are generated **deterministically** from the first user message — whitespace-normalised, cut on a word boundary at 60 characters — with no extra OpenAI call, the same reasoning Chapter 8 applies to Response Validation. **Ordering without a schema change**: the frozen collection has no sequence field, so messages sort by `createdAt` with `messageId` as a deterministic tie-breaker, and the send path guarantees an AI reply's `createdAt` is strictly later than the user message it answers, so the tie-breaker never decides the meaningful case. Message history is oldest-first; the conversation list is ordered by `lastMessageAt` descending ("Conversations are sorted using lastMessageAt", matching the excalidraw's own `sortOrder=desc` pagination example), and renaming a conversation deliberately does not touch `lastMessageAt`. **Failure handling**: a workflow that throws or produces no final response still persists the user message plus an AI message with `status: FAILED` and a fixed safe content constant — the underlying error text is never written to Firestore — then propagates the error; a failing node *inside* the graph is unchanged Milestone 11 behaviour (frozen fallback answer, a successful turn stored as `COMPLETED`). **Soft delete is `status: DELETED`**, not a new `deletedAt` field: the documents survive (Firestore remains the permanent source of truth) but the conversation and all of its messages vanish from every read path, including `GET /api/chat/messages/:messageId`, so the delete is not cosmetic; `ARCHIVED` is different — an archived conversation and all of its messages remain readable and listable, but the conversation is closed to new messages: only an `ACTIVE` conversation can be continued (see refinement (1) below). Routes and permissions come straight from the frozen matrix's four chat permissions — reads `chat:conversation:view`, `PATCH` and archive `chat:conversation:update`, `DELETE` `chat:conversation:delete`, and the existing `POST` `chat:conversation:create`. The send DTO gained an **optional** `conversationId` (still `.strict()`, so `companyId`/`userId` in the body remain a 400), and the send response was extended to `{ conversationId, messageId, message }` because the frontend needs both ids; `messageId` is the persisted AI reply. Response DTOs omit `companyId`/`userId` and a message's `metadata` (debug-only per the excalidraw note); `toolsUsed` exposes tool identifiers but the customer API response is never stored ("Do not store complete API responses"). Two post-review refinements were then applied by explicit decision, neither of them a schema or flow change: (1) **an archived conversation cannot be continued** — `POST /api/chat/applications/:applicationId/messages` with an archived `conversationId` returns the same 404 as a missing one and never reactivates it, so archiving is the owner's statement that a conversation is finished; it remains fully readable (listable, openable, renamable, deletable), the restriction is only on adding messages, and it lives in a domain predicate (`isContinuableConversationStatus`) beside the existing `isReadableConversationStatus` rather than in `findById`, which must still return ARCHIVED conversations for the read/update/archive/delete paths. (2) **`GET /api/chat/conversations` requires an `applicationId` query parameter** and is scoped by `companyId` + `userId` + `applicationId` — "One conversation belongs to exactly one application", the excalidraw defines no query contract for that row and explicitly delegates the choice ("Each module will define its own allowed query parameters using Zod" / "Instead of creating many APIs, we'll use query parameters"); `lastMessageAt` DESC ordering and page/limit pagination are unchanged, and the filter is applied in the Firestore query itself. Activity logs and WebSockets remain out of scope. Tests went from 640 to 760: repository tests against the in-memory Firestore fake, use-case tests for every conversation/message operation, controller tests covering permissions, pagination, validation and DTO leakage, pure-domain tests for title generation and ordering, and a new `chat-persistence.integration.test.ts` running the real repositories, controllers, middleware and LangGraph end to end over multi-turn context, ownership isolation, archive, soft delete and both failure modes.

- Milestone 20 — Activity Logs: implemented the `activity_logs` collection, the two frozen "ACTIVITY LOGS APIs" rows, and the audit-trail write path that the Excalidraw's flow diagrams have carried as deferred "Create Activity Log" nodes since Milestone 9. **No schema or flow change was required, so `Architecture_Design.excalidraw` was not modified** — the collection fields, both endpoints, the query-parameter contract, the `activity-log:view` permission (Super Admin + Admin, already present in the frozen matrix and in `default-permission-matrix.ts` since Milestone 7) and the trigger table were all already defined there. Six decisions (D1–D6) were approved before implementation. **New module `modules/activity-logs/`** following the Excalidraw backend tree, with the Excalidraw's field set exactly (`activityLogId, companyId, userId, action, resource, resourceId, status, metadata, createdAt`) — authoritative over PROJECT_CONTEXT.md Chapter 4's three-field list, the standing Milestone 8 precedent. **Controlled vocabularies (D2)** replace free text, derived from the frozen trigger table rather than invented: `action` = `CREATE | UPDATE | ACTIVATE | DEACTIVATE | GENERATE`, `resource` = `INTEGRATION | TOOL | REPORT_SETTINGS | REPORT`, `status` = `SUCCESS | FAILURE`. The Excalidraw's own query examples (`?action=UPDATE`, `?resource=INTEGRATION`, `?resource=REPORT_SETTINGS`) are all valid values, and the list DTO validates against the vocabularies so a typo is a 400 naming the field rather than an empty page that reads as "nothing happened". Only `SUCCESS` is emitted: every trigger records *after* its business operation succeeded, so a failed operation leaves no misleading entry; `FAILURE` is declared so `status` is not a constant masquerading as a field and so a later milestone need not widen stored history (the same "declared first, assigned later" shape Milestone 18 used for `Integration.status = "FAILED"`). **Six trigger categories (D3), implemented as seven `record()` call sites** — the counts differ because "Integration Activated/Deactivated" is a single row of the frozen trigger table (and a single D3 bullet) covering two distinct operations, so it contributes two call sites. The seven are `CreateIntegrationUseCase` (CREATE/INTEGRATION), `UpdateIntegrationUseCase` (UPDATE/INTEGRATION), `ActivateIntegrationUseCase` (ACTIVATE/INTEGRATION), `DeactivateIntegrationUseCase` (DEACTIVATE/INTEGRATION), `GenerateToolsUseCase` (GENERATE/TOOL), `UpdateReportSettingsUseCase` (UPDATE/REPORT_SETTINGS) and `GenerateReportUseCase` (GENERATE/REPORT) — exactly the clearly-defined rows of the frozen trigger table and nothing else. The table's "User Sent Message" *(if required)* and "AI Generated Response" *(optional)* rows were deliberately **not** implemented: they fire on every chat turn and would double the Firestore writes per message. The Milestone 18 scheduled Swagger sync also regenerates tools, but its own "Create Activity Log" node stays deferred — the approved list names the explicit user action, and M18's queue behaviour was not to be touched. **Logging is emitted from the use case, never the controller**, so the audit trail follows the business operation rather than the HTTP shape; this required carrying the acting `userId` into six use cases (a required `userId` field on the create/update inputs, a third positional parameter on activate/deactivate/generate-tools), always taken from the verified JWT and never from the request. **Report generation has no user** — it is driven by the Milestone 16 scheduler, which has no JWT, exactly as `listEnabledAcrossCompanies()` exists because the scheduler has no tenant context. Rather than omit the frozen `userId` field or invent a user, system-initiated activity is attributed to a reserved `SYSTEM_ACTOR_USER_ID = "SYSTEM"` constant, which can never collide with a real userId because that value is only ever read from a main-application token. **Failure isolation (D5) lives in one place**: the internal `ActivityLogger` port's contract is that `record` never rejects, and `RecordActivityUseCase` implements it with a `try`/`catch` around the whole body, so no trigger site needs its own guard and a seventh trigger added later cannot start out unguarded. A failure is still surfaced through the existing `console` mechanism as identifiers plus `error.message` — never the metadata — matching the log-safety rule the Milestone 17 audit checked. **Metadata is safe and bounded by construction (D4)**: `sanitizeActivityMetadata` accepts only strings, finite numbers, booleans, `null` and string arrays (so a nested object — which is the shape of a raw API response or a credentials bag — cannot pass at all), drops keys matching a secret-name pattern, and caps key count (12), string length (200) and array length (20); it drops rather than throws, because it runs inside the best-effort path. The pattern deliberately does *not* match a bare "auth", which would swallow legitimate context like `authenticationType`. Each call site passes an explicit hand-picked object: identifiers, enum values, counts, and **field names only** for updates — so a credential rotation is auditable (`updatedFields: ["credentials"]`) without the credential ever being recorded. **Reads (D6)** are company-scoped from the verified token: `companyId` is the first `where` on both repository reads and is never optional, the list DTO is `.strict()` so a `companyId` query parameter is a 400 rather than a silently ignored field, and a `userId` filter narrows *within* the company and never widens it. A log belonging to another company and one that does not exist produce an identical 404. All five frozen filters are pushed into the Firestore query itself and compose ("These can also be combined"); sorting (newest first, with `activityLogId` as a deterministic tie-breaker so pagination cannot repeat or skip a document) and pagination are done in memory, following the `FirestoreAnalyticsRepository` precedent — which avoids an `orderBy` index, but does **not** mean the queries are index-free. **Deployment requirement: production Firestore will require composite indexes for the filtered activity-log queries.** Firestore maintains single-field indexes automatically, but a query combining equality filters with a range filter on a *different* field needs a composite index, and `GET /api/activity-logs?action=UPDATE&from=…&to=…` issues exactly that shape (`companyId ==` + `action ==` + `createdAt >=` + `createdAt <=`); without the index Firestore raises `FAILED_PRECONDITION` at runtime. This is not new to Milestone 20 — `FirestoreAnalyticsRepository.listByApplication` has shipped the identical equality-plus-range pattern (`companyId ==` + `applicationId ==` + `date >=`/`<=`) since Milestone 13 — and it is invisible to the test suite because the in-memory Firestore fake enforces no index requirements. The repository is correct as written; the indexes are infrastructure to be provisioned at deployment (the repository still carries no `firestore.indexes.json`/`firebase.json`, so this applies to Milestone 13's queries too and is tracked as deployment work rather than a code change). **One real bug was designed out rather than shipped**: the query contract filters by calendar date but `createdAt` is a full ISO timestamp, and comparing them directly fails asymmetrically — `"2026-08-10T11:45:00.000Z" >= "2026-08-01"` is correctly true but `<= "2026-08-10"` is **false**, so every log written on the range's own end date would silently vanish from an audit query. `toCreatedAtRange` expands each bound to the instant it means (`T00:00:00.000Z` / `T23:59:59.999Z`), and the behaviour is pinned by both a pure-domain test and a repository test. There is **no write endpoint**: the Excalidraw defines two read rows and the trigger table shows logs created by business operations, so writes happen only through the internal port — the same internal-only shape as the Tool Registry (M10), Tool Execution (M14) and report generation (M15). Tests went from 760 to 844 (84 new, no existing test removed or weakened; five existing test files gained the `userId` argument the changed signatures require, and `integration.controller.test.ts`'s exact-input assertion correctly caught the new field): vocabulary/guard tests, metadata-sanitizer tests (secret-shaped keys, nested objects, non-finite numbers, all three bounds), date-range tests including the end-date regression, use-case tests for record/list/get covering the never-rejects contract and log-safety of the failure message, repository tests covering company isolation in both directions, every filter individually and all five combined, ordering, tie-breaking and pagination, controller tests covering 401-before-403-before-validation, the rejected `companyId` parameter, vocabulary validation and both response envelopes, and a new `activity-log-triggers.integration.test.ts` that drives the **real** use cases, repositories, Swagger pipeline and M15 report stack and reads the resulting logs back through the real read use cases — asserting each of the six triggers fires, that a rejected business rule writes nothing, that a skipped report is not activity, that credentials/tool endpoints/business data never reach the audit document, and that a failing audit write leaves the business write persisted and the operation successful. Notifications (the other half of every flow diagram's deferred pair), WebSockets, access-control APIs, vector search, MULTI_TOOL and WhatsApp delivery remain out of scope.

- Milestone 21 — Notifications: implemented the `notifications` collection, all six frozen "NOTIFICATION APIs" rows, and the notification write path that the Excalidraw's flow diagrams have carried as deferred "Create Notification" nodes since Milestone 9. **No schema or flow change was required, so `Architecture_Design.excalidraw` was not modified** — the collection fields, all six endpoints, the three `notification:*` permissions (all six roles, already present in the frozen matrix and in `default-permission-matrix.ts` since Milestone 7) and the trigger table were all already defined there. Eight decisions (D1–D8) were approved before implementation. **New module `modules/notifications/`** following the Excalidraw backend tree, with the Excalidraw's field set exactly (`notificationId, companyId, userId, type, message, isRead, redirectPath, createdAt, updatedAt`) — authoritative over PROJECT_CONTEXT.md Chapter 4's older list (`notificationData, read, onClick`), the standing Milestone 8 precedent. **Recipient resolution (D1) is the decision that shaped the milestone.** A notification requires a `userId`, but three of the five trigger-table rows have no user: "Report Generated" runs on the Milestone 16 scheduler (payload is four identifiers, no user), "Integration Failed" on the Milestone 18 Swagger-sync cron (payload is `companyId` + `integrationId`), and "Report Delivery Failed" is unreachable because WhatsApp delivery does not exist. Milestone 20's `SYSTEM_ACTOR_USER_ID` does not transfer — an audit log only records *who acted*, whereas a notification addressed to `SYSTEM` is one no human can ever read — and the architecture defines **no users collection**, so "notify the owner" has no defined lookup. By explicit user decision only the two triggers carrying a real authenticated `userId` from the verified JWT were implemented — **Integration Created** and **Tools Generated** — and no users collection, SYSTEM recipient, broadcast `userId` or last-acting-user rule was invented. The other three rows stay deferred until a recipient-resolution mechanism exists (D2, D3), and the Milestone 18 Swagger-sync activity log stays out of scope (D8), so that flow's logging is unchanged. **Vocabulary and fields:** `type` is `SUCCESS | FAILURE` (D4), derived from the Excalidraw's own example document and its "success/failure notification" wording rather than a wider invented UI set; only `SUCCESS` is currently emitted, since both triggers notify after their operation has already succeeded — `FAILURE` is declared so a later milestone recording the deferred failure rows need not widen the stored vocabulary (the Milestone 20 `ACTIVITY_STATUSES` and Milestone 18 `FAILED` precedent). `redirectPath` is always `null` (D5): the field is part of the frozen collection but no frontend route map exists in either document, and the backend must not invent a path it cannot verify. **Deletes are hard (D6)** — unlike Milestone 19's conversations, which the Excalidraw explicitly calls a "soft delete" and whose collection has a `status` field to hold it; the notification rows say plainly "Delete a specific notification" / "Delete (clear) all notifications" and the collection has no status field, so soft-deleting would mean adding a field to a frozen collection. **Ownership** is `companyId` **+** `userId` on every read and write, enforced in the repository rather than only in the use cases (the Milestone 19 `ConversationOwner` precedent): a notification belonging to another user, another company, or one that does not exist all produce the same `404 NOT_FOUND`, and "all" in the two bulk rows can only ever mean the caller's own notifications. **The list contract (D7)** is `?page=&limit=&isRead=` — the Excalidraw defines no query parameters for this row (unlike the ACTIVITY LOGS APIs, which carry their own block), so Chapter 9 governs ("each module defines its own allowed query parameters through Zod"); the response carries the standard `pagination` envelope **plus `unreadCount`**, computed over the owner's whole collection rather than the filtered page so a bell badge does not change as the client pages or switches tabs. `isRead` is an explicit `"true" | "false"` enum rather than `z.coerce.boolean()`, which would silently read `?isRead=false` as `true`. The two bulk rows validate against a strict empty query schema, so `?userId=someone-else` on a clear-all is a 400 rather than a silently ignored parameter — which also keeps every route `requirePermission → validateRequest → controller`, the ordering the Milestone 17 route audit asserts. **Internal write port:** `Notifier.notify` never rejects, implemented once in `CreateNotificationUseCase` rather than at each call site, so no trigger needs its own `try`/`catch` and a trigger added later cannot start out unguarded — the Milestone 20 `ActivityLogger` guarantee exactly. A failure is logged with identifiers and `error.message` only, never the message text. There is no write endpoint: the trigger table is labelled "Internal (Not Exposed)", like the Report Settings and Activity Log trigger tables. Messages are bounded by a pure domain service (`notification-message.service.ts`: whitespace-normalised, cut on a word boundary at 300 characters), and carry the application's name and a tool count only — never credentials, base or Swagger URLs, or tool endpoints, asserted by tests. **Notifications and activity logs are parallel mechanisms, not one derived from the other**: different collections, different audiences (audit = Super Admin/Admin company-wide; notifications = every role, own records only), different vocabularies, and only partially overlapping triggers. `FirestoreNotificationRepository` follows the established narrow-structural-client pattern extended with document `delete()` (the only repository that hard deletes), with in-memory sorting (newest first, `notificationId` as a deterministic tie-breaker) and pagination, and bulk `markAllRead`/`deleteAll` issued in bounded 50-document chunks rather than one unbounded `Promise.all`. No WebSocket or realtime delivery was added — the architecture scopes WebSockets to chat only and defines no notification event contract. Added 66 new tests (910 total, still no emulator, Redis or external service): the type vocabulary and message bounding; all seven use cases including the never-rejects guarantee, mark-as-read idempotency and the 404-before-any-write paths; the Firestore repository (ownership isolation in both directions, ordering and tie-breaking, pagination, the `isRead` filter, `unreadCount` independence from the filter, per-owner bulk operations, hard deletion, and multi-chunk bulk runs); all six routes end to end (envelopes, RBAC per permission, `isRead=false` not coerced to `true`, scope-widening query parameters rejected before the use case runs, 401 before authorization); the updated Milestone 17 route audit (31 routes across six mounts, all six new rows probed); and `notification-triggers.integration.test.ts` running the real `CreateIntegrationUseCase` and `GenerateToolsUseCase` → real `CreateNotificationUseCase` → real Firestore repository → read back through the real list/get/mark/delete use cases, proving both triggers fire with the acting user as recipient, that a rejected business rule and a failed generate-tools run write no notification, that nothing sensitive reaches the document, that a failing notification write leaves the business write persisted, and that activity logs and notifications land in separate collections. WhatsApp delivery, report-generated and integration-failed notifications, conversation WebSockets, vector search, MULTI_TOOL, `analytics.job.ts` and `cleanup.job.ts` remain out of scope.

- Milestone 22 — Access Control (AI Roles & AI Permissions): implemented the nine frozen "ACCESS CONTROL APIs" rows at `/api/access-control`, completing the management half of the RBAC system whose *enforcement* half has existed since Milestone 7 — and with it the last unimplemented API table in `Architecture_Design.excalidraw`. **No schema or flow change was required, so `Architecture_Design.excalidraw` was not modified**: the two endpoint tables, the `access_control/ai_roles` + `ai_permissions` collection field sets, the `role:*`/`permission:*` matrices and the internal trigger table were all already defined there, and the seven permissions have been in `default-permission-matrix.ts` since Milestone 7 enforced by nothing. Eight decisions were approved before implementation. **The problem it closes:** Milestone 7's `FirestorePermissionRepository` resolves a caller's main-application `role` claim by querying `ai_roles` for `companyId` + `mappedMainRole` + `isActive`, then reads that role's `ai_permissions` document, falling back to the frozen matrix compiled into code only for the six default role names — "custom roles have no fallback and must exist in Firestore". Nothing could create those documents, so custom RBAC was unreachable code. **New module `modules/ai-roles/`** (Excalidraw backend tree) with the Excalidraw's field set exactly (`aiRoleId, companyId, roleName, mappedMainRole, isActive, createdAt, updatedAt`) plus six use cases; the ai-permissions module gained its presentation and write layers (`AiPermission` entity — `permissionId, roleId, companyId, permissions, isActive, createdAt, updatedAt` — three use cases, DTOs, controller, routes) while `CheckPermissionUseCase`, `PermissionRepository`, `FirestorePermissionRepository` and `CachedPermissionRepository.getPermissionsForRole` were left **untouched**. **Collection paths are unchanged (decision 3):** the Excalidraw draws the two collections nested under an `access_control/` heading, but Milestone 7 has queried them as top-level `ai_roles`/`ai_permissions` since it shipped, and re-pathing them would break authorization for every request. **The permission vocabulary is closed and canonical (decision 2):** `domain/constants/available-permissions.ts` holds the Excalidraw's "Final Permission List" — 25 strings — and both the request DTO and `UpdateRolePermissionsUseCase` validate against it, so a role can never be granted something no `requirePermission(...)` call asks for. The Excalidraw's AI_PERMISSIONS example document (`"ai:chat"`, `"ai:analytics:view"`, `"ai:reports:view"`, `"ai:settings:update"`) is treated as **illustrative**: none of those strings appears in the Final Permission List, in any permission matrix, or in a single enforcement call. `default-permission-matrix.ts` was deliberately not refactored to import the new constant; instead three tests pin the correspondence — every matrix permission is in the vocabulary, every vocabulary entry is granted to Super Admin, and **every `requirePermission("…")` string parsed out of the real route files is grantable** — so the two constants cannot drift without failing the suite. **The six predefined roles stay immutable and un-seeded (decision 5):** they remain code constants, and `isReservedRoleName` refuses both `roleName` and `mappedMainRole` claiming one of their names with a **409**. The reservation is what makes the decision enforceable rather than merely stated — Milestone 7 falls back to the frozen matrix only when *no* document matches, so a company document carrying `mappedMainRole: "Admin"` would silently replace the frozen matrix for every Admin of that company, editing a default role by another name. The check is **exact and case-sensitive**, matching Milestone 7's equality filter: a main role of `"admin"` is genuinely different from `"Admin"`, shadows nothing, and is allowed. This is the one place a literal reading of the Excalidraw's "Create a new AI role (default or custom)" was resolved by decision 5; "custom" means the customer's *other* main-application role strings, which is precisely the case Milestone 7 documented. **One active role per `mappedMainRole` per company (decision 6, 409 on violation):** Milestone 7's lookup is `.limit(1)`, so two active roles on one mapping would make the effective permission set depend on Firestore's document ordering. Enforced at create, at activation, and when an *active* role is remapped; an inactive role is exempt because enforcement cannot see it, which is why activate and deactivate are separate use cases (only activation can break the rule). **Targeted permission-cache invalidation (decision 4)** is the one genuinely new mechanism: Milestone 7 cached permissions cache-aside under `permissions:<companyId>:<mappedMainRole>` with a 300-second TTL and *no* invalidation path, which was correct while nothing could change a permission set at runtime. A new `PermissionCacheInvalidator` port (in the ai-permissions domain, used by both modules) is implemented by `RedisPermissionCacheInvalidator`, which lives in `infrastructure/redis/permission-cache.repository.ts` beside the `cacheKey` function so the reader and the invalidator can never disagree about the key; every mutation — create, update, activate, deactivate, permission upsert — drops exactly that key, and a **remapping drops both the old and the new** main role's entry. It is a required constructor parameter of all five mutating use cases (not optional like `ActivityLogger`/`Notifier`) so a future call site cannot be wired without it. `invalidate` **never rejects**: the Firestore write it follows has already succeeded, so a Redis outage degrades to the pre-existing TTL behaviour instead of failing a persisted change, and the failure is logged with the key but never the cached permissions. **One `ai_permissions` document per role, upserted (decision 8):** `PATCH /roles/:roleId/permissions` carries the role's **complete** new set, not a delta, because that is exactly how Milestone 7 reads it; a re-grant reuses `permissionId` and `createdAt` and moves only `updatedAt`, and `isActive: true` is always written so the document stays readable by enforcement. An **empty array is a valid full revocation** and is distinguishable from "no document" — Milestone 7 falls back to the matrix only when the query is empty, never when a document holds an empty array — while a role with no document yet reads as `permissions: []` rather than a 404, since the role exists and simply grants nothing. **No delete row for either resource:** the frozen tables define none and the matrix has no `role:delete`, so deactivation is a role's off switch; `isActive` is also not accepted in any request body, because activation has its own two rows and their own permissions. **Tenant isolation** is enforced in the repositories, not only the use cases: `companyId` always comes from the verified JWT, and a role that does not exist, one belonging to another company, and one reached through any of the five cross-company paths all produce an identical 404. `GetAiRoleUseCase` is the single definition of that rule; the two permission use cases resolve their role through it via a structural `AiRoleLookup` port (the Milestone 12/14 precedent), which is also how the permission upsert learns the `mappedMainRole` its cache key needs. **Routing:** a thin `accessControlRoutes` parent (in the ai-roles module, since every permission row except `GET /permissions` is addressed through `/roles/:roleId`) applies `authenticateJwt()` once and mounts the two sub-routers — the Milestone 19 chat-router precedent; mounting both directly in `app.ts` would verify the JWT twice on every `/roles/:roleId/permissions` request. **No activity log or notification is written (decision 7):** the frozen Access Control trigger table describes reads ("Fetch AI role and permissions", "Check if the user has permission", "Refresh permission cache if required"), not writes. `GET /roles` lists **persisted** roles only — the six predefined roles have no `aiRoleId`, `createdAt` or `updatedAt` to report, and synthesising them would put entries in the listing that `GET /roles/:roleId` could not resolve. Tests went from 910 to 1019 (109 new, no existing test removed or weakened; `test/helpers/firestore.ts` gained `limit()`, `empty` and per-document `get()` so the shared fake can also back Milestone 7's enforcement repository, and `app.routes.test.ts` now asserts **40 routes across seven mounts**): the reserved-name predicate including its case sensitivity; the vocabulary's three consistency checks including the route-file scan; all six role use cases and all three permission use cases; both Firestore repositories (ownership isolation in both directions, ordering, tie-breaking, pagination, the `isActive` filter, upsert-not-append, and an empty array round-tripping); the cache invalidator (targeted deletion, the exact shared key, no-op on a missing key, and the never-rejects guarantee); both controllers end to end (envelopes, 401-before-403-before-validation, `companyId`/`isActive` rejected from bodies, `isActive=false` not coerced to `true`, per-route permissions); and `access-control-flow.integration.test.ts`, which drives the real controllers, use cases, Firestore repositories and invalidator over one shared in-memory Firestore/Redis and then hits a protected route behind the **real** `requirePermission` → `CheckPermissionUseCase` → `CachedPermissionRepository` → untouched `FirestorePermissionRepository` — proving a role created and granted through the API is authorized on the *very next* request (the 403 that warmed the cache first is what makes that a real invalidation test), that revoking, deactivating and remapping take effect immediately, that a predefined role still resolves from the frozen matrix and cannot be shadowed, that the documents written are exactly the documents Milestone 7 reads, and that nothing lands in `activity_logs` or `notifications`. WhatsApp delivery, the three user-less notification triggers, WebSockets, hybrid/vector tool search, MULTI_TOOL, Swagger-sync activity logging, `analytics.job.ts`/`cleanup.job.ts` and the deployment-side Firestore composite indexes remain out of scope.

- Milestone 23 — Firestore Composite Indexes (Production Readiness): closed the one deployment gap that was a defect in *already-shipped* code rather than a missing feature, and it is the first milestone that changes no business behaviour at all. **No architecture decision was required and `Architecture_Design.excalidraw` was not modified** — the Excalidraw says nothing about deployment, indexes, rate limiting or health checks (verified by extracting all 152 of its text elements), and the required indexes are a pure consequence of the queries the repositories already issue. Scope was fixed by explicit user decision to the index core only: **no** logger, rate limiting, health endpoint, WhatsApp, WebSockets, vector search, or Swagger-sync activity logging. **The problem:** Firestore maintains single-field indexes automatically and can serve an all-equality query by merging them, but a query combining equality filters with a range filter on a *different* field needs a declared composite index or Firestore raises `FAILED_PRECONDITION` at request time. Two shipped read paths have exactly that shape — `FirestoreAnalyticsRepository.listByApplication` (`companyId ==` + `applicationId ==` + `date >=`/`<=`, Milestone 13) and `FirestoreActivityLogRepository.listByCompany` (`companyId ==` [+ `userId ==`] [+ `action ==`] [+ `resource ==`] + `createdAt >=`/`<=`, Milestone 20) — so `GET /api/analytics/application/:applicationId?from=&to=` and every date-filtered `GET /api/activity-logs` would have failed against real Firestore while the entire 1019-test suite passed, because the in-memory Firestore fake enforces no index requirements. Milestone 20 recorded this as a known deployment requirement; it survived M20, M21 and M22 unaddressed. **`backend/firestore.indexes.json` + `backend/firebase.json`** (placed alongside `package.json` by user decision) declare **nine** indexes: one for `analytics` (`companyId, applicationId, date` — which also serves `findByApplicationAndDate`'s three-equality query and the no-date `listByApplication`, since both match a prefix of it) and **eight** for `activity_logs`, because the frozen query contract makes all three of its equality filters optional and combinable and each of those 2³ subsets can be paired with the date range. `firebase.json` declares only `firestore.indexes`, with no `rules` entry: the backend uses the Admin SDK, which bypasses security rules, and pointing at a non-existent rules file would break `firebase deploy`. **No index is ordering-driven** — every list repository sorts and paginates in memory and issues no `orderBy`, which is what keeps the set this small. **A full audit of all ten Firestore repositories** established that these are the only two collections needing composite indexes: the other eight repositories' narrow structural client interfaces declare `where(field, op: "==", value)`, so the type system itself prevents them from issuing a range filter, and their multi-equality queries are servable by Firestore's index merging. **`test/firestore-indexes.test.ts` is the drift pin** and is deliberately observational rather than declarative: a `RecordingFirestore` client answers every query with nothing and captures its shape (which fields carry equality, which single field carries a range), and the test drives **every** repository through **every** query-issuing method and every reachable filter combination — including all 8 × 4 activity-log combinations and all four analytics date-range combinations — then asserts that each captured equality-plus-range query is covered by an index whose leading fields are exactly the equality set followed by the range field. Three further assertions make the pin bidirectional and non-vacuous: **no declared index is unused** by any captured query (a stale index costs storage and write latency on every document), the set of collections needing indexes is exactly `activity_logs` + `analytics`, and a **source scan** of the ten repository files asserts that exactly two of them widen their `where` operator beyond `"=="` — so widening a third, which is the change that would introduce a new index requirement, fails here until the author extends the driver and the index file. A `queries.length >= 50` guard stops the coverage assertion from passing vacuously if the driver ever stops exercising a repository, and one test asserts that document-id reads (`findById`) record no query at all, documenting why that family needs no index. **Both failure directions were verified by temporarily mutating the index file** (removing one index → the coverage test fails naming the exact uncovered query; adding an unused one → the stale-index test fails), then restoring it. **Two source comments were corrected**, neither a behaviour change: `FirestoreActivityLogRepository`'s doc comment claimed its in-memory sorting meant "no composite index requirement introduced", which read as a claim about the repository as a whole and was actively misleading for exactly the queries this milestone indexes — it now distinguishes the (true) absence of an ordering-driven index from the (required) filter indexes and points at the index file and its test; `FirestoreAnalyticsRepository` gained the same pointer. `FirestoreNotificationRepository`'s identical-sounding claim was left alone because it is true — that repository issues equality-only queries. Added 8 new tests (1027 total, still no emulator, Redis or external service). Deployment is `npx firebase-tools deploy --only firestore:indexes --project <id>` from `backend/`, documented in a new README "Deployment — Firestore composite indexes" section; index builds run in the background, and the endpoints without range filters keep working meanwhile. Still open and unchanged: WhatsApp delivery, the three user-less notification triggers, WebSockets, hybrid/vector tool search, MULTI_TOOL, Swagger-sync activity logging, `analytics.job.ts`/`cleanup.job.ts`, `infrastructure/storage/`, and the frozen tree's `config/{logger,swagger,constants}.ts` + `shared/middleware/{logger,rateLimit,tenant}.middleware.ts`. Also noted, not addressed: every list repository reads its whole filtered set and sorts/paginates in memory — appropriate at the expected per-company document counts, but not a strategy that scales indefinitely.

- Milestone 24 — Hybrid Tool Search (Keyword + Vector Similarity): implemented `Architecture_Design.excalidraw`'s "Hybrid Tool Search" LangGraph node and Chapter 8's "Keyword / Metadata Search + Vector Similarity Search → Top Matching Tools → OpenAI selects the best tool". **No schema or flow change was required, so `Architecture_Design.excalidraw` was not modified** — the node, its row in the component responsibility table, and the Tool Registry metadata it ranks were all already defined there; this milestone made the node do what the diagram says it does. Eleven decisions plus one clarification were approved before implementation. **The defect it closes** was a live one, not a hypothetical: the node had existed since Milestone 11, but it passed the user's *entire trimmed message* as `ToolSearchFilter.keyword` and `RedisToolRegistryRepository` matched it as a case-insensitive **substring** of the tool's concatenated `toolName + description + keywords`. A natural-language sentence is never a substring of a tool description, so the narrow search returned nothing on essentially every real turn and `langgraph-ai-workflow.ts` fell through to its documented fallback — a *second* call, `toolSearch.execute(applicationId, {})`, returning the application's **complete** tool set. For a customer whose Swagger yields 100+ operations, every SINGLE_TOOL chat turn therefore shipped the whole registry into the OpenAI Tool Selection prompt, which is exactly the token cost, latency and selection-accuracy profile the hybrid design exists to prevent. **Nothing in the frozen stack was added to fix it** (decision 1/2): Redis already stores the tool registry and OpenAI is already the reasoning provider, so no vendor, secret, external contract or infrastructure dependency is new. **Ranking is a two-half fusion.** The keyword half (`ai/tools/domain/services/keyword-rank.service.ts`) scores *distinct token overlap* using `tokenizeToolText` — the tool-generation tokenizer, exported from `tool-generator.service.ts` for this purpose rather than reimplemented, so the query is split on camelCase boundaries, lowercased and stripped of stopwords and one-character fragments **exactly as the keywords it queries were built**; a test drives every keyword of a really-generated tool back through the ranker to pin that correspondence. Counting distinct tokens rather than occurrences stops a long description outranking a precise match by repetition, and tools matching nothing are omitted rather than ranked last, since RRF only needs each list ordered. The vector half embeds `toolName + description + keywords` (decision 3) — deliberately **not** `endpoint`, `method` or `parameters`: those are machine identifiers rather than intent language, and `endpoint` describes the customer's internal API surface, which the frozen Response Validation rule exists to keep out of user-facing paths and which has no business reaching an embedding endpoint either. Those are the same three fields `ToolCandidateSummary` already hands OpenAI Tool Selection, so both halves and the selector reason over identical evidence. **Fusion is Reciprocal Rank Fusion at k = 60** (decision 4), chosen over a weighted score sum because the halves are not on comparable scales — one counts matching tokens, the other is a cosine similarity — so any weighted combination would require inventing a normalisation per half and silently retuning both whenever the embedding model changed; RRF consumes only positions. Agreement between the halves accumulates, so a tool ranked by both outranks one that merely tops a single list, and fusing a single list preserves its order (which is what makes keyword-only degradation a first-class path rather than a special case). **Top-K is 8** (decision 5), frozen in `domain/constants/tool-search.constants.ts` rather than made configurable, because it changes the *shape* of what the selector reasons over. It is the cap that makes the prompt constant regardless of Swagger size; an application with eight tools or fewer is reordered but never narrowed, so small customers see no behavioural change at all. `SearchToolsUseCase.take()` appends any candidate that reached neither ranking after those that did, which preserves the one useful property of the old fallback — the selector always has something to reason over — while bounding it by K instead of the whole registry. **Storage is a separate Redis key** (decision 1), `tool-vectors:<applicationId>`, holding `{ model, dimensions, vectors: { toolId: base64 } }`; each vector is a **unit-normalised `Float32Array` encoded explicitly little-endian**, so cosine similarity reduces to a bare dot product at query time and a set written on one host cannot decode as noise on another. Keeping it out of `tools:<applicationId>` was required twice over: the `GeneratedTool` metadata shape is frozen (Milestone 10), and that key is read on *every* tool execution, where dragging hundreds of kilobytes of float data through `JSON.parse` would be pure cost for a path that never looks at a vector. Similarity is computed **in this process** rather than by a vector index: the registry already loads the whole application's tool set into memory on every search, one Swagger document yields tens to low hundreds of tools, and a dot product over a few hundred 256-element vectors is negligible beside the OpenAI calls around it — so RediSearch would have bought nothing at this scale while adding a hard Redis Stack dependency and a command surface no fake could honestly reproduce. **The embedding model is `text-embedding-3-small` at 256 dimensions** (decision 2), configured through two new validated environment variables (`OPENAI_EMBEDDING_MODEL`, `OPENAI_EMBEDDING_DIMENSIONS`, schemas in `config/embedding.ts` following the `config/queue.ts` precedent so they are testable without importing `config/env.ts`, which exits the process). Size drove the dimension count: at 1536 dimensions a 100-tool application carries ~600KB of Float32, at 256 it is ~100KB of base64. `OpenAiToolEmbedder` mirrors the `ChatCompletionsClient` structural-interface pattern, chunks at 96 inputs per request so one large document cannot exceed the API's per-request limits, and **rejects rather than returning a short or misaligned result** — it sorts the response by the documented `index` field and verifies both the count and each vector's length, because silently returning fewer vectors than texts would pair vectors with the wrong tools. **Failure is never fatal** (decision 6), and the guarantee is implemented once, in `ToolVectorSearch`, rather than as a `try`/`catch` at each call site — the `ActivityLogger` (M20) / `Notifier` (M21) contract applied to search, so a call site added later cannot start out unguarded. Every failure degrades to keyword-only ranking: a failed query embedding, an unreachable Redis, an unparseable or structurally wrong blob, a vector of the wrong length or containing a non-finite value, and a stored set whose `model`/`dimensions` do not match the current configuration (treated as *absent* rather than scored as noise, so a configuration change re-indexes instead of quietly ranking at random). At generation time an embedding failure **deletes** the vector key rather than leaving the previous one: the stored set describes a tool set that no longer exists, and "no vectors" self-heals while "stale vectors" would rank confidently against operations that may have been removed. Tools are stored *before* indexing and the indexer never rejects, so tool generation can neither fail nor roll back because embedding failed. All failures log identifiers plus `error.message` only — never tool metadata, never the user's message — asserted by test. **Backfill is lazy and fire-and-forget** (decision 7, and the explicitly approved clarification): a tool set with no usable vectors — generated before this milestone, or whose indexing previously failed — is embedded in the background on its next search, and **the discovering turn is served keyword-only and never waits for it**. Awaiting the embedding round-trip would add latency to a turn whose answer it cannot change (there are no vectors to rank with, which is precisely why the backfill was scheduled); the next turn finds them in place. The promise is stored, never awaited by `execute`, and `.catch`-ed so a background failure can never become an unhandled rejection or surface in the caller's turn; a per-process in-flight guard collapses the burst when several conversations in one application search at once, and is deliberately not a distributed lock, since indexing is full-set replacement of a deterministic input and the worst case across a fleet is a few duplicate batches converging on the same result. A failed backfill is retried on a later turn rather than latching off. `whenBackfillsSettle()` exists so tests are deterministic without timers and so a graceful shutdown need not abandon a half-written index. **Staleness is harmless by construction** (decision 8) — the single design choice that removed the need for a fingerprint, a version stamp or a two-phase write between the tool key and the vector key. Scoring **joins vectors to the live tool set by toolId**, which Milestone 18 made deterministic: a surviving operation keeps its identity and therefore its vector across regeneration, a vector whose tool is gone is simply unreachable, and a tool with no vector falls to the keyword half. Indexing follows the tool set's own full-set-replacement semantics wherever tools are written — `SwaggerToolPipeline.generateAndStore` is the one seam both the explicit "Generate Tools" action (M9) and the scheduled Swagger sync (M18) run through, so both keep search current without either knowing that vectors exist — and `RemoveToolsForApplicationUseCase` now clears both keys, because the vector store must never outlive the tool set it describes. **Tenant isolation** (decision 9) is unchanged and re-asserted: the vector key is scoped by the same `applicationId` as the tool key, `computeToolId` already scopes toolIds per application, and no cross-application read path was introduced — a foreign vector is unreachable twice over (wrong key, and a toolId that cannot appear in this application's set). Embedding requests carry tool metadata only: never credentials, `baseApiUrl`, `swaggerUrl`, tool endpoints or the user's JWT. The user's *message* does reach OpenAI at query time, which is not new exposure — intent analysis, tool selection and response generation already send it. **Layering** (decision 10): four new pure domain services (embedding text, keyword ranking, vector similarity, rank fusion), two new domain ports (`ToolEmbedder`, `ToolVectorSearchPort`), one new domain repository interface (`ToolVectorRepository`), two new infrastructure adapters (`RedisToolVectorRepository`, `OpenAiToolEmbedder`), and `ToolVectorSearch` as a shared application-layer collaborator — the `SwaggerToolPipeline` shape and reasoning (frozen rule 24: it sits *below* two callers to remove duplication, not between controller and use case). The Swagger pipeline reaches it through `ToolVectorIndexer`, a narrow port declared in the **integrations** domain (the M12/M14/M15 precedent), so tool generation depends on the capability rather than on the Tool Registry module, Redis or the OpenAI SDK. Wiring lives in `modules/ai/tools/vector-search.composition.ts` rather than in either composition root, because `ai/tools/index.ts` already imports `integrations/index.ts` for `GetIntegrationUseCase` and having integrations import the tools root back would close a cycle between them; extracting the shared piece keeps the dependency graph a tree and keeps the instance single, which matters because the model and dimension count written into a stored set must be exactly the ones a query is later embedded at. `getSearchToolsUseCase` is memoized, unlike its neighbours, because it holds the backfill guard. **`ToolSearchFilter.keyword` was renamed to `query`** (the approved clarification) and the substring semantics removed, so no caller keeps the old field name while getting materially different behaviour; `ToolMetadataFilter` (`method` only) is what the repository now receives, since ranking needs an embedding model and a vector set that a storage adapter has no business knowing about. The workflow's `toolSearchNode` makes **one** call instead of two, the fallback having become unnecessary. **Nothing else changed**: `GeneratedTool`, `tools:<applicationId>`, `ExecuteToolUseCase`, `HttpToolExecutor`, all 40 REST routes, every permission, every Firestore collection and `firestore.indexes.json` are untouched, and the Milestone 17 route audit and Milestone 23 index-drift test both still pass unmodified. Tests went from 1027 to 1138 (111 new, no existing test weakened; two `tool-registry.repository.test.ts` cases were rewritten because they asserted the substring semantics this milestone deliberately replaced, and one now pins that the repository ignores a ranking field reaching it by accident). Coverage: keyword ranking (camelCase splitting, stopwords, distinct-token scoring, determinism, and the explicit regression that a whole sentence now matches where the old substring test provably did not); RRF (single-list order preservation, cross-list accumulation, agreement beating a single-list winner, tie determinism); vector maths (unit normalisation, `null` instead of `NaN` for zero and non-finite vectors, mismatched lengths scoring 0, and the live-set join in both directions); embedding text (exactly three fields, with endpoint/method/parameter names asserted absent); the Redis vector repository (round-trip, key separation from `tools:`, per-application isolation, full-set replacement, deletion, and every corruption path — unparseable, structurally wrong, wrong length, non-finite — degrading to "no vectors" rather than throwing, plus the little-endian byte layout pinned exactly); the OpenAI adapter (model/dimension parameters, input-order preservation, out-of-order `index` reordering, 96-input chunking over 250 texts, and rejection of short, malformed, duplicate-index and non-array responses); `ToolVectorSearch`'s never-rejects contract on both methods with log-safety asserted; `SearchToolsUseCase` (fusion differing from either input list, the K cap, ≤ K applications never narrowed, browse-without-query returning everything uncapped, every degradation path, and the full backfill contract — scheduled only on missing vectors, not scheduled when ranking merely failed, not awaited by the turn, collapsed per application, retried after failure, and never surfacing a rejection); the two new config schemas; the shared pipeline's indexing (store-before-index ordering, per-application identifiers, regeneration, and generation working with no indexer at all); vector removal alongside tools; and a new `hybrid-tool-search.integration.test.ts` running the real pipeline → real Redis tool cache → real vector indexing → real Tool Registry → real `SearchToolsUseCase` → real `LangGraphAiWorkflow` over one shared in-memory Redis with a deterministic embedder, proving generation writes both keys, that a 60-tool registry yields exactly 8 candidates to OpenAI Tool Selection, that the embedding request carries no endpoints or identifiers, that tools and vectors never cross applications, that regeneration drops removed operations' vectors while survivors keep theirs, that an unavailable embedding service still leaves a fully working chat, that a configuration change re-indexes, and — with the background embedding call held open for the whole turn — that a pre-Milestone-24 tool set is backfilled without the discovering turn ever waiting. Still no emulator, no Redis server, no external service and no new runtime dependency. WhatsApp delivery, the three user-less notification triggers, Swagger-sync activity logging, WebSockets, MULTI_TOOL, `analytics.job.ts`/`cleanup.job.ts`, `infrastructure/storage/` and the frozen tree's `config/{logger,swagger,constants}.ts` + `shared/middleware/{logger,rateLimit,tenant}.middleware.ts` remain out of scope.

- Milestone 25 — Notification Recipient Resolution: implemented the `notification_recipients` collection and the "Recipient-Resolution Flow" the user added to `Architecture_Design.excalidraw` before this milestone, then used it to close the deferred trigger nodes that had no way to name a recipient. **The Excalidraw was updated by the user beforehand and was NOT modified by this milestone** — it now defines Collection 9 (`recipientId, companyId, userId, role, lastSeenAt, createdAt, updatedAt`), a USER_DIRECTORY block, the Recipient-Resolution Flow diagram, a Recipient column on the notification trigger table, and the "Notification Recipient Rule" text block; all of those are authoritative and were implemented literally. Sixteen decisions were approved before implementation. **The problem it closes:** Milestone 21 shipped only the two trigger-table rows carrying a real authenticated `userId`, because "Report Generated" runs on the M16 scheduler and "Integration Failed" on the M18 Swagger-sync cron — neither has a JWT, their queue payloads deliberately carry no user, M20's `SYSTEM_ACTOR_USER_ID` does not transfer (an audit log records *who acted*; a notification addressed to SYSTEM is one no human can read), and the design defined no users collection. **New module `modules/notification-recipients/`** (entity, repository interface, three ports, two use cases, composition root) with **no controller, route, DTO or permission** — the Excalidraw's USER_DIRECTORY block defines a collection and a flow, and no API table, so the module is internal-only like the Tool Registry (M10), Tool Execution (M14) and report generation (M15). **The directory is observed, not managed (decisions 2, 3, 4):** every field comes from a token the backend already verified, so it introduces no new *data* — only somewhere to look that data up when no request is in flight. `email` is parsed by `auth.middleware.ts` and deliberately never forwarded or stored, matching the Excalidraw's own note ("No email, phone number, credentials, or other PII is stored"), asserted by tests on the stored document's exact key set. The stated consequence is that it knows the users who have made an authenticated request and no others; a company whose Admin has never opened the Copilot resolves to nobody and the event notifies nobody — warned, never invented. **Observation (decision 5)** is a new `shared/middleware/observe-recipient.middleware.ts`, registered with `.use()` immediately after `authenticateJwt()` on all seven authenticated routers rather than inside `authenticateJwt` itself, which decides 401-versus-continue and must stay free of a directory write. It calls `next()` first and defers the work with `setImmediate`, so **nothing** — not even the composition-root import — runs on the request's stack; `observe` never rejects by contract and the middleware carries a second `catch`, because an unhandled rejection in a detached promise would take the process down rather than one request. `app.routes.test.ts` now asserts the authenticate-then-observe pairing on every mount, since a router that authenticated but forgot to observe would silently shrink that tenant's notification audience with nothing failing. **Throttled through Redis** (`SET key value EX 300 NX`, the same window as M7's permission cache) so a busy user costs one Firestore write per window instead of one per request; the **role is part of the key**, so a promotion or demotion is recorded on the user's very next request — a stale role is a *wrongly addressed notification*, not merely a stale timestamp. A **Redis failure fails closed** (skips the recording): failing open would turn every authenticated request in the system into a Firestore read plus write for the duration of the outage, a second and larger failure caused by the first, while failing closed leaves already-observed users resolving normally. **Deterministic `recipientId`** — `recipient_<sha256(companyId + LF + userId)[0..31]>`, the `computeToolId` precedent — so two instances observing one user concurrently converge on a single document; a duplicated directory entry would mean a duplicated notification for that user on every system event, forever. The read-then-upsert preserves `createdAt` as the first sighting. **Resolution (decision 6)** is `ResolveNotificationRecipientsUseCase`: list by `companyId`, then filter by permission through **Milestone 7's untouched `CheckPermissionUseCase`** (wired via a structural `PermissionLookup` port, the M12/M14 precedent), checked **once per distinct role** rather than once per user. The audience is therefore not a new vocabulary: `domain/constants/system-notification-audience.ts` maps "Users with required report permission" to `report-settings:view` and "Users with required integration permission" to `integration:view`, both from the frozen Final Permission List and both pinned by tests to `AVAILABLE_PERMISSIONS` and to at least one default role. Both rows are read by the **same** rule — the noun in the Recipient column names a permission namespace and that namespace's *view* permission is the audience — so the mapping is not a judgement call per trigger. `analytics:view` was considered and rejected for reports: it would have been a semantic reading (the report's output is stored as an analytics snapshot), but it breaks that symmetry and widens the audience to Manager, a role the frozen matrix does not trust with the report configuration it is being told about. A company's M22 custom roles are included exactly as its own RBAC configuration implies. **Fan-out (decision 8)** is `SystemNotifier`/`NotifySystemRecipientsUseCase`, a *second* internal write port alongside — never instead of — M21's `Notifier`, which is untouched and still serves every user-initiated trigger. `SystemNotificationRecord` replaces `userId` with `permission`; there is deliberately no way to spell "everyone" or "the system". Each resolved recipient gets an ordinary user-owned `notifications` document written **through `Notifier` itself**, so the collection, all six frozen endpoints, `isRead`/delete/`unreadCount` and the `companyId` + `userId` ownership rule are all unchanged — the Excalidraw states it directly: "Notification delivery is user-specific; there are no company-wide/broadcast notification documents." Fan-out is bounded at 200 recipients and isolated per recipient. **Triggers wired (decisions 10, 11):** *Report Generated* in `GenerateReportUseCase` (GENERATED branch only; the message names the application and the date and never a metric, a product or the AI summary); the scheduled *Swagger-sync activity log* in `SwaggerSyncUseCase` on the **Hash Changed** branch only, attributed to `SYSTEM_ACTOR_USER_ID` and shaped identically to the one `GenerateToolsUseCase` writes for the manual action, so the audit trail does not describe one event two ways (the Hash Same branch still logs nothing, matching the drawn flow); and *Integration Failed* in `markFailed`, **only on the ACTIVE → FAILED transition** (decision 9). That guard is load-bearing: FAILED is a syncable status, so a broken Swagger URL is re-queued every 6-hour cycle and each job is retried, and without it one unreachable host would notify every admin several times a day for as long as it stayed broken; a successful sync restores ACTIVE and re-arms the transition. It is also emitted when the FAILED marker itself could not be written — the integration really did fail. This is the first assignment of `NotificationType = "FAILURE"`, exactly the reason M21 declared it rather than narrowing the vocabulary to `SUCCESS`. **"Report Delivery Failed" stays deferred (decision 10)** and no longer for want of a recipient: WhatsApp delivery does not exist, so there is no delivery that can fail. **Failure isolation (decision 14)** is threefold and each guarantee is implemented once, not at call sites: `observe`, `execute` (resolution) and `notifySystem` all resolve unconditionally, logging identifiers and `error.message` only — never a message body, never a token. Both new constructor parameters (`GenerateReportUseCase`, `SwaggerSyncUseCase`) are optional, so every pre-M25 caller and test is unchanged. **Tenant isolation** is enforced in the repository: `listByCompany` is company-scoped, `findByUser` reads by deterministic id and *then* re-checks the stored `companyId` so isolation never rests on the hash being injective, and there is deliberately **no** cross-company recipient read — the two schedulers already carry each unit of work's own `companyId`. Tests went from 1138 to 1232 (94 new; no existing test removed or weakened — `test/helpers/redis.ts` gained the conditional `SET … NX` form and `test/helpers/console.ts` a `silenceConsoleWarn`, both additive): the deterministic id including its cross-tenant separator; the Firestore repository's isolation in both directions, its exact stored key set and upsert-not-duplicate behaviour; observation and refresh (`createdAt` preserved, role always taken from the token, throttled observations touching neither Redis nor Firestore, never-rejects on both repository and throttle failure); the Redis throttle's NX semantics, role-keyed window, configurable TTL, fail-closed behaviour and recovery; the middleware's next-before-observe ordering, its immunity to a rejecting *and* a synchronously throwing observer, and its log safety; permission-based selection including per-distinct-role checking, dedupe/ordering, custom roles and both never-rejects paths; fan-out, the cap, type pass-through, the empty-recipient warning and per-recipient isolation; the audience constants pinned to the vocabulary and the matrix; the Report Generated trigger (permission, message content, no business data, nothing on SKIPPED or on an invalid date); `swagger-sync-triggers.test.ts` covering the activity log, its log safety, the unchanged/skipped branches, the ACTIVE → FAILED transition, suppression across five simulated cycles, recovery re-arming, notification on an unwritable marker, and that a successful regeneration notifies nobody; the extended M23 index-drift driver (the new repository is driven, and `findByUser` is asserted to record no query at all); and `recipient-resolution-flow.integration.test.ts`, which drives the real middleware, use cases, Firestore repositories and the **untouched M7 enforcement chain** over one shared in-memory Firestore/Redis and reads every notification back through the real M21 read use cases. WhatsApp delivery, WebSockets, notification preferences, `redirectPath` population, user-management APIs, `MULTI_TOOL`, the optional per-chat-turn activity rows, `analytics.job.ts`/`cleanup.job.ts` and `infrastructure/storage/` remain out of scope.

- Milestone 26 — WhatsApp Report Delivery: implemented the `Send WhatsApp Report` node of `Architecture_Design.excalidraw`'s Report Generation Flow — the last unimplemented node of any frozen flow diagram — and with it the `Report Delivery Failed` notification trigger, whose Recipient column the Excalidraw itself had marked "Deferred until WhatsApp delivery exists". **The user updated `Architecture_Design.excalidraw` before this milestone and it was NOT modified by it**: the `report_settings` collection now carries a `deliveryDestination` field, the example document carries `"deliveryDestination": "+91987****210"`, and the collection Notes state "deliveryDestination is required when deliveryChannel = WHATSAPP. For WHATSAPP, this stores a single E.164 phone number." All of that is authoritative and was implemented literally. Nine decisions were approved before implementation. **The gap it closes:** every part of the reporting pipeline existed — M15 executed the mapped tools, normalized the responses, called OpenAI for the narrative, rendered Chart.js charts and a PDFKit document, and M16 scheduled it per-timezone — but `GenerateReportResult.pdf` was a Buffer that `RunReportJobUseCase` dropped on the floor. `deliveryChannel: "WHATSAPP"` had been a stored, validated, API-exposed field since M15 that **configured nothing**. A customer's daily report was produced correctly every morning and seen by nobody. **Provider is the Meta WhatsApp Cloud API** (decision 1), reached only through `modules/reports/domain/ports/report-delivery.ts` — the report use case never learns that WhatsApp is an HTTP API. `infrastructure/whatsapp/whatsapp-cloud-report-sender.ts` makes two calls per delivery: `POST {base}/{phoneNumberId}/media` uploads the PDF as multipart, then `POST {base}/{phoneNumberId}/messages` sends a **template** message carrying the returned media id. It has to be a template, not free text: a scheduled 08:00 report is always outside WhatsApp's 24-hour customer-service window, so the template name and language are configuration (registered with Meta out-of-band) rather than anything this backend can invent. The document travels as an uploaded attachment rather than a public URL, which is why `infrastructure/storage/` is still unbuilt and nothing needs it — the customer's revenue figures never sit on a guessable link. **Credentials are platform-level** (decision 2) in five new optional env vars (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_NAME`, plus `WHATSAPP_API_BASE_URL` and `WHATSAPP_TEMPLATE_LANGUAGE` with defaults), schemas in `config/whatsapp.ts` following the `config/queue.ts` precedent so they are testable without importing `config/env.ts`, which exits the process. The base URL must be **https** — the token is in an `Authorization` header on every call. Nothing is stored in Firestore, returned by an API, or written to a log, a failure reason or a notification; provider error bodies are drained and discarded unread, because Meta's echo the request including the destination number, and that reason is stored in a notification a human reads. WhatsApp is **optional**: unset, the application boots and reports are still generated; *partly* set, the composition root warns once naming the missing variables and never their values. **`report_settings.deliveryDestination`** (decision 3) is a single E.164 number, required when `deliveryChannel = WHATSAPP`. It is typed **optional on the entity** deliberately: documents written before this milestone genuinely have no such field and the Firestore repository casts stored data straight to the interface, so typing it `string` would be a claim the data cannot honour. The requirement is instead enforced where it can be checked — `findDeliveryDestinationErrors` on the create DTO and both use cases' complete/merged documents (the `findIncompleteSectionMappings` precedent, because a PATCH that only switches the channel has to be judged against what the document will *become*), and again before any HTTP call. The repository now strips undefined keys before `set()`, since Firestore rejects `undefined` as a value outright. **Failure isolation is the design point** (decision 5). The step sits exactly where the diagram draws it — between `Generate PDF` and `Store Analytics` — but it gates nothing: the analytics snapshot, the M20 activity log and the M25 report-generated notification all run regardless, because they record that a report *was produced*, which stays true whether or not it reached a phone. `deliver` never rejects by contract and `GenerateReportUseCase` catches anyway. **Retry is one attempt plus at most two** (decision 6) for 429/500/502/503/504 and transport failures, never for 400/401/403 or a configuration error, with ~1s then ~2s backoff — a backoff where M14 retries immediately, because a report has nobody waiting on it and 429 is the likeliest retryable status from a messaging API. Constants and the pure decision live in `modules/reports/domain/{constants,services}/report-delivery*`, declared separately from M14's tool-execution constants rather than imported: different outbound surface, different owner, and the two lists genuinely differ (404 stops a tool call but is not in delivery's non-retryable set). **Only the send is retried, never the report** — and a media id from a successful upload is reused across retries, so a transient failure never re-uploads or re-renders the PDF. **The failure notification** (decision 7) is a `FAILURE` — the type M21 declared and reserved for exactly this trigger — addressed through M25's untouched resolution on `REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION = "report-settings:view"`. The trigger table says "the owner", a concept the architecture nowhere defines; the reading applied is the Notification Recipient Rule's own, with the permission being the one that governs the thing that failed — delivery is configured by `deliveryChannel`/`deliveryDestination`, so the people who can read and fix that configuration are the audience. It is a separate constant from `REPORT_NOTIFICATION_PERMISSION` despite the same value: same audience by derivation, not by definition. A **SKIPPED** delivery (WhatsApp unconfigured on the deployment) notifies nobody — that is a platform-operator state, and a daily FAILURE addressed to people who cannot set an environment variable is noise; a **missing destination** is FAILED and notified, because that company can fix it. **No new activity log** (decision 8): the Excalidraw's activity-log trigger table has no delivery row, so `ACTIVITY_ACTIONS` and `ACTIVITY_RESOURCES` are untouched and a test pins that exactly one `GENERATE`/`REPORT` row is written in either outcome. No REST endpoint and no new permission (decision 9) — delivery is scheduler-driven, exactly like generation. **1348 tests** (up from 1232), including a `whatsapp-cloud-report-sender.test.ts` and a `report-delivery-flow.integration.test.ts` driven against a **real local `node:http` provider** so the multipart upload, the auth header, the retries and the backoff schedule are all genuinely exercised, with no WhatsApp credentials and no outbound network.

Current milestone: 26 — WhatsApp Report Delivery
Status: Completed
Next milestone: 27 — not yet defined. Every API table in the frozen architecture has a working implementation and can serve its full query contract against real Firestore; every node of the frozen LangGraph workflow diagram is implemented in substance; **every node of the Report Generation Flow is now implemented**; and every row of the notification trigger table fires, including the last deferred one. The remaining architecture features are listed under "Not yet implemented" in backend/README.md, and each is blocked on a decision the architecture does not currently supply — report storage (`infrastructure/storage/`: no retention period, bucket, access rule or download endpoint, and M26 needs none since it uploads rather than links); per-company WhatsApp credentials (no collection and no API defined); a WebSocket event contract; a notification-preferences model; a frontend route map for `redirectPath`; the operational middleware the directory tree names (`logger`, `rateLimit`, `tenant`) with no defined behaviour — or is explicitly reserved for version 2.

## Chapter 1 — Project Overview
The AI Business Copilot is a generic AI layer that integrates with different customer applications.

Main Application
→ Authentication + Business APIs
→ AI Business Copilot
→ Chatbot / LangGraph / Generated API Tools / Analytics / Reports

The Copilot does not replace the main application's authentication. The main application authenticates the user and provides the authentication token.

The Copilot learns customer APIs from Swagger/OpenAPI specifications, generates reusable tools, allows users to interact through an AI chatbot, respects permissions, and uses OpenAI for reasoning and human-friendly responses.

## Chapter 2 — Frozen Technology Stack

### Backend
- Node.js
- TypeScript
- Express.js

### AI
- OpenAI
- LangGraph

### Database / Cache
- Firestore: permanent application data / source of truth
- Redis: cache, BullMQ infrastructure, generated tools, and tool registry

### Background Processing
- BullMQ: background jobs
- Cron Jobs: scheduled jobs

### Communication
- REST APIs
- WebSockets: real-time chatbot communication

### API Discovery
- Swagger/OpenAPI: source of truth for customer application APIs

## Chapter 3 — Backend Structure

Expected high-level structure:

src/
├── modules/
│   ├── ai/
│   ├── integrations/
│   ├── llm/
│   ├── chat/
│   ├── analytics/
│   ├── reports/
│   ├── notifications/
│   ├── roles/
│   └── permissions/
│
├── shared/
│   ├── middleware/
│   ├── utils/
│   ├── errors/
│   └── ...
│
├── config/
└── app.ts

### Clean Architecture

The backend follows Clean Architecture throughout implementation.

Business modules should separate responsibilities into:

- Presentation: routes, controllers, request/response DTOs
- Application: use cases
- Domain: entities, business rules, and repository interfaces
- Infrastructure: repository implementations and external infrastructure integrations

Typical dependency flow:

Route
→ Controller
→ Use Case
→ Domain/Repository Interface
→ Infrastructure Repository
→ Firestore / Redis / External API

Rules:
- Controllers handle HTTP concerns and delegate business operations to use cases.
- Use cases contain application/business logic.
- Use cases must not directly depend on Express, Firestore, Redis, OpenAI, LangGraph, BullMQ, or other infrastructure/framework implementations.
- Repository interfaces belong to the appropriate inner layer.
- Repository implementations belong to infrastructure.
- Database models and API DTOs remain separate.
- Request and response DTOs remain separate.
- Do not add a service layer when it would merely duplicate a use case.
- Do not create unnecessary files or layers in advance. Introduce the required components as each module is implemented.


## Chapter 4 — Firestore Design

### Integrations
Fields:
integrationId, companyId, applicationId, applicationName, swaggerUrl, baseUrl, endpoints, swaggerHash, injectSettings, settingsPath, status, createdAt, updatedAt, lastCheckedAt, lastSyncedAt.

Rules:
- Each application has its own integration.
- Two applications of the same company are treated as separate applications.
- Each integration has its own base URL, Swagger/OpenAPI document, endpoints, and generated tools.
- Tools are regenerated when Swagger/OpenAPI changes.
- Tool generation is triggered separately through a Generate Tools action.
- If injectSettings is true, settingsPath is provided.

### Conversations
Fields:
conversationId, companyId, applicationId, userId, title, status, createdAt, updatedAt.

Each conversation belongs to exactly one application/integration.

### Messages
Fields:
messageId, conversationId, companyId, applicationId, userId, contentType, content, toolUsed, createdAt.

Messages store raw Markdown/text rather than rendered HTML.

### Analytics
Fields:
analyticsId, companyId, chartId, sections.

The main application provides business metrics. AI provides the human-friendly summary.

### Report Settings
Fields:
reportSettingId, companyId, applicationId, sections, status, time, method, timezone.

Owner configures report sections, status, delivery time, timezone, and delivery method including WhatsApp.

### Notifications
Fields:
notificationId, companyId, userId, notificationData, read, createdAt, onClick.

### Activity Logs
Fields:
activityLogId, companyId, userId.

### AI Roles
Fields:
aiRoleId, companyId, roleName, isActive, mappedTo, createdAt, updatedAt.

Default roles:
- Super Admin
- Admin
- Manager
- Employee
- Intern
- User

Custom roles are supported.

### AI Permissions
Fields:
permissionId, roleId, companyId, permissions, isActive, createdAt, updatedAt.

Permissions are assigned individually to roles.

## Chapter 5 — REST API Architecture

Request flow:
Route → Controller → Use Case → Repository Interface → Repository Implementation → Firestore / Redis / External API

Important API areas:
- Integration APIs
- Chat APIs
- Conversation APIs
- Analytics APIs
- Report Settings APIs
- Notification APIs
- Activity Log APIs
- Role APIs
- Permission APIs

List APIs may use query parameters for pagination, filtering, and sorting.

## Chapter 6 — Core Sequence Flows

### Integration Creation
Create Integration
→ Save Integration
→ If injectSettings = true
→ Validate settings path
→ Integration completed

Tool generation:
Generate Tools
→ Download Swagger
→ Validate Swagger
→ Generate Tools
→ Store Tools

### Swagger Change Detection
Cron Job
→ Get active integrations
→ Download Swagger
→ Validate Swagger
→ Generate Swagger hash
→ Compare stored hash
→ If unchanged: update lastCheckedAt and stop
→ If changed: generate tools → store tools → update hash → update lastSyncedAt → activity log → notification

Do not regenerate tools merely because the server restarted.

### Chat
User
→ Frontend
→ Chat Controller
→ Chat Service
→ Create/continue conversation
→ Save user message
→ LangGraph
→ Intent Analysis

If no tool:
→ OpenAI
→ Response
→ Save AI message
→ Update conversation
→ Return response

If tool required:
→ Tool Registry
→ Tool Selection
→ API Client
→ Main Application API
→ Business data
→ OpenAI
→ Human-friendly response
→ Save message
→ Update conversation
→ Return response

### Daily Analytics Report
Cron Job
→ Active report settings
→ Check configured time + timezone
→ Main Application Analytics API
→ Business metrics
→ OpenAI human-friendly summary
→ Generate charts
→ Generate report
→ WhatsApp
→ Store analytics
→ Activity log
→ Notification

Reports are owner-configurable and should use understandable visualizations where appropriate.

## Chapter 7 — Authentication & Authorization

### Authentication
The AI Copilot does not have its own login system.

User
→ Main Application Login
→ Main Application authenticates user
→ JWT/Bearer token
→ Frontend
→ AI Backend

The AI backend validates the token using the main application's secret/public key.

Relevant identity information:
- userId
- companyId
- role
- email (optional)

applicationId, conversationId, and integrationId are request-specific and are not JWT identity fields.

### Middleware Order
Request
→ JWT Authentication Middleware
→ Authorization Middleware
→ Validation Middleware
→ Controller
→ Use Case
→ Repository Interface
→ Repository Implementation

Authentication failure → 401 Unauthorized.
Authorization failure → 403 Forbidden.

### RBAC
Roles:
- Super Admin
- Admin
- Manager
- Employee
- Intern
- User
- Custom Roles

Permission naming convention:
module:resource:action

Examples:
- chat:conversation:create
- chat:conversation:view
- analytics:view
- integration:generate-tools
- report-settings:update

Permissions are assigned individually.

### Frozen Permission Matrix

Chat: all roles have
- chat:conversation:create
- chat:conversation:view
- chat:conversation:update
- chat:conversation:delete

Analytics:
- Super Admin: yes
- Admin: yes
- Manager: yes
- Employee: no
- Intern: no
- User: no

Report Settings: Super Admin + Admin
- report-settings:view
- report-settings:update

Integrations: Super Admin + Admin
- integration:create
- integration:view
- integration:update
- integration:test-connection
- integration:generate-tools
- integration:activate
- integration:deactivate

Manager:
- integration:view

Notifications: all roles
- notification:view
- notification:update
- notification:delete

Activity Logs: Super Admin + Admin
- activity-log:view

Roles:
Super Admin:
- role:create
- role:update
- role:activate
- role:deactivate

Super Admin + Admin:
- role:view

Permissions:
Super Admin:
- permission:update

Super Admin + Admin:
- permission:view

### Permission Cache
Authorization middleware → Redis → cache hit uses permissions → cache miss reads Firestore → stores in Redis.

When permissions change:
Firestore update → Redis invalidate/update.

Redis is a cache, not the permanent source of truth.

## Chapter 8 — LangGraph Workflow

LangGraph is the workflow/brain of the Copilot.

OpenAI is used for reasoning, tool selection, and human-friendly response generation.

### Entry
START → Intent Analysis

Intent outcomes:
- NO_TOOL
- SINGLE_TOOL
- MULTI_TOOL

MULTI_TOOL is reserved for Version 2.

### Tool Registry
Metadata:
- toolId
- toolName
- description
- endpoint
- HTTP method
- parameters
- keywords
- applicationId

Generated/executable tools are stored/cached in Redis.

### Tool Search
Hybrid:
Keyword / Metadata Search
+
Vector Similarity Search
→ Top Matching Tools
→ OpenAI selects the best tool

LangGraph should depend on the Tool Registry interface rather than a specific search implementation.

### Parameter Handling
Selected Tool
→ Read required parameters
→ Extract parameters
→ Validate parameters

If required business-critical parameters are missing:
→ Ask user
→ Receive answer
→ Extract again

The AI must not guess missing business-critical parameters.

### Tool Security
Selected Tool
→ Verify tool belongs to current application
→ Verify user has required AI permission
→ Validate parameters
→ Execute API

The Main Application remains the final authority over its own data access.

### API Response Handling
Main Application API
→ Response validation
→ Data normalization
→ OpenAI
→ Human-friendly response

### API Error Handling
Examples:
- 400 / 401 / 403 / 404: stop and return appropriate error
- 429 / 500 / 502 / 503 / 504: retry when appropriate

MAX_RETRIES = 2.

No infinite retry/graph loops.

### Conversation Memory
Firestore is permanent source of truth.

Chat Service:
→ Fetch recent/relevant conversation messages
→ Initialize GraphState
→ LangGraph

Redis is not permanent conversation storage.

### Final Response Generation
OpenAI receives:
- Current user query
- Relevant conversation context
- Tool/API result

Then generates the human-friendly response.

### Response Validation
Lightweight programmatic validation checks:
- response is not empty
- internal tool/API details are not exposed
- sensitive system information is not exposed
- expected response format
- response is consistent with tool result

If invalid → retry/regenerate.

Do not use another LLM call merely for this lightweight validation.

### Responsibility Separation
Chat Service handles database operations and conversation retrieval.
LangGraph handles AI reasoning/workflow.

### Final GraphState
```typescript
GraphState {
    userMessage: string;

    conversationId: string;
    companyId: string;
    applicationId: string;
    userId: string;

    conversationContext: Message[];

    intent: IntentType;
    selectedTools: ToolMetadata[];

    toolParameters: Record<string, unknown>;
    toolResults: unknown;

    finalResponse: string;

    retryCount: number;
    errors: GraphError[];
}
```

IntentType:
- NO_TOOL
- SINGLE_TOOL
- MULTI_TOOL

## Chapter 9 — DTOs, Request/Response Models & Validation

Backend:
- Express
- TypeScript
- Zod

Zod is the frozen validation library.

### DTO Organization
DTOs are module-specific.

Example:
modules/integrations/dto/
- create-integration.request.ts
- update-integration.request.ts
- integration.response.ts

Request and Response DTOs are separate.

### Validation
Validate:
- strings
- IDs
- URLs
- emails
- enums
- numbers/ranges
- booleans
- arrays
- dates

Use strict validation. Unknown fields must be rejected.

### Standard Success Response
```json
{
  "success": true,
  "message": "Success message",
  "data": {}
}
```

### Standard Error Response
```json
{
  "success": false,
  "message": "Human-readable error",
  "error": {
    "code": "ERROR_CODE"
  }
}
```

### Validation Error
```json
{
  "success": false,
  "message": "Validation failed",
  "error": {
    "code": "VALIDATION_ERROR",
    "fields": {
      "name": "Required"
    }
  }
}
```

### Standard Error Codes
- 400 → VALIDATION_ERROR
- 401 → UNAUTHORIZED
- 403 → FORBIDDEN
- 404 → NOT_FOUND
- 409 → CONFLICT
- 500 → INTERNAL_SERVER_ERROR

### Pagination
List APIs use query-parameter pagination:
?page=1&limit=20

Response includes:
```json
{
  "success": true,
  "message": "Data fetched successfully",
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 100,
    "totalPages": 5
  }
}
```

Filtering and sorting are supported only where required. Each module defines its own allowed query parameters through Zod.

### Database Models vs DTOs
Keep database models and API DTOs separate.

Firestore
→ Repository
→ Service
→ Response DTO
→ Controller
→ Frontend

Do not directly expose Firestore documents.

# Frozen Architecture Rules

1. Do not redesign Chapters 1–9 during implementation.
2. If a technical issue requires an architectural change, explain it before changing it.
3. Use Node.js + TypeScript + Express.
4. Use Zod consistently for request validation.
5. Keep DTOs module-specific.
6. Keep request and response DTOs separate.
7. Keep database models separate from API DTOs.
8. Firestore is the permanent source of truth for application data.
9. Redis is cache/background-job/tool-registry infrastructure, not permanent business data storage.
10. The main application remains the authority for authentication and its own business data access.
11. LangGraph orchestrates AI workflow; OpenAI provides reasoning and response generation.
12. Generated tools are reusable and cached; Swagger changes trigger regeneration.
13. Do not regenerate tools simply because the server restarted.
14. Do not guess missing business-critical parameters.
15. Prevent infinite retries/graph loops.
16. Build the backend incrementally rather than generating the entire application in one step.
17. Inspect the existing project state before modifying files.
18. Before major architectural changes, stop and request approval.
19. Follow Clean Architecture throughout backend implementation.
20. Business logic must remain independent of frameworks and infrastructure.
21. Use cases are the application layer for business operations.
22. Controllers must delegate business operations to use cases rather than containing business logic.
23. Infrastructure implementations must depend on abstractions defined by inner layers.
24. Do not introduce a Service layer merely as an additional pass-through between Controller and Use Case.

# Chapter 10 — Backend Implementation

Chapters 1–9 are complete.

The current phase is Chapter 10 — Backend Implementation.

The project directory may initially be empty. First initialize the Node.js + TypeScript + Express backend, then implement infrastructure and modules incrementally.

### Clean Architecture Implementation Rule

The backend follows Clean Architecture throughout implementation.

Infrastructure and shared foundation are implemented first.

For every business module, implementation follows:

Presentation
→ Route
→ Controller
→ DTO/Validation

Application
→ Use Case

Domain
→ Entities
→ Repository Interfaces

Infrastructure
→ Repository Implementations
→ External services/infrastructure

Dependencies must point inward. Use cases and domain logic must not
directly depend on Express, Firestore, Redis, OpenAI, LangGraph,
BullMQ, or other infrastructure/framework implementations.

Do not create empty Clean Architecture layers in advance. Create them
when the relevant module is implemented.

### Recommended Implementation Order

1. Project initialization
2. Express + TypeScript setup
3. Configuration/environment handling
4. Firestore infrastructure
5. Redis infrastructure
6. Shared error handling
7. Zod validation infrastructure
8. Authentication middleware
9. Authorization/RBAC
10. Integration module
11. Swagger validation and tool generation
12. Tool Registry
13. LangGraph workflow
14. Chat
15. Analytics
16. Reports
17. BullMQ/Cron jobs
18. Testing and integration verification

Do not automatically implement all phases at once.
