import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Milestone 38 — the container image's contract with the milestones it carries.
 *
 * These are source assertions over the `Dockerfile` and `.dockerignore`, and
 * they exist because nothing else in this suite — or in a type check, or in a
 * successful `docker build` — would catch any of them. An image that runs as
 * root, bakes in a `.env`, or starts through `npm start` builds and boots
 * perfectly; what it breaks is a *shipped guarantee*, and only silently.
 *
 * **Every value pinned here was verified against a real build**, not assumed:
 * the image was built from this Dockerfile, `canvas` was exercised inside it to
 * confirm the library and font sets are sufficient (it rendered a real PNG, and
 * a chart with text produced measurably more data than one without), and the
 * container reached Docker's own `healthy` state through the HEALTHCHECK below
 * while Redis was unreachable.
 */

const backendRoot = fileURLToPath(new URL("..", import.meta.url));
const read = (file: string): string => readFileSync(path.join(backendRoot, file), "utf8");

const DOCKERFILE = read("Dockerfile");
const DOCKERIGNORE = read(".dockerignore");

/** Lines with comments and blanks removed — the instructions Docker actually executes. */
const instructions = DOCKERFILE.split("\n")
  .map((line) => line.trim())
  .filter((line) => line !== "" && !line.startsWith("#"));

/** The Dockerfile with comments stripped, so no assertion can match prose. */
const executable = instructions.join("\n");

/**
 * Every `CMD` line, in order. There are two: the HEALTHCHECK's probe and the
 * entrypoint. The entrypoint is the last, and conflating them is easy — the
 * healthcheck's continuation line also begins with `CMD`.
 */
const commands = instructions.filter((line) => line.startsWith("CMD"));

const ignored = DOCKERIGNORE.split("\n")
  .map((line) => line.trim())
  .filter((line) => line !== "" && !line.startsWith("#"));

/* ------------------------------------------------------------------ *
 * The build-context exclusions.
 * ------------------------------------------------------------------ */

test(".dockerignore keeps secrets out of the image", () => {
  // `.env` exists in this directory and is gitignored — which protects the
  // repository and does nothing whatsoever for a build context.
  assert.ok(ignored.includes(".env"), ".env must never be copied into an image layer");
  assert.ok(ignored.includes(".env.*"), "environment files for other environments too");
  assert.ok(
    ignored.some((line) => line.startsWith("firebase-service-account")),
    "service-account keys must be excluded exactly as .gitignore excludes them"
  );
  assert.ok(ignored.includes("!.env.example"), "the documented template carries names only and is kept");
});

test(".dockerignore excludes host-built native modules and stale build output", () => {
  // `canvas` ships platform-specific binaries — on a Windows host, 45 bundled
  // DLLs. A copied host `node_modules` would shadow the Linux build the image
  // installs and break chart rendering, which fails silently (see the report
  // job's lazy import).
  assert.ok(ignored.includes("node_modules/"), "host node_modules would shadow the image's native canvas build");
  assert.ok(ignored.includes("dist/"), "dist is rebuilt inside the image; a stale host copy would win");
  assert.ok(ignored.includes("test/"), "the production image installs no dev dependencies, so tests cannot run in it");
  assert.ok(ignored.includes(".git/"), "version-control metadata has no place in a runtime image");
});

/* ------------------------------------------------------------------ *
 * The things that break a shipped guarantee.
 * ------------------------------------------------------------------ */

test("CMD is exec-form node — never npm — so SIGTERM reaches the process", () => {
  // The single most consequential line in the file. `npm start` runs the script
  // as a child and does not forward SIGTERM, so Milestone 33's ten-second drain
  // and Milestone 34's crash handlers would be unreachable code and every
  // deploy would SIGKILL the container mid-request, leaving BullMQ job locks to
  // expire.
  const entrypoint = commands.at(-1);

  assert.equal(commands.length, 2, "exactly two CMD lines: the healthcheck probe and the entrypoint");
  assert.equal(entrypoint, 'CMD ["node", "dist/server.js"]', "exec form, invoking node directly");
  assert.doesNotMatch(executable, /^\s*(CMD|ENTRYPOINT).*npm/m, "npm must not sit between the platform and the process");
});

test("the runtime stage drops privileges", () => {
  const userIndex = instructions.findIndex((line) => line === "USER node");
  const cmdIndex = instructions.findIndex((line) => line.startsWith("CMD"));

  assert.ok(userIndex > -1, "the image must not run as root");
  assert.ok(userIndex < cmdIndex, "the switch must happen before the process starts");
});

test("the port is declared and the process still honours PORT", () => {
  assert.ok(instructions.includes("EXPOSE 3000"), "the default port config/env.ts falls back to");
  // EXPOSE is documentation; the binding comes from `env.PORT`, and the
  // healthcheck below must read the same variable or it would probe the wrong
  // port on any platform that overrides it.
  assert.match(executable, /HEALTHCHECK[\s\S]*process\.env\.PORT/, "the healthcheck must follow PORT, not assume 3000");
});

/* ------------------------------------------------------------------ *
 * The native dependency, whose absence fails invisibly.
 * ------------------------------------------------------------------ */

/**
 * Verified empirically inside the built image, not copied from documentation:
 * with these installed, `chartjs-node-canvas` rendered a real PNG, and
 * `fc-match sans` resolved to DejaVu Sans.
 */
const RUNTIME_LIBRARIES = [
  "libcairo2",
  "libpango-1.0-0",
  "libpangocairo-1.0-0",
  "libjpeg62-turbo",
  "libgif7",
  "librsvg2-2"
];

test("the runtime stage installs every shared library canvas links against", () => {
  const runtimeStage = executable.slice(executable.indexOf("FROM node:22-slim AS runtime"));

  for (const library of RUNTIME_LIBRARIES) {
    assert.ok(
      new RegExp(`^\\s*${library}\\s*\\\\?$`, "m").test(runtimeStage),
      `${library} is missing — canvas would fail to load, and only when a report runs`
    );
  }
});

test("the runtime stage installs fonts, without which chart text renders blank", () => {
  const runtimeStage = executable.slice(executable.indexOf("FROM node:22-slim AS runtime"));

  // Chart.js text is drawn through canvas -> Pango -> fontconfig. Both halves
  // are required: fontconfig to resolve a family, and a font for it to resolve
  // to. PDFKit is unaffected — it embeds its own AFM standard fonts.
  assert.match(runtimeStage, /^\s*fontconfig\s*\\?$/m, "fontconfig resolves the family Pango asks for");
  assert.match(runtimeStage, /^\s*fonts-dejavu-core\s*\\?$/m, "and a font must exist for it to resolve to");
});

test("the build toolchain does not reach the runtime image", () => {
  const runtimeStage = executable.slice(executable.indexOf("FROM node:22-slim AS runtime"));

  // `canvas` compiles only if `prebuild-install` finds no binary, and that
  // fallback belongs in the build stage. A compiler in the runtime image is
  // attack surface and tens of megabytes for a path that can never run there.
  assert.doesNotMatch(runtimeStage, /build-essential|-dev\b/, "no compiler or headers in the runtime stage");
  assert.doesNotMatch(runtimeStage, /npm (ci|install)\b/, "the runtime stage copies a resolved tree, it does not install one");
});

/* ------------------------------------------------------------------ *
 * Image shape.
 * ------------------------------------------------------------------ */

test("the image is multi-stage, pinned to Node 22, and ships production dependencies only", () => {
  const stages = instructions.filter((line) => line.startsWith("FROM"));

  assert.deepEqual(stages, ["FROM node:22-slim AS build", "FROM node:22-slim AS runtime"]);
  // Debian rather than Alpine deliberately: musl has no canvas prebuild, and
  // the compile fallback needs a glibc toolchain.
  assert.ok(stages.every((line) => line.includes("node:22-slim")), "engines requires node >= 22");
  assert.ok(
    instructions.includes("RUN npm ci"),
    "npm ci, not npm install — the lockfile is the contract for a production image"
  );
  assert.ok(
    instructions.includes("RUN npm prune --omit=dev"),
    "dev dependencies must be dropped before the tree is copied to the runtime stage"
  );
});

test("the healthcheck uses the Milestone 38 endpoint and adds no package to do it", () => {
  assert.match(executable, /HEALTHCHECK/, "an image a platform can probe");
  assert.match(executable, /\/health/, "the endpoint the architecture defines");
  // Neither curl nor wget exists in a slim image, and installing one purely to
  // probe a local endpoint would be a package added for the healthcheck alone.
  // Node 22 has global fetch.
  // Checked against the comment-stripped instructions: the rationale above the
  // HEALTHCHECK names both tools by way of explaining why neither is installed,
  // and prose must never fail a build assertion.
  assert.doesNotMatch(executable, /\bcurl\b|\bwget\b/, "no HTTP client is installed for the healthcheck");
  assert.match(executable, /HEALTHCHECK[\s\S]*CMD \["node"/, "exec form, using the runtime already present");
});

test("NODE_ENV is production, which is what makes Milestone 34's secret gate bind", () => {
  // config/secrets.ts requires MAIN_APP_JWT_SECRET and
  // INTEGRATION_CREDENTIALS_ENCRYPTION_KEY only when NODE_ENV is production, so
  // an image that left it unset would boot happily and then answer 401 or 500
  // on every request it exists to serve.
  assert.ok(instructions.includes("ENV NODE_ENV=production"));
});
