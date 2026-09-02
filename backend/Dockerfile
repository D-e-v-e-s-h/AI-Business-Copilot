# syntax=docker/dockerfile:1

# AI Business Copilot backend — production image (Milestone 38).
#
# This file makes the backend deployable. It deliberately does **not** choose or
# configure a hosting platform: there is no orchestrator manifest, no compose
# file and no provider-specific configuration anywhere in this repository, and
# none is invented here. What the platform must supply is documented in the
# README's Deployment section.
#
# Two things about this application drive almost every decision below.
#
#  1. **`chartjs-node-canvas` pulls in `canvas`, which is native.** Its install
#     script is `prebuild-install -r napi || node-gyp rebuild`, so it either
#     downloads a prebuilt binary or compiles one — and either way the result
#     links against system Cairo/Pango/JPEG/GIF/SVG at *runtime*. None of those
#     ship in a Node base image. Alpine is therefore not an option: musl has no
#     prebuild, and the fallback compile needs a glibc toolchain.
#
#  2. **A missing native library fails invisibly.** `jobs/report.job.ts` reaches
#     the reports module through a runtime `import()`, so a broken `canvas` does
#     not fail startup and `/health` still answers 200. The first symptom is a
#     scheduled report failing hours later. That is why the libraries are
#     installed deliberately here rather than discovered in production.

# ---------------------------------------------------------------------------
# Stage 1 — build
#
# Carries the C toolchain and the -dev headers so that if `prebuild-install`
# has no binary for this platform, the `node-gyp rebuild` fallback can succeed
# here rather than failing in an image that has no compiler.
# ---------------------------------------------------------------------------
FROM node:22-slim AS build

# Debian bookworm package names. `--no-install-recommends` keeps the layer to
# what is actually needed; this stage is discarded, but a smaller layer is a
# faster build.
RUN apt-get update \
  && apt-get install --no-install-recommends -y \
    build-essential \
    libcairo2-dev \
    libpango1.0-dev \
    libjpeg-dev \
    libgif-dev \
    librsvg2-dev \
    python3 \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Manifests first: this layer is cached until a dependency actually changes,
# so an ordinary source edit does not re-run `npm ci` or rebuild `canvas`.
COPY package.json package-lock.json ./

# `npm ci` rather than `npm install` — the lockfile is the contract, and a
# production image must never silently resolve a different tree. Dev
# dependencies are needed here for `typescript`.
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

# tsc only: `src/` is pure TypeScript with no assets to copy alongside it.
RUN npm run build

# Drop dev dependencies from the tree the runtime stage will copy, keeping the
# already-installed native `canvas` build exactly as it was resolved above.
# Pruning here rather than reinstalling in the runtime stage is what keeps the
# compiler out of the final image.
RUN npm prune --omit=dev

# ---------------------------------------------------------------------------
# Stage 2 — runtime
#
# Shared libraries only: no compiler, no headers, no npm install.
# ---------------------------------------------------------------------------
FROM node:22-slim AS runtime

# The runtime halves of the build dependencies above, plus fonts.
#
# `fontconfig` and `fonts-dejavu-core` are not optional: Chart.js text is drawn
# through canvas -> Pango -> fontconfig, and with no font installed the charts
# render with their titles and axis labels missing. PDFKit is unaffected — it
# embeds its own AFM standard fonts (see pdfkit-report-renderer.ts).
RUN apt-get update \
  && apt-get install --no-install-recommends -y \
    libcairo2 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libjpeg62-turbo \
    libgif7 \
    librsvg2-2 \
    fontconfig \
    fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production

WORKDIR /app

# Owned by the unprivileged `node` user the base image already provides.
# Nothing this process does requires root: it listens on 3000, reads
# environment variables, and talks to Firestore, Redis and OpenAI over the
# network.
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./

USER node

# Documentation for the platform; the process binds whatever `PORT` says, and
# `config/env.ts` defaults it to 3000.
EXPOSE 3000

# Uses the Milestone 38 health endpoint, which is public, bypasses both rate
# limit layers and touches no dependency — so this reports on *this process*
# and cannot be turned red by a Redis outage the application is designed to
# survive (Milestone 36).
#
# `node -e` rather than curl or wget: neither is present in a slim image, and
# installing one to check a local HTTP endpoint would add a package purely for
# the healthcheck. Node 22 has global `fetch`.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT||3000}/health`).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

# **Exec form, and `node` directly — never `npm start`.**
#
# npm runs the script as a child process and does not forward SIGTERM to it, so
# the process would never receive the signal at all: Milestone 33's ten-second
# drain and Milestone 34's crash handlers would be dead code, and every deploy
# would SIGKILL the container mid-request with BullMQ job locks left to expire.
# Exec form also makes this PID 1, which is what receives the signal.
CMD ["node", "dist/server.js"]
