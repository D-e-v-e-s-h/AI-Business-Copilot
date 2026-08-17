# AI Business Copilot Backend

Milestones 1–4 provide the minimal Node.js, TypeScript, and Express foundation, centralized Firestore and Redis client initialization, and shared error handling. They intentionally contain no API routes, authentication, repositories, AI workflow, background jobs, or business modules.

## Requirements

- Node.js 22 or later
- npm 10 or later (the project package manager is npm)

## Install and run

From this `backend` directory:

```bash
npm install
copy .env.example .env
npm run dev
```

On macOS/Linux, use `cp .env.example .env` instead of `copy`.

The server starts on `http://localhost:3000` unless `PORT` is set in `.env`.

## Scripts

- `npm run dev` — start the development server with file watching.
- `npm run build` — compile TypeScript to `dist`.
- `npm start` — start the compiled server.
- `npm run check` — type-check without emitting files.

## Environment variables

- `NODE_ENV`: `development`, `test`, or `production`; defaults to `development`.
- `PORT`: integer from 1 to 65535; defaults to `3000`.
- `FIREBASE_PROJECT_ID`: required Firebase project identifier used by the Admin SDK.
- `GOOGLE_APPLICATION_CREDENTIALS`: optional path to a local service-account JSON credential. Do not commit this file. In production, provide Application Default Credentials through the hosting environment rather than a credential file.
- `REDIS_URL`: required Redis connection URL using `redis://` or `rediss://`.

Environment values are validated at startup with Zod. Copy `.env.example` to `.env` before local development.

## Firestore initialization

The shared Firestore client is exported from `src/infrastructure/firestore/client.ts`. It initializes Firebase Admin once per process and uses Application Default Credentials. Repositories will use this client in a later milestone.

## Redis initialization

The shared Redis client is exported from `src/infrastructure/redis/client.ts`. It uses a lazy connection, so importing it does not open a network connection. Future infrastructure and modules can call `redis.connect()` or issue a Redis command, and connection errors are logged by the client.
