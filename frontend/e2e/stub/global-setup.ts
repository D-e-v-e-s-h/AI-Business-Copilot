import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { STUB_PORT } from "./config";
import { startStubServer, stopStubServer } from "./server";

/**
 * Global setup: prove the bundle under test is the one that was just built, then
 * start the stub API.
 *
 * Returning a teardown function keeps the server's lifetime tied to the run
 * itself, with no second module holding a handle to it.
 */

const here = dirname(fileURLToPath(import.meta.url));
const frontendRoot = join(here, "..", "..");

const WIDGET_BUILD = join(frontendRoot, "apps", "widget", "dist", "widget.js");
const WIDGET_SERVED = join(frontendRoot, "apps", "demo-host", "public", "widget.js");

const digestOf = (path: string): { digest: string; bytes: number } => {
  const contents = readFileSync(path);

  return { digest: createHash("sha256").update(contents).digest("hex"), bytes: contents.byteLength };
};

/**
 * **The stale-bundle guard.**
 *
 * `apps/demo-host/scripts/copy-widget.mjs` treats a missing build as a warning
 * and exits 0 — correct for `next dev`, where the page then says what is missing,
 * and useless here: the suite would happily run against whatever `public/widget.js`
 * was left behind by the last build, and pass while testing nothing current.
 *
 * So the two files are compared byte for byte. The whole point of this suite is
 * that it drives the **real** bundle through a **real** script tag; a stale one
 * makes every assertion in it a claim about code that is no longer there.
 */
const assertFreshWidgetBundle = (): void => {
  let built: { digest: string; bytes: number };
  let served: { digest: string; bytes: number };

  try {
    built = digestOf(WIDGET_BUILD);
  } catch {
    throw new Error(
      `The widget bundle is missing at ${WIDGET_BUILD}. Build it first: pnpm --filter @copilot/widget build ` +
        `(the e2e task declares @copilot/widget as a dependency, so \`turbo run e2e\` does this through ^build).`
    );
  }

  try {
    served = digestOf(WIDGET_SERVED);
  } catch {
    throw new Error(
      `demo-host is not serving a widget bundle at ${WIDGET_SERVED}. ` +
        `Copy it in: pnpm --filter @copilot/demo-host run copy:widget`
    );
  }

  if (built.bytes === 0) {
    throw new Error(`The widget bundle at ${WIDGET_BUILD} is empty.`);
  }

  if (built.digest !== served.digest) {
    throw new Error(
      "demo-host is serving a STALE widget bundle. " +
        `apps/widget/dist/widget.js is ${String(built.bytes)} bytes (${built.digest.slice(0, 12)}), ` +
        `apps/demo-host/public/widget.js is ${String(served.bytes)} bytes (${served.digest.slice(0, 12)}). ` +
        "Run: pnpm --filter @copilot/demo-host run copy:widget"
    );
  }

  process.stdout.write(
    `[e2e] widget bundle verified: ${String(built.bytes)} bytes, sha256 ${built.digest.slice(0, 12)}…\n`
  );
};

const globalSetup = async (): Promise<() => Promise<void>> => {
  assertFreshWidgetBundle();

  const server = await startStubServer(STUB_PORT);

  process.stdout.write(`[e2e] stub API listening on http://localhost:${String(STUB_PORT)}\n`);

  return async () => {
    await stopStubServer(server);
  };
};

export default globalSetup;
