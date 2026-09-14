# AI Business Copilot — Backend

A generic AI layer that plugs into a customer's existing business application. The Copilot learns that application's APIs from its Swagger/OpenAPI specification, generates reusable tools, and lets users ask business questions in natural language through a chatbot — answering them by calling the customer's own APIs and turning the results into human-friendly responses.

The Copilot **does not replace the customer's authentication**. The main application authenticates the user and issues the token; the Copilot verifies it and enforces its own AI permission layer on top.

Implemented through **Milestone 32 — Tool Registry Durability & Recovery**. See `PROJECT_CONTEXT.md` (chapters 1–9 are frozen) and `Architecture_Design.excalidraw` in the repository root for the authoritative design; the Excalidraw file takes priority where the two disagree.

## Architecture

Clean Architecture throughout, with dependencies pointing inward:

```
Route → Controller → Use Case → Domain/Repository Interface
                                        ↓
                          Infrastructure Repository
                                        ↓
                       Firestore / Redis / External API
```

- **Presentation** — routes, controllers, request/response DTOs
- **Application** — use cases (business operations)
- **Domain** — entities, business rules, repository interfaces and ports
- **Infrastructure** — repository implementations, HTTP/LLM clients

Use cases and domain code never import Express, Firestore, Redis, OpenAI, or LangGraph. Infrastructure is wired only in each module's lazy composition root (`modules/*/index.ts`), which keeps real clients out of code paths that inject fakes.

Storage roles are fixed: **Firestore** is the permanent source of truth; **Redis** is cache, generated-tool storage, and the tool registry.

### End-to-end request flow

```
Main Application (authenticates user, issues JWT)
        ↓
Copilot API  ── operational logger → pre-auth rate limit → JWT auth
             ── post-auth rate limit → RBAC → Zod validation
        ↓
LangGraph AI Workflow  (intent analysis → hybrid tool search → tool selection
                        → parameter extraction/validation)
        ↓
Tool Registry (Redis)  + tool embeddings (Redis) → top 8 candidates
        ↓
Tool Execution  (Execute Tool Use Case → Tool Executor)
        ↓
Main Application API  → business data → OpenAI → human-friendly response
```

## Authentication model

Two separate planes that never mix:

| Direction | Mechanism |
|---|---|
| **User → Copilot** | The main application's JWT/Bearer token, verified with its secret. Identity extracted: `userId`, `companyId`, `role`, `email`. |
| **Copilot → Main Application API** | The company-level `Integration.authenticationType` + encrypted `credentials`, configured once when the application is connected. |

- The **user's JWT is never forwarded** to the main application API. Outbound calls are authenticated as the integration, not as the user — which is also what lets background jobs (e.g. the planned Reports pipeline) call the same APIs with no user present.
- Integration credentials are **backend-only**: encrypted at rest with AES-256-GCM and never returned by any API (responses expose only a `hasCredentials` boolean).
- **OAuth2 is currently unsupported.** `OAUTH2` is a valid `authenticationType`, but the architecture defines no token-exchange flow (grant type, request encoding, caching/refresh), so no access token can be obtained. Tool execution **fails closed** for OAuth2 integrations rather than sending an unauthenticated request. `NONE`, `BEARER`, and `API_KEY` are supported.
- Per-user access control is enforced by the Copilot's AI RBAC layer; the main application remains the final authority over its own data.

## Implemented modules (M1–M42)

| Feature | Milestone | Notes |
|---|---|---|
| **Node.js / TypeScript / Express foundation** | 1 | Private npm backend, TypeScript configuration, Express app with JSON parsing, server startup |
| **Configuration & environment handling** | 2 | dotenv loading plus Zod validation of runtime environment variables |
| **Firestore & Redis infrastructure** | 3 | Centralized Firebase Admin/Firestore initialization and a lazy Redis client |
| **Shared error handling** | 4 | Typed error codes, `AppError`, centralized Express error middleware, standard error response format |
| **Zod request validation** | 5 | Strict body/query/params validation; unknown fields rejected |
| **JWT authentication** | 6 | `authenticateJwt` verifies the main application's token → `req.user` |
| **RBAC / authorization** | 7 | `requirePermission(...)`, Firestore-backed with Redis cache-aside and a compiled default-role fallback |
| **Integration management** | 8 | Full CRUD + activate/deactivate/status/test-connection; AES-256-GCM credential encryption |
| **Swagger/OpenAPI validation & tool generation** | 9 | Downloads and validates OpenAPI 3.x, extracts operations, generates tools, stores them in Redis, records a Swagger hash |
| **Tool Registry** | 10 | Application-scoped register/list/get/search/remove over Redis; internal (no REST API). Search ranking was replaced in Milestone 24 |
| **LangGraph AI workflow** | 11 | Intent analysis → tool search → OpenAI tool selection → parameter extraction/validation → response generation/validation |
| **Chat API** | 12 | `POST /api/chat/applications/:applicationId/messages` |
| **Analytics** | 13 | Read-only access to pre-calculated analytics documents |
| **Tool Execution** | 14 | Executes a selected tool against the customer's API and feeds the result back into the workflow |
| **Report Settings** | 15 | Owner-configurable report schedule, sections, `sectionToolMapping` and `sectionFieldMapping` |
| **Reports** | 15 | On-demand analytical PDF report: tools → normalization → charts → AI narratives → PDF → analytics snapshot |
| **BullMQ / cron report scheduling** | 16 | Per-timezone due check, deduplicated queue jobs, bounded-retry worker driving Milestone 15 |
| **Integration verification** | 17 | Cross-module integration tests through the real `app.ts`, route files and module chains; two Chapter 9 error-contract conformance fixes |
| **Swagger change detection / sync** | 18 | Six-hourly cron that re-hashes every syncable integration's Swagger and regenerates tools only when it changed; deterministic tool IDs |
| **Conversation & message persistence** | 19 | Chat turns are stored in Firestore; conversation context feeds the workflow; the full Chat REST surface (list/get/update/archive/soft-delete conversations, read messages) |
| **Activity logs** | 20 | Permanent audit trail written by six business triggers through an internal port; two read-only endpoints with combinable filters |
| **Notifications** | 21 | Per-user notifications written by business triggers through an internal port; the full six-endpoint REST surface with read/unread and clear-all |
| **Access control** | 22 | Custom AI role management and per-role permission assignment; targeted permission-cache invalidation so a change takes effect on the next request |
| **Firestore composite indexes** | 23 | `firestore.indexes.json` + `firebase.json` for the two equality-plus-range read paths, pinned against drift by an observational test |
| **Hybrid tool search** | 24 | Keyword token-overlap fused with OpenAI vector similarity, capped at 8 candidates; embeddings indexed on tool generation/sync, lazily backfilled, and degrading to keyword-only on any failure |
| **Notification recipient resolution** | 25 | `notification_recipients` — an observed-user directory fed by verified JWTs — plus permission-based resolution and fan-out, which unblocks the report-generated and integration-failed notification triggers and the scheduled Swagger-sync activity log |
| **WhatsApp report delivery** | 26 | The generated PDF is uploaded to the Meta WhatsApp Cloud API and sent as a template message to `report_settings.deliveryDestination`; bounded retry with backoff, complete failure isolation from report generation, and the “Report Delivery Failed” notification |
| **Report storage & retention** | 27 | The generated PDF is persisted to Firebase Cloud Storage before delivery, with metadata in a new `reports` collection; two read endpoints list and stream reports back, 90-day retention runs on a bucket lifecycle rule plus a Firestore TTL policy |
| **Structured operational logging** | 28 | `config/logger.ts` + `logger.middleware.ts`: JSON Lines diagnostics, one completion log per request, an `X-Request-Id` correlation id on every response |
| **Rate limiting & abuse protection** | 29 | Two layers of fixed-window Redis counters — pre-auth by IP, post-auth by user and company, with stricter per-user limits on the three expensive endpoints; 429 `RATE_LIMITED`, fail-open on Redis failure |
| **Firestore query pushdown** | 30 | Eight list methods across six collections order, paginate and count in Firestore instead of in memory; page 1 costs O(limit) reads rather than O(all documents) |
| **Outbound SSRF protection** | 31 | Customer-supplied URLs are https-only and are checked against the DNS-resolved address at connection time; loopback, private, link-local, multicast and unspecified destinations are refused, and redirects are not followed |
| **Tool registry durability & recovery** | 32 | The six-hourly sync checks that `tools:<applicationId>` still exists before reporting UNCHANGED, and rebuilds a lost tool set from the unchanged Swagger document; an empty set and an unreachable Redis are both left alone |
| **Resource bounds on the AI & outbound path** | 33 | Per-path caps on the outbound response body, a 128 KB bound on what reaches an OpenAI prompt with truncation declared to the model, an explicit OpenAI timeout and retry budget, and a ten-second bounded graceful shutdown |
| **Crash safety & production secret validation** | 34 | `uncaughtException` and `unhandledRejection` drain through the Milestone 33 shutdown and always exit non-zero; the two production-required secrets fail startup when `NODE_ENV=production` |
| **Report rendering bound & narrow conversation writes** | 35 | A report section past 1 000 renderable rows becomes UNAVAILABLE rather than being silently truncated; a chat turn writes `lastMessageAt` with a narrow field update instead of overwriting the whole conversation |
| **Redis client reliability** | 36 | BullMQ and the request path get separate connection profiles to the same Redis; cache, rate-limit and tool-registry commands now reject during an outage instead of queueing forever, which is what makes the M7 and M29 fail-open policies reachable |

| **Deployment readiness & health endpoint** | 38 | `GET /health` — public, unauthenticated, ahead of both rate-limit layers and dependent on nothing — plus a production `Dockerfile` and the operator checklist that goes with it |
| **Header sanitisation & notification destinations** | 40 | Control characters are refused in outbound tool header and cookie values, naming the parameter; the Report Generated notification carries the one `redirectPath` the architecture defines |
| **BullMQ queue error logging** | 39 | Every `Queue` gets an `error` listener, so a Redis outage no longer reaches BullMQ's raw `console.error` fallback; repeats are throttled to one line per message per minute, carrying a `suppressedCount` |
| **Chat request deadline** | 37 | A chat turn is bounded at 60 seconds and genuinely cancelled at it — an `AbortSignal` reaches the OpenAI calls, the query embedding and the outbound tool request — answering 504 `GATEWAY_TIMEOUT` and leaving a FAILED AI message |

### CORS & origin policy (Milestone 42)

`Architecture_Design.excalidraw`, "CORS/ORIGIN POLICY", and the amended MIDDLEWARE ORDER:

```
Request → Operational Logger → CORS → Pre-auth Rate Limit → JWT Auth → …
```

Two origin sources, split along the line the architecture draws:

| Caller | Origins come from | Why |
|---|---|---|
| Admin dashboard, demo-host | `ALLOWED_ORIGINS` env var | A closed set the operator knows at deploy time |
| Embedded widget | the integration's own `allowedOrigins` | An open set only the customer knows, and it moves when their site does |

- **Position is the guarantee.** A preflight is an `OPTIONS` carrying no JWT and no body. Mounted after authentication it would be answered 401 and every browser request in the product would fail; mounted after the rate limit, a browser would be told 429 for a request it had only asked permission to send. It still sits *after* the logger, so a preflight is correlatable like anything else. `/health` sits above it and gets no CORS headers — an operational probe is not part of the browser-facing API surface.
- **Not an authorization boundary.** CORS is browser-enforced and any non-browser client can send any `Origin`. A disallowed origin is therefore answered **normally**, without the header — refusing it here would break every server-to-server and curl caller while stopping nothing a browser was not already stopping. The JWT still decides every request.
- **The specific origin is reflected, never `*`.** `*` cannot be narrowed later without breaking every customer, and it would discard the per-integration decision.
- `credentials: false` — no `Access-Control-Allow-Credentials`. Authentication is a Bearer token the host application supplies per request; the Copilot sets no cookie and reads none.
- **Allowed request headers:** `Authorization`, `Content-Type`, `X-Request-Id`. **Exposed response headers:** `X-Request-Id`, `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, `Retry-After` — without these a browser client cannot read the correlation id it is told to quote, nor pace itself against the rate limit.
- `Access-Control-Max-Age` is set (600s), because a widget preflight costs one cross-tenant Firestore read.
- **Matching is exact**, never a prefix or subdomain rule: `https://app.customer.com.attacker.example` starts with an allowed origin's text, and a prefix check is how that becomes allowed. `Vary: Origin` is set on every response, including refused ones, so a cache cannot serve one site's allowed response to another.
- **`allowedOrigins` is consulted only on the widget's own route shape** (`/api/chat/applications/:applicationId/...`), so a customer's registered origin can never unlock `/api/access-control` or any other platform surface. A lookup failure refuses the origin rather than failing the request, so a Firestore outage does not turn every browser request into a 500.
- **Backwards compatibility:** every integration created before this milestone has no `allowedOrigins` field. It reads back as `[]` — the closed state the architecture defines — so an existing customer's widget stays blocked until an origin is registered deliberately. A stored non-array is treated the same way rather than trusted.
- `findAllowedOriginsByApplicationId` is the **second deliberate cross-tenant read**, on the Milestone 16 precedent: a preflight carries no JWT, so there is no `companyId` to scope by. It returns the origin list only — never an `Integration` — so no credential, Swagger URL or status is one field access away from an unauthenticated code path. Internal-only: no controller, route, DTO or permission reaches it.

### Header sanitisation & notification destinations (Milestone 40)

Two small, self-contained closures from the production-readiness inventory.

**Outbound header sanitisation.** Header and cookie values come from OpenAI's parameter extraction, which reads them out of a user's message — user-influenced text arriving at a protocol boundary. `tool-request-builder.service.ts` now refuses any value containing a C0 control character or DEL, naming the parameter.

This is **defence in depth, not a live hole**: Node's `ClientRequest` already rejects those characters with `ERR_INVALID_CHAR`, so the request never went out. What changes is where and how it fails — at build time with an accurate reason, instead of at the socket with the Chapter 8 transport message *"The application API could not be reached"*, which was untrue and unactionable. Rejecting rather than stripping, because a header silently shortened means something else and the caller cannot tell. Path and query values are deliberately untouched: `encodeURIComponent` and `URLSearchParams` already encode these characters, so a newline there was never a protocol hazard and does not start failing now.

**Notification `redirectPath`.** The field has been on the frozen `notifications` collection since the beginning and was written as `null` everywhere, on the recorded grounds that no frontend route map existed. That was true of four triggers and **not** of the fifth — the Excalidraw's own sample notification document carries `"redirectPath": "/reports"`.

| Trigger | `redirectPath` |
|---|---|
| Report Generated | `/reports` |
| Integration Created | `null` |
| Tools Generated | `null` |
| Report Delivery Failed | `null` |
| Integration Failed | `null` |

The trigger decides, by passing an optional field the `Notifier` and `SystemNotifier` ports now carry; absent means `null`, so the four unchanged triggers pass nothing and store exactly what they stored before. A system notification forwards the destination to every resolved recipient, so a fanned-out notification points its whole audience at the same page. `/reports` is a **frontend** route, not `/api/reports` — the reader is a person in a browser, and the API path would hand them a JSON document. No path is invented for the other four: sending a reader somewhere that may not exist is worse than sending them nowhere.

**Closed — Firestore request deadline.** Raised in the inventory as an unbounded leg of a chat request, and closed without changing Firestore code, because the premise was wrong and no mechanism exists to act on it anyway.

The Firestore client config already enforces a **per-method** timeout on every operation the chat path performs:

| RPC | Backs | Per-attempt timeout |
|---|---|---|
| `Commit` | `set()`, `update()` — 3 of the chat request's 6 operations | **60 s** |
| `BatchGetDocuments` | `doc().get()` | 300 s |
| `RunQuery` | a query `.get()` | 300 s |

Reads may reach roughly **600 s** across retries (`total_timeout_millis`) — which is the figure the inventory mistakenly quoted as a per-call timeout. The three writes were therefore already bounded at exactly the sixty seconds Milestone 37 gives the whole turn; only reads can exceed it, so the real exposure is "a hung read can hold a chat request for five to ten minutes", not "indefinitely".

**The SDK version this project uses — `firebase-admin` 14.2.0 over `@google-cloud/firestore` 8.7.1 — provides no supported per-call deadline or cancellation mechanism.** Four independent checks:

- No terminal operation accepts call options: `DocumentReference.get()` and `Query.get()` take **no parameters**; `set` accepts only `SetOptions` (merge behaviour), `update` only a precondition.
- The public typings contain **zero** occurrences of `AbortSignal` or `signal`.
- `Settings` exposes no timeout-related field (`projectId`, `databaseId`, `host`, `port`, `keyFilename`, `credentials`, `ssl`, `maxIdleChannels`, `useBigInt`, `ignoreUndefinedProperties`, `preferRest`).
- The per-method configuration is memoized from a bundled JSON via `constructSettings('google.firestore.v1.Firestore', gapicConfig, {}, Status)`, whose per-method override argument is hardcoded to `{}` and is unreachable from any public API.

**No `Promise.race` workaround was introduced.** It would not cancel the underlying RPC — the call continues after the caller stops waiting — and on the three write operations it would abandon an in-flight `Commit` whose outcome could never be learned, so the conversation could gain a message the caller had already been told failed. That write-outcome ambiguity is strictly worse than the 60 s the SDK already enforces there.

This is **closed, not deferred**: there is nothing to implement until the SDK exposes a mechanism. If a future version does, the place to apply it is the chat request path only — the surrounding Firestore operations are conceptually distinct from Milestone 37's AI-workflow deadline, which bounds the workflow stage and deliberately excludes them.

**Deferred — JWT `issuer`/`audience` validation.** See [External dependencies](#external-dependencies).

### BullMQ queue error logging (Milestone 39)

Found by running the Milestone 38 container with Redis unavailable: **148 raw, non-JSON stack dumps against 40 structured lines in 40 seconds**, unbounded for as long as the outage lasted. Nothing crashed, and Milestone 34's crash handler correctly never fired — which is precisely why it had gone unnoticed.

**The source was BullMQ, not ioredis.** `QueueBase` overrides `emit`:

```js
emit(event, ...args) {
  try { return super.emit(event, ...args); }
  catch (err) {
    try { return super.emit('error', err); }
    catch (err) { console.error(err); return false; }   // ← the raw dump
  }
}
```

The connection's errors are forwarded to the queue object; with **no `error` listener**, Node's `EventEmitter` throws, BullMQ catches that and answers with a bare `console.error(err)` — printing the error through `util.inspect`, hence the `{ errno, code, syscall … }` block. ioredis's own fallback (`"[ioredis] Unhandled error event:"`) never ran, because BullMQ always attaches a listener to the client it wraps: **zero** ioredis-prefixed lines appeared in the container.

All four `Queue` objects were constructed without a listener; the four `Worker`s already had one. The gap mattered most where it was hardest to see — both job files `await upsertJobScheduler(...)` **before** constructing their workers, so an outage at startup rejects there and leaves only the listener-less queues looping.

- **The fix is a listener**, attached in `infrastructure/queue/client.ts` at each of the four construction sites. With one present, `emit('error')` no longer throws and the fallback is unreachable. It changes no BullMQ behaviour — not retries, workers, scheduling or shutdown — because an `EventEmitter` listener is not a control-flow hook. Measured in isolation: 16 raw → **0** for a queue, 32 → **0** for a worker.
- **Repeats are throttled**, because a correctly-formatted flood is still a flood. `config/log-throttle.ts` is a pure decision function over a key: the first occurrence of a message logs immediately, identical repeats are held for 60 seconds and counted, and the next line that does log carries `suppressedCount` so suppression is never silent. **A different message logs immediately**, so an error changing — `connect ECONNREFUSED` becoming `Connection is closed.` — stays visible. The tracked key set is bounded at 64 and evicts oldest-first, so a peer producing ever-changing messages cannot turn the throttle into the leak it exists to prevent; past the cap it re-logs rather than over-suppressing, which is the safe direction to fail.
- **Nothing intercepts `console.error`.** The throttle never sees a line it was not handed, and cannot hide unrelated output.
- **Milestone 36 is untouched.** The fix sits on the queue objects *above* the connection, so both profiles are unchanged — silencing the flood at the connection layer would have broken BullMQ's blocking reads.

The `Worker` listeners stay in `jobs/report.job.ts` and `jobs/swagger-sync.job.ts`; moving them would have been scope without benefit.

### Health endpoint & deployment readiness (Milestone 38)

Two halves of one blocker: the application could not be probed, and it could not be run by anyone who had not set it up by hand.

**`GET /health`** — the Excalidraw's "Health / Readiness API" row, public and unauthenticated, branching out of the middleware chain immediately after the Operational Logger:

```
Request → Operational Logger ├── GET /health ──► Health Controller
                             │                          │
                             ▼                          ▼
                       Pre-auth Rate Limit        Health Response
```

- **It checks nothing, deliberately.** It reports that this process is alive and its event loop is turning, and reaches neither Firestore, Redis, OpenAI nor the customer's API. The reason is Milestone 36: a Redis outage is now a *degraded but serving* state, because the rate limiter and the permission cache both fail open by decisions M29 and M7 made on purpose. A probe that failed on Redis would pull every instance out of rotation for exactly the condition the application was built to survive — converting a degraded service into a total outage.
- **Position is the guarantee.** After the logger, so a probe still carries an `X-Request-Id` and still produces a completion log; before everything else, so no authentication rejects it, no rate limit sheds it, and no body parser sees it. A probe carries no JWT and no body.
- **No use case and no repository.** The one place a module departs from the project's Route → Controller → Use Case → Repository layering, because this endpoint has no domain and no data access. A use case returning a constant would be ceremony — and would invite someone to give it a dependency, which is the one thing it must not have.

**The container image** and the ten-item operator checklist are documented under [Deployment](#deployment).

### Chat request deadline (Milestone 37)

D3 from the production-readiness inventory. No collection, permission, queue, dependency or environment variable.

**A chat turn had no wall-clock bound at all.** The assumption on record was that Node's `requestTimeout` (300 s by default) bounded it. It does not: `requestTimeout` bounds *receiving* a request, not producing a response, and `server.timeout` has defaulted to `0` since Node 13. A turn ran until it finished, and the Milestone 33 arithmetic puts that worst case near eleven minutes — seven sequential OpenAI calls at 30 s × 3 attempts plus the SDK's backoff, and a tool call at 10 s × 3.

`CHAT_REQUEST_DEADLINE_MS = 60_000` now bounds it.

- **The deadline covers the AI workflow stage and nothing else.** `SendChatMessageUseCase` opens an `AbortController` immediately before `aiWorkflowRunner.execute` and clears its timer in a `finally`. The application lookup, the conversation read or create, the user-message write and the context read all happen *before* it starts; the AI-message write and the conversation `touch` happen *after* it is cleared. Those operations are fast, and cancelling a write mid-flight would leave the conversation in exactly the inconsistent state the failure handling exists to prevent.
- **Sixty seconds, chosen against the budgets either side of it.** It must exceed one OpenAI attempt (30 s), or every slow turn would die at the same node; it must exceed tool execution's full Chapter 8 budget (10 s × 3), or a turn could time out purely for using it. It must also be short enough that a client is not left holding a socket for minutes. The Milestone 29 rate limit bounds how many turns *arrive* (20/min/user); only this bounds how many are resident.
- **Not an environment variable**, on the Milestone 33 rule that a bound an operator can turn off is not a bound.

**Real cancellation, not a `Promise.race`.** A race bounds how long the caller waits; the OpenAI calls and the outbound tool request would keep running, keep spending the Chapter 8 retry budget and keep holding a socket for the rest of their own budget. An `AbortSignal` is threaded from the use case through `AiWorkflowInput.signal`, into LangGraph's `invoke(state, { signal })`, out to each node through the `config` argument LangGraph passes, and from there into the three things that actually block:

| Leaf | How the signal arrives | What cancellation does |
|---|---|---|
| OpenAI chat completions | `create(params, { signal })` | the SDK aborts the in-flight request and does not retry it |
| Embeddings (Hybrid Tool Search's query vector) | `create(params, { signal })` | the same |
| Outbound tool HTTP | `SafeHttpsRequest.signal` | `request.destroy()` — the socket is cut, not merely the promise abandoned |

- **LangGraph's own signal handling is not sufficient alone.** It checks between nodes, so a node already inside a 30-second OpenAI attempt would run to completion and, with its retry budget, overshoot by up to ninety seconds. Forwarding the signal into the leaf call is what makes sixty seconds mean sixty seconds.
- **A cancelled node must not degrade into the normal fallback.** Every node catches its failures and returns `FALLBACK_RESPONSE_MESSAGE` so the user still gets an answer. Left alone, a cancelled turn would have been stored COMPLETED and answered **200** carrying "I'm sorry, I wasn't able to generate a reliable response" — a timeout the client could not detect. A `rethrowIfCancelled` guard in each of the six node catches prevents that, keyed on the **signal** rather than on the error's type: the abort surfaces differently at each leaf (the SDK's own `APIUserAbortError`, LangGraph's rethrown reason, an `OutboundRequestError`).
- **The existing failure path is reused unchanged.** The AI message is persisted with `status: "FAILED"` and `AI_MESSAGE_FAILURE_CONTENT`, Milestone 35's narrow `touch` still records `lastMessageAt`, and only then is the error thrown. No new control flow — the deadline simply produces one more `failure`.

**504 `GATEWAY_TIMEOUT`** is the client's answer: the second status added to the frozen Chapter 9 error table since it was frozen and, like Milestone 29's 429, recorded in `Architecture_Design.excalidraw` before implementation. The message names no node, no retry count and no internal detail. 504 rather than 500 because the distinction is actionable — a timeout says a retry may work.

**Every existing bound is untouched.** `OPENAI_REQUEST_TIMEOUT_MS` is still 30 s and `OPENAI_MAX_RETRIES` still 2 — both live on the OpenAI client, where a per-request signal cannot reach them — and `TOOL_EXECUTION_TIMEOUT_MS` is still 10 s with `MAX_TOOL_EXECUTION_RETRIES` still 2. The signal cancels; it never reshapes a budget. A cancelled outbound request is classified **non-retryable**, so an expired deadline cannot spend the remaining Chapter 8 attempts on an answer nobody is waiting for.

**Every non-chat caller is unchanged.** All the new parameters are optional: tool generation, the Swagger sync job and the report pipeline still call these ports with no signal. `ToolVectorSearchPort.index` deliberately takes none at all — it is the fire-and-forget backfill that outlives the turn by design, and handing it the turn's deadline would abort a half-written index for a turn that was never waiting on it.

### Redis connection profiles (Milestone 36)

D1 from the post-M35 production-readiness inventory. No API, DTO, collection, permission, queue, dependency or environment variable, and no response contract changes.

**Two fail-open policies this project had already decided, documented and tested were unreachable in production.** The process held one ioredis client, shared by BullMQ and by every cache, counter and registry read on the request path, and it was configured for BullMQ's requirement: `maxRetriesPerRequest: null`. That option disables the only mechanism ioredis has for giving up on a pending command; `enableOfflineQueue` (true by default, and required by `lazyConnect`) queues a command issued while Redis is unreachable rather than rejecting it; and `retryStrategy` always returns a number, so reconnection never stops. A command issued during an outage therefore simply waited, forever.

- `RedisFixedWindowRateLimitCounter.hit()` never settled, so **Milestone 29's fail-open never ran** — locked decision D4, with its own `catch` and its own `warn` line. Every request stalled in the pre-auth limiter instead of being allowed through.
- `CachedPermissionRepository`'s cache-aside read never settled either, so **Milestone 7's fall-through to Firestore was unreachable** for the same reason.

Both policies were correct and both were tested — against fakes, which reject whenever a test tells them to and therefore could never have caught this. What was missing was a client that can fail.

**The fix is a second connection, not a second Redis.** `config/redis.ts` supplies two profiles to the same `REDIS_URL`, the same keyspace and the same server, so the frozen stack's single Redis system is intact and no architecture change was needed; BullMQ already duplicates its connection internally for blocking operations.

| Profile | Used by | `maxRetriesPerRequest` | `commandTimeout` |
|---|---|---|---|
| `queueRedis` | `infrastructure/queue/client.ts` only | `null` (BullMQ's requirement) | none |
| `cacheRedis` | permission cache + invalidator, rate-limit counter, tool cache, tool registry, tool vectors, recipient throttle | `1` | `2000` ms |

- **The queue profile is byte-for-byte what the single client was** — same ready check, same lazy connect, same backoff curve. Its blocking reads must not be cut: a job whose command was flushed mid-flight is a job whose lock has to expire, and queue work has no user waiting on it and is already bounded by BullMQ's own `attempts`.
- **`maxRetriesPerRequest: 1` is what rejects.** ioredis's `flushQueue` empties the offline queue as well as the command queue, so a finite value bounds a command that was never written; with the existing backoff it lands after roughly 150 ms. It is deliberately not zero — ioredis tests the counter as `retryAttempts % (max + 1) === 0`, so zero would flush on every reconnect tick including the first, rejecting commands during an ordinary blip.
- **`commandTimeout: 2000` covers what the retry bound cannot see.** Its timer starts when the command is *issued*, not when it is written, and it is the only thing that settles a command on a socket that is open and writable but whose peer has stopped answering — there no `close` event fires and no reconnection is ever attempted. Every command on this connection is a single-key `GET`/`SET`/`DEL`/`INCR`/`EXPIRE` against a cache, so two seconds is orders of magnitude above a healthy round trip, and high enough to also cover connection establishment and a `rediss://` TLS handshake on the first command after a lazy connect.
- **`enableOfflineQueue` stays at its default `true`.** Disabling it would reject the first command after a lazy connect on a perfectly healthy Redis.
- **Neither bound is an environment variable**, on the Milestone 33 rule that a bound an operator can turn off is not a bound. Both are properties of "Redis is a cache, never the source of truth", not of a deployment.
- **The two exports are named, and there is no default export**, so a new call site has to say which connection it wants. Nothing at runtime would notice the wrong choice — it would simply hang again during the next outage — so the boundary is pinned by a source scan in the test suite instead.

**Healthy behaviour is unchanged**, and that is verified against a real RESP-speaking server rather than only at the config level: `SET`, `GET`, `INCR`, `EXPIRE`, `SET … EX … NX` and `DEL` return identical results on both profiles.

**There is a worker-path consequence worth knowing.** The tool registry, tool cache and tool vectors are reached by BullMQ workers as well as by requests (`reports/index.ts` → `ai/tools`, `swagger-sync.job.ts` → `integrations`), and those reads are now on `cacheRedis`. During an outage a worker's read rejects instead of hanging, so **the affected job fails and is retried under its existing `attempts: 3`** rather than holding a worker slot until its lock expires. That is an improvement rather than a regression, and the job could not have succeeded anyway — BullMQ itself needs the same Redis.

No deployment step and no new variable. The Milestone 32 recommendation — persistence and `maxmemory-policy noeviction`, see [Redis durability](#redis-durability) — is unchanged and remains the only Redis operational note.

### Report rendering bound & narrow conversation writes (Milestone 35)

Two defects from the post-M34 production-readiness inventory, D3 and D4. Neither adds an API, collection, permission, queue or dependency, and neither changes a response contract.

**The report render path was the last unbounded resource.** Milestone 33 capped what one tool response may buffer (2 MB) and what may reach an OpenAI prompt (128 KB), but neither bounds this path: a *permitted* 2 MB response can still normalize to tens of thousands of rows, which become that many Chart.js labels on a fixed-size canvas and that many PDFKit table rows — an illegible chart, a PDF of thousands of pages, and the work to build both, in a worker running at up to the configured concurrency.

`MAX_RENDERABLE_SECTION_ROWS = 1000` now bounds it, and a section past it is marked **UNAVAILABLE rather than shortened**.

- **Refusing, not trimming, is the decision.** Milestone 15 established that "a bar or pie chart drawn from a silently shortened dataset would misrepresent the business", and a truncated low-stock table would *understate a real problem* rather than merely show less of it. "No data available" is honest; a trimmed chart says something false. This is the opposite choice from Milestone 33's prompt bound, and deliberately so — a model can be *told* its data is partial, a chart cannot.
- **Applied to what a section renders, not to what it read.** The guard runs on each section's final row set, after any ranking or slicing. Top 5 Products therefore still ranks a 50 000-product catalogue exactly as before: its rendered output is always `TOP_PRODUCTS_LIMIT` rows, so the limit can never reach it.
- **Only the oversized section is lost.** The other three normalize and render normally, and the report is still produced — the Excalidraw flow has no "abort" branch.
- **No new response shape.** `ReportSectionData` already carried `{ status: "UNAVAILABLE"; reason }` for a section that "cannot safely produce the required normalized structure"; a row count past the rendering limit is simply another instance of that. `reason` remains internal diagnostic text, rendered nowhere and never sent to OpenAI.
- **1000 is a rendering bound, not a business rule.** It sits far above any legitimate section — a year of daily sales points is 365, category counts are dozens, a low-stock list is at most hundreds — and far below anything that renders sensibly, so it can only be reached by a response that was never going to produce a usable report.

**A chat turn could silently revert a concurrent conversation change.** `SendChatMessageUseCase` read its conversation, spent the workflow's seconds-to-minutes in OpenAI and tool execution, then wrote the whole document back to record `lastMessageAt` — replaying a snapshot taken before the turn began. A rename or an archive that landed meanwhile was lost. That is a lost update, not merely a stale timestamp.

`ConversationRepository.touch(conversationId, lastMessageAt)` replaces that write. The Firestore adapter uses `update`, not `set`, so only `lastMessageAt` and `updatedAt` are written and every other field is left alone.

- **A field-level update rather than a transaction**, by decision: these two fields are the only ones a turn has any business changing, so narrowing the write removes the conflict entirely instead of detecting and retrying it. There are still no Firestore transactions anywhere in this codebase.
- **A missing conversation is a fault, not something to recreate.** Firestore rejects an update to a document that does not exist, which is the wanted behaviour — the caller has already resolved the conversation.
- **Every other conversation operation is unchanged.** Archive, rename and soft delete still use `save`: each reads and writes immediately, expresses the owner's whole intent for the document, and has no workflow in between.

### Crash safety & production secret validation (Milestone 34)

Two production-readiness defects, neither of which changes an API, a collection, a permission or a dependency.

**A crash skipped the shutdown that Milestone 33 had just built.** Node's default for both `uncaughtException` and `unhandledRejection` is to print and exit immediately, and nothing installed a handler for either — so the failure class most likely to end this process was the one class that bypassed every part of the drain: no idle-connection release, no worker stop, no deadline, and a BullMQ job simply abandoned mid-write with its lock left to expire.

Both now take the **same** bounded path a signal does. `createCrashHandler` logs the error through the Milestone 28 logger in the permitted structured form — `errorName`, `errorMessage`, `errorStack`, never the raw error, and `toErrorMessage` rather than `String(...)` because an `unhandledRejection` carries a *reason* that need not be an `Error` — then delegates to the **same `createShutdownHandler` instance** the signals use. There is deliberately no second shutdown implementation: `server.close`, `closeIdleConnections` and `closeAllConnections` appear in exactly one file.

- **A crash always exits non-zero**, however cleanly it drains. `minimumExitCode` is a *floor* rather than an exit code, so the existing failure paths still win and a clean drain after a crash cannot report success.
- **The floor is sticky.** A crash arriving while a SIGTERM drain is already running cannot start a second drain — the `started` guard refuses it — but it still raises the floor, so the in-flight shutdown exits `1` instead of `0`. An operator reading exit codes should never see a clean `0` from a process that crashed.
- **The 10-second deadline is unchanged**, and so is everything else about Milestone 33: idle connections closed first, workers stopped in parallel with HTTP draining, `unref`'d timer, forced close and `error` log past the deadline.
- **Registered with `process.on`, not `.once`** — a second crash during a drain must still be logged, and it raises the floor rather than starting a second drain.

This is not a recovery mechanism. After an uncaught exception the process is in an undefined state; draining for up to `SHUTDOWN_DEADLINE_MS` is a bounded attempt to finish what is already in flight, not a decision to keep serving.

**Production-required secrets were optional at startup.** `MAIN_APP_JWT_SECRET` and `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY` were declared `.optional()` — correct for local development and for a test suite that never loads an environment, and silently wrong for production. The process started, reported itself healthy, and then failed exactly what it existed to do:

| Missing | Symptom | Why it was hard to diagnose |
|---|---|---|
| `MAIN_APP_JWT_SECRET` | Every authenticated request answers **401** | `getJwtVerificationKey()` throws inside the authentication middleware's own `try`, so it is indistinguishable from a caller sending a bad token |
| `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY` | Every integration operation answers **500** | The integrations composition root throws when first reached, long after startup, naming nothing a deployer would look at |

Both are knowable at startup, and `config/env.ts` already exits the process on invalid configuration. `config/secrets.ts` now supplies a pure `productionSecretIssues()` rule that `env.ts` applies through a `superRefine`, adding one issue per missing secret keyed by the variable's own name — so the failure lands in the same `fieldErrors` output, printed by the same single `console.error`, followed by the same `process.exit(1)`.

- **Gated on `NODE_ENV === "production"` only.** Development and test are unchanged, which is what keeps the suite and `tsx watch` working with neither secret set.
- **No new environment variable.** The gate is `NODE_ENV`, which Chapter 2 already defines and `env.ts` already validates.
- **Both fields stay `.optional()` at the field level**; the requirement is a property of the environment, not of the field.
- **Present-but-blank counts as missing** — `SECRET=` in an env file, or a whitespace-only value from a secret manager, is exactly as unusable as an unset variable.
- **The 32-byte key rule is unchanged and still unconditional**: a malformed key fails startup in every environment, because a key that cannot be used is a configuration error wherever it runs.
- Messages name the **variable**, never the value — the same rule that makes `env.ts`'s field errors safe to print at all.

`config/secrets.ts` exists as its own module for the reason `config/storage.ts`, `config/queue.ts`, `config/whatsapp.ts`, `config/embedding.ts` and `config/openai.ts` do: the rule can be tested without importing `config/env.ts`, which exits the process.

### Resource bounds on the AI & outbound path (Milestone 33)

Three unbounded resources, all reachable from one tenant: the bytes an outbound response may buffer, the payload an OpenAI prompt may carry, and the time a shutdown may take. None of them changes an API, a DTO, a collection, a permission or the Chapter 8 retry contract.

**Outbound response size.** `safeHttpsRequest` accumulated the whole response with no limit. Past `buffer.constants.MAX_STRING_LENGTH` (~512 MiB) the joining `toString` threw `ERR_STRING_TOO_LONG` **inside an `end` listener** — outside the promise, where nothing could catch it and no `uncaughtException` handler exists — so a customer-controlled URL could end the process; below that, a container OOM did the same job. `BoundedBodyReader` now counts bytes as they arrive and the response is destroyed the moment the ceiling is passed, because checking after `Buffer.concat` would allocate exactly the memory the check exists to prevent.

Each path declares its own ceiling, with its own rationale, exactly as each already declares its own `timeoutMs`:

| Path | Cap | Why this one |
|---|---|---|
| Swagger download / sync job | **5 MB** | The largest legitimate artifact, fetched least often. A business application's OpenAPI document is typically 50 KB–1 MB. Deliberately not stretched to cover hyperscale public specs — the target is the customer's own application |
| Tool execution | **2 MB** | The highest-frequency path, so the one most multiplied by concurrency. Roughly 4x the largest payload that could reach a model context anyway, so it never rejects data the AI could have used |
| Connection test | **1 MB** | The body is buffered and **discarded unread** — only the status code is used — and this is the cheapest path to abuse. Not smaller, because a `baseApiUrl` root may legitimately serve an HTML landing page, and capping below that would report a reachable application as unreachable |

`timeoutMs` does not subsume any of this: `https.request({timeout})` is a socket *inactivity* timeout that every arriving byte resets, so a slow endless body never trips it. An over-cap response is **non-retryable** — an identical request cannot return a smaller body — through a new `isNonRetryableOutboundFailure`, kept separate from Milestone 31's `isOutboundPolicyFailure` so "the address is not permitted" keeps its narrower meaning. The failure maps to one stable client-safe sentence like every other, and the suite's loopback transport shares `BoundedBodyReader` rather than copying it, so the tested path and the production path cannot drift.

**Prompt payload size.** A different resource: the caps above protect this process's memory, `MAX_PROMPT_PAYLOAD_BYTES` (**128 KB**) protects a context window, and the two are far apart. The rest of a response-generation prompt is already bounded — a ~1 KB system prompt, a 4 000-character `userMessage`, 20 context messages — so 128 KB puts the whole prompt near 215 KB, about 62–72k tokens against the default model's 128k window with its full 16 384-token output still available. Before this, an oversized tool result drew a `context_length_exceeded` **400**, which the SDK does not retry, so the turn silently collapsed to the fallback message; that is now structurally unreachable. The stronger argument is quality: a model asked to summarise five thousand rows answers worse than one given a thousand.

**Truncation is explicit, never silent.** Array elements are dropped whole, largest collection first, so surviving rows are intact and one runaway list cannot starve the sections beside it; serialized JSON is never sliced in place, and the last-resort preview is embedded as a *string value* so the payload always parses. The model is told: chat prompts carry `toolResultsTruncated` (and an omission count), report prompts carry `dataTruncated`, and all three system prompts now instruct the model to say the data is incomplete and to state no total or all/none claim over it. This applies to the report narrator too — those rows never pass through the tool executor, and `lowStockProducts` carried no row limit at all until Milestone 35 bounded what a section may render.

**The OpenAI call budget.** The client was constructed with an API key and nothing else, so both numbers were whatever the vendor defaulted to: a **ten-minute** per-attempt timeout and two retries, recorded nowhere and pinned by nothing. A chat turn is up to seven sequential OpenAI round-trips — intent analysis, the tool-search query embedding, tool selection, parameter extraction, and response generation up to `1 + MAX_RESPONSE_RETRIES` times — each with its own retry budget, so the arithmetic worst case ran to hours. `config/openai.ts` now declares **30 s** per attempt (matching `REPORT_DELIVERY_TIMEOUT_MS`, and safe to set this tight *because* the prompt is now bounded) and **2** retries, bringing the worst case to roughly eleven minutes. The retry count equals both Chapter 8's `MAX_RETRIES` and the SDK's current default, so it changes no behaviour today — the point is that it stops being an invisible vendor default, with a test that fails if a dependency bump moves it. No `undici` dependency is needed: at 30 s the SDK's own abort is strictly tighter than Node's ~5-minute fetch inactivity timeouts, so the two layers cannot disagree.

Eleven minutes is still longer than any client should wait. **Express still has no request deadline**, deferred to a later milestone by explicit decision; what this milestone buys is a worst case that is finite and written down.

**Bounded graceful shutdown.** `server.close(callback)` fires only once every in-flight connection has ended — and an idle keep-alive counts. Both queue stoppers used to live *inside* that callback, so one hung request, or an idle browser tab, meant the BullMQ workers were never even asked to stop: they kept claiming new jobs while the platform believed the instance was draining, until SIGKILL arrived mid-job. `shutdown.ts` now closes idle connections immediately, starts both stoppers **in parallel** with HTTP draining, and force-closes the rest at `SHUTDOWN_DEADLINE_MS` (**10 s**), exiting non-zero and logging at `error` so a deployment that always lands there is visible rather than looking healthy.

The deadline deliberately does not outlast in-flight AI work — waiting eleven minutes for one chat turn is a stuck deploy, not a graceful shutdown. Two properties make cutting it safe: a report job is idempotent by architecture (`reportId` is a pure function of the report settings and date), and BullMQ re-queues a job whose lock expires. A cut chat turn loses the AI reply, which is exactly what today's unconditional SIGKILL already does — now bounded and logged rather than arbitrary. The routine lives behind an injectable seam so it is tested without binding a port or exiting the process; `server.ts` is wiring. **This creates a deployment requirement** — see [Deployment](#deployment).

**Known and deliberately left alone:** `redis.quit()` is still not called on shutdown (process exit drops the connection), and `SearchToolsUseCase.whenBackfillsSettle()` still has no production caller despite its doc comment naming graceful shutdown. Neither affects correctness, and both are outside this milestone's scope.

### Tool registry durability & recovery (Milestone 32)

The Excalidraw's **Background (Internal APIs / Jobs)** table names four cron actions. Three shipped with Milestone 18 — *Check Swagger Hash*, *Regenerate Tools (if Swagger changed)*, *Update Integration Status*. The fourth, **Refresh Redis Tool Cache**, is this milestone.

Generated tools live only under `tools:<applicationId>` in Redis, with no TTL. The Swagger hash lives in Firestore. Until now the sync compared only the hashes, so the two could silently disagree:

| | Before | After |
|---|---|---|
| Redis evicts, flushes or restarts without persistence | `tools:<applicationId>` is gone; the hash still matches | same |
| The next six-hourly sync | `UNCHANGED` — for ever | `RESTORED` — regenerated from the unchanged document |
| The integration | `ACTIVE`, `lastSyncedAt` freshly advanced | unchanged: still `ACTIVE`, `lastSyncedAt` advanced |
| Chat | answers with no tools, no error, no log, no notification | answers normally again |
| The way back | a human noticing and pressing **Generate Tools** | automatic, within one cycle |

`SwaggerToolPipeline.hasStoredTools()` is the whole mechanism, and it turns on a distinction `ToolCacheRepository.getTools()` has drawn since Milestone 9 without a single caller:

| `getTools()` | Meaning | Outcome |
|---|---|---|
| `null` | the key is absent — the write is one atomic `SET` and nothing deletes it, so absence means the cache lost it | **RESTORE** |
| `[]` | the key exists and holds an empty set | `UNCHANGED` |
| a non-empty array | the key exists | `UNCHANGED` |
| rejects | Redis could not be asked — *unknown*, not missing | `UNCHANGED` + one operational log |

**`[]` is not loss.** A valid OpenAPI 3.x document with no operations legitimately generates zero tools, so reading emptiness as loss would re-download and regenerate every such integration on every cycle, for ever. That is why the check reads through the tool *cache* port rather than `ToolRegistryRepository.listByApplication()`, which collapses `null` into `[]` and cannot tell the two apart.

**A Redis failure is never treated as loss.** Regenerating into an unreachable Redis would fail, and a failed sync marks the integration `FAILED` — whose `ACTIVE → FAILED` edge notifies every admin of the company. One Redis blip would therefore have announced "this integration requires attention" across the whole fleet. The failure is logged (identifiers and `error.message` only) and the sync continues as `UNCHANGED`, which is the same rule Milestone 24 applies to the vector half: *"Redis was unreachable — re-indexing would not fix that."*

**The recovery rides on the existing six-hourly cycle** — the same scan, queue, job id and worker Milestone 18 built. Nothing polls, nothing was added to the cadence, and a lost tool set is therefore back within one cycle at worst. That inheritance has a limit worth knowing: BullMQ's repeat schedules live in the same Redis and are registered at process start, so a `FLUSHALL` removes them too and this recovery cannot run until the process restarts — see [Redis durability](#redis-durability). Eviction of `tools:*` and a Redis restarted without persistence are both fully covered.

Other properties, all of them inherited rather than added:

- **The registry is consulted only when the hash matched.** A changed Swagger regenerates on its own evidence and never pays for a Redis round trip; `PENDING` and `INACTIVE` integrations are skipped before either.
- **A restore is byte-for-byte the set that was lost.** Tools are a deterministic function of the document, and tool IDs are deterministic, so a report's `sectionToolMapping` still resolves afterwards.
- **Vectors come back with them**, because a restore goes through the same `SwaggerToolPipeline.generateAndStore()` that Milestone 24 already indexes from.
- **A restore never changes the Swagger hash.** Nothing about the customer's document changed, so there is no `Update Swagger Hash` node on this branch — unlike the Hash Changed branch. The stored hash is written back to the value it already held (`persistSuccess(integration, loaded.swaggerHash)`, where the two are equal by definition of having reached this branch), and `status` stays `ACTIVE` while `lastSyncedAt` advances exactly as an ordinary successful sync advances it.
- **`RESTORED` is a distinct result status**, so a recovery is never reported as customer churn. The audit log it writes is deliberately identical to a regeneration's — tools were generated by the scheduled sync either way.
- **Nobody is notified.** No row of the frozen trigger table covers a recovery, and an infrastructure event is not something a tenant admin can act on. The signal is one `warn` line carrying `companyId`, `integrationId` and `toolCount` — never a URL, a tool or an endpoint.
- **Generated tools stay out of Firestore.** They are *derived* data whose durable source — `swaggerUrl` and `swaggerHash` — is already there. Frozen rule 9 asks that Redis not be permanent business storage; the honest way to satisfy that is to make the cache genuinely rebuildable, not to keep a second copy of a derived artefact.

No dependency, collection, API, permission, queue, port, environment variable, cadence or deployment step was added. **One deployment recommendation follows from it** — see [Redis durability](#redis-durability).

### Outbound destination policy (Milestone 31)

Four paths take a URL straight from a tenant admin and fetch it server-side: the **Swagger download**, the **six-hourly Swagger sync job** that repeats it with no user present, the **connection test**, and **tool execution**. Until this milestone they were validated by `z.string().url()` and nothing else — so `http://169.254.169.254/` (the cloud metadata service) or `http://127.0.0.1:6379` were reachable, and the result came back to the caller or went into an OpenAI prompt.

**Two layers, because neither is sufficient alone.**

| Layer | Where | What it decides |
|---|---|---|
| Cheap first pass | `outbound-address.service.ts`, run by the create/update integration DTOs | Scheme, and hosts that are already literal blocked addresses — a field-level validation error |
| **The authority** | `safe-http-client.ts`, in the connection's DNS `lookup` hook | The **address DNS actually resolved** |

A hostname check alone is bypassed by a name that resolves inward and by rebinding between the check and the connection, which is why the second layer exists. It refuses if **any** resolved address is blocked, not merely the one that would be used: one public and one private answer is the shape of a rebinding attack.

- **https only, permanently.** No environment variable, no flag, no allowlist, no migration path. **Existing integrations using `http://` must be re-registered with an `https://` URL before they work again.**
- **Blocked destinations:** loopback, private, link-local, multicast and unspecified — IPv4 and IPv6. IPv4-mapped, IPv4-compatible and NAT64 forms are classified by the address they actually reach, or `::ffff:127.0.0.1` sails past every IPv4 and IPv6 rule alike. CGNAT and the documentation networks are deliberately **not** blocked, so a customer behind carrier-grade NAT still works.
- **Redirects are refused, not followed.** An allowed origin could otherwise 302 the connection to a blocked one and defeat every check above.
- **A destination refusal is final** and does not spend the Chapter 8 retry budget — the address will not become allowed.
- **No raw transport error reaches a client.** Every failure maps to a stable sentence, and a refused connection is indistinguishable from a timeout: distinguishing them is what turns the connection test into an internal port scanner. The detail goes to the Milestone 28 operational logger as a fixed label and a reason code — never a URL, host or address.
- **`node:https`, not `fetch`.** Only an agent exposes the `lookup` hook where a resolved address can be inspected before the socket connects, and adding `undici` for it would have been a new dependency. Keep-alive is off, so a pooled socket cannot skip the hook.
- **No new environment variable and no deployment step.** This milestone adds no configuration.

The three outbound clients take an injectable requester whose production default is the guarded one; nothing in `src/` passes anything else. The suite injects a loopback transport instead, because the policy forbids the `http://127.0.0.1` server the integration tests have used since Milestone 17 — see [Testing](#testing).

### Operational logging (Milestone 28)

`config/logger.ts` + `shared/middleware/logger.middleware.ts` — structured application diagnostics and request correlation, per the Excalidraw's **📘 Operational Logging** block.

- **JSON Lines to stdout/stderr only.** `error`/`warn` to stderr, `info`/`debug` to stdout, one parseable object per line. **Nothing is written to Firestore** — operational logs are diagnostics, not business data.
- **Operational logs are not `activity_logs`.** `activity_logs` is the business audit trail: stored in Firestore, company-scoped, permission-controlled, exposed through its own APIs. The two never merge.
- **No logging library.** Chapter 2's frozen stack names none, so the logger is ~40 lines over `console` and adds no dependency. `console.error`/`warn`/`info`/`debug` already map to the required streams, and keeping one console function per level preserves every pre-existing test capture point.
- **Levels** are `error`, `warn`, `info`, `debug`, gated by the optional `LOG_LEVEL` (default `info`, so `debug` is off unless asked for).
- **`requestLogger` is the first middleware in `app.ts`** — ahead of `express.json` and every router, which is the whole point: a 401 never reaches a router, a 404 never reaches a route, and a malformed body is rejected before either.
- **Request correlation.** An inbound `X-Request-Id` is accepted only when it is `[A-Za-z0-9_-]`, 1–128 characters; anything else (absent, empty, oversized, repeated, or containing quotes/newlines) is *replaced* by a generated UUID rather than sanitized. The final id is echoed in the `X-Request-Id` response header on **every** response and is attached to `request.requestId`.
- **One completion log per request**, at `info`, on `finish`: `method`, mounted route pattern, `status`, `durationMs`, `requestId`, plus `companyId`/`userId` when authenticated (absent, not `null`, when not).
- **The route is a pattern, never the raw URL** — `/api/reports/:reportId`, not `/api/reports/report:rs-1:2026-08-08?from=…`. When no route matched, a bounded two-segment surface prefix (`/api/integrations`) is logged so a 401 still says which API was probed, degrading to `(unmatched)` if that prefix is oversized or contains anything unusual.
- **Unexpected 500s now log something.** Before this milestone `error.middleware.ts` ran `console.error("Unexpected application error.")` with the error itself never passed — every unexpected failure recorded that one had happened and nothing about where or why. It now logs `errorName`, `errorMessage` and `errorStack` with the request context, at `error`. **401 and 403 log at `warn`**; 400/404/409 add no line of their own, since the completion log already records them. Every response body is byte-identical to before.
- **Redaction is enforced by the type system.** `LogContext` admits only `string | number | boolean | undefined`, so a body, a header bag, a credentials object or a raw `Error` cannot be passed at all — logging an error requires taking `name`/`message`/`stack` off it by hand, which is exactly the structured form the architecture permits while banning the raw object. `AppError.fields` is never logged: it echoes client input by construction.
- **`test/log-safety.test.ts` is the drift pin** — a source scan asserting no `console.*` survives in `src/` outside the two documented places (`config/env.ts`'s pre-boot failure and the logger's own sink), that every message is a string literal with identifiers in the context rather than interpolated into it, that no context names a forbidden field or reads business data off a domain object, and that no raw error is passed. It drives its own rules against crafted violations, so it cannot pass by matching nothing.

### Firestore query pushdown (Milestone 30)

Eight list methods across six collections now ask Firestore to order, paginate and count, instead of reading their whole filtered set and doing it in Node.

| Collection | Methods | Ordering |
|---|---|---|
| `activity_logs` | `listByCompany` | `createdAt` desc |
| `conversations` | `listByOwner` | `lastMessageAt` desc, `conversationId` **asc** |
| `messages` | `listByConversation`, `listRecentByConversation` | `createdAt` asc / desc |
| `notifications` | `listByOwner` | `createdAt` desc |
| `analytics` | `listByCompany`, `listByApplication` | `date` desc (+ `createdAt` desc) |
| `integrations` | `listByCompany` | `createdAt` desc |

- **No API changed.** Same repository interfaces, same result shapes, same frozen `?page=&limit=` contract, same ordering. The 1561 pre-existing tests pass unaltered, which is the proof; `test/firestore-pushdown.test.ts` covers what they cannot see.
- **The defect is cost, not correctness.** `activity_logs` and `messages` have no TTL and grow without bound, yet listing page 1 read every document behind it. Page 1 is now O(limit).
- **Offset pagination is kept (D2)** rather than cursors, which would have changed a frozen contract, and `total` comes from Firestore's `count()` aggregation (D3).
- **`notifications` issues a second `count()`.** `unreadCount` is computed over every notification the owner has, *independently* of the `isRead` filter — a bell badge must read the same on the read and the unread tab — so it cannot be derived from the filtered `total`.
- **Missing ordering fields are excluded, not sorted last (D1).** Safe here and strictly better than before: every write is a full-entity `set()`, every ordering field is non-optional on its entity, and a document that lacked one previously reached `localeCompare` and returned a 500 for the whole listing.
- **Tie-breakers are free.** Document id equals entity id in every collection, and Firestore appends `__name__` in the direction of the last `orderBy`. The one exception is **D5** — `conversations` orders `lastMessageAt` descending then `conversationId` **ascending**, the only mixed-direction ordering in the codebase, so it is declared as its own index.
- **DELETED is excluded with `in`, not `!=`.** An inequality would have to be the first ordered field, which would make the frozen "sorted using lastMessageAt" ordering unexpressible.
- **`reports` and `ai_roles` are deliberately excluded.** `reports` cannot be pushed down at all: the expiry exclusion is a range on `expiresAt` while the ordering is `reportDate`, and Firestore requires the range field to be ordered first — filtering expiry after a bounded page would return short pages and a wrong `total`. `ai_roles` is a handful of documents per company, so pushdown buys nothing while carrying the only real missing-field risk in the codebase.
- **Two limits are stated rather than solved.** Deep offset pages still bill skipped reads, so the fix is to page 1 and the shallow pages that matter, not to arbitrary depth. And index-direction behaviour rests on documented Firestore reverse-scan semantics, **not on measurement** — no emulator was added, by decision, so the first deploy against real Firestore is the verification step.

### Rate limiting (Milestone 29)

`config/rate-limit.ts` + `shared/middleware/rateLimit.middleware.ts` + `infrastructure/redis/rate-limit.repository.ts`, per the Excalidraw's **📘 Rate Limiting** block.

- **Two layers, at the two positions the frozen MIDDLEWARE ORDER names.** `preAuthRateLimit()` in `app.ts` runs after the operational logger and **before `express.json`**, so a flood of malformed bodies, unknown paths or unauthenticated probes is shed before a body is parsed — and still receives an `X-Request-Id` and a completion log. `postAuthRateLimit()` runs on all eight routers immediately after `authenticateJwt()`, ahead of `observeNotificationRecipient()` and `requirePermission(...)`, so a shed request never reaches a Firestore or Redis permission lookup.
- **Three identities.** Pre-auth counts against Express's own `request.ip`; authenticated requests count against `companyId:userId` and against a `companyId` tenant ceiling. `companyId` leads every identity, so a `userId` reused across tenants can never spend another tenant's budget.
- **Six limits per fixed 60-second window**, all constants rather than configuration — the Excalidraw states them as architecture:

| Scope | Limit | Counted against |
|---|---|---|
| IP (pre-auth) | 100 / min | `request.ip` |
| User | 60 / min | `companyId:userId` |
| Company | 300 / min | `companyId` |
| `POST /api/chat/applications/:applicationId/messages` | 20 / min | `companyId:userId` |
| `POST /api/integrations/:integrationId/generate-tools` | 5 / min | `companyId:userId` |
| `POST /api/integrations/:integrationId/test-connection` | 10 / min | `companyId:userId` |

- **Endpoint limits are additional, never replacements.** All applicable rules are counted in parallel rather than short-circuited, so a request rejected by its endpoint limit still spends the user and company budget it consumed reaching that point — a caller pinned at one limit cannot hammer the others for free. Twenty chat turns leave forty of that user's sixty general requests.
- **Fixed windows, with the window start carried in the Redis key** (`ratelimit:<scope>:<identity>:<windowStart>`). A new minute is a new key, the old one falls away on its own TTL, and the reset is computable from the clock without asking Redis. A fixed window may permit a boundary burst across two adjacent windows; that is accepted and documented rather than prevented. `EXPIRE` is re-armed on **every** hit, not only the first — a single failed first-hit `EXPIRE` would otherwise leave a key with no TTL and rate limit that identity forever.
- **Redis failure fails open.** An outage must not become a total API outage — the same reasoning as the Milestone 7 permission cache, and deliberately the opposite of Milestone 25's fail-closed observation throttle. The failure is logged at `warn` through the operational logger with the scopes and `errorMessage` only, **never a client IP**, and no `RateLimit-*` headers are set, since a fabricated count would be worse than none.
- **BullMQ workers are exempt by construction**, not by a flag: they never traverse Express, so neither middleware exists on their path. `test/rate-limit-routes.test.ts` pins that, alongside the three endpoint patterns against the real mounted routes — the post-auth limiter matches on path, because it runs before Express selects a route, which is exactly what lets it shed load early.
- **The 429 never says which scope was exceeded**, which would report the behaviour of other users of the tenant. It uses the frozen Chapter 9 envelope; `error.middleware.ts` is untouched.
- **`TRUST_PROXY` is the only added variable**, and there is deliberately no `X-Forwarded-For` parsing anywhere in this codebase. See [Environment variables](#environment-variables).

### WhatsApp report delivery (Milestone 26)

```
GenerateReportUseCase
  … → Generate PDF (PDFKit)
        → Send WhatsApp Report        ← Milestone 26
        → Store Analytics
        → Create Activity Log
        → Create Notification
        → Report Delivery Failed?  → FAILURE notification
```

The last unimplemented node of the frozen Report Generation Flow. The PDF that
Milestone 15 renders is uploaded to the Meta WhatsApp Cloud API and sent as a
template message to `report_settings.deliveryDestination`.

- **Provider** — Meta WhatsApp Cloud API, behind `ReportDeliveryPort`. Two calls
  make one delivery: `POST {base}/{phoneNumberId}/media` uploads the document,
  `POST {base}/{phoneNumberId}/messages` sends a template carrying its media id.
  A scheduled daily report always falls outside WhatsApp's 24-hour
  customer-service window, so it **must** be a pre-approved template; its name
  and language come from configuration and cannot be invented by this backend.
- **Credentials** are platform-level and live only in the environment. They are
  never stored in Firestore, never returned by an API, and never appear in a log
  line, a failure reason or a notification. WhatsApp configuration is optional:
  an unconfigured deployment boots normally and reports are still generated.
- **Destination** — `report_settings.deliveryDestination`, a single E.164 phone
  number, required whenever `deliveryChannel` is `WHATSAPP`. Validated on
  `POST`, on `PATCH` against the *merged* document, and again before any call is
  made.
- **Retry** — one attempt plus at most two retries, for 429/500/502/503/504 and
  transport failures only; never for 400/401/403 or a configuration error.
  Backoff is ~1s then ~2s. Only the *send* is retried — never report generation
  — and a document already uploaded is reused rather than uploaded again, so a
  retry never re-renders or re-transmits the PDF.
- **Failure isolation** — delivery can never fail a report. The analytics
  snapshot, the activity log and the report-generated notification all run
  regardless of the outcome, and a delivery port that throws in violation of its
  contract is caught.
- **Notification** — after a final failure, the Excalidraw's "Report Delivery
  Failed" trigger fires as a `FAILURE` notification resolved through Milestone
  25's directory on `report-settings:view`. A *skipped* delivery (WhatsApp not
  configured on the deployment) notifies nobody: no user of that company could
  act on it. No activity log is written for delivery in either outcome — the
  architecture's activity-log trigger table has no delivery row.
- **No REST endpoint and no new permission**: delivery is driven by the
  Milestone 16 scheduler, exactly like report generation itself.

### Report storage & retention (Milestone 27)

```
Generate PDF (PDFKit)
  → Store Report            ← Cloud Storage object, then Firestore metadata
  → Send WhatsApp Report
  → Store Analytics → Create Activity Log → Create Notification
```

`Store Report` sits between the PDF and delivery, and is a **required** step. It writes the object first and the metadata second, so a half-finished write self-heals: a retry re-uploads to the same deterministic path and re-attempts the document, where the reverse order would publish a report pointing at bytes that do not exist.

Unlike WhatsApp delivery — which never throws, because a report that already exists must not be lost for want of a message — a storage failure **propagates**. It fails the report-generation job, and the existing bounded BullMQ retry (`attempts: 3`, then the queue's own recovery pass) handles it. No new queue, job type, permission or notification trigger was added. WhatsApp is never called unless the bytes are stored, which also means a storage-failure retry can never double-send a report.

Both identities are pure functions of `reportSettingId` + `reportDate`, so N attempts converge on exactly one object and one document:

| | Value |
|---|---|
| `reportId` | `report:<reportSettingId>:<reportDate>` |
| `storagePath` | `reports/<companyId>/<reportSettingId>/<reportDate>.pdf` |
| `fileName` | `business-report-<reportDate>.pdf` |

`reportId` is **not** the BullMQ job id (`report-<reportSettingId>-<reportDate>`), which is deliberately colon-free because BullMQ rejects colon-bearing custom ids outside a legacy compatibility branch. Firestore document ids have no such restriction. The two look alike and are never interchangeable.

On an idempotent retry the existing `createdAt` is preserved, and because `expiresAt` is derived from it, re-storing a report does not restart its 90 days.

**Retention** has two halves, both configured rather than coded — nothing in this codebase deletes a report:

- Cloud Storage **lifecycle rules** delete the PDF objects at 90 days (bucket-level configuration, applied out of band).
- A Firestore **TTL policy** on `reports.expiresAt` deletes the metadata. This is why `expiresAt` is a Firestore `Timestamp` while every other timestamp in the system is an ISO-8601 string: a TTL policy silently ignores a field that is not a Timestamp. It is declared in `firestore.indexes.json` under `fieldOverrides` and ships with the index deploy.

Because a TTL deletion is asynchronous and can lag the expiry by up to a day, both read endpoints exclude expired reports themselves. The `reports` repository issues **equality filters only** (`companyId`, plus `applicationId` when supplied); the date range, the expiry exclusion, `reportDate` descending ordering and pagination are all applied in memory by a pure domain service — so the collection needs **no composite index**, which `test/firestore-indexes.test.ts` asserts in both directions.

The Report Generated activity log now records `resourceId: <reportId>` rather than the analytics snapshot id — the entry declares `resource: "REPORT"`, and there is finally a report to point at. `analyticsId` moved into the entry's metadata, so nothing previously captured was lost, and neither vocabulary changed.

### Notification recipient resolution (Milestone 25)

```
Any authenticated request
    → authenticateJwt → observeNotificationRecipient (deferred, never awaited)
    → RecordNotificationRecipientUseCase  (Redis-throttled)
    → notification_recipients (Firestore)

System / scheduled event (no JWT)
    → SystemNotifier.notifySystem({ companyId, permission, message })
    → ResolveNotificationRecipientsUseCase
        → notification_recipients (companyId)
        → CheckPermissionUseCase (M7, unchanged) per distinct role
        → userId[]
    → Notifier.notify(...) once per recipient
    → notifications (ordinary user-owned documents, identical in shape to a
      Milestone 21 one)
```

- **The problem it closes.** Three trigger-table rows had no way to name a recipient: the report scheduler and the Swagger-sync cron have no JWT, and the design defined no place to look up who a company's users are. Milestone 21 deferred them rather than invent a users collection, a `SYSTEM` recipient or a last-acting-user rule.
- **`notification_recipients` is an observed-user directory, not a user-management system.** Every field comes from a token the backend already verified (`companyId`, `userId`, `role`), so it introduces no new data — only somewhere to look that data up when no request is in flight. The JWT remains the source of truth for identity, there are no REST endpoints for it, and **no email, phone number, credential or other PII is stored** (`email` is parsed by the auth middleware and deliberately never forwarded).
- **The consequence, stated plainly:** it knows the users who have made an authenticated request to the Copilot, and no others. A company whose Admin has never opened the Copilot resolves to no recipients, and that event notifies nobody — logged, never invented.
- **Recording cannot delay or fail a request.** The middleware calls `next()` first and defers the write with `setImmediate`, so *nothing* — not even the composition root — runs on the request's stack; `observe` never rejects, and the middleware carries a second `catch` so a detached rejection can never take the process down.
- **Throttled through Redis** with `SET key value EX 300 NX`, the same window as the Milestone 7 permission cache, so a busy user costs one Firestore write per window instead of one per request. The **role is part of the key**, so a promotion or demotion is recorded on the user's very next request rather than up to a window later — a stale role is a wrongly-addressed notification, not merely a stale timestamp. A **Redis failure skips the recording** rather than forcing it: failing open would turn every authenticated request into a Firestore read plus write for the duration of the outage, a second and larger failure caused by the first.
- **Recipient ids are deterministic** — `recipient_<sha256(companyId + userId)>` — so two instances observing the same user at the same moment converge on one document. A duplicated directory entry would mean a duplicated notification for that user on every system event, forever.
- **The audience is a permission, not a new vocabulary.** Report notifications go to roles holding `report-settings:view`; integration-failure notifications to roles holding `integration:view`. Both are read by the same rule — the noun in the architecture's Recipient column names a permission namespace, and that namespace's *view* permission is the audience — so the mapping is not a judgement call per trigger. Both come from the frozen Final Permission List and are resolved through Milestone 7's **untouched** `CheckPermissionUseCase`, so a company's custom AI roles are included exactly as its own RBAC configuration implies, and the audience of a notification can never drift from the authorization model that governs the thing being announced. The check runs once per distinct role, not once per user.
- **Fan-out writes ordinary user-owned documents.** There is no broadcast recipient and no company-wide notification: each resolved user gets a document indistinguishable from a Milestone 21 one, so `isRead`, delete, `unreadCount`, the `companyId` + `userId` ownership rule and all six frozen endpoints keep working exactly as they shipped. Fan-out is bounded at 200 recipients and isolated per recipient.
- **Nothing here can fail a business operation.** `observe`, `execute` (resolution) and `notifySystem` all resolve unconditionally, each implemented once rather than at the call sites — a report that has already been generated is never failed because its notifications could not be addressed.

### Hybrid tool search (Milestone 24)

```
POST /api/chat/.../messages → LangGraph "Hybrid Tool Search" node
                            → SearchToolsUseCase
                                ├── RedisToolRegistryRepository.search  (exact metadata filter)
                                ├── rankToolsByKeywordOverlap           (token overlap, pure)
                                ├── ToolVectorSearch.rank               (cosine similarity)
                                │     ├── RedisToolVectorRepository     (tool-vectors:<applicationId>)
                                │     └── OpenAiToolEmbedder            (query vector)
                                └── fuseRankings (RRF) → top 8 → OpenAI Tool Selection

GenerateToolsUseCase (M9) ─┐
SwaggerSyncUseCase   (M18) ─┴→ SwaggerToolPipeline.generateAndStore
                                 ├── ToolCacheRepository.storeTools   (tools:<applicationId>)
                                 └── ToolVectorIndexer.index          (tool-vectors:<applicationId>)
```

- **The problem it fixes.** The node existed from Milestone 11 but matched the user's *entire message* as a substring of a tool's metadata — which a sentence never satisfies — so it returned nothing and the workflow fell back to sending OpenAI Tool Selection the application's complete tool set on every `SINGLE_TOOL` turn. Prompt size and selection difficulty therefore grew with the customer's Swagger document.
- **Ranking.** The keyword half tokenizes the query with `tokenizeToolText`, the very function that built each tool's `keywords`, and scores distinct token overlap. The vector half embeds `toolName + description + keywords` (never endpoints, methods or parameter names) and scores cosine similarity. The two are combined with Reciprocal Rank Fusion (`k = 60`), which needs only positions — the two scales are not comparable — and rewards agreement between the halves. The result is capped at **8** candidates; an application with 8 tools or fewer is reordered but never narrowed.
- **Storage.** Vectors live under `tool-vectors:<applicationId>`, separate from `tools:<applicationId>`, because the tool metadata shape is frozen and the tool key is read on *every* tool execution. Each vector is a unit-normalised `Float32Array` encoded as little-endian base64 (~1.4 KB per tool at 256 dimensions), with the model and dimension count stored alongside so a configuration change is detected rather than scored as noise. Similarity is computed in-process — no RediSearch, no Redis Stack, no version floor.
- **Lifecycle.** Indexing is full-set replacement wherever tools are written, so both Milestone 9's explicit "Generate Tools" and Milestone 18's scheduled sync keep it current. Staleness is harmless by construction: scoring joins vectors to the *live* tool set by Milestone 18's deterministic tool ids, so a vector whose tool is gone is unreachable and a tool with no vector falls to the keyword half. `RemoveToolsForApplicationUseCase` clears both keys.
- **Failure is never fatal.** Tools are the product; vectors are an optimisation. Every failure — the query embedding, the vector read, a corrupt blob, a model/dimension mismatch, indexing during generation — degrades to keyword-only ranking. A failed index *deletes* the vector key rather than leaving a stale set. Tool generation never fails or rolls back because embedding failed.
- **Backfill.** A tool set with no vectors (generated before this milestone, or whose indexing failed) is embedded in the background on its next search. The turn that discovers the gap is served keyword-only and **never waits**; the next turn ranks with vectors. Concurrent searches in one application collapse into a single backfill, and a failed backfill is retried on a later turn rather than latching off.

### Access control (Milestone 22)

```
POST   /api/access-control/roles                    → CreateAiRoleUseCase
PATCH  /api/access-control/roles/:roleId/permissions → UpdateRolePermissionsUseCase
                                                     → ai_roles / ai_permissions (Firestore)
                                                     → PermissionCacheInvalidator (Redis DEL)
                                                     ↓
requirePermission(...) → CheckPermissionUseCase → CachedPermissionRepository
                                                → FirestorePermissionRepository (Milestone 7, unchanged)
```

Milestone 7 shipped permission *enforcement* that reads `ai_roles` and `ai_permissions` from Firestore, with the frozen matrix compiled into code as the fallback for the six predefined roles — but nothing could create the custom-role documents it looked for, so custom RBAC was unreachable. Milestone 22 adds the management side.

- **The six predefined roles stay immutable and un-seeded.** They remain code constants in `default-permission-matrix.ts`; neither `roleName` nor `mappedMainRole` may claim one of their names (409), because a document mapped to `"Admin"` would silently replace the frozen matrix for that company. Custom roles map to the customer's *other* main-application role strings, which is exactly the case Milestone 7 documented as "custom roles must exist in Firestore".
- **One active role per `mappedMainRole` per company.** Milestone 7's lookup takes the first matching document, so two active roles on one mapping would make the effective permission set depend on Firestore's document ordering. Enforced at create, at activation, and when an active role is remapped; inactive roles are exempt because enforcement cannot see them.
- **Targeted cache invalidation.** The enforcement cache is keyed `permissions:<companyId>:<mappedMainRole>` with a 300-second TTL and previously had no invalidation path. Every mutation now drops exactly that key, so a revoked permission stops being granted immediately rather than up to five minutes later. `RedisPermissionCacheInvalidator` never rejects — the Firestore write it follows has already succeeded, so a Redis outage degrades to the pre-existing TTL behaviour instead of failing the request.
- **One `ai_permissions` document per role**, upserted by `PATCH`. The body is the role's complete permission set, not a delta, because that is how Milestone 7 reads it; an empty array is a valid full revocation and is distinguishable from "no document".
- **A closed permission vocabulary.** `AVAILABLE_PERMISSIONS` is the architecture's Final Permission List — the 25 strings `requirePermission(...)` is actually called with. A test cross-checks it against the frozen matrix in both directions and against every permission the route files enforce, so a role can never be granted something no route asks for.
- **No delete endpoint** for either resource: the frozen tables define none and the matrix has no `role:delete`, so deactivation is a role's off switch.
- No activity log or notification is written for access-control changes — the frozen Access Control trigger table describes reads only.

### Notifications (Milestone 21)

```
Business use case succeeds
    → Notifier.notify({ companyId, userId, message })
    → bound message → notifications (Firestore)

GET    /api/notifications?isRead=&page=&limit=
GET    /api/notifications/:notificationId
PATCH  /api/notifications/:notificationId/read
PATCH  /api/notifications/read-all
DELETE /api/notifications/:notificationId
DELETE /api/notifications
```

- **Four of the five triggers are live.** Milestone 21 implemented the two rows that carry a real authenticated user — **integration created** and **tools generated** — because a notification needs a recipient and the design then had nowhere to look one up. Milestone 25 added that lookup and with it **report generated** and **integration failed**; the recipient rules for all four are in the architecture's own trigger table. See *Notification recipient resolution* above.
- **"Report Delivery Failed" is still deferred**, and not for want of a recipient: WhatsApp delivery does not exist, so there is no delivery that can fail.
- **Notifying never fails the business operation.** The `Notifier` port's contract is that `notify` does not reject, implemented once in `CreateNotificationUseCase` rather than at each call site — so no trigger needs its own `try`/`catch` and a trigger added later cannot start out unguarded. A failure is logged with identifiers and a message only, never the notification text. A rejected business rule (a duplicate name) and a failed generate-tools run write nothing at all: notifications are created *after* success.
- **Emitted from the use case, not the controller**, so a notification follows the business operation rather than the HTTP shape. For a user-initiated trigger the recipient is the acting `userId` from the verified JWT; for a scheduled one it is every user of the company whose role holds the relevant permission (Milestone 25).
- **Everything is scoped by `companyId` + `userId`**, enforced in the repository rather than only in the use cases. A notification owned by another user, another company, or one that does not exist all produce the same 404, and "all" in the two bulk rows can only ever mean the caller's own notifications — `?userId=` is rejected as an unknown parameter rather than honoured.
- **`type` is `SUCCESS | FAILURE`**, derived from the architecture's example document and its "success/failure notification" wording rather than a wider invented UI set. `FAILURE` was declared but unassigned until Milestone 25 — the integration-failure trigger is its first user, which is exactly why the vocabulary was not narrowed to `SUCCESS` when it had no second value.
- **`redirectPath` is set only where the architecture defines a destination** (amended by Milestone 40; it was `null` on every notification until then). The Excalidraw's `notifications` sample document supplies exactly one value, `"redirectPath": "/reports"`, and exactly one trigger uses it:

  | Trigger | `redirectPath` |
  |---|---|
  | Report Generated | `/reports` |
  | Integration Created | `null` |
  | Tools Generated | `null` |
  | Report Delivery Failed | `null` |
  | Integration Failed | `null` |

  The trigger decides, through an optional field the `Notifier` and `SystemNotifier` ports carry; absent means `null`. No path is invented for the other four, because no route map exists for them and sending a reader somewhere that may not exist is worse than sending them nowhere. See [Header sanitisation & notification destinations (Milestone 40)](#header-sanitisation--notification-destinations-milestone-40).
- **Deletes are hard**, unlike Milestone 19's conversations. That difference follows the architecture: conversations are explicitly a "soft delete" and have a `status` field to hold it, while these rows say plainly "Delete a specific notification" / "Delete (clear) all notifications" and the collection has no status field — soft-deleting would mean adding a field to a frozen collection.
- **`unreadCount` accompanies the standard pagination envelope**, computed over the owner's whole collection rather than the returned page, so a bell badge reads the same whether the client is paging or filtering. `?isRead=` is a strict `true`/`false` enum, not a coerced boolean — `?isRead=false` coerced would have meant `true`.
- Results are newest-first with `notificationId` as a deterministic tie-breaker, so pagination cannot show or skip the same document twice when timestamps collide. Bulk mark-read and clear-all are issued in bounded 50-document chunks.
- Messages are bounded and whitespace-normalised by a pure domain service, and carry an application name and a tool count only — never credentials, base or Swagger URLs, or tool endpoints.
- **There is no write endpoint.** The architecture's trigger table is labelled "Internal (Not Exposed)", so notifications are created only through the internal ports (`Notifier` for user-initiated triggers, `SystemNotifier` for scheduled ones) — the same shape as the Tool Registry, Tool Execution, report generation and the activity-log write path.
- **No WebSocket or realtime delivery.** The architecture scopes WebSockets to chat and defines no notification event, connection or reconnect contract; clients poll `GET /api/notifications`.

### Activity logs (Milestone 20)

```
Business use case succeeds
    → ActivityLogger.record({ companyId, userId, action, resource, resourceId, metadata })
    → sanitize metadata → activity_logs (Firestore)

GET /api/activity-logs?userId=&action=&resource=&from=&to=&page=&limit=
GET /api/activity-logs/:activityLogId
```

- **Six triggers**, exactly the clearly-defined rows of the architecture's trigger table: integration created, updated, activated and deactivated; tools generated; report settings updated; report generated. The table's *"if required"* and *"optional"* rows (user sent message, AI generated response) are deliberately not implemented — they fire on every chat turn and would double the Firestore writes per message.
- **Logging never fails the business operation.** The `ActivityLogger` port's contract is that `record` does not reject, and the guarantee is implemented once in `RecordActivityUseCase` rather than at each call site — so no trigger needs its own `try`/`catch` and a trigger added later cannot start out unguarded. A failure is logged with identifiers and a message only, never the metadata. A rejected business rule (a duplicate name, a disabled report) writes no log at all: entries are recorded *after* success, so the trail records what happened rather than what was attempted.
- **Emitted from the use case, not the controller**, so the audit trail follows the business operation rather than the HTTP shape. The acting `userId` is carried in from the verified JWT alongside `companyId`.
- **Report generation is attributed to `SYSTEM`.** It runs on the Milestone 16 scheduler, which has no JWT and no user — the same reason the cross-tenant settings query exists. Rather than omit the required `userId` or invent one, system-initiated activity uses a reserved constant that can never collide with a real user id.
- **Metadata is safe and bounded by construction.** Only strings, finite numbers, booleans, `null` and string arrays survive, so a nested object — the shape of a raw API response or a credential bag — cannot pass at all; secret-named keys are dropped; key count, string length and array length are capped. Updates record **field names only**, so a credential rotation is auditable (`updatedFields: ["credentials"]`) without the credential ever being stored.
- **Controlled vocabularies**: `action` is `CREATE | UPDATE | ACTIVATE | DEACTIVATE | GENERATE`, `resource` is `INTEGRATION | TOOL | REPORT_SETTINGS | REPORT`, `status` is `SUCCESS | FAILURE`. The list endpoint validates against them, so a typo returns a field error rather than an empty page that reads as "nothing happened". Only `SUCCESS` is currently emitted.
- **Reads are company-scoped from the token.** `companyId` is the first `where` on every read and is never optional; the query schema is strict, so a `companyId` parameter is a 400 rather than a silently ignored field; a `userId` filter narrows within the company and never widens it. A log owned by another company and one that does not exist are the same 404.
- **All five filters compose**, pushed into the Firestore query itself. Because the contract filters by calendar date while `createdAt` is an ISO timestamp, each bound is expanded to the instant it means — otherwise `createdAt <= "2026-08-10"` would be false for a log written that day and every entry on the range's end date would silently vanish from an audit query.
- Results are newest-first with `activityLogId` as a deterministic tie-breaker, so pagination cannot show or skip the same document twice when timestamps collide.
- **There is no write endpoint.** The architecture defines two read rows and shows logs being created by business operations, so writes happen only through the internal port — the same shape as the Tool Registry, Tool Execution and report generation.

The notification half of each flow diagram's deferred pair arrived in Milestone 21 for the two user-initiated flows; the scheduled ones remain deferred for want of a defined recipient.

### Conversation & message persistence (Milestone 19)

```
POST /api/chat/applications/:applicationId/messages
    → validate application (company-scoped)
    → conversationId supplied? continue it (must be owned, same application, ACTIVE) : create a new conversation
    → save USER message (Firestore)
    → load the 20 most recent messages as conversation context
    → LangGraph (reasoning only — it neither reads nor writes the database)
    → save AI message (COMPLETED, or FAILED if the workflow failed)
    → update conversation lastMessageAt
    → return { conversationId, messageId, message }
```

- **Two top-level Firestore collections**, `conversations` and `messages`, with the frozen field sets. Messages are their own collection (not a subcollection) and each carries its own `conversationId`.
- **Conversations are user-owned.** Every read and write is scoped by `companyId` **and** `userId`, enforced in the repositories rather than only in the use cases, and the send path additionally requires the conversation's `applicationId` to match the route. A conversation belonging to another user, another company, another application, or one that was soft-deleted all produce the same `404 NOT_FOUND`, so no probe can tell them apart.
- **Persistence lives in the Chat use cases, not in LangGraph** (Chapter 8 "Responsibility Separation"). The graph carries `conversationId` and `conversationContext` through its state but never writes them; the context is loaded from Firestore — the permanent source of truth — before the workflow starts and is passed to response generation.
- **Titles are generated deterministically** from the first user message (whitespace-normalised, cut on a word boundary at 60 characters). No extra OpenAI call is spent naming a conversation.
- **Ordering.** The frozen collection has no sequence field, so messages sort by `createdAt` with `messageId` as a deterministic tie-breaker; the send path additionally guarantees an AI reply's timestamp is strictly later than the user message it answers. Message history is returned oldest-first; the conversation list is ordered by `lastMessageAt`, most recent activity first. Renaming a conversation does not count as activity and does not reorder the list.
- **Failures are recorded, not swallowed.** A workflow that throws or returns no answer still persists the user message plus an AI message with `status: FAILED` and a fixed, safe content string — the underlying error text is never written to Firestore — and then propagates the error. (A failing *node* inside the graph is different: Milestone 11 degrades it to the frozen fallback answer, which is a successful turn and is stored as `COMPLETED`.)
- **Soft delete is a status transition** (`DELETED`), not a `deletedAt` field. The documents survive, but the conversation and every one of its messages disappear from all read paths, including `GET /messages/:messageId`. Archiving (`ARCHIVED`) is separate: an archived conversation stays fully readable — listed, opened, renamed, deleted — but is **closed to new messages**. Sending into one is the same 404 as sending into a missing conversation, and the attempt never reactivates it; the client starts a new conversation instead.
- **The conversation listing is per-application.** `applicationId` is a required query parameter, so a listing is scoped by `companyId` + `userId` + `applicationId` — "one conversation belongs to exactly one application", and a chat client only ever looks at one at a time. The excalidraw defines no query contract for this row and delegates the choice ("Each module will define its own allowed query parameters using Zod").
- **Response DTOs omit `companyId`, `userId`, and a message's `metadata`** — the ownership keys tell the caller nothing it does not already know, and `metadata` is debug-only workflow state (intent, retry count) that must not become a de-facto API. Tool *identifiers* are exposed via `toolsUsed`; the customer API response itself is never stored.

### Swagger change detection (Milestone 18)

```
BullMQ job scheduler (cron, every 6 hours)
    → Get all syncable integrations (ACTIVE + FAILED, all tenants)
    → Enqueue sync job  (id: swagger-sync-<integrationId>-<6h window>)
    → BullMQ worker → RunSwaggerSyncJobUseCase → SwaggerSyncUseCase
        → download → validate → hash → compare with stored hash
            ├── unchanged → tools still in Redis?           (Milestone 32)
            │                 ├── yes → update lastSyncedAt → stop
            │                 └── no  → regenerate tools → store → update lastSyncedAt → stop
            └── changed   → regenerate tools → store → update hash + lastSyncedAt
```

- **Tools regenerate only when the hash changes** (frozen rule 12) — or, since Milestone 32, when the generated set has been lost from Redis entirely; see [Tool registry durability & recovery](#tool-registry-durability--recovery-milestone-32). Neither trigger is a restart: the `tools:<applicationId>` key carries no TTL, so a restarted server still finds its tools and regenerates nothing (frozen rule 13). The document is downloaded exactly once per sync: `SwaggerToolPipeline.load()` returns the parsed document *and* its hash, so the comparison happens after the download and a regeneration reuses the document already in hand. `GenerateToolsUseCase` shares that same pipeline but stays unconditional — an owner clicking **Generate Tools** is an instruction, not a question.
- **Tool IDs are deterministic**: `toolId = tool-<sha256(applicationId + METHOD + normalized path)>`. This is load-bearing, not cosmetic — `report_settings.sectionToolMapping` stores toolIds, so with random IDs every unattended regeneration would silently invalidate every report section mapping. An endpoint that survives a Swagger change keeps its identity; only an endpoint genuinely removed loses its tool.
- **Full-set replacement.** The regenerated set replaces the application's Redis tool set wholesale. There is no per-operation diff engine and no stored Swagger snapshot: unchanged operations are identified by their deterministic IDs, added operations get new ones, and deleted operations simply disappear.
- **Scope is ACTIVE + FAILED.** A failed sync marks the integration `FAILED` (visible through `GET /api/integrations/:integrationId/status`) and the next cycle retries it, restoring `ACTIVE` on success — so a transient DNS or 5xx blip heals itself instead of removing the integration from sync permanently. `INACTIVE` (owner-disabled) and `PENDING` (never generated) are excluded.
- **`lastSyncedAt` records the last *successful* sync** — advanced on all three successful outcomes (unchanged, restored, regenerated), deliberately left untouched on failure so stale tools never look freshly checked. A failure also leaves the previously generated tools in place, and `FAILED` does not block tool execution, so chat and reports keep working on the last known-good tools while the Swagger host is down.
- **An ACTIVE integration with no stored hash is an initial synchronization**, not a "no change" no-op: it gets its first tool set, hash and `lastSyncedAt`.
- **Deduplicated by job id.** `swagger-sync-<integrationId>-<window>` where the window is `floor(epochMs / 6h)`, matching the cron cadence — repeated ticks, a fleet scanning at once, or a scheduler restart all compute the same id and BullMQ collapses them into one job. Finished jobs are retained 24 h so the id stays reserved for its window. The id is colon-free for the same BullMQ reason as the report job id. There is no failed-job recovery branch: the next window is at most six hours away and the integration is already visibly `FAILED`.
- **Minimal payloads.** Only `companyId` and `integrationId` are queued; a payload with any missing, blank or extra field is rejected. The Swagger URL, the stored hash and the credentials are all re-resolved from Firestore at execution time, and the worker re-reads the integration company-scoped before fetching anything.
- **Swagger fetching stays unauthenticated** (unchanged from Milestone 9). A protected Swagger endpoint therefore fails through the normal failure path rather than through an invented authentication mechanism.
- **Bounded retries.** `attempts: 3` (one attempt plus the frozen `MAX_RETRIES = 2`) with exponential backoff. A retry is safe because a sync is idempotent by construction: an unchanged hash regenerates nothing while the registry key is present, a changed hash rebuilds the same deterministic set from the same document, and a repeated restore rebuilds that same set again.
- Sync-worker concurrency is set by `SWAGGER_SYNC_WORKER_CONCURRENCY` (default 1, capped at 20); the scan tick stays serial. Queues, workers and shutdown mirror Milestone 16 exactly, and the report and Swagger-sync queues are started and closed independently so one unreachable queue never disables the other.

Both deferred steps of this scheduled flow arrived in Milestone 25, on different branches and as different triggers. The **activity log** is written on the *hash changed* branch, attributed to `SYSTEM` and shaped identically to the one the manual `GenerateToolsUseCase` writes, so the audit trail does not describe the same event two ways depending on who triggered it. The unchanged branch still logs nothing when the tools are still in Redis, because nothing changed — but a Milestone 32 restore reaches that same node from the *unchanged* branch and writes the identical entry, for the same reason: tools were generated by the scheduled sync, whatever prompted it. The **notification** is the trigger table's "Integration Failed" row, so it belongs to the failure path — and fires only on the **ACTIVE → FAILED transition**. That guard is load-bearing: `FAILED` is a syncable status, so a broken Swagger URL is re-queued every cycle and each job is retried, and without it one unreachable host would notify every admin several times a day for as long as it stayed broken. A successful sync restores `ACTIVE`, which re-arms the transition so the next genuine failure is announced again.

### Reports (Milestone 15)

```
Report Settings → sectionToolMapping → Tool Registry → M14 Tool Execution
    → Raw API response → sectionFieldMapping → Normalized report data
    → Charts / AI narratives → PDFKit → Analytics snapshot
```

`sectionFieldMapping` maps the customer's **existing** API response fields onto each report section, so customers never modify their APIs and the backend never guesses which field is a business metric:

| Section | Mapping | Chart |
|---|---|---|
| `salesTrend` | `labelField`, `valueField` | Bar |
| `categoryWiseSales` | `labelField`, `valueField` | Pie |
| `topProducts` | `nameField`, `valueField` | Table (sorted by `valueField` descending, highest 5) |
| `lowStockProducts` | `nameField`, `stockField` | Table |

- Paths are deterministic and dot-separated (`"month"`, or `"data.month"` when rows are nested). The row collection is located from the two paths' **longest common prefix**, which guarantees both fields are read from the same row.
- No convention-based guessing, no fallback field detection, and no AI involvement in deciding what a field means.
- A section that is unselected, unmapped, mapped to another application's tool, unreachable, or unnormalizable renders as **"No data available"** — never a guess. One unreadable row fails its whole section rather than being silently dropped Milestone 35 adds one more cause on the same principle: a section whose final row set exceeds `MAX_RENDERABLE_SECTION_ROWS` is refused rather than trimmed.
- Tool execution reuses Milestone 14 unchanged through narrow ports; no HTTP, credential, retry, or tenant logic is duplicated.
- OpenAI receives **only normalized rows** when writing the Business Summary and Recommendations — never tool identifiers, endpoints, credentials, or execution-error text.
- The analytics snapshot keeps the frozen `metrics: {key, label, value}[]` shape by storing scalar roll-ups; full per-section detail lives in the PDF. It is **idempotent per application + date**, so re-running generation updates that day's document instead of creating a duplicate.
- The four sections are fetched **concurrently** and are failure-isolated: a failing tool, a failed chart render, or an unavailable OpenAI degrades only its own part of the report.
- The report date is validated as a real calendar date (`YYYY-MM-DD`) by a pure domain service before any tool call or persistence.

Report generation is **internal** (no REST endpoint or permission is defined for it) and returns the PDF as a buffer. It is driven on demand or by the Milestone 16 scheduler below; WhatsApp delivery is later work. A generated report writes its activity log (Milestone 20) and, since Milestone 25, notifies every user of the company who holds `report-settings:view` — naming the application and the report date only, never a metric, a product or the AI summary. A skipped or failed run notifies nobody.

### Report scheduling (Milestone 16)

```
BullMQ job scheduler (cron, every minute)
    → Get active report settings (all tenants)
    → Due check: enabled + reportFrequency + reportTime in the setting's timezone
    → Enqueue report job  (id: report-<reportSettingId>-<reportDate>)
    → BullMQ worker → RunReportJobUseCase → GenerateReportUseCase (M15)
```

- **Timezone-correct.** The due check reads the local date and time-of-day in each setting's own IANA timezone via `Intl.DateTimeFormat` — never the server's clock, and DST-correct because no offset arithmetic is done. The report date is the **local** `YYYY-MM-DD`, which may differ from the server's UTC date. `DAILY` is the only frequency the architecture defines.
- **No back-filling.** A setting stays due for the rest of its local day, so a scheduler that was down at the configured minute still catches up — but a report whose settings were created or changed *after* today's `reportTime` (in its own timezone) waits for the next local occurrence instead of retroactively generating a report nobody had scheduled. Enabling a report at 22:00 with `reportTime` 08:00 first runs the following day at 08:00. An outage never rewrites `updatedAt`, so catch-up is unaffected.
- **Cross-tenant by exception.** The scheduler has no JWT, so `listEnabledAcrossCompanies()` is the one query that is not company-scoped. It is internal-only — no route, controller or permission reaches it — and every request-serving method remains company-scoped. Before generating, the worker re-reads the settings through the company-scoped lookup and requires the queued `reportSettingId` to match, so a stale setting/application pairing is never generated.
- **Deduplicated by job id.** `report-<reportSettingId>-<reportDate>` is unique in BullMQ, and finished jobs are retained 48h so the id stays reserved for that report date. The id is deliberately colon-free: BullMQ rejects custom ids containing `:` outside a legacy branch its own source marks for removal. No extra bookkeeping store was added.
- **Failed runs are recoverable.** A job that exhausted its retries would otherwise hold its id and cost the tenant the whole day's report. Such a job — and only one still in the `failed` state — is replaced after a **1-hour cooldown**, far longer than the worker's own ~90 s retry window, so recovery can never become a retry loop. The replacement carries the same payload, so the report date stays fixed. Queued, running and completed jobs are never touched.
- **Minimal payloads.** Only `reportSettingId`, `companyId`, `applicationId`, `reportDate` are queued; a payload with any missing, blank or extra field is rejected, so credentials, tokens, API responses and user data never enter Redis.
- **Bounded retries.** `attempts: 3` (one attempt plus the frozen `MAX_RETRIES = 2`) with exponential backoff. Because the report date is fixed at scheduling time, a retry or a recovery updates that day's idempotent analytics snapshot rather than creating a duplicate.
- **Observable.** A report that cannot be queued is isolated to that tenant, counted, and logged with its identifiers and reason (never credentials or customer data); the scan is summarised only when something happened. Worker `failed` and `error` events are logged too.
- BullMQ runs on the **existing** Redis connection; a recurring job scheduler (not an in-process timer) means a fleet of instances produces one scan per minute in total. Report-worker concurrency is set by `REPORT_WORKER_CONCURRENCY` (default 1, capped at 20). Workers start with the server and close on shutdown; startup wires only queues and workers, so an unreachable queue — or a report dependency that cannot be built — is logged without stopping the API.

`analytics.job.ts` and `cleanup.job.ts` appear in the architecture's directory tree but no behaviour is defined for them, so they are not implemented.

### Tool Execution (Milestone 14)

`ExecuteToolUseCase` runs the security chain before any request is made:

```
Validate tool + application  →  Resolve Integration (tenant-scoped)
      →  Verify Integration status  →  Validate required parameters
      →  Tool Executor  →  Main Application API
```

- Application-scoped tool resolution — a tool is never resolved across applications, and the owning integration must belong to the caller's company.
- **The status check separates owner intent from synchronization health.** `PENDING` (tools never generated) and `INACTIVE` (the owner switched the application off) are refused before any outbound request. `ACTIVE` and `FAILED` are allowed: `FAILED` records only that the last *Swagger sync* failed (Milestone 18), not that the customer's business API is unreachable, and the tools in Redis are still the last known-good set — so blocking on it would escalate a Swagger-host outage into a total Copilot outage for that application until the next sync cycle. The status stays visible on `GET /api/integrations/:integrationId/status` while the scheduler retries.
- Required parameters are validated first; missing business-critical values cause the workflow to **ask the user rather than guess**.
- Parameters are placed according to the generated OpenAPI metadata (`path`, `query`, `header`, `cookie`, and the synthetic `body`). Credential header names are reserved case-insensitively, so a tool-supplied header can never override, duplicate, or bypass the integration's credentials.
- The abstraction lives in `modules/ai/tools/` (not under `ai/graph/`) and has no LangGraph dependency, so it is reusable by both the chat workflow and the planned Reports module.
- **A destination refused by the Milestone 31 outbound policy is final** and does not consume the retry budget below: the address will not become allowed, so retrying it would spend the frozen allowance on a request that can never be permitted.

**Error policy** (frozen, Chapter 8):

| Response | Behaviour |
|---|---|
| `400 / 401 / 403 / 404` | Stop — no retry |
| `429 / 500 / 502 / 503 / 504` | Retry, maximum **2** retries (3 attempts total) |
| Transport failure (timeout, connection refused) | Retried within the *same* maximum budget |

A failed call never aborts the request: the workflow records the failure and still produces an answer for the user. Internal error detail and credentials are never sent to OpenAI or exposed to the user.

## API surface

All routes require `authenticateJwt` → `requirePermission(...)` → Zod validation. `companyId` always comes from the verified token, never from the request body or params.

**Integrations** — `/api/integrations`

`POST` and `PATCH` accept an optional `allowedOrigins: string[]` — the browser origins permitted to call this application's chat API (Milestone 42). Omitted on create it defaults to `[]`, which permits none; on `PATCH` it **replaces** the stored list rather than merging, because that is the only way to revoke an origin.

| Method | Path | Permission |
|---|---|---|
| POST | `/` | `integration:create` |
| GET | `/` | `integration:view` |
| GET | `/:integrationId` | `integration:view` |
| PATCH | `/:integrationId` | `integration:update` |
| PATCH | `/:integrationId/activate` | `integration:activate` |
| PATCH | `/:integrationId/deactivate` | `integration:deactivate` |
| GET | `/:integrationId/status` | `integration:view` |
| POST | `/:integrationId/test-connection` | `integration:test-connection` |
| POST | `/:integrationId/generate-tools` | `integration:generate-tools` |

**Chat** — `/api/chat`

| Method | Path | Permission |
|---|---|---|
| POST | `/applications/:applicationId/messages` | `chat:conversation:create` |
| GET | `/conversations?applicationId=&page=&limit=` | `chat:conversation:view` |
| GET | `/conversations/:conversationId` | `chat:conversation:view` |
| PATCH | `/conversations/:conversationId` | `chat:conversation:update` |
| PATCH | `/conversations/:conversationId/archive` | `chat:conversation:update` |
| DELETE | `/conversations/:conversationId` | `chat:conversation:delete` |
| GET | `/conversations/:conversationId/messages?page=&limit=` | `chat:conversation:view` |
| GET | `/messages/:messageId` | `chat:conversation:view` |

`POST .../messages` takes `{ message, conversationId? }` — omitting `conversationId` starts a new conversation, supplying it continues that one — and returns `{ conversationId, messageId, message }`. `companyId` and `userId` always come from the JWT and are rejected if sent in the body.

**Analytics** — `/api/analytics`

| Method | Path | Permission |
|---|---|---|
| GET | `/` | `analytics:view` |
| GET | `/:analyticsId` | `analytics:view` |
| GET | `/application/:applicationId?from=&to=&limit=` | `analytics:view` |

**Report Settings** — `/api/report-settings`

| Method | Path | Permission |
|---|---|---|
| POST | `/` | `report-settings:update` |
| GET | `/:applicationId` | `report-settings:view` |
| PATCH | `/:reportSettingId` | `report-settings:update` |

The frozen permission matrix defines no `report-settings:create`, so `POST` reuses the single mutation permission that exists rather than inventing one.

**Reports** — `/api/reports`

| Method | Path | Permission |
|---|---|---|
| GET | `/?page=&limit=&applicationId=&from=&to=` | `report-settings:view` |
| GET | `/:reportId` | `report-settings:view` |

Ordered by `reportDate` descending; expired reports are excluded. Reports are produced by the scheduled pipeline and removed by retention, so there is no create, update or delete endpoint.

`GET /:reportId` returns the PDF as a binary `application/pdf` response and is the **one deliberate exception** to the standard `{success, message, data}` envelope; its error responses still use the envelope. Company ownership is verified against the token before any bytes are read, and a report belonging to another tenant answers 404 rather than 403 — a 403 would confirm the id exists.

No new permission was introduced: `report-settings:view` is the same permission the Milestone 26 delivery-failure notification is addressed to, so whoever is told a report exists is exactly who can fetch it.

`deliveryDestination` is required on `POST` whenever `deliveryChannel` is `WHATSAPP`, and must be a single E.164 phone number. `PATCH` validates its format on the body and its presence against the *merged* document, so a partial update can never leave a WHATSAPP setting with nowhere to deliver.

**Activity Logs** — `/api/activity-logs`

| Method | Path | Permission |
|---|---|---|
| GET | `/?userId=&action=&resource=&from=&to=&page=&limit=` | `activity-log:view` |
| GET | `/:activityLogId` | `activity-log:view` |

Read-only, Super Admin and Admin only. Filters are all optional and combinable. Activity logs are **written** by business operations through an internal port, never by a client, so no write endpoint exists.

**Notifications** — `/api/notifications`

| Method | Path | Permission |
|---|---|---|
| GET | `/?isRead=&page=&limit=` | `notification:view` |
| GET | `/:notificationId` | `notification:view` |
| PATCH | `/:notificationId/read` | `notification:update` |
| PATCH | `/read-all` | `notification:update` |
| DELETE | `/:notificationId` | `notification:delete` |
| DELETE | `/` | `notification:delete` |

Available to **all roles**, but every route is scoped to the caller's own notifications by `companyId` + `userId` from the token — the permission decides *which operation*, ownership decides *whose notifications*. The list response adds `unreadCount` to the standard pagination envelope. Notifications are **written** by business operations through an internal port, so no write endpoint exists.

**Access Control** — `/api/access-control`

| Method | Path | Permission |
|---|---|---|
| POST | `/roles` | `role:create` |
| GET | `/roles?isActive=&page=&limit=` | `role:view` |
| GET | `/roles/:roleId` | `role:view` |
| PATCH | `/roles/:roleId` | `role:update` |
| PATCH | `/roles/:roleId/activate` | `role:activate` |
| PATCH | `/roles/:roleId/deactivate` | `role:deactivate` |
| GET | `/permissions` | `permission:view` |
| GET | `/roles/:roleId/permissions` | `permission:view` |
| PATCH | `/roles/:roleId/permissions` | `permission:update` |

Super Admin only, except `role:view` and `permission:view`, which Admin also holds. `POST /roles` takes `{ roleName, mappedMainRole }` and creates the role active; `isActive` is not accepted in any body, because activation has its own two rows. `PATCH /roles/:roleId/permissions` takes `{ permissions: [...] }` — the role's complete new set, validated against `GET /permissions`. `GET /roles` lists persisted custom roles only: the six predefined roles are code constants with no `aiRoleId`.

The Tool Registry, Tool Execution, and report generation are **internal** — consumed by the AI workflow and the reporting pipeline, with no REST endpoints of their own.

### Health

| Method | Path | Auth | Notes |
|---|---|---|---|
| `GET` | `/health` | **none** | Public. Bypasses both rate-limit layers. Checks no dependency — see [Health endpoint & deployment readiness (Milestone 38)](#health-endpoint--deployment-readiness-milestone-38) |

Mounted at the application root rather than under `/api`: it is an operational endpoint, not part of the customer-facing API surface.

### Error responses

Every failure — including ones raised before a route is reached — uses the frozen Chapter 9 envelope, so a client can always parse a response the same way:

```json
{ "success": false, "message": "Validation failed", "error": { "code": "VALIDATION_ERROR" } }
```

| Situation | Status | Code |
|---|---|---|
| Zod validation failure | 400 | `VALIDATION_ERROR` (with `error.fields`) |
| Malformed JSON body, or a body over the 1 MB limit | 400 | `VALIDATION_ERROR` (with `error.fields.body`) |
| Missing/invalid JWT | 401 | `UNAUTHORIZED` |
| Missing AI permission | 403 | `FORBIDDEN` |
| Unknown resource, or an unmatched route | 404 | `NOT_FOUND` |
| Duplicate resource/state conflict | 409 | `CONFLICT` |
| Rate limit exceeded | 429 | `RATE_LIMITED` |
| Anything unexpected | 500 | `INTERNAL_SERVER_ERROR` |
| Chat turn past its 60-second deadline | 504 | `GATEWAY_TIMEOUT` |

- Request bodies are parsed before routing, so a malformed or oversized body is rejected as a client error rather than surfacing as a server fault. `entity.too.large` is reported as 400 rather than 413, because 413 is not in the frozen status set.
- **429 / `RATE_LIMITED` and 504 / `GATEWAY_TIMEOUT` are the two statuses added since Chapter 9 was frozen** (Milestone 29, decision D1), recorded in `Architecture_Design.excalidraw` before implementation. A 429 carries `Retry-After` plus `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`; the three `RateLimit-*` headers accompany **every** rate-limited response, not only rejections, so a client can pace itself before being blocked. They describe the most constraining rule the request was counted against. `Retry-After` appears on a 429 only, and is never `0`. 504 arrived the same way (Milestone 37, recorded on the canvas before implementation) and is reachable from one endpoint only — the chat send-message route; see [Chat request deadline (Milestone 37)](#chat-request-deadline-milestone-37).
- An unmatched route returns the JSON envelope, never Express's built-in HTML error page. An unmatched path *beneath* a mounted router returns 401 instead, because each router authenticates across its whole mount point — an unauthenticated caller cannot probe which sub-paths exist.

## Project structure

```
src/
├── config/            env validation, JWT config, queue/embedding/WhatsApp/storage config, operational logger, rate-limit policy, Redis connection profiles
├── infrastructure/
│   ├── api-client/    HTTP clients (connection tester, Swagger fetcher, tool executor)
│   ├── crypto/        credential encryption
│   ├── firestore/     Firestore client + repositories
│   ├── llm/           OpenAI client, language model adapter, LangGraph workflow, report narrator
│   ├── queue/         BullMQ queues/workers, report queue adapter
│   ├── redis/         the two Redis connections (queue + cache), tool cache, tool registry, tool vectors, permission cache, rate-limit counter, recipient-observation throttle
│   ├── reports/       Chart.js renderer, PDFKit renderer
│   └── whatsapp/      Meta WhatsApp Cloud API report sender
├── jobs/              report.job.ts, swagger-sync.job.ts — scheduled background work
├── modules/
│   ├── activity-logs/ Audit trail (two read APIs + internal ActivityLogger port)
│   ├── notifications/ Per-user notifications (six REST APIs + internal Notifier and SystemNotifier ports)
│   ├── notification-recipients/ Observed-user directory + recipient resolution (internal only)
│   ├── ai/graph/      LangGraph workflow (domain ports, use case)
│   ├── ai/tools/      Tool Registry + Tool Execution + Hybrid Tool Search
│   ├── ai-permissions/ Permission enforcement (M7) + available-permission and per-role permission APIs (M22)
│   ├── ai-roles/       Custom AI role management + the /api/access-control parent router
│   ├── analytics/
│   ├── chat/          Send message + conversation/ and message/ submodules
│   ├── health/        GET /health — operational, public, no use case (no domain)
│   ├── integrations/
│   ├── report-settings/
│   └── reports/       Report generation (internal)
├── shared/            middleware (logger → rate limit → auth → rate limit → authorize → validation → error), errors, cancellation type
├── app.ts
└── server.ts

firebase.json           deploy target for the index file below
firestore.indexes.json  composite indexes the shipped queries require
```

## Getting started

Requires **Node.js 22+** and **npm 10+**. From this `backend` directory:

```bash
npm install
cp .env.example .env    # Windows: copy .env.example .env
npm run dev
```

The server starts on `http://localhost:3000` unless `PORT` is set.

### Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server with file watching |
| `npm run build` | Compile TypeScript to `dist` |
| `npm start` | Run the compiled server |
| `npm run check` | Type-check without emitting |
| `npm test` | Run the test suite |

### Environment variables

Validated at startup with Zod — the process exits on invalid configuration.

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | no | `development` (default), `test`, or `production` |
| `PORT` | no | Server port; defaults to `5000`, the port `Architecture_Design.excalidraw` puts this process on (the dashboard takes 3000) |
| `ALLOWED_ORIGINS` | no | Comma-separated **platform** browser origins permitted to call this API — the admin dashboard, and demo-host locally. Each entry must be an exact serialized origin (`scheme://host[:port]`, no trailing slash, no path). Unset means an empty list, which permits no browser origin. Widget origins are **not** set here: they live on each integration's own `allowedOrigins` |
| `LOG_LEVEL` | no | Operational log level: `error`, `warn`, `info` (default) or `debug`. JSON Lines on stdout/stderr only — never Firestore, and separate from the `activity_logs` audit trail |
| `FIREBASE_PROJECT_ID` | **yes** | Firebase project for the Admin SDK / Firestore |
| `FIREBASE_STORAGE_BUCKET` | **yes** | Cloud Storage bucket generated PDF reports are written to. A bucket *name*, not a URL. Required rather than opt-in: `Store Report` gates delivery, so an unconfigured deployment could not produce a report at all |
| `REDIS_URL` | **yes** | `redis://` or `rediss://` connection URL |
| `OPENAI_API_KEY` | **yes** | Used by the LangGraph workflow. Never commit a real key |
| `OPENAI_MODEL` | no | Chat completion model; defaults to `gpt-4o-mini` |
| `OPENAI_EMBEDDING_MODEL` | no | Embedding model for Hybrid Tool Search; defaults to `text-embedding-3-small` |
| `OPENAI_EMBEDDING_DIMENSIONS` | no | Embedding vector length; integer 1–3072, defaults to `256` |
| `REPORT_WORKER_CONCURRENCY` | no | Scheduled reports processed at once per worker; integer 1–20, defaults to `1` |
| `SWAGGER_SYNC_WORKER_CONCURRENCY` | no | Scheduled Swagger syncs processed at once per worker; integer 1–20, defaults to `1` |
| `TRUST_PROXY` | no | Express `trust proxy` setting: `true`, `false`, a hop count, or a comma-separated list of trusted addresses/subnets. Unset means Express's own default (`false`). **A deployment behind a proxy or load balancer must set this**, or every request arriving through it shares one pre-auth rate-limit bucket. The rate limits themselves are constants and are not configurable |
| `GOOGLE_APPLICATION_CREDENTIALS` | no | Local service-account JSON path. In production use Application Default Credentials instead |
| `MAIN_APP_JWT_SECRET` | conditional | Required for JWT authentication |
| `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY` | conditional | Base64 32-byte AES-256-GCM key; required by the integrations module |
| `WHATSAPP_ACCESS_TOKEN` | no | Meta WhatsApp Cloud API access token. Without it — or either of the next two — report delivery is disabled and reports are still generated |
| `WHATSAPP_PHONE_NUMBER_ID` | no | Numeric WhatsApp Business phone number id that sends the report |
| `WHATSAPP_TEMPLATE_NAME` | no | Name of the **pre-approved** Meta message template used to deliver the report |
| `WHATSAPP_API_BASE_URL` | no | Graph API base; defaults to `https://graph.facebook.com/v21.0`. Must be https and carry no trailing slash |
| `WHATSAPP_TEMPLATE_LANGUAGE` | no | Template language code such as `en` (the default) or `en_US` |

Generate an encryption key with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## Deployment

This repository ships a **container image** and the configuration checklist that goes with it. It does **not** choose or configure a hosting platform, and it provisions nothing: there is no orchestrator manifest, no compose file and no provider-specific configuration here, by decision. Everything below the image is the operator's to apply.

### Container image (Milestone 38)

```bash
docker build -t ai-business-copilot-backend .
docker run --rm -p 3000:3000 --env-file .env ai-business-copilot-backend
```

`backend/Dockerfile` is a two-stage build on `node:22-slim`. Four of its decisions are load-bearing rather than stylistic:

- **Debian, not Alpine.** `chartjs-node-canvas` pulls in `canvas`, which is native (`prebuild-install -r napi || node-gyp rebuild`). musl has no prebuild and the compile fallback needs a glibc toolchain, so Alpine is not an option. The build stage carries `build-essential` and the `-dev` headers so the fallback can succeed there; the runtime stage carries only the shared libraries — `libcairo2`, `libpango-1.0-0`, `libpangocairo-1.0-0`, `libjpeg62-turbo`, `libgif7`, `librsvg2-2` — and no compiler.
- **Fonts are installed deliberately.** Chart.js text is drawn through canvas → Pango → fontconfig, so without `fontconfig` and `fonts-dejavu-core` the charts render with their titles and axis labels blank. **Both this and a missing library fail invisibly**: `jobs/report.job.ts` reaches the reports module through a runtime `import()`, so a broken `canvas` does not fail startup and `/health` still answers 200 — the first symptom is a scheduled report failing hours later.
- **`CMD ["node", "dist/server.js"]`, never `npm start`.** npm runs the script as a child process and does not forward SIGTERM, so [Milestone 33's ten-second drain](#shutdown-grace-period-milestone-33) and Milestone 34's crash handlers would be unreachable code and every deploy would SIGKILL the container mid-request, leaving BullMQ job locks to expire. Exec form also makes the process PID 1, which is what receives the signal.
- **`HEALTHCHECK` probes `/health` with `node -e`.** Neither curl nor wget exists in a slim image, and installing one purely to check a local endpoint would be a package added for the healthcheck alone; Node 22 has global `fetch`. The probe reads `PORT` rather than assuming 3000.

The image runs as the unprivileged `node` user, sets `NODE_ENV=production` (which is what makes Milestone 34's secret gate bind), and ships production dependencies only. `.dockerignore` keeps `.env`, service-account keys, the host's `node_modules` — whose `canvas` binaries are built for the host platform and would shadow the image's — and `test/` out of the build context.

`test/deployment-readiness.test.ts` pins these properties, and every value in it was verified against a real build rather than taken from documentation: the image was built, `canvas` rendered a real PNG inside it, `fc-match sans` resolved to DejaVu Sans, a chart with text produced measurably more data than one without, and the container reached Docker's own `healthy` state **while Redis was unreachable**.

### What the operator must configure

The image is self-contained; the services it talks to are not. None of the following can be enforced from this repository, and the application cannot serve its purpose until they are in place.

| # | Requirement | Why | Introduced |
|---|---|---|---|
| 1 | **Firestore composite indexes** — deploy `firestore.indexes.json` | Affected listings answer `FAILED_PRECONDITION` without them | M23 (9) + M30 (7) |
| 2 | **Firestore TTL policy** on `reports.expiresAt` | Ships with the index deploy; report retention | M27 |
| 3 | **Cloud Storage lifecycle rule**, 90 days, on the report bucket | The other half of retention; not code | M27 |
| 4 | **`FIREBASE_STORAGE_BUCKET`** set in every environment | `Store Report` is a hard gate; reports cannot be produced without it | M27 |
| 5 | **`TRUST_PROXY`** set behind any proxy or load balancer | The pre-auth rate limit counts against Express's own `request.ip`; unset behind a proxy, every request through it shares one bucket | M29 |
| 6 | **Pre-approved Meta WhatsApp template** + the five `WHATSAPP_*` variables | A scheduled report is always outside WhatsApp's 24-hour free-form window | M26 |
| 7 | **Redis with persistence and `maxmemory-policy noeviction`** | Recommended, not required — see [Redis durability](#redis-durability) | M32 |
| 8 | **More than 10 seconds between SIGTERM and SIGKILL** | Otherwise the drain is pre-empted and shutdown reverts to being cut off mid-flight | M33 |
| 9 | **Application-default credentials** — a mounted service-account key or workload identity | `infrastructure/firestore/client.ts` calls `applicationDefault()` | M3 |
| 10 | **At least one instance always running** | The BullMQ workers are in-process: scaling to zero stops scheduled reports and the six-hourly Swagger sync entirely | M16 / M18 |
| 11 | **`ALLOWED_ORIGINS`** set in any environment serving the dashboard or demo-host in a browser | It must list the permitted **platform** origins. Unset, no browser origin receives CORS permission and the dashboard cannot reach this API at all. **Widget origins are not set here** — they are controlled separately, per integration, through `allowedOrigins` | M42 |

Requirement 11 fails visibly rather than silently: a dashboard that cannot reach its API is obvious on first load. That is the intended trade — the alternative default, an API any website may call, is not visible at all.

Requirement 10 is the one most easily missed on a request-scoped platform. The scheduler is a BullMQ repeat job registered at process start, so an instance that is not running is not scheduling.

Environment variables are documented under [Environment variables](#environment-variables); `MAIN_APP_JWT_SECRET` and `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY` are **required whenever `NODE_ENV=production`** and fail startup by name if absent (M34).

### Firestore composite indexes and the report TTL policy

**Deploy the indexes before serving traffic.** Firestore maintains single-field indexes automatically and can serve an all-equality query by merging them, but a query that combines equality filters with **either** a range filter on a different field **or** an `orderBy` needs a declared composite index — without it Firestore raises `FAILED_PRECONDITION` at request time. These shipped read paths have that shape:

| Endpoint | Query | Since |
|---|---|---|
| `GET /api/analytics/application/:applicationId?from=&to=` | `companyId ==` + `applicationId ==` + `date >=` / `<=` | Milestone 13 |
| `GET /api/activity-logs?userId=&action=&resource=&from=&to=` | `companyId ==` [+ `userId ==`] [+ `action ==`] [+ `resource ==`] + `createdAt >=` / `<=` | Milestone 20 |
| `GET /api/analytics` | `companyId ==` + order by `date`, `createdAt` | Milestone 30 |
| `GET /api/chat/conversations` | `companyId ==` + `userId ==` + `applicationId ==` + `status in` + order by `lastMessageAt`, `conversationId` | Milestone 30 |
| `GET /api/chat/conversations/:conversationId/messages` | `conversationId ==` + `companyId ==` + `userId ==` + order by `createdAt` | Milestone 30 |
| `GET /api/notifications[?isRead=]` | `companyId ==` + `userId ==` [+ `isRead ==`] + order by `createdAt` | Milestone 30 |
| `GET /api/integrations[?status=]` | `companyId ==` [+ `status ==`] + order by `createdAt` | Milestone 30 |

`firestore.indexes.json` declares the **sixteen** indexes these require. Eight are the `activity_logs` ones: the frozen query contract makes all three of its equality filters optional and combinable, and every one of those 2³ combinations can be paired with the date range, so each needs its own index — Milestone 30 added none there, because that query's range field and its ordering field are the same. The remaining eight are one Milestone 23 `analytics` date-range index plus **seven ordering-driven indexes added by Milestone 30**, covering the five collections whose listings it pushed down.

**The seven Milestone 30 indexes must be deployed before those listings serve traffic.** They are new query shapes, so an environment running this code against an index set deployed before Milestone 30 will answer those endpoints with `FAILED_PRECONDITION`.

Index *directions* rest on Firestore's documented ability to scan an index in reverse, not on measurement — no emulator is part of this repository, by decision — so the first deploy is where that assumption is confirmed.

From this `backend` directory:

```bash
npx firebase-tools deploy --only firestore:indexes --project <your-project-id>
```

Index builds run in the background; `GET /api/analytics` and the unfiltered `GET /api/activity-logs` work meanwhile, since neither carries a range filter.

The same file and the same command also deploy Milestone 27's **TTL policy** on `reports.expiresAt` (a `fieldOverrides` entry, not an index). Until it is deployed, expired report metadata is never deleted — the read endpoints still hide it, so this is a storage-cost issue rather than a correctness one.

The set is not maintained by hand. `test/firestore-indexes.test.ts` drives every Firestore repository through every query-issuing method and every reachable filter combination against a recording client, then asserts that each captured query needing a composite index — equality plus a range, or equality plus an ordering — is covered by an index in the file, and that no declared index is unused. Milestone 30 extended it rather than relaxing it: it now records `orderBy`, asserts Firestore's rule that a range field must be ordered first, treats an index and its exact reverse as one index, and carries a guard so the ordering half of the coverage rule cannot pass vacuously.

That pins automatically: any change to the shape of a query the driver already exercises, a removed or altered index, a stale index left behind, and — for the nine repositories whose structural client interface accepts `"=="` only, including Milestone 25's `notification_recipients` — the introduction of a range filter at all, since that requires widening the operator union, which a source scan asserts against. It does **not** pin a *new* query-issuing method or a *new* filter field on `activity_logs` or `analytics`, the two repositories that are already range-capable: the driver enumerates their calls by hand, so extending either one means extending the driver in the same change, or the new query goes uncaptured and its index can be missed.

That TTL policy covers the Firestore *metadata* only. The PDF objects themselves are deleted by a Cloud Storage lifecycle rule, which is bucket configuration and is **not** deployed by the command above.

### Cloud Storage lifecycle rule — report retention

**Required for Milestone 27.** `FIREBASE_STORAGE_BUCKET` must point at a bucket that has a **bucket-level lifecycle rule deleting report PDFs after 90 days**. Nothing in this codebase ever deletes a stored object — there is no cleanup job and no delete call anywhere in `infrastructure/storage/` — so without this rule every generated PDF is kept forever, at cost, long after its metadata has been removed by the Firestore TTL policy and its download endpoint has started answering 404.

This is bucket configuration applied out of band, in the same class as Milestone 26's pre-approved Meta message template. From a shell authenticated against the project:

```bash
cat > lifecycle.json <<'JSON'
{
  "rule": [
    {
      "action": { "type": "Delete" },
      "condition": { "age": 90, "matchesPrefix": ["reports/"] }
    }
  ]
}
JSON

gcloud storage buckets update gs://<your-bucket> --lifecycle-file=lifecycle.json
```

`matchesPrefix` scopes the rule to the `reports/` prefix that `storagePath` always uses, so a bucket shared with other application data is unaffected. Verify it with:

```bash
gcloud storage buckets describe gs://<your-bucket> --format="value(lifecycle)"
```

Two notes on the 90 days:

- The two halves of retention are measured differently. `condition.age` counts from the *object's* creation, and an idempotent retry rewrites the object — so a retried report's bytes can outlive its metadata by however long elapsed between the attempts, since `reports.expiresAt` is derived from the preserved `createdAt` and does not reset. The divergence is minutes, and it errs toward keeping bytes slightly longer than the record, never the reverse.
- Lifecycle deletion is asynchronous and Google documents it as taking up to 24 hours. That is expected, and harmless: `GET /api/reports/:reportId` already answers 404 for an expired report before it reads storage at all, and `download()` treats a missing object as a 404 rather than an error.

### Shutdown grace period (Milestone 33)

The application gives itself **10 seconds** (`SHUTDOWN_DEADLINE_MS` in `src/shutdown.ts`) to drain after SIGTERM or SIGINT: idle connections are released immediately, the BullMQ workers and the HTTP server drain in parallel, and anything still connected at the deadline is force-closed with a non-zero exit and an `error` log line.

**The platform that runs this must allow more than 10 seconds between SIGTERM and SIGKILL**, or the deadline is pre-empted and shutdown reverts to being cut off mid-flight — the very behaviour the milestone removes.

This repository deliberately **defines no deployment platform**: there is no container image, orchestrator manifest or process-supervisor unit here, and none is invented. Whatever eventually runs the process must supply that grace period, and the requirement is stated in those terms rather than as a specific setting. Note only that common defaults differ widely, so this cannot be assumed — some platforms allow tens of seconds out of the box, others allow ten or fewer and must be raised explicitly.

Nothing else about this milestone is configurable: no environment variable is added, and none of the seven limits it introduces is tunable per deployment. They are architecture, in the same sense as the Milestone 29 rate limits and the Milestone 24 search constants — a resource bound an operator can turn off is not a bound.

One operational consequence is worth stating plainly, in the shape of Milestone 31's `http://` note: **a customer whose Swagger document exceeds 5 MB, or whose API returns more than 2 MB in one tool call, will now fail where it previously succeeded.** The failure is a clean, stable error rather than a degraded process, but it is a behaviour change for that customer.

### Redis durability

**Recommended, not required — configuration only, applied out of band.** Redis should run with persistence enabled and `maxmemory-policy noeviction`.

Two things live in Redis that nothing else holds a copy of: the generated tool set under `tools:<applicationId>` (no TTL, by design — frozen rule 13 forbids regenerating tools merely because a server restarted) and BullMQ's queues, job ids and repeat schedules. An eviction policy that can drop arbitrary keys can take either of them.

Milestone 32 makes the first survivable: the six-hourly Swagger sync now notices that the tool set is gone and rebuilds it from the unchanged document, so the worst case is one cycle of degraded chat for the affected application rather than a permanent outage. That is a recovery, not a licence — a Redis that evicts will keep dropping the key, and each rebuild costs an outbound Swagger download plus an embedding batch per affected tenant.

The second is not covered and is worth knowing about: BullMQ's repeat schedules are registered at process start (`upsertJobScheduler`), so a `FLUSHALL` or an eviction that reaches them stops the report and Swagger-sync schedulers until the process restarts. Nothing in this repository re-asserts them, and while they are gone the Milestone 32 recovery cannot run either, because it rides on that cycle.

```bash
redis-cli config get maxmemory-policy   # want: noeviction
redis-cli config get appendonly         # want: yes (or an RDB policy you trust)
```

Milestone 36 changes nothing here. It opens a second *connection* to this same server — one keyspace, one `REDIS_URL`, nothing further to provision — and it concerns what happens while Redis is **unreachable**, not what Redis keeps. What it does change is the shape of that outage: the API now answers, degraded, instead of stalling on every request, and a background job that reaches the tool registry or tool cache in that window fails and retries rather than hanging on to a worker slot. See [Redis connection profiles (Milestone 36)](#redis-connection-profiles-milestone-36).

## Testing

```bash
npm test
```

Uses the built-in Node test runner via `tsx`. **1757 tests, all passing** as of Milestone 40.

No test imports `config/env.ts` or a real OpenAI, Firestore, LangGraph, or BullMQ client — the scheduler and worker are tested with an injected clock and a fake queue, so no Redis server is needed. Redis has one deliberate exception since Milestone 36: `redis-client-reliability.test.ts` drives a **real ioredis client** against a TCP port it has proven closed, because the defect that milestone closed is invisible to a fake — a stand-in rejects whenever a test tells it to, which is exactly the behaviour the real client did not have. No Redis server is involved there either. Infrastructure classes take their client as a constructor parameter typed against a narrow local structural interface, so fakes can be injected without the real SDK. HTTP adapters are tested against a local `node:http` server rather than a network mock. Chart and PDF rendering are the exception: those tests exercise the real chartjs-node-canvas and PDFKit, asserting on actual PNG bytes and on text decoded from the generated PDF.

`npm run check` type-checks `src/` only (per `tsconfig.json`); the test files are type-checked by `tsx` when the suite runs.

### Cross-cutting and integration tests

These suites verify that the real modules fit together, rather than testing each seam with a fake on both sides. They need no emulator, no external service and no credentials.

| Suite | Boundary verified |
|---|---|
| `firestore-indexes.test.ts` | Every Firestore repository against a recording client: each captured query needing a composite index — equality plus a range, or equality plus an ordering — is covered by an index in `firestore.indexes.json`, no declared index is unused, a range-filtered query orders by its range field first, and only the analytics and activity-log repositories can issue a range filter at all |
| `outbound-policy.test.ts` | The Milestone 31 destination policy: schemes, every blocked IPv4 and IPv6 category individually, near-misses of the private ranges still allowed, IPv4-mapped/compatible/NAT64 forms, both integration DTOs, a hostname resolving to loopback refused at connect time by the real guarded client, redirect refusal over a real 302, all three outbound clients and the Swagger sync path, client-safe messages asserted free of transport detail, and an operational log line carrying no URL, host or address |
| `response-size-limits.test.ts` | The Milestone 33 outbound caps over real sockets: a body exactly at the cap accepted and one byte past it refused, the count running across chunks rather than per chunk, a refused chunk never retained, a chunked response with no declared length still capped, each of the three clients surfacing the overrun as its own stable message with no URL or credential in it, an over-cap response classified non-retryable without becoming a Milestone 31 policy refusal, and the three cap values pinned in the order their rationales describe |
| `prompt-payload.test.ts` | The Milestone 33 prompt bound: the constant checked against the arithmetic that justifies it, whole rows dropped in order with the omission count reconciling, an object keeping its shape while its largest array is shortened so small sections are not starved, a fallback preview for values with nothing structural to drop, and every truncation outcome asserted to still parse and still fit — then end to end, that chat and report prompts carry `toolResultsTruncated`/`dataTruncated` and that all three system prompts explain the flag |
| `report-render-limit.test.ts` | The Milestone 35 rendering bound: the threshold pinned and checked against a year of daily points, a section exactly at the limit still rendering and one row past it refused with **no `rows` field at all**, all three rendering-bound sections refused past the limit, Top 5 Products still ranking a 50 000-product catalogue because the bound is on what renders, only the oversized section lost while the rest of the report continues, and a pre-existing UNAVAILABLE cause never relabelled as the limit |
| `redis-client-reliability.test.ts` | The Milestone 36 connection split, against a real ioredis client and a provably closed port: the queue profile's option keys and values unchanged, the cache profile differing in exactly `maxRetriesPerRequest` and `commandTimeout` and identical otherwise, reconnection never abandoned on either, **a cache-profile command rejecting in ~100 ms where the same command on the queue profile is still pending at the 2 s mark** — the defect itself — and then both fail-open paths genuinely reached: `preAuthRateLimit` answering 200 with no `RateLimit-*` headers and its `warn` line emitted, and `CachedPermissionRepository` falling through to the wrapped repository exactly once. Plus a source scan pinning `queueRedis` to its two files, since nothing at runtime would notice a new call site choosing wrongly |
| `notification-redirect-path.test.ts` | The Milestone 40 destination rule: an absent field stored as `null` and indistinguishable from an explicit one, the field always present on the document, a supplied path stored verbatim, `/reports` asserted to be a frontend route rather than an API one, and a system notification forwarding one destination to every resolved recipient — plus the real `GenerateReportUseCase` trigger asserted end to end in `generate-report.usecase.test.ts` |
| `queue-error-logging.test.ts` | The Milestone 39 fix against a **real** `bullmq` `Queue` over a real ioredis connection and a provably closed port: an unguarded queue reaching BullMQ's raw `console.error` (the defect, asserted rather than assumed), a listener taking that to **zero** while the errors are still genuinely delivered, and the production listener's shape emitting at most two lines over a three-second outage — each parsed as JSON and checked for `severity`, `queueName`, `errorMessage` and the absence of a stack. Plus the throttle as a pure unit (first-immediately, repeats held and counted, a *different* message never hidden behind the one being throttled, bounded key set evicting oldest-first), a structural assertion that all four queues are wrapped, that production code intercepts no `console`, and that M36's two profiles are unchanged |
| `health.routes.test.ts` | The Milestone 38 endpoint against the **real** `app.ts`, because everything it promises is a property of its position in the real chain: 200 in the frozen envelope, public with a garbage token ignored rather than rejected, **answering while the rate-limit counter throws on every call** with the counter proven never to have been reached and not even the M29 fail-open path running, still logged and still carrying an `X-Request-Id`, and exactly one route — no other method and no `/healthz`, `/readyz` or `/api/health` |
| `deployment-readiness.test.ts` | The Milestone 38 image's contract with the milestones it carries, none of which a successful `docker build` would catch: `.dockerignore` excluding `.env`, service-account keys and the host's `node_modules`; **exec-form `CMD ["node", …]` rather than `npm start`**, without which M33's drain and M34's crash handlers are unreachable; non-root before `CMD`; every `canvas` runtime library and both font packages present in the runtime stage; no compiler or `npm install` in it; and a healthcheck that follows `PORT` and installs no HTTP client. Every pinned value was verified against a real build |
| `chat-request-deadline.test.ts` | The Milestone 37 deadline, with the timeout injected but **cancellation never faked**: the 60 s constant pinned against the OpenAI and tool budgets it must clear, a turn past the deadline observing an aborted signal and its in-flight work actually rejecting, the 504 `GATEWAY_TIMEOUT` envelope end to end through the real `errorMiddleware`, the AI message stored FAILED with the conversation touched before the error is thrown, the signal reaching the OpenAI call *inside* a LangGraph node rather than stopping at the node boundary, a cancelled node rejecting instead of degrading into `FALLBACK_RESPONSE_MESSAGE`, a real `node:http` server confirming its socket was cut mid-response (`writableEnded === false`) and the cancelled request not retried, a normal turn never firing its deadline, and the M33/M31 budgets plus an uncancelled tool call's full three attempts unchanged |
| `conversation-touch.test.ts` | The Milestone 35 narrow write: `touch` changing only `lastMessageAt`/`updatedAt` against the Firestore fake, refusing to resurrect a missing conversation, and — through the real `SendChatMessageUseCase` — a rename landing *during* the workflow surviving the turn, where the previous full-document write silently reverted it |
| `secrets.config.test.ts` | The Milestone 34 production-secret rule without importing `config/env.ts`: each secret required in production on its own, both reported together rather than one per restart, present-but-blank treated as missing, development and test unaffected, messages naming the variable and never a value, and the unconditional 32-byte key rule preserved |
| `shutdown.test.ts` | The Milestone 33 shutdown routine through an injected server and exit: a clean drain exiting zero with the deadline cancelled and not firing afterwards, idle connections closed synchronously on the signal, **both queue stoppers completing while HTTP draining never does**, the deadline force-closing and exiting non-zero with an `error` log, a rejecting stopper logged without changing a clean exit code, a failed close exiting non-zero, a second signal ignored, and a bare `close`-only server still shutting down. Milestone 34 adds the crash cases over the same seam: a crash draining like a signal, exiting non-zero even after a clean drain, a crash during an in-progress signal shutdown still forcing exit 1 without starting a second drain, the deadline still respected rather than exiting at once, and a non-Error rejection reason logged without throwing |
| `firestore-pushdown.test.ts` | What the result-level suites cannot see: a page materialises only its own documents rather than everything behind it, `total` and `unreadCount` come back correct and independent, ties break on the document id, the D5 mixed-direction conversation ordering holds, a soft-deleted conversation is excluded by Firestore rather than after the fact, and a document missing its ordering field is omitted rather than crashing the listing |
| `app.routes.test.ts` | The real `app.ts` and the real route files: the mounted method+path set is exactly the frozen API surface, each route is `requirePermission → validateRequest → controller` beneath a router-level `authenticateJwt → postAuthRateLimit → observeNotificationRecipient`, the operational logger and pre-auth rate limiter are the first two middleware ahead of `express.json`, and every route answers the standard 401 envelope unauthenticated |
| `rate-limit.policy.test.ts` | The pure policy: the six frozen limits, the three identities, endpoint rules added on top of the general ones, near-miss paths that must not match, fixed-window key and reset arithmetic, and `TRUST_PROXY` parsing |
| `rate-limit.repository.test.ts` | The Redis fixed-window counter: counting within a window, a new key per window, `INCR` before `EXPIRE`, the TTL re-armed on every hit, and failures propagating rather than being swallowed |
| `rateLimit.middleware.test.ts` | Both layers over a real HTTP server through the real `errorMiddleware`: the 101st IP request, the 61st user request, the 301st company request across six users none of whom exceed their own limit, endpoint limits proven additive, the 429 envelope/headers/`X-Request-Id`, window rollover on an injected clock, fail-open, cross-tenant isolation, and that a shed request never reaches a permission lookup |
| `rate-limit-routes.test.ts` | The M29 drift pins: each endpoint rule still points at a real mounted route and its pattern matches a concrete URL, no job or queue module imports the middleware (the BullMQ exemption), and every authenticated router mounts the post-auth limiter |
| `chat-flow.integration.test.ts` | HTTP → chat use case → integration lookup → LangGraph → Tool Registry → tool execution → customer API → response generation/validation |
| `chat-persistence.integration.test.ts` | HTTP → chat use case → real Firestore conversation/message repositories → LangGraph → persisted AI reply → read back through the conversation and message REST APIs; multi-turn context, ownership isolation, archive, soft delete and failure handling |
| `report-flow.integration.test.ts` | Report settings → tool mapping → tool execution → normalization → real charts → real PDF → analytics snapshot → **read back through the M13 read use cases** |
| `scheduled-report-flow.integration.test.ts` | Scheduler → `BullMqReportQueue` → queue → worker processor → `RunReportJobUseCase` → `GenerateReportUseCase` |
| `report-delivery-flow.integration.test.ts` | The real M15 stack → real PDFKit → real `WhatsAppCloudReportSender` against a real local provider → on failure, real M25 recipient resolution → real notification documents read back through the M21 list API; proves the PDF genuinely reaches the provider, that business data never leaves in the message payload, that a provider outage costs the delivery but not the analytics snapshot, that the failure notification is tenant-scoped and carries no phone number or credential, and that an unconfigured deployment still generates reports and notifies nobody |
| `swagger-sync-flow.integration.test.ts` | Scan (cross-tenant) → `BullMqSwaggerSyncQueue` → worker processor → `RunSwaggerSyncJobUseCase` → `SwaggerSyncUseCase` → real Firestore repository + real `HttpSwaggerFetcher` against a real local Swagger host → Redis tool set, read back through the real Tool Registry repository. Milestone 32 adds the recovery half over the same stack, with `tools:<applicationId>` genuinely deleted from the shared Redis fake: the next cycle restores the identical set with identical tool IDs, re-indexes its vectors through the existing pipeline indexer, touches no other tenant's key, restores once under the existing job-id deduplication, leaves the integration ACTIVE when the Redis read *fails* rather than misses, and leaves a legitimately zero-tool Swagger UNCHANGED cycle after cycle |
| `activity-log-triggers.integration.test.ts` | Real integration, report-settings and report use cases → `RecordActivityUseCase` → real Firestore activity-log repository → read back through the real list/get use cases; proves each of the six triggers fires, that nothing sensitive reaches the audit document, and that a failing audit write leaves the business write persisted |
| `notification-triggers.integration.test.ts` | Real create-integration and generate-tools use cases (the latter over the real Swagger pipeline) → `CreateNotificationUseCase` → real Firestore notification repository → read back through the real list/get/mark/delete use cases; proves both triggers notify the acting user, that a rejected business rule or failed generation writes nothing, that ownership isolates users in both directions, and that a failing notification write leaves the business write persisted |
| `recipient-resolution-flow.integration.test.ts` | Real observation middleware → `RecordNotificationRecipientUseCase` → real Firestore recipient repository → `ResolveNotificationRecipientsUseCase` → the **untouched** Milestone 7 `CheckPermissionUseCase`/`CachedPermissionRepository`/`FirestorePermissionRepository` → `NotifySystemRecipientsUseCase` → `CreateNotificationUseCase` → read back through the real notification list/get/mark/delete use cases; proves the audience follows the frozen permission matrix and a company's own custom roles, that fan-out produces ordinary user-owned documents, that a promotion joins the audience on the next request, that observation is throttled, that tenants are isolated in both directions, and that a Redis outage stops the directory refreshing without stopping resolution |
| `hybrid-tool-search.integration.test.ts` | Real `SwaggerToolPipeline` → real Redis tool cache **and** real vector indexing → real Tool Registry → real `SearchToolsUseCase` → real `LangGraphAiWorkflow`; proves generation writes both keys, that OpenAI Tool Selection receives at most 8 candidates from a 60-tool registry, that tools and vectors never cross applications, that regeneration drops vectors for removed operations while surviving tools keep theirs, that an unavailable embedding service still leaves a working chat, and that a pre-Milestone-24 tool set is backfilled without the discovering turn ever waiting for it |
| `access-control-flow.integration.test.ts` | HTTP → real Access Control controllers and use cases → real Firestore `ai_roles`/`ai_permissions` repositories → real `RedisPermissionCacheInvalidator`, then a protected route behind the real `requirePermission` → `CheckPermissionUseCase` → `CachedPermissionRepository` → the untouched Milestone 7 `FirestorePermissionRepository`; proves a role created and granted through the API is authorized on the *next* request, that revoking, deactivating and remapping take effect immediately, that the predefined roles still resolve from the frozen matrix and cannot be shadowed, and that roles and permissions are isolated between companies in both directions |

`openai.config.test.ts` is the Milestone 33 drift pin for the OpenAI call budget: it constructs a real `OpenAI` client to prove the SDK still honours `timeout` and `maxRetries` under those names and that its own default is still the looser of the two, without ever issuing a request or importing `config/env.ts`.

Only the true outer edges are stood in for, each for a reason that is not the code under test: **OpenAI** (cannot be called from a test — the language model and report narrator are scripted fakes behind their ports), **Redis and Firestore** (in-memory fakes behind the repositories' own narrow structural interfaces — the repository implementations themselves are real; Milestone 36 adds the one place a Redis fake cannot serve, where a real ioredis client is pointed at a closed port because the *client's own* failure behaviour is the thing under test), **BullMQ** (a fake implementing its narrow client interface), the **customer API** (a real local `node:http` server, so outbound requests, headers and retries genuinely happen — reached through an injected loopback transport, because Milestone 31's policy forbids plaintext loopback and the three outbound clients default to the guarded client instead), and the **WhatsApp provider** (the same — a real local server, so the multipart upload, the Authorization header, the retries and the backoff schedule are exercised for real; no WhatsApp credentials and no outbound network are ever involved). Shared fakes and fixtures live in `test/helpers/`, which the `*.test.ts` glob does not pick up.

Because authentication is the first middleware on every router, the route-level tests exercise the genuine route files without ever reaching a composition root — so they need no environment configuration at all.

## External dependencies

Work that is specified, understood and deliberately **not** implemented, because it depends on a contract this repository does not own. These are not backlog items to be picked up unilaterally; each needs a decision from outside first.

### JWT `issuer` / `audience` validation

`shared/middleware/auth.middleware.ts` verifies a main-application JWT's **signature** and **expiry**, and validates its identity claims. It does **not** validate `iss` or `aud`, because **the main application has not defined those values**.

- **Consequence today:** any token signed with the same `MAIN_APP_JWT_SECRET` — by another service, or by the same service in a different environment sharing the secret — is accepted as a Copilot identity. This is a blast-radius and defence-in-depth concern rather than a remote hole: it requires already holding the shared secret.
- **What is required later:** once the main application defines `iss` and `aud`, `jwtVerify` should be given `{ issuer, audience }` alongside the existing checks, so a token minted for a different service or environment is rejected on its claims rather than accepted on its signature.
- **Deliberately not done:** no placeholder, default or example value is hardcoded anywhere. A guessed `issuer` would either reject every real token or validate nothing, and either would be worse than the honest absence recorded here.

This is tracked as an external dependency rather than a defect precisely so it is not silently "fixed" with invented values.

## Roadmap

Milestones 1–40 are complete. With Access Control (M22) implemented, **every API table in the frozen architecture has a working implementation**; with the composite indexes (M23) those APIs can serve their full query contracts against real Firestore; with Hybrid Tool Search (M24) every node of the frozen LangGraph workflow diagram is implemented in substance rather than standing in for itself; with Notification Recipient Resolution (M25) every deferred `Create Activity Log` and `Create Notification` node became addressable; with WhatsApp Report Delivery (M26) **every row of the notification trigger table now fires**; with Report Storage & Retention (M27) **every node of the frozen Report Generation Flow is implemented** and a generated report survives its own delivery; with Structured Operational Logging (M28) every unexpected failure is diagnosable through a correlation id the client is handed on every response; with Rate Limiting & Abuse Protection (M29) **no single caller, tenant or unauthenticated source can drive the Copilot's OpenAI spend or a customer's own API without bound**; with Firestore Query Pushdown (M30) **a page of a listing no longer costs a read of everything behind it**; with Outbound SSRF Protection (M31) **no customer-supplied URL can turn the Copilot into a probe of its own infrastructure**; and with Tool Registry Durability & Recovery (M32) **a tool set lost from the Redis cache rebuilds itself within one sync cycle** instead of leaving an application permanently and silently without tools; and with Resource Bounds on the AI & Outbound Path (M33) **no single tenant can exhaust this process's memory, an OpenAI context window, or a deployment's shutdown window** — a customer-controlled response can no longer grow until the container dies, an oversized tool result is truncated with the model told it is looking at part of the data rather than silently collapsing the turn, the OpenAI timeout and retry budget are the project's decision instead of a vendor default, and shutdown always terminates within ten seconds instead of waiting on a request that may never finish; and with Crash Safety & Production Secret Validation (M34) **a process that dies unexpectedly drains through that same shutdown instead of skipping it, and a deployment missing either production secret fails at startup rather than booting healthy and rejecting every request it exists to serve; and with Report Rendering Bound & Narrow Conversation Writes (M35) **the last unbounded resource on the report path is closed without ever misrepresenting the business, and a chat turn can no longer silently revert a conversation change made while it was running**; and with Redis Client Reliability (M36) **a Redis outage degrades the API instead of hanging it** — the fail-open policies M7 and M29 had already decided, documented and tested were unreachable behind a client that could never reject a command, and separating BullMQ's connection from the request path's is what makes them run; and with the Chat Request Deadline (M37) **a chat turn is bounded at sixty seconds and genuinely cancelled at it** rather than running for minutes with nothing able to stop it — the signal reaches the OpenAI calls, the query embedding and the outbound tool request, and a cancelled turn fails honestly through the existing FAILED path instead of degrading into a 200; and with Deployment Readiness & Health Endpoint (M38) **the application can finally be probed and shipped** — a public `/health` that reports this process rather than its dependencies, and a container image whose four load-bearing decisions keep M33's drain, M34's crash handlers and the report renderer's native dependencies working in production; and with BullMQ Queue Error Logging (M39) **a Redis outage no longer floods stderr with raw stack dumps** — the last place in the process where output escaped M28's JSON Lines rule, closed by a listener and a throttle rather than by touching BullMQ; and with Header Sanitisation & Notification Destinations (M40) **a user-influenced value can no longer reach an outbound header uninspected, and the one notification the architecture gives a destination now carries it**. The next milestone is not yet defined; the remaining architecture features are listed below, and each is blocked on a decision the architecture does not currently supply rather than on effort.

**Not yet implemented** (documented in the frozen architecture, scheduled for later milestones):

- **Per-company WhatsApp credentials** — delivery uses one platform-level WhatsApp Business Account for every tenant. The architecture defines no per-company provider configuration, no collection to hold it and no API to manage it
- **WebSocket / streaming chat** — the architecture defines only the technology choice and two directory names; no connection, authentication, event schema or reconnect contract exists, and token streaming would conflict with the frozen post-hoc Response Validation retry rule
- `MULTI_TOOL` intent — reserved for version 2
- The activity-log trigger table's optional per-chat-turn rows ("User Sent Message", "AI Generated Response"), which fire on every turn and would double the Firestore writes per message
- **Notification preferences and `redirectPath`** — who wants which notification, and where clicking one leads. Neither is defined anywhere in the architecture: there is no preferences collection or API, and no frontend route map the backend could populate `redirectPath` from
- **Re-sending or regenerating a stored report** — a report can now be re-read, but there is no endpoint that re-delivers one or forces a regeneration; the architecture defines neither, and both carry idempotency questions of their own
- **Deployment/infrastructure gaps** — the Firestore composite indexes were closed by Milestone 23 (`firebase.json` + `firestore.indexes.json`, see [Deployment](#deployment)); they still have to be *deployed* to each environment. Milestone 26 adds five optional `WHATSAPP_*` variables and a **pre-approved Meta message template**, which has to be registered and approved out-of-band before delivery can succeed in any environment. Milestone 27 adds a required `FIREBASE_STORAGE_BUCKET`, a Firestore TTL policy that ships with the index deploy, and a **90-day Cloud Storage lifecycle rule** that has to be configured on the bucket out of band. Milestone 29 adds `TRUST_PROXY`, optional but **required in any environment behind a proxy or load balancer**: the pre-auth layer counts against Express's own `request.ip`, and left unset behind a proxy every request arriving through it shares one bucket. Remaining: the architecture's directory tree names `config/swagger.ts`, `config/constants.ts` and `shared/middleware/tenant.middleware.ts`, none of which has defined behaviour or has been built — `config/logger.ts` and `logger.middleware.ts` were built in Milestone 28, and `rateLimit.middleware.ts` in Milestone 29. Milestone 30 adds a deployment step of its own: **its seven new composite indexes must be deployed before the affected listings serve traffic**, or Firestore answers them with `FAILED_PRECONDITION`. Two limits of that milestone remain by decision rather than oversight: deep offset pages still bill the reads they skip, so the fix is to page 1 and the shallow pages that matter rather than to arbitrary depth; and the `reports` and `ai_roles` listings still sort and paginate in memory — `reports` because Firestore cannot order by `reportDate` while range-filtering `expiresAt`, and `ai_roles` because the dataset does not justify it. Index-direction behaviour also rests on documented Firestore reverse-scan semantics rather than on emulator measurement. Milestone 31 adds no environment variable and no deployment step, but it does have an operational consequence: **existing integrations using `http://` must be re-registered with an `https://` URL before they work again**. Milestone 32 adds no variable and no required step either, but it does add a **recommendation**: Redis should run with persistence and `maxmemory-policy noeviction` (see [Redis durability](#redis-durability)). It makes a lost tool set recoverable rather than free — and it does **not** cover BullMQ's own repeat schedules, which are registered at process start, so a Redis flush still stops the report and Swagger-sync schedulers until the process restarts. Milestone 33 adds no variable either, but it does add a **platform requirement**: the process gives itself ten seconds to drain, so whatever eventually runs it must allow more than ten seconds between SIGTERM and SIGKILL — this repository defines no container, orchestrator or supervisor configuration and deliberately does not invent one (see [Shutdown grace period](#shutdown-grace-period-milestone-33)). Its operational consequence is a behaviour change for outsized customers: a Swagger document over 5 MB, or a single tool response over 2 MB, now fails cleanly where it previously succeeded. Milestone 34 adds no variable and no new step, but it does make two existing ones **enforced rather than assumed**: `MAIN_APP_JWT_SECRET` and `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY` are now required whenever `NODE_ENV=production`, so a production deployment missing either fails at startup with the variable named instead of answering 401 or 500 on every request. Milestone 36 adds no variable, no step and no new Redis: its two connection profiles share one `REDIS_URL`, one keyspace and one server, and the Milestone 32 durability recommendation is unchanged. Its operational consequence is the intended one — **during a Redis outage the API answers, degraded, where it previously stopped answering at all**, and a background job reaching the tool registry or tool cache in that window fails and retries under its existing `attempts: 3` instead of holding a worker slot until its lock expires (see [Redis connection profiles (Milestone 36)](#redis-connection-profiles-milestone-36)). Milestone 37 adds no variable and no step either; its operational consequence is a behaviour change for the slowest turns — **a chat request that would previously have run for minutes now fails at sixty seconds with 504 `GATEWAY_TIMEOUT`**, leaving a FAILED AI message in the conversation exactly as any other failed turn does. Milestone 38 changes the shape of this list rather than adding to it: the requirements above are unchanged, but they are now collected as an operator checklist beside a container image that makes several of them enforceable, and the repository ships a `Dockerfile` where it previously shipped none. It still defines no hosting platform
