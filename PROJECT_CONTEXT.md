# AI Business Copilot — Frozen Project Context

## Purpose
This document is the textual implementation reference for the AI Business Copilot backend.

Chapters 1–9 are frozen. Do not redesign them during implementation unless a genuine technical issue requires a change. If a change is required, explain the issue and proposed change before implementing it.

The detailed visual architecture is maintained separately in the project's Excalidraw file.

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

Modules may contain:
- controller/
- service/
- repository/
- dto/
- routes/

Do not create unnecessary files in advance. Define files as implementation proceeds. DTOs are module-specific.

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
Route → Controller → Service → Repository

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
→ Service
→ Repository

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

# Chapter 10 — Backend Implementation

Chapters 1–9 are complete.

The current phase is Chapter 10 — Backend Implementation.

The project directory may initially be empty. First initialize the Node.js + TypeScript + Express backend, then implement infrastructure and modules incrementally.

Recommended implementation order:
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
