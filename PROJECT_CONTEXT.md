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
- Milestone 28 — Structured Operational Logging & Request Observability: built `config/logger.ts` and `shared/middleware/logger.middleware.ts` — the two files the frozen backend tree had named since Chapter 3 — emitting JSON Lines to stdout/stderr at four levels behind an optional `LOG_LEVEL`, with one request-completion log per request and an `X-Request-Id` correlation id echoed on every response; 27 of the 28 `console.*` sites were migrated, leaving only `config/env.ts`'s pre-boot failure. **Operational logs are separate from `activity_logs` and are never stored in Firestore**, and redaction is enforced by the type system: `LogContext` admits only scalars, so a body, a header bag or a raw `Error` is a compile error and logging an error means taking `name`/`message`/`stack` off it by hand. The logger is the first middleware, ahead of `express.json` and every router, so 401s, 404s and malformed bodies are all logged — it closed a defect where every unexpected 500 was recorded with no error, route, method or correlation id. Rate limiting and `tenant.middleware.ts` stayed out: 429 is not in the frozen status table, and `tenant` would duplicate an invariant every controller already enforces from the verified JWT. **[Later amended by Milestone 29: 429 → `RATE_LIMITED` was added to both frozen error tables by explicit decision D1 and rate limiting shipped. `tenant.middleware.ts` remains deliberately unbuilt. The reasoning described above is the position as it stood at this milestone.]**

- Milestone 29 — Rate Limiting & Abuse Protection: built `shared/middleware/rateLimit.middleware.ts` — the last of the frozen tree's named middleware with defined behaviour — as two layers at the two positions the amended MIDDLEWARE ORDER names: a pre-auth layer counted against `request.ip`, mounted after the operational logger and deliberately still ahead of `express.json`, and a post-auth layer counted against `companyId:userId` and `companyId`, mounted on all eight routers immediately after `authenticateJwt()` and ahead of the recipient observation and `requirePermission`, so a shed request never reaches a Firestore or Redis permission lookup. **Decision D1 is the first amendment this project has made to a frozen table**: 429 → `RATE_LIMITED` was added to the Excalidraw ERROR CODES and Standard Error Codes tables and to Chapter 9 below, drawn on the canvas before a line of code was written, because Milestone 17's precedent is that a status absent from the frozen set must not be invented at the edge — 413 was folded into 400 for exactly that reason. The 429 uses the existing Chapter 9 envelope and `error.middleware.ts` is untouched. The six limits — 100/min per IP, 60/min per user, 300/min per company, and the stricter per-user 20 chat messages, 5 generate-tools and 10 test-connection — are **constants, not configuration**: the Excalidraw states them as architecture, the way it states the 90-day retention and MAX_RETRIES = 2. **Endpoint limits are additional, never replacements**, which is why the rules are counted in parallel rather than short-circuited: a request rejected by its endpoint limit still spends the user and company budget it consumed reaching that point, so a caller pinned at one limit cannot hammer the others for free. Windows are fixed and 60 seconds, with the window start carried *in the Redis key* — a new minute is a new key, the old one falls away on its own TTL, and the reset time is computable from the clock without asking Redis; the boundary burst a fixed window permits is documented rather than prevented. `EXPIRE` is re-armed on every hit rather than only the first, because a single failed first-hit `EXPIRE` would leave a key with no TTL and rate limit that identity forever. **A Redis failure fails open** — the Milestone 7 permission-cache precedent, and the opposite of Milestone 25's fail-closed observation throttle for a stated reason: an outage must not become a total API outage — and is logged through the operational logger with identifiers only and never a client IP, which the "identifiers only" rule gives no licence to record. The 429 never discloses which scope was exceeded, since that would report the behaviour of other users of the tenant. `Retry-After` accompanies a 429; `RateLimit-Limit`/`-Remaining`/`-Reset` accompany every limited response, so a client can pace itself before being blocked rather than only after. **BullMQ workers are exempt by construction, not by a flag** — they never traverse Express — and two drift pins hold the seams: one asserts no job or queue module imports the middleware, the other that the three endpoint patterns still match real mounted routes, since the post-auth limiter matches on path (it runs before Express selects a route, which is what lets it shed load early). No dependency, collection, API, permission or queue was added; `TRUST_PROXY` is the sole new variable.

- Milestone 30 — Firestore Query Pushdown & Pagination Scalability: moved ordering, pagination and counting out of Node and into Firestore for **eight list methods across six collections** — `activity_logs.listByCompany`, `conversations.listByOwner`, `messages.listByConversation`, `messages.listRecentByConversation`, `notifications.listByOwner`, `analytics.listByCompany`, `analytics.listByApplication` and `integrations.listByCompany`. **It changed no API**: the same repository interfaces, the same result shapes, the same frozen `?page=&limit=` contract and the same ordering, which is why all 1561 pre-existing tests pass unaltered. The defect it closes is a cost and latency one rather than a wrong answer: `activity_logs` and `messages` have no TTL and grow without bound, yet listing page 1 read every document behind it. Page 1 is now O(limit) instead of O(all documents). **Offset pagination was kept (D2)** rather than cursors, which would have changed a frozen contract, and `total` comes from Firestore's `count()` aggregation (D3); `notifications` issues a **second `count()`** because `unreadCount` is computed over every notification the owner has, independently of the `isRead` filter — a bell badge must read the same on the read and the unread tab, so it cannot be derived from the filtered total. **Decision D1: a document missing its ordering field is excluded by Firestore rather than sorted last.** That is safe here and strictly better than before — every write is a full-entity `set()`, every ordering field is non-optional on its entity, and the one ambiguous case (`analytics`, whose superseded Chapter 4 shape carries no `date`) would previously have reached `date.localeCompare` and returned a 500 for the whole company. Tie-breakers cost nothing: document id equals entity id in every collection, and Firestore appends `__name__` in the direction of the last `orderBy`. The one exception is **decision D5**, `conversations` ordering by `lastMessageAt` descending then `conversationId` **ascending** — the only mixed-direction ordering in the codebase, declared as its own index. The DELETED exclusion became a Firestore `in` filter rather than `!=`, because an inequality would have to be the first ordered field and would make the frozen "sorted using lastMessageAt" ordering unexpressible. **Two collections are deliberately excluded.** `reports` cannot be pushed down at all: its expiry exclusion is a range on `expiresAt` while its ordering is `reportDate`, and Firestore requires the range field to be ordered first — filtering expiry after a bounded page would return short pages and a wrong `total`. `ai_roles` is excluded because the dataset is a handful of roles per company, so pushdown buys nothing while carrying the only real missing-field risk in the codebase (roles hand-seeded between M7 and M22). Indexes went from 9 to 16: the eight Milestone 23 `activity_logs` indexes needed no change, because that query's range and its ordering are the same field, and **seven new ordering-driven indexes** were added for the other five collections. Milestone 23's drift pin was extended rather than relaxed — it now records ordering, asserts Firestore's rule that a range field must be ordered first, treats an index and its exact reverse as one index, and carries a guard so the ordering coverage cannot pass vacuously. **Two limits are stated rather than solved:** offset pagination still bills skipped reads on deep pages, so the fix is to page 1 and the shallow pages that matter rather than to arbitrary depth; and index-direction behaviour rests on documented Firestore reverse-scan semantics, **not on measurement** — no emulator was added, by decision, so the first deploy against real Firestore is the verification step.

- Milestone 31 — Outbound SSRF Protection: gave the four customer-controlled outbound paths — the Swagger download, the six-hourly Swagger **sync job** that repeats it with no user present, the connection test, and tool execution — a destination policy. Until this milestone they were validated by `z.string().url()` and nothing else, so a tenant admin could point an integration at `http://169.254.169.254/` (the cloud metadata service) or `http://127.0.0.1:6379`, and the Copilot would fetch it server-side and hand the result back to the caller or into an OpenAI prompt. Chapter 8 "Tool Security" already made the Copilot responsible for what it calls on a customer's behalf; this makes the code match the chapter rather than extending it. **The policy has two layers because neither is sufficient alone.** `outbound-address.service.ts` is the pure half and runs in the two integration DTOs, so an obviously bad URL is a field-level validation error; `safe-http-client.ts` re-applies the address rule at **connection time against the address DNS actually resolved**, which is the authority — a hostname check alone is bypassed by a name that resolves inward and by rebinding between the check and the connection. It refuses if *any* resolved address is blocked rather than merely the one that would be used, since one public and one private answer is the shape of a rebinding attack. **https only, permanently: no environment variable, no flag, no allowlist and no migration path.** Existing integrations using `http://` must be re-registered with an `https://` URL before they work again. Loopback, private, link-local, multicast and unspecified destinations are blocked, and IPv4-mapped, IPv4-compatible and NAT64 forms are classified by the address they actually reach — without that, `::ffff:127.0.0.1` sails past every IPv4 and IPv6 rule alike. CGNAT and the documentation networks are deliberately **not** blocked: the decision named five categories, and refusing more would break customers behind carrier-grade NAT. **Redirects are refused rather than followed**, because an allowed origin could otherwise hand the connection to a blocked one and defeat every check above; and a destination refusal is final, so it does not spend the Chapter 8 retry budget on a request that can never be permitted. **No raw transport error reaches a client**: every failure maps to a stable sentence, and a refused connection is indistinguishable from a timeout — distinguishing them is what turns the connection test into an internal port scanner. The detail goes to the Milestone 28 operational logger as a fixed label and a reason code, never a URL, host or address. Built on `node:https` rather than `fetch`, because only an agent exposes the `lookup` hook where a resolved address can be inspected before the socket connects, and adding `undici` for that would have been a new dependency; keep-alive is off so a pooled socket cannot skip the hook. One consequence worth recording: the suite's integration tests have driven a real local HTTP server on `127.0.0.1` since Milestone 17, which this policy forbids. Rather than weaken the policy with a test flag, the seam is the **transport** — the three clients take a requester whose production default is the guarded one, and nothing in `src/` passes anything else. No dependency, collection, API, permission or queue was added, and no environment variable or deployment step.

- Milestone 32 — Tool Registry Durability & Recovery: implemented the fourth and last row of the Excalidraw's "Background (Internal APIs / Jobs)" table — **Refresh Redis Tool Cache** — the only one of its four cron actions never built. Generated tools live under `tools:<applicationId>` in Redis with no TTL and no second copy; the Swagger hash lives in Firestore. Until this milestone `SwaggerSyncUseCase` compared only the hashes, so the two could disagree silently: an eviction, a `FLUSHALL` or a Redis restarted without persistence removed the tool set while the hash went on matching, every six-hourly sync answered `UNCHANGED` for ever, and the integration stayed `ACTIVE` with a freshly advanced `lastSyncedAt`. Chat then answered without the customer's data — `toolSearchRouter` sees zero candidates and routes straight to response generation — with **no error, no log, no notification and no `errors[]` entry**, and no way back except a human noticing and pressing Generate Tools. **The whole fix is one question asked at one place**: on the hash-match branch only, `SwaggerToolPipeline.hasStoredTools()` reads `ToolCacheRepository.getTools()` — a port method that had existed since Milestone 9 with no caller anywhere in `src/` — and the sync regenerates when, and only when, the key is absent. **`[]` is not loss.** A valid OpenAPI 3.x document with no operations legitimately generates zero tools (`paths` defaults to `{}` and `GenerateToolsUseCase` is tested for exactly that), so the key exists holding `[]`; reading emptiness as loss would put every such integration into a permanent re-download-and-regenerate loop, once per cycle, for ever. That is also why the check goes through the tool *cache* port rather than `ToolRegistryRepository.listByApplication()`, the other reader of the same key, which collapses `null` into `[]` and cannot tell them apart. **A Redis failure is UNKNOWN, never loss**: regenerating into an unreachable Redis would fail, and a failed sync marks the integration FAILED — whose ACTIVE → FAILED edge notifies every admin of the company — so one Redis blip would have announced "this integration requires attention" across the entire fleet; the lookup failure is logged with identifiers and `error.message` only and the sync continues as `UNCHANGED`, which is Milestone 24's rule for the vector half applied unchanged ("Redis was unreachable — re-indexing would not fix that"). The registry is consulted **only** when the hash matched, so a changed Swagger still regenerates on its own evidence with no Redis round trip, and PENDING/INACTIVE are skipped before either. A restore is byte-for-byte the set that was lost, because tools and toolIds are deterministic functions of the document — so a report's `sectionToolMapping` still resolves — and its vectors come back with it, because a restore runs through the same `generateAndStore()` Milestone 24 indexes from. **A restore never touches the Swagger hash**: nothing about the customer's document changed, so unlike the Hash Changed branch there is no `Update Swagger Hash` step — the stored hash is written back to the value it already held, `status` stays ACTIVE and `lastSyncedAt` advances exactly as an ordinary successful sync advances it. It reports a distinct **`RESTORED`** status so a recovery is never mistaken for customer churn, writes the same activity log a regeneration writes (inventing a second `trigger` vocabulary would be an audit-schema change this milestone has no reason to make), and **notifies nobody** — no row of the frozen trigger table covers a recovery, and an infrastructure event is not something a tenant admin can act on; the one signal is a `warn` line carrying `companyId`, `integrationId` and `toolCount`, never a URL, a tool or an endpoint. **Generated tools deliberately stay out of Firestore.** They are derived data whose durable source — `swaggerUrl` and `swaggerHash` — is already there; frozen rule 9 asks that Redis not be permanent business storage, and the honest way to satisfy that is to make the cache genuinely rebuildable rather than to keep a second copy of a derived artefact in a collection Chapter 4 does not define. Two test fakes were repaired rather than worked around: both `swagger-sync.usecase.test.ts` and `swagger-sync-triggers.test.ts` answered `getTools` with a flat `null` regardless of what had been stored, so they disagreed with the real repository on the one distinction the guard turns on. It rides on the existing six-hourly cycle — the same scan, queue, job id and worker Milestone 18 built — so no dependency, collection, API, permission, queue, port, environment variable, cadence or deployment step was added. One deployment **recommendation** follows: Redis should run with persistence and `maxmemory-policy noeviction`. And one limit is recorded rather than fixed — BullMQ's repeat schedules are registered at process start, so a Redis flush still stops the report and Swagger-sync schedulers until the process restarts, and while they are gone this recovery cannot run either, because it rides on that cycle.

- Milestone 33 — Resource Bounds on the AI & Outbound Path: bounded the three resources one tenant could exhaust without limit — the bytes an outbound response may buffer, the payload an OpenAI prompt may carry, and the time a shutdown may take. **The first was a defect, not a hardening gap**: `safeHttpsRequest` accumulated a customer-controlled response with no cap at all, and past `buffer.constants.MAX_STRING_LENGTH` (~512 MiB) the joining `toString` threw inside an `end` listener — outside the promise, with no `uncaughtException` handler anywhere — so a tenant-supplied URL could end the process; below that, a container OOM did the same. A shared `BoundedBodyReader` now counts bytes on arrival and destroys the response at the ceiling, since checking after `Buffer.concat` would allocate exactly the memory the check exists to prevent. **Per-path caps rather than one global cap, by explicit user decision**, each with its own recorded rationale as each already had its own `timeoutMs`: 5 MB for the Swagger download and sync job (the largest legitimate artifact, fetched least often), 2 MB for tool execution (the highest-frequency path), 1 MB for the connection test (whose body is buffered and discarded unread, and which is the cheapest path to abuse — not lower, because a `baseApiUrl` root may legitimately serve an HTML landing page). `timeoutMs` does not subsume any of this: it is a socket *inactivity* timeout that every arriving byte resets. An over-cap response is non-retryable through a new `isNonRetryableOutboundFailure`, kept deliberately separate from Milestone 31's `isOutboundPolicyFailure` so "the address is not permitted" keeps its narrower meaning; the retry *bound* is unchanged, and this is a stop condition of the same class as Chapter 8's 400/401/403/404. **A separate 128 KB prompt bound was taken as its own decision**, because response bytes and LLM input protect different resources and a cap sized for one is wrong for the other: it is derived from the default model's 128k context against the already-bounded system prompt, 4 000-character `userMessage` and 20-message window, which makes the `context_length_exceeded` 400 — unretried by the SDK, and previously the silent loss of a whole turn — structurally unreachable. It applies to the report narrator as well, whose rows never pass through the tool executor and whose `lowStockProducts` section is uncapped by deliberate Milestone 15 decision. **Truncation is explicit and visible to the model, never silent**: array elements are dropped whole, largest collection first, serialized JSON is never sliced in place, and `toolResultsTruncated`/`dataTruncated` reach the model alongside amended system prompts telling it to say the data is incomplete and state no total or all/none claim over it. **The OpenAI call budget became the project's decision rather than a vendor default**: the client had been constructed with an API key alone, inheriting a ten-minute per-attempt timeout and two retries across up to seven sequential calls per chat turn, so the arithmetic worst case ran to hours; `config/openai.ts` declares 30 s and 2 retries with a drift-pin test, bringing it to roughly eleven minutes, and needs no `undici` dependency because at 30 s the SDK's own abort is tighter than Node's fetch inactivity timeouts. **The Express chat request deadline was deferred by explicit decision**, so eleven minutes is bounded arithmetic rather than an acceptable wait. Shutdown was rewritten as `shutdown.ts` behind an injectable seam: idle connections closed immediately, both BullMQ stoppers started **in parallel** with HTTP draining rather than inside the `server.close` callback where one hung request meant the workers were never asked to stop at all, and a 10-second deadline that force-closes and exits non-zero. Cutting in-flight work is safe because report jobs are idempotent by architecture and BullMQ re-queues on lock expiry. Milestone 31's resolved-IP protection, redirect refusal and stable failure text are untouched, and no prior response cap was reintroduced — none existed in the repository or its history, so every limit here is a new decision. No dependency, collection, API, DTO, permission, queue or environment variable added; no frozen chapter changed.

- Milestone 34 — Crash Safety & Production Secret Validation: closed the two smallest and sharpest defects from the production-readiness inventory, neither of which changes an API, DTO, collection, permission, queue, dependency or frozen chapter. **A crash skipped the shutdown Milestone 33 had just built**: Node's default for `uncaughtException` and `unhandledRejection` is to print and exit immediately, and neither had a handler, so the failure class most likely to end this process was the one class that bypassed the whole drain — no idle-connection release, no worker stop, no deadline, a BullMQ job abandoned mid-write with its lock left to expire. Both now take the *same* bounded path a signal does: `createCrashHandler` logs through the Milestone 28 logger in the permitted structured form (`errorName`/`errorMessage`/`errorStack`, never the raw error, and `toErrorMessage` rather than `String(...)` because an `unhandledRejection` carries a reason that need not be an `Error`), then delegates to the **same `createShutdownHandler` instance** the signals use — there is deliberately no second shutdown implementation, and `server.close`/`closeIdleConnections`/`closeAllConnections` still appear in exactly one file. **A crash always exits non-zero however cleanly it drains**, through a `minimumExitCode` floor rather than an exit code, so the existing failure paths still win. **By explicit user decision the floor is sticky**: a crash arriving while a SIGTERM drain is already running cannot start a second drain (the `started` guard refuses it) but still raises the floor, so the in-flight shutdown exits 1 rather than 0 — an operator reading exit codes must never see a clean 0 from a process that crashed. The handlers are registered with `process.on` rather than `.once` so a second crash during a drain is still logged. Everything else about Milestone 33 is untouched, the ten-second deadline included; this is explicitly not a recovery mechanism, since after an uncaught exception the process state is undefined and the drain is a bounded attempt to finish what is already in flight rather than a decision to keep serving. **Production-required secrets were optional at startup**: `MAIN_APP_JWT_SECRET` and `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY` were declared optional — correct for local development and for a suite that never loads an environment, silently wrong for production, where the process started, reported itself healthy, and then answered 401 on every authenticated request (the JWT key throws inside the authentication middleware's own `try`, making it indistinguishable from a bad token) or 500 on every integration operation (the composition root throws when first reached, naming nothing a deployer would look at). Both are knowable at startup, so `config/secrets.ts` supplies a pure `productionSecretIssues()` rule that `config/env.ts` applies through a `superRefine`, adding one issue per missing secret keyed by the variable's own name — the same `fieldErrors` output, the same single `console.error`, the same `process.exit(1)`. **Gated on `NODE_ENV === "production"` only**, so development and test behave exactly as before; both fields stay optional at the field level, because the requirement is a property of the environment rather than of the field. Present-but-blank counts as missing, the unconditional 32-byte key rule is unchanged, and messages name the variable and never the value. **No new environment variable was introduced** — the gate is `NODE_ENV`, which Chapter 2 already defines and `env.ts` already validates — and `config/secrets.ts` is its own module for the reason `config/storage.ts`, `config/queue.ts`, `config/whatsapp.ts`, `config/embedding.ts` and `config/openai.ts` are: the rule is testable without importing the module that exits the process. D3 (unbounded report rendering), D4 (lost update on conversation writes), D5 (JWT issuer/audience binding) and D6 (header CRLF sanitisation) from the same inventory were explicitly left for later milestones, as were CORS, security headers and a health/readiness endpoint.

- Milestone 35 — Report Rendering Bound & Narrow Conversation Writes: closed D3 and D4 from the post-Milestone-34 production-readiness inventory, adding no API, DTO, collection, permission, queue, dependency or environment variable and changing no response contract. **The report render path was the last unbounded resource**: Milestone 33 capped what one tool response may buffer (2 MB) and what may reach an OpenAI prompt (128 KB), but neither bounds this path, so a *permitted* 2 MB response could still normalize to tens of thousands of rows and become that many Chart.js labels on a fixed-size canvas and that many PDFKit table rows — an illegible chart, a PDF of thousands of pages, and the work to build both, in a worker at up to the configured concurrency. `MAX_RENDERABLE_SECTION_ROWS = 1000` now bounds it. **By explicit user decision a section past the limit is marked UNAVAILABLE rather than shortened**, which preserves the Milestone 15 rule that "a bar or pie chart drawn from a silently shortened dataset would misrepresent the business" — a truncated low-stock table would understate a real problem rather than merely show less of it, so "No data available" is honest where a trimmed chart says something false. This is deliberately the opposite choice from Milestone 33's prompt bound, because a model can be *told* its data is partial and a chart cannot. **The guard is applied to what a section renders, not to what it read**: it runs on each section's final row set, after any ranking or slicing, so Top 5 Products still ranks a 50 000-product catalogue exactly as before — its rendered output is always `TOP_PRODUCTS_LIMIT` rows, so the limit can never reach it. Only the oversized section is lost; the other three normalize and render normally and the report is still produced, the Excalidraw flow having no "abort" branch. **No new response shape was needed**: `ReportSectionData` already carried `{ status: "UNAVAILABLE"; reason }` for a section that cannot safely produce the required normalized structure, and a row count past the rendering limit is another instance of exactly that; `reason` remains internal diagnostic text, rendered nowhere and never sent to OpenAI. The threshold is a rendering bound rather than a business rule — far above any legitimate section (a year of daily sales points is 365, category counts are dozens, a low-stock list is at most hundreds) and far below anything that renders sensibly, so it can only be reached by a response that was never going to produce a usable report. This supersedes the clause in the Milestone 33 entry recording that `lowStockProducts` was normalized with no row limit. **A chat turn could silently revert a concurrent conversation change**: `SendChatMessageUseCase` read its conversation, spent the workflow's seconds to minutes in OpenAI and tool execution, then wrote the whole document back to record `lastMessageAt`, replaying a snapshot taken before the turn began — so a rename or an archive that landed meanwhile was lost, which is a lost update rather than merely a stale timestamp. `ConversationRepository.touch(conversationId, lastMessageAt)` replaces that write, and the Firestore adapter uses `update` rather than `set` so only `lastMessageAt` and `updatedAt` are written. **By explicit user decision this is a narrow field update rather than a Firestore transaction**: those two fields are the only ones a turn has any business changing, so narrowing the write removes the conflict entirely instead of detecting and retrying it, and there are still no transactions anywhere in this codebase. A missing conversation is a fault rather than something to recreate — Firestore rejects an update to a document that does not exist, and the caller has already resolved the conversation. **Every other conversation operation is unchanged**: archive, rename and soft delete still use `save`, because each reads and writes immediately, expresses the owner's whole intent for the document, and has no workflow in between. D5 (JWT issuer/audience binding) and D6 (header CRLF sanitisation) from the same inventory were explicitly left for later milestones, as were CORS, security headers, a health/readiness endpoint and the Express chat request deadline.
- Milestone 36 — Redis Client Reliability: closed D1 from the post-Milestone-35 production-readiness inventory, adding no API, DTO, collection, permission, queue, dependency or environment variable and changing no response contract. **Two fail-open policies this project had already decided, documented and tested were unreachable in production.** The process held one ioredis client, shared by BullMQ and by every cache, counter and registry read on the request path, and it was configured for BullMQ's requirement: `maxRetriesPerRequest: null`. That option disables the only mechanism ioredis has for giving up on a pending command, and `enableOfflineQueue` — true by default, and required by `lazyConnect` — queues a command issued while Redis is unreachable rather than rejecting it, so with a `retryStrategy` that always returns a number the command simply waited forever. The consequence was that `RedisFixedWindowRateLimitCounter.hit()` never settled during a Redis outage, so Milestone 29's fail-open (locked decision D4, with its own `catch` and its own `warn` line) never ran and every request stalled in the pre-auth limiter instead of being allowed through; and `CachedPermissionRepository`'s cache-aside read never settled either, so Milestone 7's fall-through to Firestore was unreachable for the same reason. Both policies were correct and both were tested — against fakes, which reject whenever a test tells them to, and therefore could never have caught this. **The fix is a second connection, not a second Redis**: `config/redis.ts` now supplies two profiles to the same `REDIS_URL`, same keyspace and same server, which leaves the frozen stack's single Redis system intact and required no architecture change; BullMQ already duplicates its connection internally for blocking operations. `queueConnectionOptions()` is BullMQ's and is **byte-for-byte what the single client was** — `maxRetriesPerRequest: null`, no command timeout, same ready check, same lazy connect, same backoff curve — and `infrastructure/queue/client.ts` is its only consumer. `cacheConnectionOptions()` is everything on the request path and differs in exactly two ways: `maxRetriesPerRequest: 1`, which is what flushes the offline queue (ioredis's `flushQueue` empties the offline queue as well as the command queue) and lands after roughly 150 ms with the existing backoff; and `commandTimeout: 2000`, whose timer starts when the command is *issued* rather than when it is written, and which covers the case the retry bound cannot see — a socket that is open and writable but whose peer has stopped answering, where no `close` event fires, no reconnection is ever attempted and nothing else would ever settle the command. **One is deliberately not zero**: ioredis tests the counter as `retryAttempts % (max + 1) === 0`, so zero would flush on every reconnect tick including the first, rejecting commands during an ordinary blip. `enableOfflineQueue` stays at its default `true`, because disabling it would reject the first command after a lazy connect on a perfectly healthy Redis. **Neither bound is an environment variable**, on the Milestone 33 rule that a bound an operator can turn off is not a bound; both are properties of "Redis is a cache, never the source of truth" rather than of a deployment. Seven call sites moved to the new connection — the permission cache and its invalidator, the rate-limit counter, the tool cache, the tool registry, the tool vector store and the recipient-observation throttle — and the two exports are named rather than distinguished by a comment, with no default export, so a new call site has to say which it wants. **Healthy behaviour is unchanged**, verified against a real RESP server rather than only at the config level: `SET`, `GET`, `INCR`, `EXPIRE`, `SET … EX … NX` and `DEL` return identical results on both profiles. **There is a worker-path consequence worth stating**, because the tool registry, tool cache and tool vectors are reached by BullMQ workers as well as by requests: during a Redis outage a worker's read now rejects instead of hanging, so the affected job fails and is retried under its existing `attempts: 3` rather than holding a worker slot until its lock expires — an improvement, and the job could not have succeeded anyway, since BullMQ itself needs the same Redis. No deployment step and no new variable; the Milestone 32 recommendation (persistence and `maxmemory-policy noeviction`) is unchanged and still the only Redis operational note.
- Milestone 37 — Chat Request Deadline: closed D3 from the production-readiness inventory, adding no collection, permission, queue, dependency or environment variable. **A chat turn had no wall-clock bound at all.** The assumption on record was that Node's `requestTimeout` (300 s by default) bounded it; it does not — `requestTimeout` bounds *receiving* a request, not producing a response, and `server.timeout` has defaulted to 0 since Node 13. So a turn ran until it finished, and the Milestone 33 arithmetic puts that worst case near eleven minutes: seven sequential OpenAI calls at 30 s × 3 attempts plus the SDK's backoff, and a tool call at 10 s × 3. `CHAT_REQUEST_DEADLINE_MS = 60_000` now bounds it. **The deadline covers the AI workflow stage and nothing else** — `SendChatMessageUseCase` opens an `AbortController` immediately before `aiWorkflowRunner.execute` and clears its timer in a `finally`, so the application lookup, the conversation read or create, the user-message write and the context read all happen before it starts, and the AI-message write and the conversation `touch` happen after it has been cleared. That is deliberate: those operations are fast, and cancelling a write mid-flight would leave the conversation in exactly the inconsistent state the failure handling exists to prevent. **It is real cancellation, not a `Promise.race`.** A race bounds how long the caller waits; the OpenAI calls and the outbound tool request would keep running, keep spending the Chapter 8 retry budget and keep holding a socket for the rest of their own budget. So an `AbortSignal` is threaded from the use case through `AiWorkflowInput.signal`, into LangGraph's `invoke(state, { signal })`, out to each node through the `config` argument LangGraph passes, and from there into the three things that actually block: the OpenAI chat-completions call, the embeddings call behind Hybrid Tool Search's query vector, and `safeHttpsRequest`, which destroys the socket rather than merely abandoning the promise. **LangGraph's own signal handling is not sufficient on its own** — it checks between nodes, so a node already inside a 30-second OpenAI attempt would run to completion and, with its retry budget, overshoot the deadline by up to ninety seconds; forwarding the signal into the leaf call is what makes sixty seconds mean sixty seconds. **The sharpest correctness point is that a cancelled node must not degrade into the normal fallback.** Every node catches its failures and returns `FALLBACK_RESPONSE_MESSAGE` so the user still gets an answer; left alone, a cancelled turn would have been stored COMPLETED and answered **200** with "I'm sorry, I wasn't able to generate a reliable response" — a timeout the client could not detect. A `rethrowIfCancelled` guard in each of the six node catches keys on the **signal**, not on the error's type, because the abort surfaces differently at each leaf: the OpenAI SDK raises its own `APIUserAbortError`, LangGraph rethrows whatever reason it was given, and a cancelled outbound request produces an `OutboundRequestError`. The turn therefore fails, and it fails **through the existing failure path**: the AI message is persisted with `status: "FAILED"` and `AI_MESSAGE_FAILURE_CONTENT`, Milestone 35's narrow `touch` still records `lastMessageAt`, and only then is the error thrown — no new control flow was added, the deadline simply produces one more `failure`. The client receives **504 `GATEWAY_TIMEOUT`**, the second status added to the frozen Chapter 9 error table since it was frozen and, like Milestone 29's 429, **recorded on the canvas by the user before implementation**; the message names no node, no retry count and no internal detail. 504 rather than 500 because the distinction is actionable: a timeout says a retry may work. **Every existing bound is untouched**: `OPENAI_REQUEST_TIMEOUT_MS` is still 30 s and `OPENAI_MAX_RETRIES` still 2 (they live on the OpenAI client, where a per-request signal cannot reach them), and `TOOL_EXECUTION_TIMEOUT_MS` is still 10 s with `MAX_TOOL_EXECUTION_RETRIES` still 2. The signal cancels; it never reshapes a budget. A cancelled outbound request is classified **non-retryable**, so an expired deadline cannot spend the remaining Chapter 8 attempts on an answer nobody is waiting for. **Every new parameter is optional and every non-chat caller is unchanged** — tool generation, the Swagger sync job and the report pipeline all still call these ports with no signal, and `ToolVectorSearchPort.index` deliberately takes none at all, because it is the fire-and-forget backfill that outlives the turn by design. `CHAT_REQUEST_DEADLINE_MS` is not an environment variable, on the Milestone 33 rule that a bound an operator can turn off is not a bound, and the milestone adds no deployment step. 1718 tests.
- Milestone 38 — Deployment Readiness & Health Endpoint: closed the two highest-severity items of the post-Milestone-37 inventory, which were one blocker in two halves — the application could not be probed, and it could not be run by anyone who had not set it up by hand. **The health endpoint is the Excalidraw's new "Health / Readiness API" row**, added to the canvas manually by the user before implementation along with the amended MIDDLEWARE ORDER that branches it out of the chain: `Request → Operational Logger ├── GET /health ──► Health Controller → Health Response`. `GET /health` is public, carries no authentication and no permission, and sits **after the Operational Logger and before everything else** — before the pre-auth rate limit, before `express.json` and before every router — so a probe still receives an `X-Request-Id` and still produces a completion log, while nothing downstream can reject it, shed it or parse a body it does not have. **It checks no dependency, and that is the design rather than an omission**: Milestone 36 made a Redis outage a *degraded but serving* state, since the rate limiter and the permission cache both fail open by decisions Milestones 29 and 7 took deliberately, so a probe that failed on Redis would pull every instance out of rotation for exactly the condition the application was built to survive — turning a degraded service into a total outage. It is therefore a liveness probe, and `uptimeSeconds` is included because it is the one thing a probe body can say that a status code cannot: an instance whose uptime keeps resetting is crash-looping, which Milestone 34's bounded drain otherwise makes easy to miss. The module is `modules/health/` with a controller and a router and **no use case and no repository** — the one deliberate departure from the Route → Controller → Use Case → Repository layering, because this endpoint has no domain and no data access, and a use case returning a constant would be ceremony that invites someone to give it a dependency. The response uses the frozen Chapter 9 envelope unchanged. **The deployment half is a container image and nothing else.** By explicit user decision the scope is a `Dockerfile` and `.dockerignore` only: no compose file, no Kubernetes manifest, no provider-specific configuration, and no provisioning of any external service — the company handles hosting, credentials, billing and infrastructure. The repository therefore still defines no hosting platform, which was already its stated position; what changed is that it now ships an image and a checklist instead of a set of assumptions. Four decisions in the Dockerfile are load-bearing rather than stylistic. **Debian, not Alpine**: `chartjs-node-canvas` pulls in the native `canvas`, whose install is `prebuild-install -r napi || node-gyp rebuild`, and musl has no prebuild while the compile fallback needs a glibc toolchain; the build stage carries `build-essential` and the `-dev` headers so that fallback can succeed there, and the runtime stage carries only the shared libraries and no compiler. **Fonts are installed on purpose** — Chart.js text is drawn through canvas → Pango → fontconfig, so without `fontconfig` and `fonts-dejavu-core` charts render with their titles and axis labels blank; PDFKit is unaffected because it embeds its own AFM standard fonts. **Both of those failures are invisible**: `jobs/report.job.ts` reaches the reports module through a runtime `import()`, so a broken `canvas` does not fail startup and `/health` still answers 200, and the first symptom is a scheduled report failing hours later — which is precisely why the libraries are chosen deliberately here rather than discovered in production. **`CMD ["node", "dist/server.js"]`, never `npm start`**: npm runs the script as a child and does not forward SIGTERM, so Milestone 33's ten-second drain and Milestone 34's crash handlers would be unreachable code and every deploy would SIGKILL the container mid-request with BullMQ job locks left to expire; exec form also makes the process PID 1, which is what receives the signal. **`HEALTHCHECK` probes `/health` with `node -e`** rather than curl or wget, neither of which exists in a slim image and either of which would be a package added for the healthcheck alone; it reads `PORT` rather than assuming 3000. The image runs as the unprivileged `node` user, sets `NODE_ENV=production` — which is what makes Milestone 34's secret gate bind — and ships production dependencies only via `npm ci` then `npm prune --omit=dev`, so the compiler never reaches the runtime stage. `.dockerignore` keeps `.env` out of an image layer (it is gitignored, which protects the repository and does nothing whatsoever for a build context), along with service-account keys, `test/`, and the host's `node_modules`, whose `canvas` binaries are built for the host platform and would shadow the image's. **Everything pinned by the tests was verified against a real build rather than assumed**: the image was built, `canvas` rendered a real PNG inside it, `fc-match sans` resolved to DejaVu Sans, a chart with text produced measurably more data than one without, and the container reached Docker's own `healthy` state through the HEALTHCHECK while Redis was unreachable. Nothing was deployed and no external service was provisioned. The ten operator requirements — the Milestone 23 and 30 composite indexes, the Firestore TTL policy, the 90-day bucket lifecycle rule, `FIREBASE_STORAGE_BUCKET`, `TRUST_PROXY` behind a proxy, the pre-approved WhatsApp template, Redis persistence with `noeviction`, more than ten seconds between SIGTERM and SIGKILL, application-default credentials, and **at least one always-running instance**, because the BullMQ workers are in-process and scaling to zero stops scheduled reports and the six-hourly Swagger sync — are unchanged in substance and now collected as one checklist in backend/README.md. 1735 tests.
- Milestone 39 — BullMQ Queue Error Logging: closed the last place in this process where output escaped Milestone 28's frozen "JSON Lines to stdout/stderr" rule, adding no API, DTO, collection, permission, queue, dependency or environment variable. **Found by running the Milestone 38 container with Redis unavailable**: 148 raw, non-JSON stack dumps against 40 structured lines in 40 seconds, unbounded for as long as the outage lasted, with the process alive and healthy throughout — which is exactly why it had gone unnoticed, and why Milestone 34's crash handler correctly never fired. **The source was BullMQ, not ioredis, and not our Redis configuration.** `QueueBase` overrides `emit`: it forwards the connection's errors to the queue object, and when there is no `error` listener Node's `EventEmitter` throws, which BullMQ catches and answers with a bare `console.error(err)` — printed through `util.inspect`, hence the trailing `{ errno, code, syscall }` block that identified it. ioredis's own fallback (`"[ioredis] Unhandled error event:"`) never ran, because BullMQ always attaches a listener to the client it wraps; zero ioredis-prefixed lines appeared in the container, which is what ruled it out. All four `Queue` objects were constructed with no listener while all four `Worker`s already had one, and the gap mattered most where it was hardest to see: both job files `await upsertJobScheduler(...)` **before** constructing their workers, so an outage at startup rejects there and leaves only the listener-less queues running their reconnect loops. **The fix is a listener at each of the four construction sites in `infrastructure/queue/client.ts`** — with one attached `emit('error')` no longer throws, so the fallback is unreachable. It changes no BullMQ behaviour, because an `EventEmitter` listener is not a control-flow hook: retries, workers, scheduling and graceful shutdown are all untouched. Measured in isolation against a real queue and a closed port, 16 raw lines became 0 for a queue and 32 became 0 for a worker. **Repeats are throttled by explicit user decision, because a correctly-formatted flood is still a flood**: `config/log-throttle.ts` is a pure decision function over a key — the first occurrence of a message logs immediately, identical repeats are held for 60 seconds and counted, and the next line that logs carries `suppressedCount`, so suppression is never silent. **A different message logs immediately**, which is how an error changing from `connect ECONNREFUSED` to `Connection is closed.` stays visible during an outage. The tracked key set is **bounded at 64 and evicts oldest-first**, so a peer producing ever-changing messages cannot turn the throttle into the leak it exists to prevent; past the cap it re-logs rather than over-suppressing, which is the safe direction to fail. Sixty seconds matches `RATE_LIMIT_WINDOW_SECONDS`, so the codebase keeps one idea of a short operational window. **Nothing intercepts `console.error`** — the throttle never sees a line it was not handed and cannot hide unrelated output — and no dependency was added: the implementation is a `Map`, a clock and an integer. **Milestone 36 is untouched**, because the fix sits on the queue objects *above* the connection; silencing the flood at the connection layer would have broken BullMQ's blocking reads, and both profiles are re-asserted by test. **By explicit user decision the `Worker` listeners stay in `jobs/report.job.ts` and `jobs/swagger-sync.job.ts`** rather than moving into the composition root — unnecessary scope for this milestone. No architecture change: the canvas describes no logging internals, and nothing about an API, collection, permission or queue moved. 1746 tests.
- Milestone 40 — Header Sanitisation & Notification Destinations: closed two small, self-contained items from the production-readiness inventory, adding no API, DTO, collection, permission, queue, dependency or environment variable. **Outbound header sanitisation**: header and cookie values reaching the customer's API come from OpenAI's parameter extraction, which reads them out of a user's message, so they are user-influenced text arriving at a protocol boundary; `tool-request-builder.service.ts` now refuses any value containing a C0 control character or DEL, naming the offending parameter. **This is defence in depth rather than a live hole** — Node's `ClientRequest` already rejects those characters with `ERR_INVALID_CHAR`, so the request never went out; what changes is where and how it fails, at build time with an accurate reason instead of at the socket with the Chapter 8 transport message "The application API could not be reached", which was both untrue and unactionable. **Rejecting rather than stripping**, because a header silently shortened means something else and the caller cannot tell, and the refusal never echoes the attempted value back. Path and query values are deliberately untouched: `encodeURIComponent` and `URLSearchParams` already encode these characters, so a newline there was never a protocol hazard and must not start failing now. **Notification `redirectPath`**: the field has been on the frozen `notifications` collection from the start and was written as `null` on every notification, on the recorded grounds that no frontend route map existed. That was true of four of the five triggers and **not** of the fifth — the Excalidraw's own sample notification document carries `"redirectPath": "/reports"`, which the earlier milestone entries had overlooked. Report Generated now carries `/reports`; Integration Created, Tools Generated, Report Delivery Failed and Integration Failed continue to store `null`, **by explicit user decision**, because no route map exists for them and sending a reader somewhere that may not exist is worse than sending them nowhere. The trigger decides, through an optional field the `Notifier` and `SystemNotifier` ports now carry, and **absent means `null`** so the four unchanged triggers pass nothing and store exactly what they stored before — no existing test needed changing, which is what proves it. A system notification forwards the destination to every resolved recipient, so a fanned-out notification points its whole audience at the same page. `/reports` is a **frontend** route rather than `/api/reports`, because the reader is a person in a browser and the API path would hand them a JSON document; it lives beside `REPORT_NOTIFICATION_PERMISSION` since the two describe the same notification — who receives it, and where it takes them. **A1 (JWT issuer/audience validation) was explicitly deferred, not implemented**: the mentor confirmed the main application has not defined `iss` and `aud` values, so nothing was invented, defaulted or hardcoded. It is recorded in backend/README.md under "External dependencies" as work that is specified and understood but blocked on a contract this repository does not own — once the main application defines those values, `jwtVerify` should be given `{ issuer, audience }` alongside the existing signature, expiry and identity-claim checks. A guessed issuer would either reject every real token or validate nothing, and either is worse than the honest absence. **A2 (a Firestore request deadline) was investigated and closed as already bounded**, by explicit user decision, with no Firestore code changed. The premise it was raised on was wrong: the earlier inventory reported "10 minutes per call", which is `total_timeout_millis` across retries, not the per-call figure. The Firestore client config sets a **per-method** timeout that is already enforced on every operation the chat path performs — `Commit`, which backs `set()` and `update()`, at **60 seconds per attempt**, and `BatchGetDocuments` and `RunQuery`, which back `doc().get()` and a query `.get()`, at **300 seconds per attempt**, with reads able to reach roughly **600 seconds** across retries. Three of the chat request's six Firestore operations are writes, so they were already bounded at exactly the sixty seconds Milestone 37 gives the whole turn; only the reads can exceed it. The exposure is therefore "a hung read can hold a chat request for five to ten minutes", not "indefinitely". **The SDK version this project uses — `firebase-admin` 14.2.0 over `@google-cloud/firestore` 8.7.1 — provides no supported per-call deadline or cancellation mechanism**, established four independent ways: no terminal operation accepts call options (`DocumentReference.get()` and `Query.get()` take no parameters at all; `set` accepts only `SetOptions`, `update` only a precondition), the public typings contain zero occurrences of `AbortSignal` or `signal`, `Settings` has no timeout-related field, and the per-method configuration is memoized from a bundled JSON through `constructSettings('google.firestore.v1.Firestore', gapicConfig, {}, Status)` whose override argument is hardcoded to `{}` and is unreachable from any public API. **No `Promise.race` workaround was introduced**, deliberately: it would not cancel the underlying RPC, so the call would continue after the caller stopped waiting, and on the three write operations it would abandon an in-flight `Commit` whose outcome could never be learned — leaving the conversation able to gain a message the caller had already been told failed. That write-outcome ambiguity is strictly worse than the sixty seconds the SDK already enforces there. The item is closed rather than deferred: there is nothing to implement until the SDK exposes a mechanism. No architecture change: the canvas defines the `redirectPath` value this milestone uses and says nothing about header encoding. 1757 tests.

Current milestone: 40 — Header Sanitisation & Notification Destinations
Status: Completed
Next milestone: 41 — not yet defined. Every API table in the frozen architecture has a working implementation and can serve its full query contract against real Firestore; every node of the frozen LangGraph workflow diagram is implemented in substance; every node of the Report Generation Flow is implemented, including `Store Report`; every row of the notification trigger table fires; **every row of the Background (Internal APIs / Jobs) table is now implemented, `Refresh Redis Tool Cache` included**; a generated report survives its own delivery; every unexpected failure is diagnosable through a correlation id the client is handed on every response; no single caller, tenant or unauthenticated source can drive the Copilot's OpenAI spend or a customer's own API without bound; a page of a listing no longer costs a read of everything behind it; no customer-supplied URL can turn the Copilot into a probe of its own infrastructure; a tool set lost from the Redis cache rebuilds itself within one sync cycle instead of disappearing permanently and silently; no single tenant can exhaust this process's memory, an OpenAI context window, or a deployment's shutdown window; and **a process that dies unexpectedly drains through that same shutdown instead of skipping it, while a deployment missing either production secret fails at startup rather than booting healthy and rejecting every request it exists to serve; and **the last unbounded resource on the report path is closed without ever misrepresenting the business, while a chat turn can no longer silently revert a conversation change made while it was running**; and **a Redis outage now degrades the API instead of hanging it, the fail-open policies Milestones 7 and 29 had already decided being reachable at last rather than only tested against fakes that could reject on request**; and **a chat turn is bounded at sixty seconds and genuinely cancelled at it, rather than running for minutes with nothing able to stop it**; and **the application can finally be probed and shipped — a public `/health` that reports this process rather than its dependencies, and a container image that keeps the drain, the crash handlers and the report renderer's native dependencies working in production**; and **a Redis outage no longer floods stderr with raw stack dumps, so every line this process writes is JSON Lines as Milestone 28 froze it**; and **no user-influenced value reaches an outbound header uninspected, while the one notification the architecture gives a destination now carries it**. The remaining architecture features are listed under "Not yet implemented" in backend/README.md, and each is blocked on a decision the architecture does not currently supply — per-company WhatsApp credentials (no collection and no API defined); a WebSocket event contract; a notification-preferences model; a frontend route map for `redirectPath` beyond the single `/reports` value the canvas defines, which Milestone 40 implemented — the other four triggers still write `null`; re-sending or regenerating a stored report (no endpoint is defined and both carry idempotency questions of their own); `tenant.middleware.ts`, the one named middleware still unbuilt, whose behaviour every controller already enforces from the verified JWT; `config/swagger.ts` and `config/constants.ts`, neither of which has defined behaviour; the activity-log trigger table's optional per-chat-turn rows, which would double the Firestore writes per message; `jobs/analytics.job.ts` and `jobs/cleanup.job.ts`, neither of which has defined behaviour and the second of which M27's bucket-lifecycle decision makes unnecessary — or is explicitly reserved for version 2. Five deployment requirements are not enforceable from this repository: `FIREBASE_STORAGE_BUCKET` must be set in every environment; the 90-day Cloud Storage lifecycle rule must be configured on the bucket; **`TRUST_PROXY` must be set in any environment that sits behind a proxy or load balancer**, because the pre-auth rate limit counts against Express's own `request.ip` and there is deliberately no `X-Forwarded-For` parsing; and **the seven new Milestone 30 composite indexes must be deployed before the affected listings serve traffic**, or Firestore answers them with `FAILED_PRECONDITION`. Milestone 31 adds no fifth step — it introduces no variable and no deploy action — but it does have an operational consequence: **existing integrations using `http://` must be re-registered with an `https://` URL before they work again.** Milestone 32 adds no step either, but it does add a **recommendation**: Redis should run with persistence and `maxmemory-policy noeviction`; the milestone makes a lost tool set recoverable rather than free, and it does **not** cover BullMQ's own repeat schedules, which are registered at process start — so a Redis flush still stops the report and Swagger-sync schedulers, and this recovery with them, until the process restarts. Milestone 33 adds the fifth requirement, and it falls on the platform rather than on this repository: the process gives itself **ten seconds to drain after SIGTERM**, so whatever eventually runs it must allow more than ten seconds before SIGKILL. This repository deliberately defines no container image, orchestrator manifest or supervisor unit, and none was invented for the milestone; the requirement is therefore stated in those terms rather than as a setting. Its operational consequence mirrors Milestone 31's: **a Swagger document over 5 MB, or a single tool response over 2 MB, now fails cleanly where it previously succeeded. Milestone 34 adds no variable and no new step, but it makes two existing ones enforced rather than assumed: `MAIN_APP_JWT_SECRET` and `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY` are now required whenever `NODE_ENV=production`, so a deployment missing either fails at startup with the variable named instead of answering 401 or 500 on every request.** Milestone 36 adds no variable and no step of any kind, and it does not change the Milestone 32 Redis recommendation — the two connections it introduces share one `REDIS_URL`, one keyspace and one server, so there is nothing further to provision. It has one operational consequence, and it is the intended one: **during a Redis outage the API now answers, degraded, where it previously stopped answering at all**, and a BullMQ job that reaches the tool registry or tool cache in that window fails and retries under its existing `attempts: 3` instead of hanging on to a worker slot until its lock expires. Milestone 37 adds no variable and no step either, and its operational consequence is a behaviour change for the slowest turns: **a chat request that would previously have run for minutes now fails at sixty seconds with 504 `GATEWAY_TIMEOUT`**, leaving a FAILED AI message in the conversation exactly as any other failed turn does. Milestone 38 adds no environment variable and removes no requirement: it ships a `Dockerfile` and `.dockerignore` where the repository previously shipped neither, which makes several of the requirements above enforceable rather than merely stated, and collects all ten of them as one operator checklist. It still defines no hosting platform, and it provisions nothing — hosting, credentials, billing and every external service remain the company's. Its one new operational note is that **at least one instance must always be running**, because the BullMQ workers are in-process and a platform that scales to zero stops scheduled reports and the six-hourly Swagger sync entirely. Milestone 39 adds no variable and no step, and changes nothing an operator configures; its only operational consequence is that a Redis outage now costs a handful of structured lines per queue per minute instead of thousands of raw stack dumps. The six rate limits themselves are constants rather than configuration and cannot be tuned per environment; changing one is an architectural change and belongs on the canvas first. The same holds for all seven Milestone 33 limits, for Milestone 36's `maxRetriesPerRequest` and `commandTimeout`, and for Milestone 37's `CHAT_REQUEST_DEADLINE_MS`: none is an environment variable, because a resource bound an operator can turn off is not a bound.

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
