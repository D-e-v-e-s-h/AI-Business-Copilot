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
- Milestone 7 — Authorization / RBAC: added `requirePermission(permission)` enforcement after `authenticateJwt`, backed by `CheckPermissionUseCase`, a Firestore `PermissionRepository` over `ai_roles`/`ai_permissions`, and a Redis cache-aside decorator that fails open to Firestore. When Firestore holds no document for one of the six default roles, the frozen permission matrix compiled into `default-permission-matrix.ts` is the fallback; **custom roles have no fallback and must exist in Firestore**. This is the enforcement half of RBAC only — the management APIs that create those documents were deliberately deferred, which left custom roles unreachable code until Milestone 22 built them.
- Milestone 8 — Integration Module: implemented `integrations` end to end (eight use cases, eight routes) using the Excalidraw's Integration field set, with credentials encrypted AES-256-GCM inside the repository and responses exposing only a `hasCredentials` boolean. **By explicit user decision the Excalidraw field set is authoritative over PROJECT_CONTEXT.md Chapter 4** — the standing precedent every later collection follows. `companyId` always comes from `req.user`, and a duplicate `applicationName` within a company is a 409. Established the Integration record every later feature resolves against; the error middleware was also moved to run after routes, where it had previously been registered before any existed.
- Milestone 9 — Swagger Validation & Tool Generation: added `POST /api/integrations/:integrationId/generate-tools` implementing the frozen flow — download → validate OpenAPI 3.x → generate tools → store in Redis → hash → status ACTIVE — with pure services for document parsing, deterministic SHA-256 hashing and tool generation. **Third-party OpenAPI documents are validated loosely, tolerating unknown fields and rejecting Swagger 2.0, unlike our own strict request DTOs**, and Swagger is fetched unauthenticated. Tools are stored under `tools:<integrationId>` with no TTL so they survive restarts, per the frozen "do not regenerate merely because the server restarted" rule.
- Milestone 10 — Tool Registry: built `modules/ai/tools/` with a `ToolRegistryRepository` whose every method is scoped to one `applicationId`, five use cases, and a Redis implementation reading the same `tools:<applicationId>` key Milestone 9 writes. **No REST API was built**: the architecture describes the registry as consumed internally by LangGraph and defines no endpoint, so adding routes would have invented an undefined API. This is the internal-only module precedent later reused by Tool Execution (M14) and report generation (M15).
- Milestone 11 — LangGraph AI Workflow: built the workflow at `modules/ai/graph/` on a real `@langchain/langgraph` StateGraph — intent analysis → tool search → OpenAI tool selection → parameter extraction/validation → response generation → response validation with bounded retry — adding `openai` and langgraph as Chapter 2's frozen AI stack. Ports (`AiLanguageModel`, `AiWorkflowPort`, `ToolSearchPort`) keep both packages out of the use case, `MULTI_TOOL` stays reserved for version 2, and **missing required parameters are asked for, never guessed**. Tool *execution* was explicitly deferred: this milestone selects and binds a tool but never calls it.
- Milestone 12 — Chat: exposed the Milestone 11 workflow over HTTP at the frozen `POST /api/chat/applications/:applicationId/messages` row only. `applicationId` is verified to be an Integration owned by the requesting company before the workflow runs (404 otherwise), and `companyId`/`userId` always come from the token, never the body. No conversation or message documents are created — persistence, the other seven Chat API rows and WebSockets were all left to later milestones.
- Milestone 13 — Analytics: implemented the read-only module exposing exactly the three frozen "ANALYTICS APIs" rows, since no create/update/delete API is defined anywhere in the architecture. **The `analytics` collection is written by the later Reports pipeline — this module only reads those documents, never computes or writes metrics**; `status` is left as an untyped string because no enum is defined for it. Its `companyId ==` + `applicationId ==` + `date >=`/`<=` read was the first equality-plus-range query in the codebase, the shape Milestone 23 later had to index.
- Milestone 14 — Tool Execution: completed the deferred "API Client → Main Application API" path as an internal `ExecuteToolUseCase` + `HttpToolExecutor` (no route, no new permission), implementing Chapter 8's Tool Security chain and the frozen error policy — stop on 400/401/403/404, retry 429/5xx, bounded at two retries. **OAUTH2 fails closed before any request is made**, because the architecture defines no token-exchange flow; credential header names are reserved case-insensitively so a Swagger-declared parameter cannot override them; and the use case returns a result rather than throwing, since every caller must still answer the user when a call fails. **[Later amended by Milestone 18, decision D2: executable integration statuses are now ACTIVE + FAILED; INACTIVE and PENDING remain blocked. The ACTIVE-only rule described above is the behaviour as shipped in this milestone.]**
- Milestone 15 — Reports: built report generation across `modules/report-settings/` (the three frozen routes) and `modules/reports/` (the full Report Generation Flow through Milestone 14 tool execution, normalization, Chart.js charts, PDFKit and an analytics snapshot), internal-only with no route or permission. **`sectionFieldMapping` was added to `report_settings` by explicit user decision and recorded in `Architecture_Design.excalidraw`**, so customers map their *existing* API response fields instead of modifying their APIs and the backend never guesses which field is a business metric; any unreadable row fails its whole section rather than being silently skipped, because a chart drawn from a shortened dataset misrepresents the business. The PDF was returned as a Buffer and not persisted — delivery (M26) and storage (M27) came later. PROJECT_CONTEXT.md Chapter 4's older Report Settings field list is superseded by the Excalidraw's, per the standing Excalidraw-priority rule.
- Milestone 16 — BullMQ / Cron Jobs: added scheduled report generation — a BullMQ job scheduler on a one-minute cron → due check → enqueue → worker → Milestone 15 — reusing M15 whole through a narrow port, with no tool execution, retry, chart or PDF logic duplicated. **Cross-tenant scheduler access (`ReportSettingsRepository.listEnabledAcrossCompanies()`) was added by explicit user decision as a single deliberate exception**, internal-only with no controller, route, DTO or permission reaching it. Due-ness is computed in each setting's own IANA timezone rather than the server's, and duplicate prevention is BullMQ's own job-id uniqueness (`report-<reportSettingId>-<reportDate>`, deliberately colon-free) rather than a second persistence mechanism.
- Milestone 17 — Testing and Integration Verification: no new business functionality; proved the M1–M16 modules work across their boundaries and added the first tests that import the real `app.ts`, the real route files and the real composition roots — previously every HTTP test rebuilt its middleware chain by hand, so a wrong mount path or a typo'd permission string would have failed nothing. **Two conformance fixes** corrected shipped behaviour that deviated from the frozen Chapter 9 contract: body-parser failures now return `400 VALIDATION_ERROR` instead of falling through to 500, and an unmatched path returns the standard 404 envelope instead of Express's built-in HTML page. Established the route-audit and integration-test patterns every later milestone extends, and the log-safety rule that logs carry identifiers and `error.message` only, never payloads or credentials. **[Later amended by Milestone 18, decision D2: executable integration statuses are now ACTIVE + FAILED; INACTIVE and PENDING remain blocked. The ACTIVE-only rule described above is the behaviour as shipped in this milestone.]**
- Milestone 18 — Swagger Change Detection / Sync: implemented the frozen "Swagger Change Detection Flow Diagram" as a six-hourly BullMQ pipeline over syncable (ACTIVE + FAILED) integrations, reusing Milestone 9's generation and Milestone 10's storage with no REST endpoint and no new permission; a failure marks FAILED and leaves the previous tools in place so chat and reports keep working, and a successful sync restores ACTIVE. **Deterministic tool ids — `sha256(applicationId + method + normalizedPath)` — replaced Milestone 9's random UUIDs**, which is load-bearing rather than cosmetic: `report_settings.sectionToolMapping` stores toolIds, so an unattended regeneration with random ids would silently invalidate every mapped report section. Reconciliation is full-set replacement, with no per-operation diff engine and no Swagger snapshot storage, and `listSyncableAcrossCompanies()` is a second internal-only cross-company query on the Milestone 16 precedent. **Decision D2, resolved during the pre-commit review:** making FAILED reachable for the first time silently activated Milestone 14's `status !== "ACTIVE"` execution gate, so one failed sync would have suspended chat tool execution and blanked every scheduled report section for that application; `EXECUTABLE_INTEGRATION_STATUSES = ["ACTIVE", "FAILED"]` now separates *owner intent* (PENDING and INACTIVE still block) from *synchronization health* (FAILED still executes against the last known-good tools).
- Milestone 19 — Conversation & Message Persistence: added the `conversations` and `messages` collections and the seven remaining frozen Chat API rows, with ownership at user level — every repository read scoped by `companyId` + `userId`, so another user's, another company's, another application's or a soft-deleted conversation all produce an identical 404 and nothing can be probed apart. **Persistence stayed in the Chat use cases rather than in LangGraph**, resolving the one place the frozen documents disagreed: the workflow diagram draws "Save Message" as a graph node, but Chapter 8's "Responsibility Separation" governs, so the graph stays framework- and database-free. Soft delete is `status: DELETED` rather than a new field, and an ARCHIVED conversation remains fully readable but cannot be continued. Unlocked multi-turn context, fixed at the 20 most recent messages, oldest first.
- Milestone 20 — Activity Logs: implemented the `activity_logs` collection, both frozen read rows, and the audit-trail write path the flow diagrams had carried as deferred "Create Activity Log" nodes since Milestone 9. **Controlled vocabularies for `action`, `resource` and `status` were derived from the frozen trigger table rather than invented**, system-initiated activity is attributed to a reserved `SYSTEM_ACTOR_USER_ID` rather than omitting the frozen `userId` field or inventing a user, and `ActivityLogger.record` never rejects — the guarantee is implemented once so no trigger site needs its own guard and a later one cannot start out unguarded. The trigger table's optional "User Sent Message" and "AI Generated Response" rows were deliberately not implemented: they fire on every chat turn and would double the Firestore writes per message. Also recorded the composite-index deployment requirement that Milestone 23 later closed.
- Milestone 21 — Notifications: implemented the `notifications` collection, all six frozen "NOTIFICATION APIs" rows, and the internal `Notifier` write port, whose never-rejects guarantee is implemented once rather than at each trigger site. **Recipient resolution shaped the milestone:** three of the five trigger rows carry no authenticated user and the architecture defined no users collection, so by explicit user decision only the two triggers carrying a real JWT user — Integration Created and Tools Generated — were implemented, and no users collection, SYSTEM recipient, broadcast value or last-acting-user rule was invented. `redirectPath` is always `null` because no frontend route map exists in either document and the backend must not invent a path it cannot verify. Deletes are hard, since the frozen collection has no status field to soft-delete into. The three deferred rows became Milestone 25's problem.
- Milestone 22 — Access Control (AI Roles & AI Permissions): implemented the nine frozen "ACCESS CONTROL APIs" rows at `/api/access-control`, completing the management half of the RBAC whose enforcement half Milestone 7 shipped — and with it the last unimplemented API table in the architecture. **The six predefined roles stay immutable code constants and their names are reserved (409)**, because Milestone 7 falls back to the frozen matrix only when no document matches, so a company document carrying `mappedMainRole: "Admin"` would silently replace that matrix for every Admin of that company; one active role per `mappedMainRole` per company is enforced for the same reason, since Milestone 7's lookup is `.limit(1)`. Targeted Redis permission-cache invalidation is the genuinely new mechanism — Milestone 7 cached permissions with a 300-second TTL and no invalidation path, which was correct only while nothing could change a permission set at runtime. Made custom roles reachable for the first time; the collections stayed top-level `ai_roles`/`ai_permissions`, since re-pathing them under `access_control/` would break authorization for every request.
- Milestone 23 — Firestore Composite Indexes (Production Readiness): added `backend/firestore.indexes.json` + `backend/firebase.json` declaring nine indexes, with scope fixed by explicit user decision to the index core only; the first milestone that changes no business behaviour at all. **It closed a defect in already-shipped code rather than adding a feature:** two read paths combine equality filters with a range filter on a *different* field, which Firestore cannot serve without a declared composite index, so date-filtered analytics and activity-log queries would have failed against real Firestore while the entire suite passed — the in-memory Firestore fake enforces no index requirements. `test/firestore-indexes.test.ts` is the drift pin, observational rather than declarative: it drives every repository through every query-issuing method and asserts both that each equality-plus-range query is covered and that no declared index is unused.
- Milestone 24 — Hybrid Tool Search (Keyword + Vector Similarity): made the frozen "Hybrid Tool Search" node do what the diagram says — distinct-token keyword ranking fused with vector similarity by Reciprocal Rank Fusion at k = 60, capped at a Top-K of 8 — adding no vendor, secret, package or infrastructure dependency, since Redis already stored the registry and OpenAI was already the reasoning provider. **The defect it closed was live, not hypothetical:** the node passed the user's entire message as a substring keyword filter, which a natural-language sentence never matches, so every SINGLE_TOOL turn fell through to a fallback that shipped the customer's *whole* tool registry into the OpenAI Tool Selection prompt. Vectors live in a separate Redis key (`tool-vectors:<applicationId>`) and are joined to the live tool set by Milestone 18's deterministic toolId, which is what makes staleness harmless without a fingerprint or a two-phase write; every failure path degrades to keyword-only ranking, and backfill is lazy and never awaited by the turn that discovers it.
- Milestone 25 — Notification Recipient Resolution: implemented the `notification_recipients` collection and the "Recipient-Resolution Flow" (both added to `Architecture_Design.excalidraw` by the user beforehand), then used them to close Milestone 21's three deferred user-less triggers through a new `SystemNotifier` port alongside — never instead of — Milestone 21's untouched `Notifier`. **The directory is observed, not managed:** every field comes from a token the backend already verified, so it introduces no new data, no email or other PII is stored, and a company whose admins have never opened the Copilot resolves to nobody and notifies nobody — warned, never invented. Recipients are resolved by required permission through Milestone 7's untouched `CheckPermissionUseCase`, and delivery stays user-specific with no company-wide or broadcast notification documents. "Report Delivery Failed" still had to wait for Milestone 26, since no delivery existed that could fail.
- Milestone 26 — WhatsApp Report Delivery: implemented the `Send WhatsApp Report` node — the last unimplemented node of any frozen flow diagram — through the Meta WhatsApp Cloud API behind a `ReportDeliveryPort`, and with it the "Report Delivery Failed" notification trigger. **Credentials are platform-level** — one WhatsApp Business Account sends every tenant's report, held in five optional environment variables and never in Firestore, a response, a log line or a notification — and delivery must use a **pre-approved Meta template**, because a scheduled 08:00 report is always outside WhatsApp's 24-hour customer-service window. Delivery gates nothing: the analytics snapshot, the activity log and the success notification all run regardless, because they record that a report *was produced*, which stays true whether or not it reached a phone. `report_settings.deliveryDestination` (added to the Excalidraw by the user) became a real requirement, closing a field that had configured nothing since Milestone 15.
- Milestone 27 — Report Storage & Retention: implemented the `Store Report` node and Collection 10 (`reports`) — PDF bytes to Firebase Cloud Storage, metadata only in Firestore — plus the two frozen "REPORTS APIS" rows, filling the last named-but-empty directory in the frozen backend tree. **All three identities are pure functions of `reportSettingId` + `reportDate`**, so a retried job converges on exactly one object and one document rather than accumulating one per attempt. **Retention is 90 days in two halves, neither of them code** — a Cloud Storage lifecycle rule and a Firestore TTL policy on `reports.expiresAt`, which is why that one field is a Firestore `Timestamp` where every other timestamp is an ISO-8601 string, since a TTL policy silently ignores anything else. `Store Report` sits before `Send WhatsApp Report` and a storage failure fails the job, which also makes a retry safe from double-sending; `GET /api/reports/:reportId` returns binary `application/pdf`, the one deliberate exception to the frozen Chapter 9 response envelope.
- Milestone 28 — Structured Operational Logging & Request Observability:
  - JSON Lines to stdout/stderr at four levels behind an optional `LOG_LEVEL`, one completion log per request, and an `X-Request-Id` correlation id echoed on every response. Mounted first, ahead of `express.json` and every router, so 401s, 404s and malformed bodies are all logged — it closed a defect where every unexpected 500 was recorded with no error, route, method or correlation id.
  - **Operational logs are separate from `activity_logs` and are never stored in Firestore.** Redaction is enforced by the type system: `LogContext` admits only scalars, so a body, a header bag or a raw `Error` is a compile error, and logging an error means taking `name`/`message`/`stack` off it by hand.
  - Rate limiting and `tenant.middleware.ts` stayed out at this point. *(Amended by Milestone 29: 429 → `RATE_LIMITED` was added to both frozen error tables by decision D1 and rate limiting shipped. `tenant.middleware.ts` remains deliberately unbuilt — it would duplicate an invariant every controller already enforces from the verified JWT.)*

- Milestone 29 — Rate Limiting & Abuse Protection:
  - Two layers at the positions the MIDDLEWARE ORDER names: a pre-auth layer counted against `request.ip`, deliberately ahead of `express.json`, and a post-auth layer counted against `companyId:userId` and `companyId` on all eight routers immediately after authentication — so a shed request never reaches a Firestore or Redis permission lookup.
  - **Decision D1, the first amendment this project made to a frozen table**: 429 → `RATE_LIMITED` was added to the Excalidraw error tables and Chapter 9, drawn on the canvas before any code, because Milestone 17's precedent is that a status absent from the frozen set must not be invented at the edge.
  - The six limits (100/min per IP, 60/min per user, 300/min per company; 20 chat messages, 5 generate-tools, 10 test-connection) are **constants, not configuration**. Endpoint limits are additive rather than replacements and are counted in parallel, so a caller pinned at one limit cannot hammer the others for free. Windows are fixed at 60 seconds with the window start carried in the Redis key.
  - **A Redis failure fails open** (the Milestone 7 precedent): an outage must not become a total API outage. The 429 never discloses which scope was exceeded, since that would report other tenants' users. BullMQ workers are exempt by construction — they never traverse Express. `TRUST_PROXY` is the sole new variable.

- Milestone 30 — Firestore Query Pushdown & Pagination Scalability:
  - Ordering, pagination and counting moved out of Node and into Firestore for eight list methods across six collections. **No API changed** — same repository interfaces, result shapes, frozen `?page=&limit=` contract and ordering.
  - The defect was cost and latency rather than a wrong answer: `activity_logs` and `messages` have no TTL and grow without bound, yet listing page 1 read every document behind it. Page 1 is now O(limit).
  - **Offset pagination was kept (D2)** rather than cursors, which would have changed a frozen contract; `total` comes from Firestore's `count()` aggregation (D3). `notifications` issues a second `count()` because `unreadCount` spans every notification the owner has, independently of the `isRead` filter.
  - **D1: a document missing its ordering field is excluded by Firestore rather than sorted last** — safe because every write is a full-entity `set()` and every ordering field is non-optional. Seven new composite indexes must be deployed before the affected listings serve traffic. Deep offset pages still bill the reads they skip, and the `reports` and `ai_roles` listings still sort in memory, both by decision.

- Milestone 31 — Outbound SSRF Protection:
  - A destination policy for the four customer-controlled outbound paths — the Swagger download, the six-hourly sync job, the connection test and tool execution — which until then were validated by `z.string().url()` and nothing else, so a tenant admin could point an integration at the cloud metadata service or at localhost and have the Copilot fetch it server-side.
  - **Two layers, because neither is sufficient alone**: a pure address service running in the integration DTOs, so a bad URL is a field-level validation error; and the same address rule re-applied at *connection time against the address DNS actually resolved*, which is the authority — a hostname check alone is bypassed by a name that resolves inward and by rebinding. It refuses if *any* resolved address is blocked, since one public and one private answer is the shape of a rebinding attack.
  - **https only, permanently: no environment variable, flag, allowlist or migration path.** Loopback, private, link-local, multicast and unspecified destinations are blocked, and IPv4-mapped, IPv4-compatible and NAT64 forms are classified by the address they actually reach. Redirects are refused rather than followed. Failure messages state policy and never what was found at the address, so the connection test cannot become a port scanner.
  - Operational consequence: **existing integrations using `http://` must be re-registered with an `https://` URL before they work again.**

- Milestone 32 — Tool Registry Durability & Recovery:
  - Implemented `Refresh Redis Tool Cache`, the last unbuilt row of the Excalidraw's "Background (Internal APIs / Jobs)" table.
  - The defect: generated tools live in Redis with no TTL and no second copy while the Swagger hash lives in Firestore, so an eviction, a flush or a restart without persistence removed the tool set while the hash went on matching. Every six-hourly sync answered `UNCHANGED` for ever and chat answered without the customer's data — with no error, log, notification or `errors[]` entry.
  - **The fix is one question asked at one place**: on the hash-match branch only, the sync regenerates when, and only when, the Redis key is absent. **`[]` is not loss** — a valid OpenAPI document with no operations legitimately generates zero tools, and reading emptiness as loss would cause a permanent regeneration loop.
  - Recovery rides the existing six-hourly cycle; nothing polls, and a lost tool set is back within one cycle at worst. It does **not** cover BullMQ's own repeat schedules, which are registered at process start, so a flush stops the schedulers until the process restarts. Recommendation: run Redis with persistence and `maxmemory-policy noeviction`.

- Milestone 33 — Resource Bounds on the AI & Outbound Path:
  - Bounded the three resources one tenant could exhaust without limit. **The first was a defect, not a hardening gap**: `safeHttpsRequest` accumulated a customer-controlled response with no cap at all, and past `MAX_STRING_LENGTH` the joining `toString` threw inside the `end` listener — outside the promise, where nothing could catch it — taking the process down.
  - Caps: 5 MB for a Swagger document, 2 MB for one tool response, 128 KB for an OpenAI prompt payload. **Truncation is explicit, never silent** — the model is told its data is partial rather than being left to state totals over rows it was not shown.
  - The OpenAI timeout and retry budget became this project's decision (30 s per attempt, 2 retries) rather than a vendor default that was ten minutes.
  - **Bounded graceful shutdown**: queue workers stop in parallel with HTTP draining rather than behind it, idle connections are closed immediately, and a ten-second deadline force-exits non-zero. Platform requirement: more than ten seconds between SIGTERM and SIGKILL. None of the seven limits is an environment variable — a bound an operator can turn off is not a bound.

- Milestone 34 — Crash Safety & Production Secret Validation:
  - `uncaughtException` and `unhandledRejection` had no handler, so the failure class most likely to end this process was the one that skipped the Milestone 33 drain entirely — no worker stop, no deadline, a BullMQ job abandoned mid-write with its lock left to expire. Both now take the same bounded path a signal does, through the **same shutdown handler instance**.
  - A crash always exits non-zero however cleanly it drains, through a **sticky exit-code floor** rather than an exit code: a crash arriving during a SIGTERM drain cannot start a second drain but must still change the outcome, or an operator reading exit codes would see a clean 0 from a process that crashed.
  - `MAIN_APP_JWT_SECRET` and `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY` are now **required when `NODE_ENV=production`**, so a deployment missing either fails at startup with the variable named instead of booting healthy and answering 401 or 500 on every request. No new variable — the gate is `NODE_ENV`.
  - Explicitly **not a recovery mechanism**: after an uncaught exception the process state is undefined, and the drain is a bounded attempt to finish in-flight work rather than a decision to keep serving.

- Milestone 35 — Report Rendering Bound & Narrow Conversation Writes:
  - `MAX_RENDERABLE_SECTION_ROWS = 1000` bounds the last unbounded resource on the report path: a *permitted* 2 MB tool response could still become tens of thousands of Chart.js labels and PDFKit rows.
  - **A section past the limit is marked UNAVAILABLE rather than shortened**, by explicit decision — a trimmed low-stock table would understate a real problem, and unlike a prompt, a chart cannot be told its data is partial. Only the oversized section is lost; the report is still produced. The guard runs on what a section *renders*, after any ranking, so Top 5 Products still ranks a whole catalogue. This supersedes the Milestone 33 clause recording that `lowStockProducts` had no row limit.
  - `ConversationRepository.touch()` replaces a full-document write that replayed a snapshot taken before the workflow ran, silently reverting a rename or archive that landed during the turn — a lost update, not merely a stale timestamp. **A narrow field update rather than a transaction**, by explicit decision: there are still no Firestore transactions anywhere in this codebase. Archive, rename and soft delete still use `save`.

- Milestone 36 — Redis Client Reliability:
  - **Two fail-open policies this project had already decided and tested were unreachable in production.** One ioredis client served both BullMQ and the request path, configured for BullMQ's requirement (`maxRetriesPerRequest: null`); with a defaulted offline queue, a command issued during a Redis outage never rejected. So the Milestone 29 rate-limit fail-open and the Milestone 7 permission-cache fall-through never ran, and every request stalled instead of degrading.
  - Split into two connection profiles over the same Redis: `queueRedis` for BullMQ, byte-for-byte unchanged, and `cacheRedis` for the request path, adding `maxRetriesPerRequest: 1` and `commandTimeout: 2000`. Healthy behaviour is otherwise identical, and neither bound is an environment variable.
  - The two exports are named with no default, so a new call site must say which it wants; nothing else changes, since an `EventEmitter` listener is not a control-flow hook and BullMQ's blocking reads must not be cut.
  - Worker consequence: a job reaching the tool registry during an outage now fails and retries under its existing `attempts: 3` rather than holding a worker slot until its lock expires.

- Milestone 37 — Chat Request Deadline:
  - `CHAT_REQUEST_DEADLINE_MS = 60_000` bounds a chat turn, which previously had **no wall-clock bound at all** — Node's `requestTimeout` bounds *receiving* a request rather than producing a response, and `server.timeout` has defaulted to 0 since Node 13, so the worst case ran to roughly eleven minutes.
  - **The deadline covers the AI workflow stage and nothing else.** The surrounding Firestore reads and the FAILED-message write sit outside it deliberately: cancelling a write mid-flight would leave the conversation in the inconsistent state the failure handling exists to prevent.
  - **Real cancellation, not a `Promise.race`.** An `AbortSignal` threads from the use case into LangGraph and out to the three things that actually block — the OpenAI calls, the Hybrid Tool Search query embedding, and the outbound tool request, whose socket is destroyed. LangGraph's own check runs between nodes only, which would overshoot the deadline by up to ninety seconds.
  - A cancelled node must not degrade into the normal fallback, or a timed-out turn would be stored COMPLETED and answered 200. It fails through the existing path — FAILED message, narrow `touch`, then **504 `GATEWAY_TIMEOUT`**, the second status added to the frozen error table and recorded on the canvas before implementation. The Milestone 33 OpenAI budget and Milestone 31 tool budgets are untouched.

- Milestone 38 — Deployment Readiness & Health Endpoint:
  - `GET /health` — public, no authentication and no permission — branching out of the middleware chain immediately after the Operational Logger and ahead of both rate-limit layers, `express.json` and every router, so a probe still carries an `X-Request-Id` while nothing downstream can reject or shed it. Recorded on the canvas as a new Health/Readiness API table and an amended MIDDLEWARE ORDER before implementation.
  - **It checks no dependency, deliberately**: Milestone 36 made a Redis outage a degraded-but-serving state, so a probe that failed on Redis would pull every instance out of rotation for exactly the condition the application was built to survive. The module has no use case or repository — the one deliberate departure from the layering, because it has no domain.
  - A production `Dockerfile` and `.dockerignore` only, by explicit decision: no compose file, orchestrator manifest or provider configuration, and nothing provisioned. Debian rather than Alpine (`canvas` has no musl prebuild); fonts installed deliberately, since Chart.js text renders blank without them and both failures stay invisible until a report runs; `CMD ["node", "dist/server.js"]` and never `npm start`, which would leave Milestone 33's drain and Milestone 34's crash handlers unreachable.
  - Ten operator requirements are collected as one checklist, including that **at least one instance must always be running** — the BullMQ workers are in-process, so a platform that scales to zero stops scheduled reports and the six-hourly Swagger sync.

- Milestone 39 — BullMQ Queue Error Logging:
  - All four `Queue` objects gained an `error` listener. Without one, BullMQ's `QueueBase.emit` override catches its own re-emit throw and answers with a bare `console.error(err)` — the source of roughly 148 raw, non-JSON stack dumps per 40 seconds during a Redis outage, breaking Milestone 28's JSON Lines rule while the process stayed alive and healthy. **ioredis was not the source**, since BullMQ always attaches a listener to the client it wraps.
  - Repeats are throttled, because a correctly-formatted flood is still a flood: the first occurrence of a message logs immediately, identical repeats are held for 60 seconds and counted, and the next line that logs carries `suppressedCount`. **A different message logs immediately**, so a changed error stays visible. The tracked key set is bounded and evicts oldest-first.
  - Nothing intercepts `console.error` and no dependency was added. Milestone 36's two profiles are untouched: the fix sits on the queue objects *above* the connection, since silencing the flood at the connection layer would have broken BullMQ's blocking reads.

- Milestone 40 — Header Sanitisation & Notification Destinations:
  - Outbound header and cookie values carry user-influenced text, so a C0 control character or DEL is **refused, naming the parameter, rather than stripped**. Path and query values are exempt, being already encoded.
  - `redirectPath`: Report Generated carries `/reports`, the only destination the canvas defines; the other four triggers stay `null`. **Supersedes the Milestone 21 clause recording `redirectPath` as always `null`.**
  - **JWT `issuer`/`audience` validation deferred** — the main application defines neither, and a guessed issuer would reject every real token or validate nothing.
  - **A Firestore request deadline: closed as already bounded.** The SDK enforces per-method timeouts and offers no per-call cancellation.

- Milestone 41 — Frontend Workspace Foundation:
  - Added `frontend/`, a pnpm + Turborepo workspace holding the three applications and three packages the canvas's FRONTEND ARCHITECTURE board defines: `apps/{dashboard,widget,demo-host}` and `packages/{api-client,types,ui}`. `backend/` keeps its own npm setup and lockfile and is not a workspace member.
  - Foundation only: the shared API client's transport (base URL, tokenProvider, auth header, JSON headers, `X-Request-Id`, timeout, parse, normalise), the six named UI components, the API-facing DTO types, a bootable dashboard shell with nine placeholder routes, and a widget that mounts itself into a closed Shadow DOM and renders a placeholder panel. **No feature APIs, no chat, no data fetching.**
  - **No login, signup, password or registration UI anywhere**, per the frozen AUTHENTICATION MODEL. `TokenProviderProvider` is the dashboard's whole authentication surface; demo-host carries a development session fixture that imitates a customer application which has *already* authenticated somebody.

- Milestone 42 — Dashboard Token Source, CORS & Port Alignment:
  - **CORS** runs after the operational logger and `/health`, before the pre-auth rate limit: a preflight carries no JWT and must never be shed, parsed or authenticated. **Platform origins come from `ALLOWED_ORIGINS`; widget origins from the new `integrations.allowedOrigins` field**, consulted only on the widget's own route shape.
  - `credentials: false`, the specific origin reflected rather than `*`, exact matching, `Vary: Origin` always. **A disallowed origin gets the normal response without the header**, since CORS is browser-enforced. Integrations predating this milestone read back as `[]`, the closed state.
  - **`ALLOWED_ORIGINS` is operator checklist item 11:** unset, no browser origin receives CORS permission and the dashboard cannot reach the API.
  - **Dashboard dev token** `NEXT_PUBLIC_DASHBOARD_DEV_TOKEN`, inert in production builds; production token transport stays deferred pending a main-application contract. `PORT` now defaults to `5000`, matching the canvas.

- Milestone 43 — Applications (Integrations) Feature Slice (commit `b04902d`):
  - The first end-to-end dashboard feature and the pattern the rest follow: Page -> Feature Hook -> TanStack Query -> Shared API Client -> Backend. It went first because every other section is scoped by an `applicationId`.
  - `integrationsApi` covers all nine Integration routes and **adds none**; the dashboard route is `applications/` while the resource stays `/api/integrations`. List with status filter, detail, create, edit, activate, deactivate, test-connection, generate-tools, and the `allowedOrigins` UI.
  - **Validation is the backend's alone** — the form renders `error.fields` rather than duplicating Zod. Credentials stay write-only; `allowedOrigins` is a full replacement on PATCH.
  - **Two additive shared-client changes:** `expect: "envelope"` preserves a list's `pagination` block, and `toFieldErrors` maps the backend's `body.`-prefixed validation keys onto form field names.
  - Vitest added minimally (no jsdom); `pnpm mint-dev-token` signs a local dev JWT, inventing no issuer or audience.

- Milestone 44 — Chat (Dashboard) Feature Slice (commit `7f067c4`):
  - Application selector, paginated conversation list with rename/archive/soft-delete, paginated transcript and composer. `chatApi` covers all eight Chat routes and **adds none**. Handles 504, 429 and the uniform 404 returned for any conversation the caller cannot see.
  - **One turn is one request and one answer — no streaming, WebSocket or polling**; a settled turn refetches the transcript and conversation list.
  - **65-second timeout on the send call only**, so the client outlives the backend's 60-second deadline and surfaces the real 504. The shared 30-second default is unchanged.
  - **The newest transcript page is derived client-side** from `totalPages`, messages being ordered oldest-first; no ordering parameter was added. The reader stays pinned to the newest page until they page away.
  - **Typed text is preserved until a turn is accepted**, since a 429, 400 or 403 never reaches the use case that stores it. Content renders as plain text, not Markdown.
  - Deferred: widget chat (M45), the remaining seven sections, and minor polish items.

- Milestone 45 — Embeddable Widget Chat Feature Slice:
  - The widget's placeholder panel becomes working chat — header, transcript, composer, error banner — inside the M41 closed Shadow DOM. It calls exactly one of `chatApi`'s eight methods, `POST /api/chat/applications/:applicationId/messages`, and **adds no route, no permission and no backend change**.
  - **The transcript is session-scoped, by decision**: `config/cors.ts` grants a customer's `allowedOrigins` only the `/api/chat/applications/:applicationId/...` route shape, so the conversation and message GETs carry no CORS header from a customer page and the browser blocks them. History does not survive a reload; a read-backed transcript is a future milestone gated on a CORS decision, not an omission here.
  - **Chat state lives above the open/close toggle** in `WidgetRoot`, so closing the panel keeps the transcript and its conversation id — with no server-side history to recover, losing it on a close would lose it for good. Every decision sits in a pure reducer, `widget-chat-state.ts`. **No TanStack Query**: no cache graph, no cross-list invalidation and no GET to justify its weight in a bundle dropped onto an arbitrary customer page.
  - **Never an automatic retry after a 504** — the backend persists the user's message before running the workflow and the contract has no idempotency key, so the failed text is offered back for an explicit resend instead. The user's turn stays on screen, since that message and a FAILED reply behind it are already stored.
  - **Content renders as plain text, never HTML or Markdown**: model output turned into markup inside the customer's own page is an injection surface the architecture names no renderer for. The error copy is widget-local rather than the dashboard's — the reader is somebody using a shop or a CRM, so nothing names an internal component, a deadline in seconds, or a fix only an administrator could apply.
  - **Five optional `init` options — `title`, `greeting`, `launcherLabel`, `placeholder`, `defaultOpen`** — all defaulted and type-validated at `init`, **added to `Architecture_Design.excalidraw` by the user before completion**. A Milestone 41 `init` call resolves unchanged. 35 widget tests (reducer, error description, config resolution) with no jsdom; 76 frontend tests in total.

- Milestone 46 — Reports & Report Settings Feature Slice:
  - The fourth of the canvas's nine dashboard sections and the first with a management surface since M43: a filtered, paginated listing of the PDFs the scheduled pipeline has produced, an authenticated download, and the per-application settings that schedule them. `reportsApi` covers both Reports routes and `reportSettingsApi` all three Report Settings routes — **five existing routes, none added, and no backend or canvas change**.
  - **Report settings has no route of its own**: the canvas's tree names nine sections and `report-settings/` is not one, so it is a panel inside `/reports` behind an application selector. A tenth route would have been an architecture change.
  - **The download cannot be an `<a href>`** — the endpoint is Bearer-authenticated, so a plain link is answered 401. It goes through the shared client's `blob` mode (errors are still envelopes, checked before the blob branch), then an object URL and a synthetic anchor. **The filename comes from the listing's `fileName`, not `Content-Disposition`**, which is absent from `CORS_EXPOSED_RESPONSE_HEADERS` and unreadable cross-origin.
  - **A 404 from `GET /api/report-settings/:applicationId` resolves to `null`, not an error** — "never configured" is every application's starting state, and the UI answers it with a create form. Every other status still throws.
  - **`selectedSections` and both mappings are patched together or not at all.** The use case merges each with `??` and validates the *merged* document, so a new selection without its mappings would be checked against the stored ones. Both mappings are built from the selection alone, so deselecting a section prunes its entries. Reordering is harmless — report generation tests membership with `includes`, never order.
  - **`deliveryDestination` cannot be cleared** (`input.deliveryDestination ?? existing`), so the form never sends it empty and says so rather than offering a removal the API has no route for.
  - **`sectionToolMapping` takes a free-text tool id by explicit user decision (Option A).** M10 gave the tool registry no REST route, and an id is returned only by `POST /api/integrations/:integrationId/generate-tools`; a picker would have meant inventing an endpoint, so the hint says where the id comes from instead.
  - Review caught two defects before approval. **Backend validation keys are `[component, ...path].join(".")`, so a bad field path arrives one level deeper than `toFieldErrors` files it** — `sectionFieldMapping.<section>.<key>` is recorded, `sectionFieldMapping.<section>` is not — and a blank path was rejected with nothing on screen. Each input now renders its own key, the section-level and a fieldset catch-all remain, and the key names are bound to the DTO types so a rename breaks the build. Second, the create form and both mutations outlived an application switch, carrying one application's typed values and field errors onto the next; the mutations are now reset and the form re-seeded per `applicationId`.
  - 13 new api-client tests; 89 frontend tests in total. The dashboard still has no test runner, so `report-settings-request.ts` is exported pure but untested, as M43's form mapping is.

- Milestone 47 — Analytics Feature Slice (Dashboard):
  - The fifth of the canvas's nine dashboard sections, and the first read-only one: the pre-calculated snapshots the scheduled report pipeline's "Store Analytics" step writes. `analyticsApi` covers all three existing routes — `GET /api/analytics` (`page`, `limit`), `GET /api/analytics/application/:applicationId` (`from`, `to`, `limit`), `GET /api/analytics/:analyticsId` — and **adds none; no backend change and no Excalidraw change was required or made**. Every method is a GET, because the architecture defines no create, update or delete route for the collection.
  - **Two modes, because the backend has two listings rather than one with a filter.** The company-wide route takes `page` and `limit` and *no* `applicationId`, date range or ordering parameter; the per-application route takes a range and a cap and answers with a **bare array carrying no `pagination` block**. So All Applications is paged from the `pagination` block (`expect: "envelope"`), while one application is **capped with a limit selector and an explicit "most recent N" label** — no pager is faked from a total the API never sends, and no parameter is invented to produce one.
  - Feature hooks `useAnalytics`, `useApplicationAnalytics` and `useAnalyticsRecord` over `queryKeys.analytics`, whose two listings are **separate key spaces** — separate routes, different shapes, no filter in common, so a refetch of one cannot appear to serve the other. All three are reads with **no mutation anywhere to invalidate them**: a snapshot appears when a job runs, not when the dashboard does anything.
  - **Metrics are rendered generically and no metric key is ever hard-coded.** `metrics[]` is whatever each customer's `sectionFieldMapping` produced — the canvas's "sales"/"orders" are an example, not a contract — so every row comes from the `label`, `key` and `value` that arrived, and an empty array is a legitimate state. `status` renders as a neutral badge carrying the raw string, since the architecture defines no enum for it.
  - **The visualisation is CSS-only: plain divs, no Recharts, no Chart.js, no charting dependency and no new shared UI component** (the canvas names six, and Chart.js belongs to the backend's PDF pipeline). Bars are scaled **within one snapshot and labelled as such**, because a snapshot's metrics share no unit; negatives are drawn from their magnitude and stay signed in the number. `aiSummary` renders as **plain text, never Markdown or HTML** — the Milestone 45 rule, since it is model output.
  - The detail drawer **shows the clicked row immediately and still issues `GET /:analyticsId`**, whose answer replaces it. That is not ceremony: report generation reuses the existing document for a company/application/date, so a re-run overwrites the very snapshot a list page fetched minutes earlier.
  - **The first section whose permission a signed-in user may not hold.** `analytics:view` is Super Admin, Admin and Manager only, so a 403 renders a **plain role-access panel naming the permission — not a toast and not an error boundary** — since nothing is broken and there is nothing to retry. Loading, empty and error states are shared by both modes and the drawer; a failed application listing degrades to showing snapshots by application id rather than blocking the section.
  - Two deliberate non-inventions: `from` after `to` is **sent**, and the backend's own 400 field message is surfaced rather than duplicated client-side; and an omitted filter sends **no parameter at all**, since both DTOs are `.strict()` and reject `from=`.
  - Review caught three defects before approval and one during final review. An unused export referencing `React.ReactNode` with no import; **duplicate React keys when a customer maps two fields to the same metric key** (now disambiguated by position); a per-application filter reset done in a `useEffect`, which fired one request with the *previous* application's date range before resetting (now a `key`-based remount); and, in final review, **a count line that read the cap and range from state while `placeholderData` still showed the previous answer's rows**, claiming "the most recent 100" about rows fetched under a cap of 30 — it now reads `Updating…` until the rows are the ones it describes.
  - Verification: dashboard `tsc --noEmit` clean and every other workspace project typechecks; `next build` succeeds across all 12 routes; **10 new api-client tests, 99 frontend tests in total** (64 api-client, 35 widget). The dashboard still has no test runner, so the feature components are covered by the typecheck and the build rather than by unit tests, as M43/M44/M46's are.
  - Known and accepted, matching M46's shipped behaviour rather than diverging from it: a failed page change replaces the card including the pager, so recovering from a transient 429 mid-listing means a reload or a mode switch. Five dashboard sections remain — Dashboard overview, Activity Logs, Notifications, Access Control and Settings.

- Milestone 48 — Access Control Feature Slice (Dashboard):
  - The sixth of the canvas's nine dashboard sections and the last management surface: the company's custom AI roles, their lifecycle, and what each one grants — the management half of the RBAC every other section's 403 depends on. It also keeps a promise M47 shipped, whose access panel tells the reader an administrator can change their permissions "under Access Control", a page that was still a Milestone 41 placeholder. `accessControlApi` covers **all nine existing routes and adds none**, and **no backend change and no Excalidraw change was required or made**.
  - The nine: `POST /roles`; `GET /roles` (`isActive`, `page`, `limit`); `GET /roles/:roleId`; `PATCH /roles/:roleId`; `PATCH /roles/:roleId/{activate,deactivate}`; `GET /permissions`; `GET /roles/:roleId/permissions`; `PATCH /roles/:roleId/permissions`. **There is deliberately no delete** — the frozen table defines no delete row and the matrix has no `role:delete`, so deactivation is the off switch, and a test pins the method's *absence* rather than leaving it to be added later by reflex.
  - **Custom roles only, by explicit user decision.** The six predefined roles are immutable backend constants with no document, no `aiRoleId` and no timestamps, and `ListAiRolesUseCase` excludes them so the listing can never contain a row `GET /roles/:roleId` could not resolve. **No predefined role name appears anywhere in the frontend**: the section's standing copy says only that "predefined roles are built into the system, are not shown or editable here, and their names are reserved", and when somebody claims one the backend answers 409 naming it — that message is what the form shows. A frontend copy of those names would be a second source of truth for a rule only M7's fallback can enforce.
  - Create, rename and remap, activate and deactivate. The edit form sends **only what changed** and disables submit when nothing has, since the backend answers a body that changes nothing with a validation error rather than a silent no-op; `isActive` is never in that body, because activation has its own routes and its own permissions.
  - **The permission vocabulary is loaded from `GET /permissions` at runtime and is deliberately *not* mirrored into `@copilot/types`** — unlike M46's report-section keys, this list has a live endpoint, so a local copy could offer a permission `requirePermission` never checks or hide one the backend has added. The matrix groups the returned strings by the prefix before `:`, preserving the backend's own order, so a permission added server-side appears in its group with no frontend change; each box shows the permission string itself rather than a friendly rewrite, since that is what is actually being granted.
  - **Saving is a full replacement and is explicit.** The backend stores exactly what it is sent, so an unchecked box is a revoked permission and `[]` is a real revocation of everything — which is why the whole selection lives in local state behind a Save button with a dirty marker and a Discard, rather than writing the entire set on every checkbox click with a half-finished edit already in force. The copy says so on screen.
  - **The first section where a 403 is partial**, and it is handled as two independent cases: `role:view` refused hides the listing, while `permission:view`/`permission:update` refused leaves the roles working and refuses only the matrix. Each panel names the permission actually missing rather than describing the section as a whole, and the two live in separate query-key spaces so neither can mask the other. A 404 on the selected role clears the selection and falls back to the list — another administrator can change a role between this reader listing it and opening it, which is exactly why the detail is refetched by id instead of taken from the row.
  - **Every documented 409 renders against the field that caused it without parsing the backend's English.** A conflict is a bare `AppError` with no `fields`, so the message's quoted value is matched against the value just submitted: quote matches `roleName` → shown there, matches `mappedMainRole` → shown there, ambiguous or neither → a form-level message. `use-role-mutations.ts` is the first to keep a `CONFLICT` out of the toast alongside a `VALIDATION_ERROR`, since a reserved name, a duplicate name and a duplicate active mapping are all fixable in the field the person is looking at. Loading, filter-aware empty states, validation and generic errors follow the M43/M46/M47 patterns.
  - Review caught three defects before approval and two in final review. Before: a matrix re-seeded from array *identity*, so an identical background refetch would have discarded an in-progress edit; a detail panel not keyed by role, so an activation conflict raised for one role stayed on screen over the next (the M46 carryover class); and an unused export. In final review: **the selection was seeded in a `useEffect`, which runs after paint — the frame between the permissions arriving and the effect firing showed every box unchecked under an "Unsaved changes" marker over a form nobody had touched**, now seeded during render and keyed on the set's content; and **a permission save invalidated the whole roles namespace**, refetching the listing and the detail although no role document had changed — two requests per save answering with what was already on screen.
  - Verification: all workspace projects typecheck; `next build` succeeds across 12 routes; the widget builds; **16 new api-client tests, 115 frontend tests in total** (80 api-client, 35 widget). The dashboard still has no test runner, so `conflictFieldOf` and the grouping helpers are exported pure but untested, as M43's and M46's form mappings are.
  - Four dashboard sections remain: Dashboard overview and Settings, **both blocked on a canvas decision rather than on effort** — neither has a backend endpoint and the canvas defines no contract for either — plus Activity Logs (2 routes) and Notifications (6 routes), both of which are ready to build.

- Milestone 49 — Notifications Feature Slice (Dashboard):
  - The seventh of the canvas's nine dashboard sections: the messages the Copilot addresses to the signed-in user, read and cleared but never created — the trigger table is labelled "Internal (Not Exposed)", so notifications are written by business operations through the internal `Notifier` port. `notificationsApi` covers **all six existing routes and adds none**, and **no backend change and no Excalidraw change was required or made**.
  - The six: `GET /notifications` (`isRead`, `page`, `limit`); `GET /notifications/:notificationId`; `PATCH /notifications/:notificationId/read`; `PATCH /notifications/read-all`; `DELETE /notifications/:notificationId`; `DELETE /notifications`. The two bulk rows validate against `z.object({}).strict()` — their entire scope is the token, so nothing is sent on them and anything sent is a 400. No `userId` or `companyId` leaves this page on any route, and no method accepts one: ownership is the backend's from the verified JWT, and "all" can only ever mean this user's own notifications.
  - **`unreadCount` is shown inside this page only** — no header bell and no sidebar badge, because the canvas's Dashboard Layout names six parts and neither is one of them — and **there is no polling, timer, WebSocket or streaming**: it refreshes on refetch, on navigation, and after every mutation invalidates the namespace. The listing is read in the client's `envelope` mode, since `unreadCount` sits outside `pagination` and unwrapping to `data` would discard both. It counts the reader's whole collection rather than the page, so it can legitimately read "3 unread" over a page showing none.
  - Filters map `any` → no parameter, `unread` → `isRead=false`, `read` → `isRead=true`, and a filter change re-pages from the start; `false` surviving the trip as a real filter rather than being mistaken for an absent one is pinned by a test. The two bulk actions act on the reader's **whole collection, not the filtered page**, and both dialogs say so; delete-all states that it is permanent and cannot be undone. "Mark all read" is gated on the collection-wide `unreadCount`, but "Delete all" is gated only where emptiness is provable — `filter === "any" && total === 0` — because the filtered `total` says nothing about the collection, and gating on it would leave a reader filtered to "unread", with none unread, unable to clear what they can see by switching back.
  - **`redirectPath` becomes a link only through `toSafeRedirectPath`**, which refuses `null`, empty, any whitespace or control character, any backslash, the protocol-relative `//host` form, and anything not starting with exactly one slash — that last rule closing off every `scheme:` form without enumerating schemes it would enumerate incompletely. There is deliberately **no whitelist against this app's own routes**, which would silently swallow a destination a later backend milestone starts sending; "is this route mounted" is Next.js's question to answer with a 404. An unsafe or absent path renders **no link at all** — not a disabled one, not a `#`. Only `/reports`, from Report Generated, is ever non-null today.
  - Error handling follows M43/M46/M47/M48 with two deliberate differences. **Nothing is excluded from the toast**: the `VALIDATION_ERROR` exemption elsewhere exists because a form renders it against its field, and this section has no form. And a **404 invalidates from `onError`**, because `onSuccess` never runs for a row another tab has already deleted and the listing still has to catch up. A list 403 is an access panel naming `notification:view`; a write 403 names `notification:update` or `notification:delete`, since the backend's own message is the bare word "Forbidden" — copy only, never a check, as no button is hidden and the backend always decides. **No 409 surface exists, because no notification route returns one.** All four mutations invalidate `queryKeys.notifications.all` and nothing else, and there are no optimistic updates: every count shown is the backend's own `updatedCount`/`deletedCount`.
  - Review caught five defects. During implementation: a delete step-back placed in the call-site `onSuccess`, which TanStack drops once the row unmounts (`hasListeners()`) — precisely the case it existed for, now a render-time page clamp rather than an effect that reconciles after paint; "Delete all" gated on the filtered `total`; a pager reading `pagination.page` from placeholder data, which reads "Page 1 of 3" while page 2 loads and "Page 3 of 2" for the frame after the last row is deleted, now taking the requested page from state; and a test fixture that spread `data` twice, caught by `tsc`. In final review: **`redirect-path.ts` held raw U+0000/U+001F/U+007F bytes instead of their escape sequences** — git classified the file as binary, and one byte lost to an editor or formatter would have silently narrowed the guard — alongside the bare-"Forbidden" write toast above.
  - Verification: all workspace projects typecheck; `next build` succeeds across 12 routes; the widget builds; **17 new api-client tests, 132 frontend tests in total** (97 api-client, 35 widget). The dashboard still has no test runner, so `toSafeRedirectPath` is exported pure and untested there, as M43's and M48's helpers are; it was instead exercised against 30 unsafe and 7 safe values, all correct. Three dashboard sections remain: Activity Logs (2 routes, ready to build) plus Dashboard overview and Settings, **both still blocked on a canvas decision rather than on effort** — neither has a backend endpoint and the canvas defines no contract for either.

- Milestone 50 — Activity Logs Feature Slice (Dashboard):
  - The eighth of the canvas's nine dashboard sections: the permanent audit trail of what happened in the company, read and never written — the trigger table shows logs being created by business operations through the internal `ActivityLogger` port, so there is no mutation, no invalidation and no optimistic state anywhere in the section. `activityLogsApi` covers **both existing routes and adds none**, and **no backend change and no Excalidraw change was required or made**.
  - The two: `GET /api/activity-logs` (`userId`, `action`, `resource`, `from`, `to`, `page`, `limit` — all optional, all combinable, exactly the frozen "Query Parameters" table) and `GET /api/activity-logs/:activityLogId`. The detail route is **API-client coverage only** by decision: the listing already carries every field, down to the metadata a row expands to show, so no hook and no detail view mounts it. No `companyId` is sent on either route and neither method accepts one — the backend applies it from the verified JWT, and its `.strict()` DTO would answer 400 rather than widen scope; `userId` narrows *within* that company.
  - **Filters apply on submit rather than on change** — the one deliberate departure from M47 and M49, which filter with selects and dates alone. `userId` is a free-text input because the architecture defines no users collection and no endpoint to populate a picker, and applying per keystroke would fire a request per character against a paginated administrative read; one `<form>` keeps all five filters on one model and Enter applies from any field. `draft` and `applied` are separate state, so a refused range never becomes a query key. `action` and `resource` render from the backend's own closed enums, so no control can offer a value its DTO would reject, and an unset filter is **omitted entirely rather than sent empty** — `userId` is trimmed first, since the backend trims then requires one character.
  - **The client-side `from > to` check does not replace the backend's** — the use case still answers 400 `VALIDATION_ERROR` on `query.from`, and a test pins that the answer survives the client intact. Checking first only means the reader is told on the fields they are looking at, without a round trip and without a page of results being replaced by an error card; the message clears as soon as the draft is valid again. Comparing the `YYYY-MM-DD` strings directly is correct and is what the backend does.
  - Pagination follows M49: `placeholderData` keeps the previous page on screen, the pager displays the **requested** page from state rather than `pagination.page` from placeholder data, a filter change re-pages from the start, and a render-time clamp — not an effect — catches a page count that shrank underneath the reader. Empty copy is filter-aware. A 403 is an access panel naming **`activity-log:view`** (Super Admin and Admin in the frozen matrix, so a Manager or a custom role will genuinely arrive without it); everything else — a 400 from the strict DTO, a 429 from the post-auth rate limit, a timeout — reports the message that came back. Nothing is hidden behind a local permission check: the backend decides (the M48 rule), which costs nothing here because the section is read-only.
  - `metadata` sits behind a **per-row disclosure** (`aria-expanded`/`aria-controls`, a `<dl>` of key/value pairs) and is rendered as **plain text, never Markdown or HTML** — the M45 rule; a log with no metadata gets a dash rather than a control that opens onto nothing. **`SYSTEM` is shown as a system actor**, badge plus "Scheduled job", never as a user id: it is the reserved actor the scheduler writes for report generation, and a reader scanning the column for a colleague should see at a glance that none was involved. Every other `userId` renders as itself — there is no endpoint to resolve it to a name, and it is also the exact value the filter takes. `status` is colour-coded because its vocabulary is closed, unlike M47's analytics status; there is no sortable header, because the backend takes no ordering parameter.
  - Final review caught three defects: a refused range left `aria-invalid` on both date inputs after the reader had corrected them; the disclosure's `aria-label` omitted the visible `(N)` count, breaking label-in-name for speech input; and the metadata rows used a wrapper `div` with `display: contents` inside the `<dl>` grid instead of a keyed `Fragment`.
  - Verification: all six workspace projects typecheck; `next build` succeeds across 12 routes; the widget and demo-host build; **18 new api-client tests, 150 frontend tests in total** (115 api-client, 35 widget); the backend suite was re-run untouched at **1808 tests**. The dashboard still has no test runner, so `activity-log-filters.ts` is exported pure and untested there, as M43's, M48's and M49's helpers are. Two dashboard sections remain — Dashboard overview and Settings — and **both are blocked on a canvas decision rather than on effort**: neither has a backend endpoint and the canvas defines no contract for either.

- Milestone 51 — Dashboard Overview Feature Slice:
  - The ninth and last of the canvas's nine dashboard sections, and the last one buildable from contracts that already exist: **frontend only — no backend change, no new endpoint, DTO, permission, collection or dependency, and no Excalidraw change was required or made.** There is no summary endpoint and none was invented; every figure on the page is a `pagination.total` a real listing route returned for the exact query sent, or notifications' server-computed `unreadCount`. Nothing is summed, averaged or counted from rows on a page — the applications headline is the backend's own unfiltered total, not the sum of the four status counts beside it.
  - Six tiles: applications by status (`PENDING`/`ACTIVE`/`INACTIVE`/`FAILED` plus the unfiltered total), unread notifications, AI role count, and newest-five listings of activity logs, reports and analytics snapshots. **Counts and newest-five, because those are the two questions the API answers** — no trend, no chart, no date window; `from`/`to` exist on two routes and are deliberately unused, all-time being what this milestone shows.
  - **No new cache key space and no new API-client method.** Each tile calls the section hook that section already uses with a different query, so the overview's requests land in the existing `queryKeys` namespaces — which means the mutations those sections own (create, activate, mark read) already invalidate these counts, with nothing added to do it. The `applicationId`→name resolver reuses the identical `{ page: 1, limit: MAX_PAGE_SIZE }` query Reports, Analytics and the chat selector run, so TanStack deduplicates it to one request and it is shared across pages; it is best-effort and never gates a row, which falls back to the raw id.
  - **Tiles fail independently, which is the point of the page.** Five permissions are involved and no default role holds all of them — a Manager lacks `report-settings:view` and `activity-log:view`, an Employee holds only `notification:view` — so a 403 replaces one tile's body with the exact permission its routes require and touches nothing else. A non-403 failure replaces a tile only when *every* query behind it failed; otherwise the tile stays and the missing figure renders `—` beside the ones that arrived (`…` in flight, `—` did not arrive, neither readable as zero). **Nothing is hidden behind a local permission check** (the M48 rule) and section links always render.
  - A cold load is **11 GETs** — five application counts at `limit=1`, one shared name lookup, notifications, roles, and three listings at `limit=5` — against a 60/min per-user limit, with the existing 30-second `staleTime`, no retry below HTTP 500, and no polling, WebSocket, streaming or timer of any kind.
  - A compile-time guard in two halves keeps the tile honest if `IntegrationStatus` ever grows: a `Record<IntegrationStatus, …>` proves every status has a request, and an `Exclude`-based alias proves every status is displayed. Final review caught that the original guard covered only the display constant, and two UI defects: fixed-width grid minimums forcing horizontal page overflow on narrow viewports, and three unnamed tables on one page (each tile body is now a region named by its heading).
  - Verification: all six workspace projects typecheck; `next build` succeeds across 12 routes with `/dashboard` still statically prerendered; 150 frontend tests pass unchanged (115 api-client, 35 widget) — the dashboard app still has no test runner, so `resolveTileState` is exported pure and untested there, as M43's, M48's, M49's and M50's helpers are. **Settings alone remains**, and it is blocked on a canvas decision rather than on effort: no backend endpoint, no collection, no DTO and no `settings:*` permission exists for it, so it stays an explicit placeholder.

- Milestone 52 — Dashboard Test Runner & Feature-Slice Coverage:
  - The first milestone since M43 that adds no feature: `apps/dashboard` shipped eight of the canvas's nine sections with **no test runner at all**, and every milestone from M43 to M51 recorded that deferral while its own review caught three to five defects apiece. `tsc --noEmit` and `next build` prove a component compiles and renders; they cannot prove a pager shows the page the reader asked for, that a 403 names the permission its routes require, or that a selection is seeded during render rather than after paint. **Frontend only — no backend change, no new endpoint, DTO, permission or API-client method, no shipped component, hook or behaviour changed, and no Excalidraw change was required or made.**
  - Vitest + **jsdom** + Testing Library + user-event, added to `apps/dashboard` alone and wired into the existing Turborepo `test` task, so `pnpm test` runs all three suites. The api-client and widget suites stay on the `node` environment untouched — they test pure transport and a pure reducer and need no DOM.
  - **The stub is `globalThis.fetch`, not the API client.** Stubbing `createNotificationsApi` would only prove a component calls a function; stubbing the transport underneath runs the real `@copilot/api-client` — its envelope unwrapping, its `expect: "envelope"` mode, its `toApiError` normalisation — so "a 403 renders the access panel" is asserted about a real `ApiError` built from a real error body. `test/api-stub.ts` builds the frozen Chapter 9 envelopes and throws by name on an unstubbed route; `test/harness.tsx` supplies the provider tree with an **explicit test token**, so no test reads `NEXT_PUBLIC_DASHBOARD_DEV_TOKEN` or reaches a backend. A default `fetch` floor in `test/setup.ts` rejects anything unstubbed.
  - **`test/commit-probe.tsx` snapshots the DOM per commit, before paint,** using React's `Profiler`. Several sections seed state during render rather than in an effect precisely because review caught the effect version showing a wrong frame first — every permission box unchecked under an "Unsaved changes" marker, a pager reading "Page 3 of 2". Both versions settle on the same final DOM, so an end-state assertion cannot tell them apart and would pass just as happily if somebody moved the seed back into a `useEffect`. A sibling layout effect cannot do this job: a sibling never re-renders when the component under test sets its own state.
  - **198 dashboard tests across 13 files.** 117 pin the six helpers each prior milestone exported pure and left untested — `activity-log-filters`, `redirect-path` (34 cases), `report-settings-request`, `application-form`'s mapping, `conflictFieldOf` plus the permission grouping, and `resolveTileState`. 81 are targeted behaviour tests over **five sections**, aimed at the defect classes review actually found: render-time seeding and per-role reset (Access Control), requested-page pagination, the render-time page clamp and the filtered-vs-collection gating of the two bulk actions (Notifications), submit-not-change filtering and a refused date range that stops claiming `aria-invalid` once corrected (Activity Logs), the `key`-based per-application reset (Analytics), and independent tile failure with 403-versus-error handling (Overview) — plus the metadata disclosure's `aria-expanded`/`aria-controls` and label-in-name.
  - **No defect was found in shipped dashboard code**; every behaviour pinned already worked. The defects were in the toolchain and in this milestone's own work: jsdom below v26 has no `AbortSignal.any`, so every request failed as a transport error and the suite tested error states while appearing to pass; `jsx: "preserve"` in the app's tsconfig made esbuild hand JSX through untransformed; `@vitejs/plugin-react` v6 requires Vite 8 while Vitest 3 builds on Vite 7, so it was removed rather than added (the suite needs neither Fast Refresh nor Babel); jest-dom's own type augmentation targets Vitest 1/2's `Assertion` and merges into nothing on Vitest 3, failing `tsc` while the tests passed, so `test/vitest.d.ts` augments `Matchers` instead. Review also caught a commit probe that was inert until rewritten on `Profiler` — and then **verified against an effect-seeded equivalent that it can actually fail** — one assertion of this milestone's own that was wrong rather than the code (`resolveTileState([])` is vacuously `loading`, recorded rather than corrected), and a harness that swallowed a forgotten stub into "the API could not be reached". One further instance surfaced immediately after the commit and was fixed in a follow-up: **`redirect-path.test.ts` held raw U+0000/U+001F/U+007F bytes** rather than their escape sequences — the exact Milestone 49 defect recurring in the test that exists to pin it. Git classified the file as binary, so it had no readable diff, and one byte lost to an editor or formatter would have silently narrowed what the suite claims to cover; all 34 cases pass unchanged, since the escapes produce identical values.
  - Verification: all six workspace projects typecheck; `next build` succeeds across 12 routes with `/dashboard` still statically prerendered; the widget and demo-host build; **348 frontend tests in total, up from 150 — 198 dashboard, 115 api-client, 35 widget**. The backend was not modified and its 1808 tests were not re-run.
  - Deferred by decision, not oversight: **browser end-to-end tests** (Playwright/Cypress — a separate decision needing a running stack), **a CI pipeline** (the repository still has no `.github/`), **coverage thresholds**, and **behaviour coverage for the remaining three sections** — Applications and Reports have pure-helper coverage only and Chat has none, since the seven defect classes this milestone targeted do not appear in them. Settings remains an explicit placeholder, still blocked on a canvas decision rather than on effort.

- Milestone 53 — CI Pipeline & Automated Repository Verification:
  - The `.github/` directory M52 recorded as missing: one GitHub Actions workflow at `.github/workflows/ci.yml`, and **nothing else in the repository changed** — no backend or frontend implementation file, no test, no manifest, no lockfile, no dependency, and **no Excalidraw change was required or made**. The workflow adds no runtime component, endpoint, DTO, permission or environment variable, which is precisely why the canvas is untouched: it verifies what the architecture already describes rather than adding to it.
  - **Two parallel jobs rather than one**, because there is no root workspace: `backend/` and `frontend/` are independent toolchains with separate package managers and separate lockfiles, and `frontend/pnpm-workspace.yaml` states in its own comments that `backend/` is deliberately not a workspace member. They share no code, no lockfile and no `node_modules`, they run at the same time, and a red build names which half broke.
  - **Backend** (`ubuntu-latest`, Node 22, npm cache keyed on `backend/package-lock.json`, 15-minute timeout): `npm ci` → `npm run check` (`tsc --noEmit`) → `npm run build` (the emitting `tsc -p`) → `npm test`, **1808 tests**. Node 22 rather than the 24 on the maintainer's machine — it is the `engines` floor and what `backend/Dockerfile` already ships to production as `node:22-slim`. Both `check` and `build` are kept although they overlap: the first names a type error in seconds, the second additionally proves the `rootDir`/`outDir` emit that produces `dist/`. `npm ci` rather than `npm install`, the rule the Dockerfile already follows, and **not** with `--ignore-scripts` — `canvas`'s native binary is genuinely loaded by the chart-renderer tests.
  - **Frontend** (`ubuntu-latest`, Node 22, pnpm 12.4.1, pnpm store cache keyed on `frontend/pnpm-lock.yaml`, 15-minute timeout): `pnpm install --frozen-lockfile` → `pnpm run typecheck` (six workspace projects) → `pnpm run test` (**348 tests** — 198 dashboard, 115 api-client, 35 widget) → `pnpm run build` (dashboard, widget and demo-host). Two ordering rules are load-bearing: `pnpm/action-setup` runs **before** `setup-node`, which resolves the store with `pnpm store path` and therefore needs pnpm on PATH already; and every task goes through **`pnpm run`, never a bare `turbo run`**, which fails with "Unable to find package manager binary" because pnpm is only a local devDependency here. No Turborepo cache is carried between runs by decision — the local `.turbo` directory measures over 2 GB, so moving it would cost more than the ninety seconds it could save and would crowd the pnpm store out of the repository cache limit; Turborepo still caches within a run, which is where the `^build` shared by all three tasks is deduplicated. Remote caching is excluded outright: it needs a token, and this milestone introduces no secret.
  - Triggers are `push` to `main`, `pull_request` targeting `main`, and `workflow_dispatch`; restricting `push` to `main` alone means a pull request fires one run rather than two. Workflow-level `concurrency` on `${{ github.workflow }}-${{ github.ref }}` with `cancel-in-progress` drops a run the next push has already made worthless. `permissions: contents: read` — the workflow reads the repository and publishes, comments on and deploys nothing. **No secrets, no service containers and no external service of any kind**: every suite was verified to pass with no `.env` file and no credentials present, so nothing here reaches Firestore, Redis or OpenAI. Three environment defaults only — `CI`, `NEXT_TELEMETRY_DISABLED` and `TURBO_TELEMETRY_DISABLED`; **`NODE_ENV` is deliberately never set**, since `production` would strip devDependencies and change `next build`.
  - Verification: the workflow parses, validates against the schemastore `github-workflow.json` schema, and passes 64 structural assertions covering triggers, concurrency, permissions, working directories, step order, action inputs and every agreed exclusion; both command sequences were then run locally end to end — backend 1808/1808 passing, frontend six typechecks, 348 tests and three builds. **The first GitHub Actions runner execution is still pending: this milestone is authored and locally validated, not proven green in CI.** Three things only a runner can settle — `canvas`'s native install on Linux (its N-API prebuild, with `backend/Dockerfile`'s apt list as the documented fallback), Node 22 itself (every local run was on Node 24), and `setup-node`'s pnpm store resolution from a repository root that has no `package.json`. Excluded by scope: linting and formatting (the repository still has no linter configured, so a lint job cannot exist yet), coverage and thresholds, Playwright/Cypress, Docker image builds, deployment, releases, Dependabot, Renovate, CodeQL, OS/Node matrices and `paths` filters.

- Milestone 54 — Dashboard Behaviour Coverage: Applications, Reports & Chat:
  - The last deferral M52 recorded that was not blocked on a canvas decision. Three sections shipped with pure-helper coverage or none at all — roughly 2,850 lines of untested components and the three untested mutation hooks (`use-application-mutations`, `use-chat-mutations`, `use-report-mutations`) with their invalidation fan-out. **Frontend only — no backend change, no new endpoint, DTO, permission, collection or dependency, and no Excalidraw change was required or made.**
  - **96 behaviour tests across seven new files**, then **6 more as regressions** for the defects the work uncovered. Applications: the listing's filters, the create dialog, and the rule the section is built on — validation is the backend's, rendered from `error.fields` against the input that produced it and deliberately *not* repeated as a toast; the detail's edit sends only what changed, sends nothing at all when nothing did, and carries `authenticationType` with any credential. Reports: the filters, and the authenticated PDF download — bytes fetched through the API client because a plain `<a href>` sends no Authorization header, named from the report record because `Content-Disposition` is not an exposed CORS header, and its object URL revoked rather than leaked. Chat: **one turn is one request and one answer**, with no poll or retry arriving afterwards, the composer clearing only once a turn is accepted and keeping the text on every refusal, and the transcript's newest-page pin.
  - **Three defects were found, reported before any production change, and fixed on approval.** (a) The Applications and Reports pagers rendered `pagination.page`, which under `placeholderData` is still the response for the page the reader had *left* — so both said "Page 1 of 3" after Next had been pressed, and both computed Previous/Next enablement from it. Both now take the requested page from state, as `NotificationsPagination` has since M49's review caught the identical defect there. (b) `useTranscript` reset its page in a `useEffect`, which runs *after* the render that changed the conversation: switching from a three-page conversation to a one-page one requested page 3 of the new conversation and only then corrected itself — the sequence `["3", "1"]`, contradicting the hook's own comment while `conversation-list.tsx` twelve lines away documents the hazard and derives during render. The position is now stored with its `conversationId` and read back only while the two match. (c) `@copilot/ui`'s `Dialog` rendered `role="dialog"` with `aria-modal="true"` and no `aria-labelledby`, so every dialog in the dashboard and the widget was announced without a name; its heading is now wired to it through `useId`.
  - Harness work, all of it in `test/` and none in shipped code: jsdom implements neither `URL.createObjectURL` nor `revokeObjectURL`, so both are shimmed — as a **subclass** of `URL`, because the stub parses every request with `new URL()` and a plain replacement object would have broken parsing everywhere to fix downloading in one place — backed by a registry a test can assert the bytes and the revocation against. `ToastRegion` is now mounted in the harness as the real layout mounts it; without it `ToastProvider` held toasts nothing rendered, leaving the mutation hooks' whole failure vocabulary unobservable. A `binary()` responder covers the one route that answers with bytes, and Vitest's `testTimeout` and Testing Library's `asyncUtilTimeout` were both raised — twenty files now compete for the same cores, and a timeout that trips on machine load rather than on a hang tests the runner, not the dashboard.
  - Verification: **typecheck 6/6, tests 4/4, builds 3/3**. Frontend totals **450 tests, up from 348 — 300 dashboard (was 198), 115 api-client, 35 widget**; the dashboard suite was run three times consecutively to confirm the timeout changes left it stable. The widget's 35 tests pass unchanged, which is the check that mattered for the shared `Dialog`. The backend was not modified and its 1808 tests were not re-run. `ConversationList` carries the same stale-`pagination.page` shape but is not affected the same way — it derives its own page during render — and normalising it was deliberately left out of scope. **Settings alone remains of the canvas's nine sections, still blocked on a canvas decision rather than on effort.**

- Milestone 55 — Embeddable Widget & Shared UI Behaviour Coverage:
  - The last untested product surfaces. `apps/widget` — the **customer-facing** half of the product, which runs inside third-party pages — had three test files, all pure units under the `node` environment, and nothing that mounted it: no test exercised `AIBusinessCopilot.init()`, the host element, the Shadow DOM, the launcher, the panel or a chat turn. `packages/ui` had **no tests and no test script at all**, although both apps depend on it and Milestone 54 found its `Dialog` shipping without an accessible name. **Frontend only — no backend change, no new endpoint, DTO, permission, collection or dependency, no shipped widget or `ui` component changed, and no Excalidraw change was required or made.**
  - **Test infrastructure, added where it was missing and nowhere else.** `apps/widget` gets a **separate `vitest.config.ts` rather than a `test` block in `vite.config.ts`, and the build config is byte-for-byte unchanged** — Vitest resolves `vitest.config.ts` ahead of `vite.config.ts` and then does not load it, which this relies on twice over. First, the app builds on **Vite 8** (rolldown plugin types) while **Vitest 3 builds on Vite 7** (rollup): typing one config against `vitest/config` makes `tsc` reject `@vitejs/plugin-react` with "Property 'rolldownVersion' is missing in type PluginContextMeta" — the Milestone 52 Vite 7/8 collision, from the other side. Second, the build's `define` substitutes `process.env.NODE_ENV` with `"production"`, which under a test run hands Vitest the **production React, whose `act` is a no-op that warns and does not flush** — the DOM suites would have asserted against half-rendered trees while appearing to pass. `packages/ui` gets `vitest.config.ts`, `test/setup.ts`, a `test` script and, through the existing turbo `test` task, nothing else.
  - **The widget's default environment stays `node`.** The three pre-existing suites run exactly as before; the four new DOM suites opt in per file with a `@vitest-environment jsdom` docblock and an import of `test/dom.tsx`, which carries the setup rather than a global `setupFiles` entry that would change what the pure suites see. `packages/ui` sets jsdom globally, having no pure suites to protect.
  - **Reaching a closed Shadow DOM.** `create-host.ts` attaches with `mode: "closed"`, so `hostElement.shadowRoot` is `null` — for a customer's scripts, which is the point, and for a test, which is the problem. The harness intercepts `Element.prototype.attachShadow` for the duration of each test and keeps the roots it returns, so **`mode: "closed"` ships exactly as written and no production code learns it is under test**. Queries bind to the mount point inside the root rather than the root itself: a `ShadowRoot` is a `DocumentFragment` and Testing Library's role queries call `.matches()` on their container.
  - **`user-event` cannot type into a closed shadow root**, and this is a genuine limitation rather than a preference. It resolves the target of a key event from `document.activeElement` and then descends through `activeElement.shadowRoot`, which is `null` here — so every keystroke lands on the host and the field stays empty. Typing therefore goes through `fireEvent.change`; **clicking still uses `user-event`**, which dispatches to the element it is handed. The composer is a controlled `<textarea>` reading `event.target.value` whole, so nothing it does depends on a per-character sequence.
  - **jsdom limitations, recorded rather than worked around.** It implements no scrolling, so `Element.prototype.scrollIntoView` is `undefined` and `MessageList` calls it in an effect after every turn — shimmed as a no-op, which is honest: jsdom has no layout, viewport or scroll position, so "the newest turn is scrolled into view" is not assertable either way, and the suites assert the turn is *in the transcript* instead. It also implements the shadow tree but **not style scoping** — there is no cascade that stops at a shadow boundary — so "the customer's CSS cannot restyle the widget" is untestable here and is **not** asserted; what is asserted is the structure that produces the isolation: the widget's nodes live in a shadow root and not in the document, its styles are inline rather than in a document stylesheet, and it adds no `<style>` or `<link>` to the customer's `<head>`.
  - **96 widget tests, up from 35.** `init` validation (nine rejected configurations, each proven to append nothing to the page), single-host creation, replacement rather than stacking on re-init, idempotency across four calls, `destroy`, and the recorded consequence that a *rejected* re-init takes the previous widget down with it because `init` destroys before it validates. Shadow DOM: closed root attached, widget unreachable from the document, host reset with `all: initial`. Launcher and panel: open, close from either control, `defaultOpen` as an initial state that a close is allowed to override, `aria-expanded` and an accessible name that states the action it performs, and every Milestone 45 presentation option — `title`, `greeting`, `launcherLabel`, `placeholder`, `theme.primaryColor`, `position` (inline offsets and `alignItems`, which is the whole of what it does) and `locale` (`lang` on the widget subtree). Chat: one turn is one request and one answer **with nothing arriving afterwards**, `conversationId` omitted on the first turn and returned on the second, "New chat" dropping it again, the composer clearing only on an accepted turn and keeping its text through a 429, a transport failure and a `tokenProvider` rejection, and the 504 rule that leaves the user's turn on screen and does not offer the text back. Authentication: the token attached as `Bearer`, fetched **per request** and never at mount, never persisted to `localStorage`, `sessionStorage` or a cookie, and a throwing provider that reports a failure and **sends nothing**.
  - **37 shared UI tests, from none.** `Dialog` carries thirteen, centred on the Milestone 54 defect: named from its heading, `aria-labelledby` pointing at the heading actually rendered, the attribute **omitted** rather than empty when there is no title, distinct ids for two dialogs on one page, `aria-modal`, nothing rendered at all while closed, rendered in place rather than portalled — a portal would escape the widget's Shadow DOM into the customer's page — and the backdrop/surface click split. The other five cover role and name, disabled controls being genuinely inert rather than only styled, `Input`'s two association routes (`htmlFor`/`id` and `aria-label`, since it deliberately has no `label` prop), `Table`'s table/row/columnheader/cell semantics plus its empty-state sentence, and `Card`'s heading. Assertions are semantic throughout: everything is inline-styled from `tokens.ts` and jsdom has no cascade, so colour assertions would only restate the token file.
  - **Two findings, both reported rather than changed, and pinned as tests that will fail loudly if the behaviour is added.** (a) `Dialog` implements **no Escape handler and no focus management** — it does not move focus in, trap Tab, or restore focus on close — while telling assistive technology `aria-modal="true"`, a promise it does not keep for a keyboard user. (b) `describeError` passes a non-`ApiError`'s own `message` straight through, so whatever a host's `tokenProvider` rejects with is shown verbatim to the customer's end user, an internal database error included. Both are deliberate in the shipped code and changing either is a behaviour change this milestone excludes.
  - **ConversationList pagination defect — found by reading code during the M55 planning audit, fixed here.** `features/chat/conversation-list.tsx` rendered `pagination.page` and computed Previous/Next enablement from it, while `use-conversations.ts` holds the previous response on screen through `placeholderData` — so the pager read **the page the reader had already left**, saying "1 / 3" through the whole fetch for page 2. This is the same defect Milestone 49 fixed in Notifications and Milestone 54 fixed in Applications and Reports; **M54's own note recorded this list as unaffected because it "derives its own page during render", which is true of the query and was not true of the pager.** All five reads now go through the derived `page`; `totalPages` still comes from the response, because only the server knows it. The five other pagers were checked and are clean — their `pagination.page` mentions are comment-only. **A correction to the planning audit:** the sharper failure the other pagers had — a press computing its target from the stale page, so two quick presses advance one page — is **not reachable here**, because both controls are additionally disabled while `isFetching`. That guard and the requested-page rule are independent and `conversation-list.test.tsx` covers both.
  - **Eight regression tests**, and the fix was **verified to be load-bearing**: with the production change reverted, two of the eight fail on exactly the in-flight frame the defect lived in, and they pass again once it is restored. The suite also pins what already worked — page-1 start, label advance, Previous/Next enablement at both boundaries, one request per page across a there-and-back journey, and the render-time reset that stops a new application from being asked for the old one's page.
  - Verification: **typecheck 6/6, test tasks 5/5, builds 3/3**, dashboard still 12 routes with `/dashboard` statically prerendered, widget still a single `dist/widget.js`. Frontend totals **556 tests, up from 450 — 308 dashboard (was 300), 115 api-client (unchanged), 96 widget (was 35), 37 ui (new)**. The backend was re-verified rather than assumed: `tsc --noEmit` clean and **1808/1808 tests passing**, unchanged.
  - Deferred by decision, not oversight: **browser end-to-end tests** (Playwright/Cypress) remain the one testing gap, and remain a separate decision needing a running stack — no jsdom suite can cover real Shadow DOM style scoping, real focus behaviour or a real customer page, which is precisely where the two findings above would show themselves. Also still excluded: ESLint/Prettier and a CI lint job, coverage thresholds, and `packages/types` (types only, nothing to execute). Settings remains the one canvas section unbuilt, still blocked on a canvas decision rather than on effort.

- Milestone 56 — Modal Keyboard Accessibility and Safe Widget Error Handling:
  - **The two Milestone 55 findings, closed.** M55 reported both rather than fixing them, because that milestone excluded product changes, and pinned each as a test written to fail loudly once the behaviour was added. This milestone adds the behaviour and inverts those tests. **Frontend only — no backend change, no endpoint, DTO, permission, collection, migration or dependency, and no new public API beyond the one optional `WidgetConfig.onError` field the canvas already documents.** The Excalidraw was updated **by the user, before implementation**, as it was for M25, M26 and M15; nothing here modified it.
  - **Part 1 — `packages/ui` `Dialog` keyboard accessibility.** The component announced `aria-modal="true"` — a claim that the rest of the page is inert — while implementing no Escape handler and no focus management at all. For a keyboard or screen-reader user that promise was simply not kept: focus never entered the dialog, Tab walked straight out of it into the page behind, and closing left focus wherever it had been. All five dashboard consumers are unchanged; the widget does not use `Dialog`.
  - **`DialogProps` is untouched and no dependency was added.** The lockfile carries no Radix, Headless UI, `focus-trap` or `tabbable`, and none was introduced: the focusable-element selector is ~15 lines, and the widget ships as a single IIFE into a customer's page where a dependency is bytes on every page view.
  - **The mechanism is a `DialogSurface` that renders only while open**, so *mounted* and *opened* are the same event. That is what makes initial focus and opener capture mount-scoped rather than per-render — `SnapshotDetailDrawer` renders the clicked row immediately and rerenders when its fetch lands, and a focus call on every render would drag focus back to the first control under a reader who had moved on. It is also the only formulation that works for `CreateRoleDialog`, `CreateApplicationDialog` and `SnapshotDetailDrawer`, which **early-return `null` themselves**, so `open` never transitions *inside* `Dialog` and a `previous !== current` comparison there would never fire.
  - **Escape and the Tab trap are one React `onKeyDown` on the dialog container** — a prop on the instance, not a document listener and not a module-level singleton registry. Consequences that are the point rather than side effects: a closed dialog has no handler at all, a single keypress calls `onClose` exactly once, and when the dashboard mounts several dialogs at once (`ConversationActions` renders a rename dialog and a delete confirmation per row) only the one holding focus reacts. The trap intercepts the two boundaries and nothing in between, leaving the platform's own tab order in charge where it is correct.
  - **Focus restoration reads `container.getRootNode().activeElement`, never `document.activeElement`.** Inside the widget's closed Shadow DOM the latter resolves to the host element — the whole subtree collapses to the one node the page can see — so it would capture the wrong opener and hand focus back to the wrong place. Restoration is guarded by `isConnected` and a `try`/`catch`, because deleting a row closes the confirmation *and* unmounts the button that opened it, so a detached opener is the ordinary case and not an edge one. The container carries `tabIndex={-1}` as the fallback focus target for a dialog with nothing focusable inside, plus `outline: none`, since a default ring around the whole panel is noise.
  - **Deliberately still absent:** no portal, no native `<dialog>`, no `inert`, no background scroll locking. All four reach outside this subtree, and in the widget that subtree belongs to somebody else's page — the same reasoning that keeps the dialog rendering in place rather than portalling to `document.body`.
  - **Part 2 — safe widget error handling.** `describeError` returned raw text to the customer's end user through **two** branches, not the one M55 named. The non-`ApiError` branch passed a host `tokenProvider` rejection's own message straight through — an internal database error included — and the `default` branch did the same for any unrecognised code, which is reachable **with no host bug at all** via `CONFLICT`, `CLIENT_MALFORMED_RESPONSE`, and `HTTP_<status>`, the code the client synthesises for a proxy or WAF page carrying no envelope.
  - **Every user-facing sentence is now written in `describe-error.ts`.** Unrecognised codes are described from `error.status` alone — the one piece of a stranger's failure that is structured and safe — covering 401/403/404/408/409/429, 504 (no retry offered, since the request may have reached the backend and been persisted) and a general 5xx. The existing safe messages for `GATEWAY_TIMEOUT`, `RATE_LIMITED`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CLIENT_TIMEOUT`, `CLIENT_NETWORK_ERROR` and `CLIENT_ABORTED` are preserved verbatim; `CONFLICT`, `INTERNAL_SERVER_ERROR` and `CLIENT_MALFORMED_RESPONSE` gain mapped ones.
  - **`VALIDATION_ERROR` remains the single sanctioned passthrough, and the boundary is stated where it lives.** Its message is written *for* the person who typed the request — "message must be at most 4000 characters" — and is the composer's only real length feedback, the client-side counter being an affordance rather than validation; it is also produced before any handler runs, so it cannot carry an exception's text. It reads `fields["body.message"]` and the envelope message, nothing else. A blanket sweep test runs every other code against every status and asserts the internal string never comes back, with `VALIDATION_ERROR` excluded **explicitly and in one named place**, so adding a second exception fails that test.
  - **`describeError` stays pure.** The host callback is invoked at the widget chat error boundary instead — the single `catch` in `use-widget-chat.ts`, through which every failure a turn can produce already passes: a rejected `tokenProvider`, a transport failure, any `ApiError`. It receives the **original error object**, with its message, code, status, correlation id and cause intact, and never the described string; the safe sentence is produced separately, further down, by `ChatPanel`. A callback that throws is swallowed — it belongs to the customer's page, it runs while something has already failed, and a broken logger must not replace the message the user was about to read or escape as an unhandled rejection in somebody else's application.
  - **Nothing is written to the console, by design.** `console.*` appears nowhere in `apps/widget/src` and still does not: the widget runs inside a page it does not own, and `onError` exists precisely so the host decides where diagnostics go. `onError` is validated as a function at `init` — the same treatment `tokenProvider` gets — because a reporting channel that turns out not to be callable would otherwise be discovered only once something had already failed. It resolves to `null` when absent, so a config written before M56 is unaffected.
  - **Tests: frontend 556 → 593.** `packages/ui` 37 → **49**: Escape closing exactly once, Escape ignored while closed, no other key closing, first focusable focused on open, a disabled control skipped, the container focused when nothing inside is, focus **not** re-stolen on rerender, Tab and Shift+Tab wrapping, Tab pinned to the container with no focusable children, restoration to the opener, a removed opener not throwing, and two dialogs neither sharing a trap nor both closing on one Escape. `apps/widget` 96 → **121**: a new `host-error-callback.test.tsx` driving the real `init()` for the optional case, the original error's identity, an `ApiError`'s code/status/requestId surviving to the host, one call per failed turn, none on success, and a throwing callback leaving the widget working with no second error escaping; `describe-error.test.ts` inverted and extended to the CONFLICT/HTTP_502/HTTP_503/500/malformed/unknown cases plus the sweep; `token-provider.test.tsx`'s `SQLSTATE[08006]` expectation inverted to assert **both** halves at once — the alert free of it, `onError` receiving it — since either alone is satisfiable by a worse implementation. Dashboard (308) and api-client (115) are unchanged and were re-run to prove it.
  - Verification: frontend **593/593** — 308 dashboard, 121 widget, 115 api-client, 49 ui — **typecheck clean across all six projects**, dashboard build still 12 routes with `/dashboard` statically prerendered, widget build still a single `dist/widget.js`. Backend re-verified rather than assumed: `tsc --noEmit` clean and **1808/1808 passing**, untouched.
  - **A tooling note worth keeping.** Run each frontend project's **own** Vitest binary (`apps/dashboard/node_modules/.bin/vitest`, and likewise for `apps/widget` and `packages/ui`), never the workspace-root one: pnpm binds the root importer's Vitest to `jsdom@25`, which lacks `AbortSignal.any`, and the shared API client calls it on **every** request — so under the root binary every networked test fails as `CLIENT_NETWORK_ERROR` and the run reads as a product regression that is not there. This is the M52 jsdom trap from a new direction, and it cost a false report during this milestone.
  - Deferred by decision, not oversight: **browser end-to-end tests** (Playwright/Cypress) remain the one testing gap and the only place the two behaviours fixed here can be fully observed — jsdom implements no real focus ring, no shadow style scoping and no real customer page. Also still out of scope and unchanged: background management for the dialog (`inert`, scroll lock, a portal), any `describeError`-driven retry logic, the `onError` field being widget-only (the dashboard has its own `describeChatError` and a different audience), and Settings, still the one canvas section unbuilt and still blocked on a canvas decision.

- Milestone 57 — Trusted Correlation IDs and Deterministic Audit-Trail Tests:
  - **Two leftovers closed and one trap removed, none of them blocked on a canvas decision.** The echoed `X-Request-Id` the API client trusted without inspection and rendered to a customer's end user; the audit-trail integration tests that were passing on timing luck; and the workspace-root Vitest that had produced two false failure reports. **No endpoint, DTO, collection, permission, environment variable, middleware or dependency was added — the one dependency movement is a removal — and no Excalidraw change was required or made.** The backend's only production diff is a comment.
  - **The defect: the response is not necessarily the backend's.** `api-client.ts` took `response.headers.get("X-Request-Id")` straight into `ApiError.requestId`, and `ChatPanel` prints that as `Reference:` **inside the customer's own page**. A proxy, a WAF or a CDN error page answers with headers of its own, so an unbounded, unvalidated string from a stranger could reach an end user — the exact class Milestone 56 closed for the error *sentence*, missed on the line beside it. `isValidRequestId` had existed since Milestone 41 for precisely this and **had no call site anywhere in the workspace**: the guard was written, exported and never wired up.
  - **Bounded on the way in exactly as the backend bounds it on the way out.** The same character class and length (`[A-Za-z0-9_-]{1,128}`, `logger.middleware.ts`), and **replaced rather than sanitised or truncated** — the Milestone 28 rule, for the same reason: a mangled id correlates nothing, while the id this client generated at least correlates this client's own view of the request. The check sits above the `expect: "raw"` return, so every `ApiError` built below carries a bounded id: the error envelope, the unparseable body and the 2xx outside the success envelope alike. Two lines of real change.
  - **What the tests pin is the fallback *identity*, not merely the absence of the hostile string.** A fresh UUID would satisfy "not the hostile string" while correlating nothing, so every assertion compares against the id that request actually sent — which the widget harness now records on `SendCall`. **`@copilot/api-client` 115 → 155**: a valid echoed id preserved verbatim and *not* equal to the outbound one, 128 characters accepted and 129 rejected, and a fallback proven for an unbounded id, a space, a tab, a quote, a JSON fragment, a comma-joined pair, markup, non-ASCII, an absent header and a lowercased header name — plus the success-path branches, since the boundary covers those too. A new `request-id.test.ts` pins the predicate itself, including that `createRequestId`'s non-`crypto` fallback — reachable on the insecure origins some browsers refuse `randomUUID` on — satisfies the same bound. **`apps/widget` 121 → 131**: nine cases driven through the mounted widget and the real client rather than through `describeError`, which is handed an `ApiError` a test constructs and so can say nothing about what the client put in it. One asserts **both halves at once** — the Milestone 56 sentence intact *and* the reference bounded — since either alone is satisfiable by an implementation that leaks the other. **Reverting the two-line guard fails 12 of the api-client tests and 8 of the 9 new widget ones**; the two that still pass are the preservation and no-header controls, which is correct.
  - **What a test cannot reach, stated where the harness lives.** `Headers` rejects a newline, a carriage return and a NUL at construction, so no `Response` can carry them and no client can ever observe them. The backend guards them because it reads from the wire; here the reachable hostile shapes are spaces, tabs, quotes, braces, commas, markup, non-ASCII and unbounded length, and the suite claims only those.
  - **The audit-trail flake: `createdAt` is stable to the millisecond, `activityLogId` is a random UUIDv4.** `activity-log-triggers.integration.test.ts` read index 0 of a listing ordered `createdAt desc`, where Firestore appends `__name__` — the document id — as the implicit final key. Two logs written inside the same millisecond were therefore separated by a coin toss. Measured over 500 iterations of the create-then-update flow: **the two share a millisecond 416 times and put CREATE first 198 times.** The suite passed anyway because a cold single run usually separates the writes — the race was latent and machine-speed dependent, which is the shape that becomes an intermittent red CI job now that Milestone 53 runs the suite on every push.
  - **Test-only, and proven by forcing the collision rather than by repetition.** All five index-0 reads now go through a file-local `logOf(logs, action, resource)`, and where "exactly one log exists" was the real claim it is asserted rather than implied by position; the one site that already used `.find` routes through the same helper. Milestone 55's `.find` pattern generalised no further than this file, by decision. **No production ordering, id scheme or timestamp precision was changed** — the `__name__` tie-break is what stops pagination showing or skipping a row twice, and the eight Milestone 23 composite indexes serve `createdAt`; changing it would mean a different id scheme or an explicit sequence, both architecture decisions rather than test ones. Validation: under a preload that freezes "now" so every log in a test shares one `createdAt` and the random tie-break alone decides order, **the pre-M57 file fails 32 of 40 runs while this one fails 0 of 60**; on a normal clock it passes **200 consecutive runs**. The 200 green runs alone would have proved nothing, since the old file was green too.
  - **The ordering invariant is now recorded where callers read it.** `activity-log.repository.ts` said the tie-break was "deterministic", which is true of *pagination* and was being read as *stable*. It now states the distinction: one listing will not contradict itself and a pager will not skip a row, but the order between same-millisecond entries is arbitrary and carries no information — not write order, not causality — so a caller wanting one entry must select it by `action`/`resource` rather than by position.
  - **The root Vitest is gone, and what that does and does not buy is stated plainly.** `frontend/package.json` carried a `vitest ^3.2.4` that no script, config or test file used; its only effect was to create `frontend/node_modules/.bin/vitest`, the binary that gets run by accident. The lockfile diff is **three deleted lines and nothing else** — zero insertions, the root importer's entry alone. `jsdom@25.0.1` **remains** in the lockfile, because `packages/api-client` also declares `vitest` without `jsdom` and `autoInstallPeers: true` installs Vitest's optional peer for it too. That is harmless — that suite runs `environment: "node"` and never loads jsdom — and pinning `jsdom@30` there would be a test-architecture change this milestone excluded. The README's test table, stale since Milestone 55 added `packages/ui` and the widget's jsdom suites, now lists four suites, the widget's per-file opt-in, and this trap with the reason it existed.
  - Verification: frontend **643/643** — 308 dashboard, 155 api-client, 131 widget, 49 ui — **typecheck clean across all six projects**, dashboard build still 12 routes with `/dashboard` statically prerendered, widget build still a single `dist/widget.js`, and `pnpm install --frozen-lockfile` still clean. Backend **1808/1808** unchanged, with `tsc --noEmit` and the emitting build both clean. The CI workflow is untouched.
  - Deferred by decision, not oversight, and unchanged from Milestone 56: **browser end-to-end tests** remain the one testing gap and the only place Milestone 56's focus trap and the widget's shadow-style scoping can be fully observed; background management for the dialog (`inert`, scroll lock, a portal); any `describeError`-driven retry logic; `onError` remaining widget-only, since the dashboard has its own `describeChatError` and a different audience; and Settings, still the one canvas section unbuilt and still blocked on a canvas decision. Two further items are now explicitly *chosen* rather than merely absent: no lint or format tooling exists in either half of the repository, and `packages/api-client` keeps no `jsdom` of its own.

- Milestone 58 — Error Containment in the Widget and Dashboard:
  - **The other half of Milestone 56.** M56 made every *asynchronous* failure safe on a stated principle — the widget runs inside a page it does not own and must not damage it — and left render failures uncovered. Without a boundary React unmounts the whole root on a render throw, rethrows into the customer's application as an error they did not cause and cannot act on, and leaves the host element behind as an empty shell: the widget disappears without a word. The dashboard had no route-level recovery at all, so one bad render cost the whole page. **Frontend only — no backend change, no endpoint, DTO, collection, permission, migration or dependency, no change to `WidgetConfig`'s public surface, and no Excalidraw change was required or made.**
  - **The first milestone since M56 to ship behaviour rather than coverage**, and the last non-blocked production gap the audit found: every remaining backend item waits on a decision the canvas does not supply, and the two other candidates (browser E2E, lint tooling) close tooling gaps rather than defects.
  - **Two boundaries, one component, deliberately asymmetric fallbacks.** `WidgetErrorBoundary` is a class — `getDerivedStateFromError` has no hook equivalent, and no dependency was added for one, because the widget ships as a single IIFE into a customer's page where a dependency is bytes on every page view. The **inner** boundary wraps `ChatPanel` alone, so the panel frame, the `Launcher` and the chat state held in `WidgetRoot` all survive: a crash degrades to a panel holding one sentence and a **working close control**, and because the boundary lives inside `open ? … : null`, closing unmounts it and reopening constructs a clean one — *mounted* and *shown* are the same event, the property M56's `DialogSurface` relies on, so there is no `reset` prop and no key juggling. The **outer** boundary wraps `WidgetRoot` and renders **`null`**: if the widget as a whole is broken there is no panel to put a message in, and an error box hovering over a page whose owner did not ask for one is worse than the widget quietly not being there. The host still learns and decides what its own page says.
  - **The boundary reports nothing, and that is the design.** `componentDidCatch` and the React root's `onCaughtError` both fire for one error, so reporting from both would tell the host twice about a single failure. `mount.tsx` owns reporting through `createRoot`'s `onCaughtError`, `onUncaughtError` and `onRecoverableError`; the boundary only decides what renders. Supplying all three callbacks also *replaces* React's defaults — `reportError` for an uncaught error, `console.error` for a caught or recoverable one — which is both what stops the escape and what keeps `console.*` absent from `apps/widget/src`, as M56 froze it. `componentDidCatch` is declared and empty on purpose: it is what classifies the boundary as handling the error, so React routes it to `onCaughtError` rather than `onUncaughtError`.
  - **Nothing about the error can reach the user, by construction rather than by filtering.** The boundary stores no error, passes none to `fallback` and renders none. A render crash is a JavaScript internal — `Cannot read properties of undefined`, a component path, a minified frame — and unlike `VALIDATION_ERROR` it was never written for a person, so there is no sanctioned passthrough here at all. The one sentence a render failure may show is written in `describe-error.ts` with the rest of the user-facing vocabulary, keeping M56's rule that every sentence the widget shows is written in that file.
  - **`reportToHost` moved to its own module, behaviour byte-for-byte unchanged.** M56 wrote it inside `use-widget-chat.ts` with one caller; the root callbacks are a second, and a render failure is the same kind of event to a host as a failed turn. It stays **stateless** — it does not remember what it has reported — and `WidgetErrorReporter` is re-exported from its old path so no importer moved. `errorInfo` is discarded on all three callbacks: React offers a `componentStack`, but `onError` is `(error: unknown) => void` and widening a public contract is an architecture change rather than an implementation detail, so a host wanting a stack reads `error.stack` and does not get the component path. Stated as a limitation, not left implicit.
  - **StrictMode was measured, not assumed, and it does not double-report.** The worry was real: `mount.tsx` wraps the tree in `<StrictMode>` and the widget's Vitest config deliberately does not substitute `NODE_ENV=production`, so the suite runs the development React that re-invokes a failing render — any exact call count risked being true in one build and a lie in the other. **Measured, React 19.3 re-runs the render but reports to `onCaughtError` exactly once**, so development and production agree and the assertion is pinned at one. No de-duplication state was added: remembering error identities for the life of a widget in a customer's page would solve a cosmetic that turned out not to exist, and would risk swallowing a genuine second occurrence in production.
  - **Dashboard: the UI lives outside `app/`, and never shows the error's own text.** `components/route-error.tsx` holds the component and the rule; `app/(dashboard)/error.tsx` and `app/global-error.tsx` are thin `"use client"` delegates, the same way every `page.tsx` delegates to `features/**` — a component reachable only through Next's router is one this workspace's Vitest suite cannot mount. The group-level boundary keeps the sidebar, header and toast region alive so an operator can navigate away instead of being stranded, which is the same reasoning as the widget's inner boundary. `global-error.tsx` renders its own `<html>`/`<body>` and reaches neither `AppProviders` nor `globals.css`, so it uses no React Query, no toast context and no token provider, and sets the page background inline from `tokens.ts` — no hardship, since every component in this workspace is inline-styled for the widget's Shadow DOM anyway, and the tab title uses React's `<title>` because a Client Component cannot export `metadata`.
  - **`retry`, not `reset` — read from the installed documentation rather than from memory.** This Next version passes `{ error, retry }` and its own docs say to prefer `retry()` over `reset()`, which only clears the error state without re-fetching. The repository's `AGENTS.md` rule about reading `node_modules/next/dist/docs/` earned its keep here; the assumed API would have compiled and silently never recovered. No retry logic was added beyond that button: no effect, no timer, no attempt counter, and a test asserts `retry` is never called on its own so a broken page cannot loop.
  - **The dashboard fallback is stricter than the dashboard's own existing convention, deliberately.** `describeChatError` returns `error.message` for an unmapped code and that stays untouched — those are API errors whose text a backend handler wrote for a reader. A render crash is not, and Next seals only half the gap: it replaces the message for errors thrown on the *server* in production, while an error thrown in a Client Component arrives with its real message intact. So `RouteError` renders a fixed sentence plus `error.digest` when Next produced one, and never the message or the stack. An empty digest renders **no** reference line rather than an empty one — an operator must not be invited to quote something that does not exist, the same rule M57 applied to the widget's `Reference:`.
  - **`not-found.tsx` was kept only after proving it reachable.** This version's docs tie `not-found.js` to the `notFound()` function — which this app calls nowhere — and route unmatched URLs to the experimental, config-gated `global-not-found.js`, so the file looked like it might be dead code. It was built, served and probed: an unmatched path answers **HTTP 404 and renders the component**. No `notFound()` call was invented to make it active, and had the probe failed the file would have been dropped.
  - **Tests: frontend 643 → 669.** `apps/widget` 131 → **145**: a new `error-containment.test.tsx` driving the real `init()` with one leaf module mocked to throw — so `mountWidget`, `createWidgetHost`, the closed Shadow DOM, the React root and its callbacks, `WidgetRoot` and the `Launcher` all stay real, and the crash does not drift with unrelated edits the way a data-shaped one would. It pins: nothing on `window`'s `error` or `unhandledrejection`, nothing on `console.error`/`warn`/`log`, the launcher and host still present, the safe sentence rendered, the message/stack/class absent from the subtree, a working close, no "New chat" on a panel with no conversation to reset, close-and-reopen clearing the fallback, a second crash showing it again, the **original error object by identity** reaching `onError` exactly once, a throwing `onError` leaving both the fallback and the page intact, a crash with no callback configured staying silent, and `destroy()` still removing the host without throwing. **All fourteen fail against the pre-M58 files.** `apps/dashboard` 308 → **320**: `RouteError` mounted without the provider harness, precisely because `global-error` has no providers — the sentence, the replaceable heading, no internal component or framework name, the message and stack absent from the whole document, the digest shown when present and the line absent when it is missing or empty, and `retry` called once per press and never on its own. api-client (155) and `packages/ui` (49) unchanged and re-run to prove it.
  - Verification: frontend **669/669** — 320 dashboard, 155 api-client, 145 widget, 49 ui — **typecheck clean across all six projects**, dashboard build still 12 routes with `/dashboard` statically prerendered, widget build still a single `dist/widget.js` at 236.89 kB from 235.92 (**+0.97 kB**, the boundary and the fallback). Backend re-verified rather than assumed: `tsc --noEmit` clean, the emitting build clean and **1808/1808** passing, untouched. No manifest, lockfile or `turbo.json` change, and `console.*` still appears nowhere in `apps/widget/src` outside comments.
  - **What a boundary cannot catch, recorded rather than implied.** React boundaries see render, lifecycle and constructor errors. A throw inside a DOM event handler is not a React error and reaches the page regardless — `onUncaughtError` does not see it either; the send path is already covered for that, since `composer.tsx` catches its own rejection. And jsdom is not a browser: these tests prove containment *in jsdom* — no `window` error event, no rejection, no console write — which is why **browser end-to-end tests** remain the one testing gap and the only place this work, M56's focus trap and the widget's shadow-style scoping can be observed together. Also still out of scope by decision: any retry logic beyond Next's `retry()`, runtime API payload validation, `onError` for the dashboard (a different audience with its own `describeChatError`), widening `onError`'s signature, lint and format tooling, and Settings — still the one canvas section unbuilt and still blocked on a canvas decision.

- Milestone 59 — Browser End-to-End Tests (Widget and Dashboard):
  - **Closes the testing gap M55, M56 and M58 each recorded.** jsdom has no real focus model, no shadow-root style scoping, no CORS enforcement and no real customer page, so each of those milestones proved its behaviour only in jsdom. M59 drives the **real** `widget.js` through a **real** script tag on demo-host, and the dashboard, in a real Chromium. **Test-only: no production file changed.** No component, hook, bundle, endpoint, DTO, collection, permission, env var or runtime dependency, and no Excalidraw change. The widget's shadow root is still `mode: "closed"` and the dashboard's `NODE_ENV` dev-token gate is untouched.
  - **Approach B by decision: a purpose-built stub, not the real backend.** Booting the backend needs Firestore, Redis and a real `OPENAI_API_KEY`, and a chat answer is model output, so no assertion about it could be stable. Firebase emulators plus a Redis container would still leave OpenAI unsolved and would add services to CI. Every property these specs exist to observe lives in the browser, and each is observable against a deterministic server. CI still has no secrets, no service containers and no external network (M53's property).
  - **`frontend/e2e/` is a workspace member listed by name** in `pnpm-workspace.yaml`, deliberately outside `apps/*`/`packages/*`, which map to the canvas's three apps and three packages. It has no `build` or `test` script, so `turbo run test` and `turbo run build` are unchanged. `turbo.json` gains an `e2e` task (`dependsOn: ["^build"]`, `cache: false`), and the root `package.json` gains `"e2e": "turbo run e2e"`. Lockfile change: `@playwright/test` only.
  - **The stub (`e2e/stub/`) is not a second backend.** It is an in-process `node:http` server started from Playwright's `globalSetup` on **:5099**. It answers the frozen Chapter 9 envelopes, typed from `@copilot/types`, on only the routes the specs reach. It mirrors `backend/src/config/cors.ts`, so the browser enforces CORS for real. It keeps no state, verifies no JWT and has no clock: `Authorization` is recorded, never inspected. **Unknown routes fail loudly:** the stub records every request with a `matched` flag, and a fixture asserts after every test that nothing unmatched was reached. Disabling a route was confirmed to turn the owning spec red.
  - **The stale-bundle guard.** `copy-widget.mjs` treats a missing build as a warning and exits 0, which is right for `next dev` and useless here. So the `e2e` script runs `copy:widget` itself, and `globalSetup` then compares `apps/widget/dist/widget.js` with `apps/demo-host/public/widget.js` by SHA-256 and aborts the run on any difference. It was confirmed to catch a stale bundle by overwriting the served copy.
  - **The closed root stays closed.** Playwright's selector engine reads `element.shadowRoot`, which is `null` here. An `addInitScript` intercepts `Element.prototype.attachShadow` in the page before the bundle loads and keeps the returned root, and a registered `copilot=` selector engine queries through the captured roots. It is the same technique as M55's `test/dom.tsx`, and it lives entirely in test code.
  - **Twelve specs, 50 tests, Chromium only.** Widget (8): `widget-load` (script tag, one host element, re-`init` replaces, `destroy()`); `widget-shadow-dom` (root unreachable, nothing leaks into the document or `<head>`); `widget-css-isolation` (a sweeping hostile stylesheet, `button { display: none }` and `visibility: hidden` on the page leave the widget's computed styles alone, the gap M55 recorded); `widget-launcher`; `widget-chat` (one `POST`, one answer, nothing afterwards, `conversationId` from the second turn, plain text); `widget-auth` (`Bearer`, a bounded `X-Request-Id`, `tokenProvider` per request and not at mount, the token never persisted, a rejecting provider sends nothing); `widget-errors` (the M56/M57 async path: 500, 429 and an unparseable body get a safe sentence, a hostile echoed correlation id is replaced, one report and no retry, the page and widget keep working); `widget-cors` (a registered origin completes a turn, an unregistered one is blocked by the browser and described safely). Dashboard (4): `dashboard-navigation` (every section, browser Back); `dashboard-listing` (applications from a real envelope through the real API client, the status filter sent as a query parameter, the pager); `dashboard-dialog-keyboard` (M56 `Dialog` with real focus: initial focus, Tab/Shift+Tab wrap, a full forward cycle, Escape closes once and restores focus); `dashboard-not-found` (a real HTTP 404 renders `not-found.tsx`, pinning the probe M58 did by hand).
  - **Three servers on dedicated ports:** stub :5099, dashboard :3100, demo-host :3101, clear of 5000/3000/3001/3002 so the suite can run beside a developer's stack. The dashboard runs under **`next dev`** on purpose: `next build` inlines `NODE_ENV=production`, which disables `NEXT_PUBLIC_DASHBOARD_DEV_TOKEN` by design. `workers: 1` everywhere, because the stub's request log is shared and read by the unmatched-route assertion. On CI, `retries: 1`, `trace: "on-first-retry"` and `forbidOnly`. Timeouts are generous (navigation 60s, expect 15s) because `next dev` compiles each route on first request.
  - **Real findings while building it, all fixed in test code:** Playwright's text engine matches a `<textarea>` by its value, and the composer deliberately keeps the text until a turn is accepted, so message assertions are scoped to the transcript. `next dev` blocks cross-origin dev resources, so the foreign-origin case is driven through an application with no registered origin rather than a second host name. Next's dev-tools button collides with substring role matching, so dashboard locators are scoped to `<main>`. The dialog spec was clicking before hydration, so it waits for client-rendered data first.
  - **CI: a third job, `e2e` ("Browser E2E"), parallel to `backend` and `frontend`, and blocking** (no `continue-on-error`). Node 22, `pnpm/action-setup` before `setup-node`, `pnpm install --frozen-lockfile`, `playwright install --with-deps chromium` (no browser cache, by decision), `pnpm run e2e`, and the report plus `test-results/` uploaded on failure. Timeout 30 minutes. No secrets, no services. `frontend/.gitignore` ignores `test-results/`, `playwright-report/`, `blob-report/` and `.playwright/`.
  - Verification: **E2E 50/50** through the exact CI command (`CI=true pnpm run e2e`). Frontend **669/669** (320 dashboard, 155 api-client, 145 widget, 49 ui), unchanged because M59 adds no unit tests. **Typecheck clean across all seven projects** (the six plus `@copilot/e2e`), and the build is green. Backend re-verified rather than assumed: `tsc --noEmit` clean and **1808/1808**, untouched. A local note: on a memory-constrained machine (~1.4 GB free), `pnpm run test` running the dashboard and widget jsdom suites in parallel can kill Vitest workers with `ERR_IPC_CHANNEL_CLOSED`. Every suite passes on its own and under `turbo run test --concurrency=1`. It is a host-memory limit, not a regression, and not a CI concern.
  - **Limitations, recorded rather than implied.** **M58's render-crash containment is still not proven in a browser**: forcing a render throw needs a second, instrumented widget build, and M59 claims only the async error path. The dashboard is proven under `next dev`, not its production build. The stub proves browser behaviour against the frozen contracts, not the real backend's answers, and stub drift would buy false confidence, which is why its routes are minimal and typed. Out of scope by decision: a cross-browser matrix, visual regression, performance/load testing, a manual real-backend E2E workflow, and Playwright browser caching.

Current milestone: 59 — Browser End-to-End Tests (Widget and Dashboard)
Status: Completed
Next milestone: 60 — not yet defined, do not begin without an explicit prompt. Every API table in the frozen architecture has a working implementation and can serve its full query contract against real Firestore; every node of the frozen LangGraph workflow diagram is implemented in substance; every node of the Report Generation Flow is implemented, including `Store Report`; every row of the notification trigger table fires; **every row of the Background (Internal APIs / Jobs) table is now implemented, `Refresh Redis Tool Cache` included**; a generated report survives its own delivery; every unexpected failure is diagnosable through a correlation id the client is handed on every response; no single caller, tenant or unauthenticated source can drive the Copilot's OpenAI spend or a customer's own API without bound; a page of a listing no longer costs a read of everything behind it; no customer-supplied URL can turn the Copilot into a probe of its own infrastructure; a tool set lost from the Redis cache rebuilds itself within one sync cycle instead of disappearing permanently and silently; no single tenant can exhaust this process's memory, an OpenAI context window, or a deployment's shutdown window; and **a process that dies unexpectedly drains through that same shutdown instead of skipping it, while a deployment missing either production secret fails at startup rather than booting healthy and rejecting every request it exists to serve; and **the last unbounded resource on the report path is closed without ever misrepresenting the business, while a chat turn can no longer silently revert a conversation change made while it was running**; and **a Redis outage now degrades the API instead of hanging it, the fail-open policies Milestones 7 and 29 had already decided being reachable at last rather than only tested against fakes that could reject on request**; and **a chat turn is bounded at sixty seconds and genuinely cancelled at it, rather than running for minutes with nothing able to stop it**; and **the application can finally be probed and shipped — a public `/health` that reports this process rather than its dependencies, and a container image that keeps the drain, the crash handlers and the report renderer's native dependencies working in production**; and **a Redis outage no longer floods stderr with raw stack dumps, so every line this process writes is JSON Lines as Milestone 28 froze it**; and **no user-influenced value reaches an outbound header uninspected, while the one notification the architecture gives a destination now carries it**. The remaining architecture features are listed under "Not yet implemented" in backend/README.md, and each is blocked on a decision the architecture does not currently supply — per-company WhatsApp credentials (no collection and no API defined); a WebSocket event contract; a notification-preferences model; a frontend route map for `redirectPath` beyond the single `/reports` value the canvas defines, which Milestone 40 implemented — the other four triggers still write `null`; re-sending or regenerating a stored report (no endpoint is defined and both carry idempotency questions of their own); `tenant.middleware.ts`, the one named middleware still unbuilt, whose behaviour every controller already enforces from the verified JWT; `config/swagger.ts` and `config/constants.ts`, neither of which has defined behaviour; the activity-log trigger table's optional per-chat-turn rows, which would double the Firestore writes per message; `jobs/analytics.job.ts` and `jobs/cleanup.job.ts`, neither of which has defined behaviour and the second of which M27's bucket-lifecycle decision makes unnecessary — or is explicitly reserved for version 2. Five deployment requirements are not enforceable from this repository: `FIREBASE_STORAGE_BUCKET` must be set in every environment; the 90-day Cloud Storage lifecycle rule must be configured on the bucket; **`TRUST_PROXY` must be set in any environment that sits behind a proxy or load balancer**, because the pre-auth rate limit counts against Express's own `request.ip` and there is deliberately no `X-Forwarded-For` parsing; and **the seven new Milestone 30 composite indexes must be deployed before the affected listings serve traffic**, or Firestore answers them with `FAILED_PRECONDITION`. Milestone 31 adds no fifth step — it introduces no variable and no deploy action — but it does have an operational consequence: **existing integrations using `http://` must be re-registered with an `https://` URL before they work again.** Milestone 32 adds no step either, but it does add a **recommendation**: Redis should run with persistence and `maxmemory-policy noeviction`; the milestone makes a lost tool set recoverable rather than free, and it does **not** cover BullMQ's own repeat schedules, which are registered at process start — so a Redis flush still stops the report and Swagger-sync schedulers, and this recovery with them, until the process restarts. Milestone 33 adds the fifth requirement, and it falls on the platform rather than on this repository: the process gives itself **ten seconds to drain after SIGTERM**, so whatever eventually runs it must allow more than ten seconds before SIGKILL. This repository deliberately defines no container image, orchestrator manifest or supervisor unit, and none was invented for the milestone; the requirement is therefore stated in those terms rather than as a setting. Its operational consequence mirrors Milestone 31's: **a Swagger document over 5 MB, or a single tool response over 2 MB, now fails cleanly where it previously succeeded. Milestone 34 adds no variable and no new step, but it makes two existing ones enforced rather than assumed: `MAIN_APP_JWT_SECRET` and `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY` are now required whenever `NODE_ENV=production`, so a deployment missing either fails at startup with the variable named instead of answering 401 or 500 on every request.** Milestone 36 adds no variable and no step of any kind, and it does not change the Milestone 32 Redis recommendation — the two connections it introduces share one `REDIS_URL`, one keyspace and one server, so there is nothing further to provision. It has one operational consequence, and it is the intended one: **during a Redis outage the API now answers, degraded, where it previously stopped answering at all**, and a BullMQ job that reaches the tool registry or tool cache in that window fails and retries under its existing `attempts: 3` instead of hanging on to a worker slot until its lock expires. Milestone 37 adds no variable and no step either, and its operational consequence is a behaviour change for the slowest turns: **a chat request that would previously have run for minutes now fails at sixty seconds with 504 `GATEWAY_TIMEOUT`**, leaving a FAILED AI message in the conversation exactly as any other failed turn does. Milestone 38 adds no environment variable and removes no requirement: it ships a `Dockerfile` and `.dockerignore` where the repository previously shipped neither, which makes several of the requirements above enforceable rather than merely stated, and collects all ten of them as one operator checklist. It still defines no hosting platform, and it provisions nothing — hosting, credentials, billing and every external service remain the company's. Its one new operational note is that **at least one instance must always be running**, because the BullMQ workers are in-process and a platform that scales to zero stops scheduled reports and the six-hourly Swagger sync entirely. Milestone 39 adds no variable and no step, and changes nothing an operator configures; its only operational consequence is that a Redis outage now costs a handful of structured lines per queue per minute instead of thousands of raw stack dumps. The six rate limits themselves are constants rather than configuration and cannot be tuned per environment; changing one is an architectural change and belongs on the canvas first. The same holds for all seven Milestone 33 limits, for Milestone 36's `maxRetriesPerRequest` and `commandTimeout`, and for Milestone 37's `CHAT_REQUEST_DEADLINE_MS`: none is an environment variable, because a resource bound an operator can turn off is not a bound.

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
→ If unchanged and the generated tools are still in Redis: update lastSyncedAt and stop
→ If unchanged but the tool set is missing from Redis: generate tools → store tools → update lastSyncedAt → activity log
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
→ Operational Logger
→ Pre-auth Rate Limit
→ JWT Authentication Middleware
→ Post-auth Rate Limit
→ Authorization Middleware
→ Validation Middleware
→ Controller
→ Use Case
→ Repository Interface
→ Repository Implementation

Authentication failure → 401 Unauthorized.
Authorization failure → 403 Forbidden.
Rate limit exceeded → 429 Too Many Requests.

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
- 429 → RATE_LIMITED
- 500 → INTERNAL_SERVER_ERROR

429 → RATE_LIMITED is the Milestone 29 amendment to this frozen table (decision D1),
recorded in Architecture_Design.excalidraw before implementation. It is the only
status added since these chapters were frozen.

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
