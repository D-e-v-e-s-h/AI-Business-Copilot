# AI Business Copilot — Frontend

pnpm workspace + Turborepo monorepo holding the three frontend applications and
the three packages they share, per the FRONTEND ARCHITECTURE board in
`Architecture_Design.excalidraw`.

`backend/` is a separate npm project with its own lockfile and is untouched by
anything here.

## Layout

```
frontend/
├── apps/
│   ├── dashboard/     Next.js App Router — admin dashboard (:3000)
│   ├── widget/        React + Vite library build — embeddable widget.js
│   └── demo-host/     Next.js — local simulated customer application (:3001)
├── packages/
│   ├── api-client/    Shared HTTP client (base URL, tokenProvider, errors)
│   ├── types/         Shared API-facing DTO types
│   └── ui/            Button, Input, Card, Dialog, Table, Badge
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
└── tsconfig.json
```

### Dependency flow

```
dashboard ──┐
            ├──► @copilot/api-client ──► @copilot/types
widget ─────┘

dashboard ─────► @copilot/ui
widget ────────► @copilot/ui

demo-host ─────► @copilot/widget
```

**Apps may depend on packages. Packages must never depend on apps.** Shared
types represent API DTOs only, never backend Firestore models.

`packages/*` are *internal source packages*: their `exports` point at
`./src/index.ts` rather than a compiled `dist`. Next transpiles them via
`transpilePackages`, and Vite resolves the source directly, so there is no build
step and no watcher to run alongside `dev`. One consequence: relative imports
inside them are extensionless, which bundlers resolve and bare Node does not.

## Authentication

**The Copilot has no login.** Authentication is owned by the customer's main
application, which authenticates users, manages login/signup/passwords, and
issues JWT/Bearer tokens. The Copilot receives an externally issued JWT,
validates it, and applies RBAC.

Nothing in this workspace contains a login page, a signup page, a password
field, a registration flow or a token store. The frontend's entire involvement
is a `tokenProvider` abstraction — a function supplied by the host that returns
the current token, called before each request:

- **widget** — the customer application passes `tokenProvider` to
  `AIBusinessCopilot.init(config)`.
- **dashboard** — `providers/token-provider.tsx` holds the slot. Left
  unconfigured it throws on the first request rather than sending anonymous
  traffic. For local work only, `NEXT_PUBLIC_DASHBOARD_DEV_TOKEN` fills it; it
  is inert in a production build.
- **demo-host** — `lib/test-session.ts` is a **development fixture** imitating a
  customer application that has already authenticated somebody. It is not part
  of the Copilot's authentication system and has nothing to promote.

### Local development token

The dashboard needs a JWT the *main application* would normally issue. To mint
one locally:

```bash
pnpm mint-dev-token                       # defaults: dev-user-1 / dev-company-1 / Super Admin
pnpm mint-dev-token --company acme --role Admin --hours 8
```

It signs with the backend's existing `MAIN_APP_JWT_SECRET` (read from your shell
or `backend/.env`, never printed and never written anywhere), and sets only the
three claims the backend reads — `userId`, `companyId`, `role` — plus `iat`/`exp`.
**No issuer or audience is set**, because the main application has not defined
them and the backend validates neither.

Paste the result into `frontend/apps/dashboard/.env.local`:

```
NEXT_PUBLIC_DASHBOARD_DEV_TOKEN=<token>
```

`.env.local` is gitignored. This is a development fixture standing in for the
customer's own authentication — it is not a Copilot login, and the script adds
no endpoint, no UI and no runtime code path.

## Getting started

Requires Node ≥ 22.12. pnpm comes from `packageManager` via corepack; it is also
a local devDependency so Turborepo can find a package-manager binary on machines
where the global corepack shim was never installed.

```bash
cd frontend
pnpm install          # or: corepack pnpm install
pnpm typecheck
pnpm build
pnpm dev
```

| Command | Effect |
|---|---|
| `pnpm dev` | All three apps (dashboard :3000, demo-host :3001, widget `vite build --watch`) |
| `pnpm build` | Builds packages, the widget bundle, then both Next apps |
| `pnpm typecheck` | `tsc --noEmit` across all six projects |
| `pnpm --filter @copilot/widget build` | `apps/widget/dist/widget.js` only |
| `pnpm --filter @copilot/widget serve` | Widget dev harness on :3002 |
| `pnpm test` | Vitest across the workspace |
| `pnpm mint-dev-token` | Mint a local development JWT (see above) |

### Ports

`Architecture_Design.excalidraw` puts the backend on **:5000**, the dashboard on
**:3000** and demo-host on **:3001**. Milestone 42 aligned the backend's own
`PORT` default with that, so the three no longer collide. Point
`NEXT_PUBLIC_API_BASE_URL` elsewhere only if your backend listens elsewhere. See
each app's `.env.example`.

### Widget chat

One turn is one request and one answer — `POST /api/chat/applications/:applicationId/messages`,
the user's text echoed locally, the reply appended from the response. No
streaming, no WebSocket, no polling.

The transcript is **session-scoped**. The widget never calls the conversation or
message read routes: `backend/src/config/cors.ts` grants a customer's
`allowedOrigins` exactly one route shape — `/api/chat/applications/:applicationId/...`
— so from a real customer page those GETs carry no CORS header and the browser
blocks them. History therefore does not survive a reload, and "New chat" clears
the transcript and the conversation id together. A read-backed transcript is a
future milestone gated on a backend/CORS decision.

`init` gained five presentation options, all optional and all defaulted —
`title`, `greeting`, `launcherLabel`, `placeholder`, `defaultOpen` — alongside
the existing `apiBaseUrl`, `theme.primaryColor`, `position` and `locale`. A call
written against Milestone 41 keeps working unchanged.

Message content renders as **plain text**, never HTML or Markdown: turning model
output into markup inside a customer's own page is an injection surface the
architecture names no renderer for. Failures are phrased for someone using the
customer's product rather than an operator, and carry the correlation id. After a
504 the message is not offered back for a retry — the backend persists the user's
message before running the workflow, and the contract has no idempotency key.

### Widget in demo-host

demo-host loads `/widget.js` through a plain script tag, exactly as a customer
would. `scripts/copy-widget.mjs` copies the build in from `apps/widget/dist` and
runs automatically before `dev` and `build`; a missing bundle is a warning, not
a failure, and the page says how to produce it. Under `pnpm dev` the copy
happens once at startup, so rebuild and re-copy after changing widget code.

## Not implemented yet

Deliberately absent:

- Widget conversation history — the widget's transcript is session-scoped and
  does not survive a page reload (see **Widget chat**)
- Seven of the nine dashboard sections; **Applications** (Milestone 43) and
  **Chat** (Milestone 44) are implemented
- Streaming / WebSockets — the architecture defines no event contract
