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
├── e2e/               Playwright browser tests + stub API (test-only, ships nothing)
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
| `pnpm typecheck` | `tsc --noEmit` across all seven projects (including `e2e`) |
| `pnpm --filter @copilot/widget build` | `apps/widget/dist/widget.js` only |
| `pnpm --filter @copilot/widget serve` | Widget dev harness on :3002 |
| `pnpm test` | Vitest across the workspace (see **Tests**) |
| `pnpm e2e` | Playwright browser tests (see **Browser end-to-end tests**) |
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

## Tests

| Project | Runner | Environment | Covers |
|---|---|---|---|
| `@copilot/api-client` | Vitest | node | Transport, envelope handling, request-id bounds, every feature module's routes |
| `@copilot/ui` | Vitest | jsdom | The six shared components: semantics, accessible names, `Dialog` keyboard behaviour |
| `@copilot/widget` | Vitest | node, with jsdom per file | Chat reducer, error copy, `init` config resolution; plus `init()`, the Shadow DOM, the launcher, the panel and a chat turn |
| `@copilot/dashboard` | Vitest | jsdom | Pure helpers, and feature behaviour through the real API client |

`pnpm test` runs all four through Turborepo; `pnpm --filter @copilot/dashboard test`
runs the dashboard's alone.

**Run a project's own Vitest binary, never one from the workspace root.** Each
project declares its own `vitest`, and the three that need a DOM pin
`jsdom@30`; the root declares no `vitest` at all (Milestone 57), so `pnpm test`
and `pnpm --filter` resolve the right pair and there is no root binary left to
reach for by mistake. There was: it resolved `jsdom@25` as Vitest's optional
peer, and below jsdom 26 there is no `AbortSignal.any` — which the shared API
client calls on **every** request. Under that binary every networked test failed
as `CLIENT_NETWORK_ERROR` and the run read as a product regression that was not
there, which cost a false bug report in Milestone 56.

The dashboard suite (Milestone 52) renders feature components against a stubbed
`fetch` rather than a stubbed API client, so the real `@copilot/api-client` —
its envelope unwrapping, its `expect: "envelope"` mode, its error normalisation
— runs underneath every assertion. `test/api-stub.ts` builds the frozen Chapter 9
envelopes; `test/harness.tsx` supplies the provider tree with an explicit test
token, so no test reads `NEXT_PUBLIC_DASHBOARD_DEV_TOKEN` or reaches a backend.
An unstubbed request throws by name instead of escaping to the network.

`test/commit-probe.tsx` records the DOM at each commit, before paint. Several
sections seed state during render rather than in an effect — a permission
matrix, a page clamp — and only a per-commit assertion can tell that apart from
the `useEffect` version they replaced, since both settle on the same final DOM.

`@copilot/api-client` stays wholly on the `node` environment: it tests transport
and pure functions, and has no DOM to build.

`@copilot/widget` defaults to `node` and opts into jsdom **per file**, with a
`@vitest-environment jsdom` docblock and an import of `test/dom.tsx`, which
carries the harness those files need. The three suites written before Milestone
55 — the reducer, the error copy and `init` config resolution — are pure and pay
nothing for the DOM suites beside them. The widget also keeps a `vitest.config.ts`
separate from its `vite.config.ts`: the build defines `process.env.NODE_ENV` as
`"production"`, and under a test run that hands Vitest the production React,
whose `act` is a no-op that warns rather than flushing.

`test/dom.tsx` intercepts `attachShadow` to reach a widget whose root is attached
`mode: "closed"` — a test is as much outside that root as a customer's own
scripts are — and drives everything through `init()`, the widget's whole public
surface.

## Browser end-to-end tests

`e2e/` (Milestone 59) drives the real widget bundle and the dashboard in a real
Chromium. It is a workspace member listed by name in `pnpm-workspace.yaml`,
deliberately outside `apps/*` and `packages/*`: it ships nothing, nothing
depends on it, and it has no `build` or `test` script, so `pnpm test` is
unchanged.

```bash
cd frontend
pnpm install
pnpm --filter @copilot/e2e exec playwright install chromium   # once per machine
pnpm e2e
```

`pnpm e2e` is `turbo run e2e`, which is uncached and depends on `^build`, so the
widget bundle is rebuilt first. The e2e script then copies it into demo-host and
`globalSetup` compares `apps/widget/dist/widget.js` with
`apps/demo-host/public/widget.js` byte for byte. If they differ, the run
aborts. A stale bundle cannot be tested by accident.

Three servers run, none of them the real backend, on ports that stay clear of
the dev stack:

| Server | Port | Started by |
|---|---|---|
| Stub API (`e2e/stub/`) | 5099 | Playwright `globalSetup`, in-process |
| dashboard (`next dev`) | 3100 | Playwright `webServer` |
| demo-host (`next dev`) | 3101 | Playwright `webServer` |

The stub is test-only. It answers the frozen Chapter 9 envelopes (typed from
`@copilot/types`) on just the routes the specs reach. It mirrors the
`backend/src/config/cors.ts` policy, so the browser enforces CORS for real.
It verifies no JWT and keeps no state. **An unmatched route fails loudly:** the
stub records it, and every test asserts afterwards that no unmatched request
was made. The real backend is not used because booting it needs Firestore,
Redis and an OpenAI key, and a chat answer is model output.

The widget's shadow root stays `mode: "closed"`. Tests reach it through an
`addInitScript` that intercepts `attachShadow` in the page before the bundle
loads, plus a `copilot=` selector engine over the captured roots. None of this
exists in production code.

| Area | Spec | Proves in a real browser |
|---|---|---|
| Widget | `widget-load` | The real `widget.js` through a real script tag, one host element, re-`init` replaces, `destroy()` cleans up |
| Widget | `widget-shadow-dom` | Closed root unreachable from page script, no widget nodes or stylesheets leak into the document |
| Widget | `widget-css-isolation` | Hostile host-page CSS does not reach inside the root: computed styles, launcher still visible and clickable |
| Widget | `widget-launcher` | Open/close from both controls, `aria-expanded`, accessible names, panel kept inside the viewport |
| Widget | `widget-chat` | One turn is exactly one `POST` and one answer, nothing arrives afterwards, `conversationId` is carried from the second turn, the reply renders as plain text |
| Widget | `widget-auth` | `Bearer` token and a bounded `X-Request-Id` on every request; `tokenProvider` called per request, not at mount; the token is never persisted; a rejecting provider sends nothing |
| Widget | `widget-errors` | The async error path (M56/M57): 500, 429 and unparseable bodies get a safe sentence, never the backend's own words; a hostile echoed correlation id is replaced; one report, no retry; page and widget keep working |
| Widget | `widget-cors` | A registered origin completes a turn; an unregistered one is blocked by the browser, described safely, and the page keeps working |
| Dashboard | `dashboard-navigation` | Sidebar reaches every section; browser Back restores the previous one |
| Dashboard | `dashboard-listing` | Applications rendered from a real envelope through the real API client; the status filter goes to the server as a query parameter; the pager requests the next page |
| Dashboard | `dashboard-dialog-keyboard` | `Dialog` (M56) with real focus: initial focus, Tab/Shift+Tab wrap, Escape, focus restored |
| Dashboard | `dashboard-not-found` | An unmatched URL returns a real 404 and renders `not-found.tsx` |

CI runs this as its own blocking `e2e` job, in parallel with `backend` and
`frontend`. It uses Chromium only, `workers: 1`, one retry on CI with a trace on
the first retry, and uploads the report and traces on failure. It needs no
secrets and no service containers.

**Known limitations**

- **M58 render-crash containment is not proven in a browser.** Making the widget
  or a dashboard section throw during render would need a second, instrumented
  build. The error boundaries are covered by the Vitest suites only.
- **The dashboard runs under `next dev`, not a production build.** The dev-token
  gate in `apps/dashboard/lib/dev-token.ts` is inert when
  `NODE_ENV=production`, and it is kept that way on purpose.
- **The backend is a stub.** The specs prove browser behaviour against the frozen
  contracts, not the real backend's answers. If the stub drifts from the backend,
  the suite gives false confidence, so keep its routes minimal and typed.
- Chromium only. There is no cross-browser matrix and no visual regression.

## Not implemented yet

Deliberately absent:

- Widget conversation history — the widget's transcript is session-scoped and
  does not survive a page reload (see **Widget chat**)
- **Settings**, the last of the nine dashboard sections — the route exists as an
  explicit placeholder and is blocked on an architecture decision rather than on
  effort: there is no settings endpoint, collection, DTO or `settings:*`
  permission for it to read or write. The other eight are implemented
  (Milestones 43–51)
- Streaming / WebSockets — the architecture defines no event contract
- Browser tests against the **real** backend — `pnpm e2e` drives a real browser
  against a stub API (see **Browser end-to-end tests**)
