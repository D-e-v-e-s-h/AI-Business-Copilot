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
  traffic.
- **demo-host** — `lib/test-session.ts` is a **development fixture** imitating a
  customer application that has already authenticated somebody. It is not part
  of the Copilot's authentication system and has nothing to promote.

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

### Ports

`Architecture_Design.excalidraw` puts the backend on **:5000**, the dashboard on
**:3000** and demo-host on **:3001**. Note that `backend/.env.example` currently
ships `PORT=3000`, which collides with the dashboard — set the backend's `PORT`
to 5000 locally, or point `NEXT_PUBLIC_API_BASE_URL` at whichever port it
actually uses. See each app's `.env.example`.

### Widget in demo-host

demo-host loads `/widget.js` through a plain script tag, exactly as a customer
would. `scripts/copy-widget.mjs` copies the build in from `apps/widget/dist` and
runs automatically before `dev` and `build`; a missing bundle is a warning, not
a failure, and the page says how to produce it. Under `pnpm dev` the copy
happens once at startup, so rebuild and re-copy after changing widget code.

## Not implemented in Milestone 41

The workspace foundation only. Deliberately absent:

- Feature API modules (`chatApi.sendMessage` and friends) and every feature hook
- Chat itself — the widget mounts, isolates and renders a placeholder panel
- Any data fetching: the nine dashboard pages are placeholders
- CORS on the backend, without which no browser here can reach it
- A frontend test framework — none is specified in either frozen document
