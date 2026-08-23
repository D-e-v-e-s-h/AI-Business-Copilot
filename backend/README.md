# AI Business Copilot — Backend

A generic AI layer that plugs into a customer's existing business application. The Copilot learns that application's APIs from its Swagger/OpenAPI specification, generates reusable tools, and lets users ask business questions in natural language through a chatbot — answering them by calling the customer's own APIs and turning the results into human-friendly responses.

The Copilot **does not replace the customer's authentication**. The main application authenticates the user and issues the token; the Copilot verifies it and enforces its own AI permission layer on top.

Implemented through **Milestone 15 — Reports**. See `PROJECT_CONTEXT.md` (chapters 1–9 are frozen) and `Architecture_Design.excalidraw` in the repository root for the authoritative design; the Excalidraw file takes priority where the two disagree.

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
Copilot API  ── JWT auth → RBAC → Zod validation
        ↓
LangGraph AI Workflow  (intent analysis → tool selection → parameter extraction/validation)
        ↓
Tool Registry (Redis)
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

## Implemented modules (M1–M15)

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
| **Tool Registry** | 10 | Application-scoped register/list/get/search/remove over Redis; internal (no REST API) |
| **LangGraph AI workflow** | 11 | Intent analysis → tool search → OpenAI tool selection → parameter extraction/validation → response generation/validation |
| **Chat API** | 12 | `POST /api/chat/applications/:applicationId/messages` |
| **Analytics** | 13 | Read-only access to pre-calculated analytics documents |
| **Tool Execution** | 14 | Executes a selected tool against the customer's API and feeds the result back into the workflow |
| **Report Settings** | 15 | Owner-configurable report schedule, sections, `sectionToolMapping` and `sectionFieldMapping` |
| **Reports** | 15 | On-demand analytical PDF report: tools → normalization → charts → AI narratives → PDF → analytics snapshot |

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
- A section that is unselected, unmapped, mapped to another application's tool, unreachable, or unnormalizable renders as **"No data available"** — never a guess. One unreadable row fails its whole section rather than being silently dropped.
- Tool execution reuses Milestone 14 unchanged through narrow ports; no HTTP, credential, retry, or tenant logic is duplicated.
- OpenAI receives **only normalized rows** when writing the Business Summary and Recommendations — never tool identifiers, endpoints, credentials, or execution-error text.
- The analytics snapshot keeps the frozen `metrics: {key, label, value}[]` shape by storing scalar roll-ups; full per-section detail lives in the PDF. It is **idempotent per application + date**, so re-running generation updates that day's document instead of creating a duplicate.
- The four sections are fetched **concurrently** and are failure-isolated: a failing tool, a failed chart render, or an unavailable OpenAI degrades only its own part of the report.
- The report date is validated as a real calendar date (`YYYY-MM-DD`) by a pure domain service before any tool call or persistence.

Report generation is **internal** (no REST endpoint or permission is defined for it) and returns the PDF as a buffer. Scheduling and WhatsApp delivery are later milestones.

### Tool Execution (Milestone 14)

`ExecuteToolUseCase` runs the security chain before any request is made:

```
Validate tool + application  →  Resolve Integration (tenant-scoped)
      →  Verify Integration is ACTIVE  →  Validate required parameters
      →  Tool Executor  →  Main Application API
```

- Application-scoped tool resolution — a tool is never resolved across applications, and the owning integration must belong to the caller's company.
- Required parameters are validated first; missing business-critical values cause the workflow to **ask the user rather than guess**.
- Parameters are placed according to the generated OpenAPI metadata (`path`, `query`, `header`, `cookie`, and the synthetic `body`). Credential header names are reserved case-insensitively, so a tool-supplied header can never override, duplicate, or bypass the integration's credentials.
- The abstraction lives in `modules/ai/tools/` (not under `ai/graph/`) and has no LangGraph dependency, so it is reusable by both the chat workflow and the planned Reports module.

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

The Tool Registry, Tool Execution, and report generation are **internal** — consumed by the AI workflow and the reporting pipeline, with no REST endpoints of their own.

## Project structure

```
src/
├── config/            env validation, JWT config
├── infrastructure/
│   ├── api-client/    HTTP clients (connection tester, Swagger fetcher, tool executor)
│   ├── crypto/        credential encryption
│   ├── firestore/     Firestore client + repositories
│   ├── llm/           OpenAI client, language model adapter, LangGraph workflow, report narrator
│   ├── redis/         Redis client, tool cache, tool registry, permission cache
│   └── reports/       Chart.js renderer, PDFKit renderer
├── modules/
│   ├── ai/graph/      LangGraph workflow (domain ports, use case)
│   ├── ai/tools/      Tool Registry + Tool Execution
│   ├── ai-permissions/
│   ├── analytics/
│   ├── chat/
│   ├── integrations/
│   ├── report-settings/
│   └── reports/       Report generation (internal)
├── shared/            middleware, errors
├── app.ts
└── server.ts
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
| `PORT` | no | Server port; defaults to `3000` |
| `FIREBASE_PROJECT_ID` | **yes** | Firebase project for the Admin SDK / Firestore |
| `REDIS_URL` | **yes** | `redis://` or `rediss://` connection URL |
| `OPENAI_API_KEY` | **yes** | Used by the LangGraph workflow. Never commit a real key |
| `OPENAI_MODEL` | no | Chat completion model; defaults to `gpt-4o-mini` |
| `GOOGLE_APPLICATION_CREDENTIALS` | no | Local service-account JSON path. In production use Application Default Credentials instead |
| `MAIN_APP_JWT_SECRET` | conditional | Required for JWT authentication |
| `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY` | conditional | Base64 32-byte AES-256-GCM key; required by the integrations module |

Generate an encryption key with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## Testing

```bash
npm test
```

Uses the built-in Node test runner via `tsx`. **431 tests, all passing** as of Milestone 15.

No test imports `config/env.ts` or a real OpenAI, Firestore, Redis, or LangGraph client. Infrastructure classes take their client as a constructor parameter typed against a narrow local structural interface, so fakes can be injected without the real SDK. HTTP adapters are tested against a local `node:http` server rather than a network mock. Chart and PDF rendering are the exception: those tests exercise the real chartjs-node-canvas and PDFKit, asserting on actual PNG bytes and on text decoded from the generated PDF.

## Roadmap

**Next: Milestone 16 — BullMQ / Cron Jobs.** This is what turns the existing on-demand pipelines into scheduled ones:

```
Cron job → active report settings → check reportTime + timezone
   → GenerateReportUseCase (Milestone 15) → WhatsApp delivery
```

`GenerateReportUseCase` already returns a `SKIPPED` / `GENERATED` result so a scheduler can distinguish "nothing to do" from a failure, and `reportTime` / `timezone` / `reportFrequency` are already stored and exposed by the Report Settings API.

**Not yet implemented** (documented in the frozen architecture, scheduled for later milestones):

- Scheduled **WhatsApp report delivery** — the report is generated but not delivered
- BullMQ background jobs and cron scheduling, including Swagger change detection
- Conversation and message persistence (chat currently returns a response without storing it)
- WebSocket / streaming chat
- Hybrid keyword + vector tool search (search is currently keyword-based)
- `MULTI_TOOL` intent — reserved for version 2
- Notifications, activity logs, and role/permission management APIs
