import { defineConfig, devices } from "@playwright/test";

import {
  DASHBOARD_BASE_URL,
  DASHBOARD_DEV_TOKEN,
  DASHBOARD_PORT,
  DEMO_CUSTOMER_TOKEN,
  DEMO_HOST_BASE_URL,
  DEMO_HOST_PORT,
  E2E_APPLICATION_ID,
  STUB_BASE_URL
} from "./stub/config";

const isCI = process.env.CI === "true" || process.env.CI === "1";

/**
 * Browser end-to-end tests (Milestone 59).
 *
 * **Chromium only, by decision.** A cross-browser matrix is out of scope: what
 * this suite exists to observe — real Shadow DOM style scoping, a real focus
 * model, browser-enforced CORS, a real `<script>` tag — is observable in one
 * engine, and a matrix would multiply the runtime without adding a claim.
 *
 * Three servers, none of them the real backend:
 *
 *   stub API      :5099   started in `globalSetup`, in this process
 *   dashboard     :3100   `next dev`
 *   demo-host     :3101   `next dev`, serving the real widget bundle
 *
 * The ports avoid the product's own (5000 / 3000 / 3001 / 3002) so this suite
 * can run beside a developer's real stack.
 */
export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",

  /**
   * `globalSetup` verifies that demo-host is serving the bundle that was just
   * built, then starts the stub API and returns its teardown. It runs in this
   * process, so the stub needs no separate command, no TypeScript loader of its
   * own and no readiness polling.
   */
  globalSetup: "./stub/global-setup.ts",

  /**
   * **One worker, everywhere.**
   *
   * The stub is stateless — every response is a pure function of the request —
   * so parallel specs could not confuse each other's answers. What is shared is
   * its *request log*, which `expectNoUnexpectedRequests` reads after each test
   * to fail the run when a page reached a route nobody stubbed. A second worker
   * would read another worker's requests into that assertion.
   *
   * It is also the right setting on a two-core CI runner, which is already
   * running two Next dev servers and a browser.
   */
  workers: 1,
  fullyParallel: false,

  // A `test.only` left behind must fail CI rather than silently shrink the run.
  forbidOnly: isCI,

  // One retry on CI, so a genuinely flaky frame produces a trace instead of a
  // red build with nothing to look at. Locally a failure is a failure.
  retries: isCI ? 1 : 0,

  reporter: isCI
    ? [["list"], ["html", { open: "never", outputFolder: "./playwright-report" }]]
    : [["list"]],

  use: {
    ...devices["Desktop Chrome"],
    baseURL: DEMO_HOST_BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    /**
     * Generous, and for a reason that is not going away: these pages are served
     * by `next dev`, which compiles a route the first time it is requested. A
     * first navigation to a section can take several seconds on a cold runner
     * while nothing is actually wrong — the Milestone 52/54 rule that a timeout
     * tripping on machine load tests the runner rather than the product.
     */
    navigationTimeout: 60_000,
    actionTimeout: 20_000
  },

  timeout: 90_000,
  expect: { timeout: 15_000 },

  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],

  webServer: [
    {
      /**
       * `next dev`, not `next build && next start`, and this is load-bearing
       * rather than convenient. `apps/dashboard/lib/dev-token.ts` gates the
       * development token on `process.env.NODE_ENV !== "production"`, and
       * `next build` inlines `production` into the client bundle — so a built
       * dashboard falls through to `unconfiguredTokenProvider` and throws on the
       * first request. That gate is a real safety property (a `NEXT_PUBLIC_`
       * token ships to every visitor) and Milestone 59 does not weaken it, so
       * the suite drives the dev server and says so.
       */
      command: `pnpm --filter @copilot/dashboard exec next dev --port ${String(DASHBOARD_PORT)}`,
      url: DASHBOARD_BASE_URL,
      reuseExistingServer: !isCI,
      timeout: 180_000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        NEXT_PUBLIC_API_BASE_URL: STUB_BASE_URL,
        NEXT_PUBLIC_DASHBOARD_DEV_TOKEN: DASHBOARD_DEV_TOKEN,
        NEXT_TELEMETRY_DISABLED: "1"
      }
    },
    {
      /**
       * The real customer page: demo-host loads `/widget.js` through a plain
       * `<Script>` tag and calls `AIBusinessCopilot.init(...)`, exactly as a
       * customer would. Nothing about that path is replaced here.
       */
      command: `pnpm --filter @copilot/demo-host exec next dev --port ${String(DEMO_HOST_PORT)}`,
      url: DEMO_HOST_BASE_URL,
      reuseExistingServer: !isCI,
      timeout: 180_000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        NEXT_PUBLIC_API_BASE_URL: STUB_BASE_URL,
        NEXT_PUBLIC_DEMO_APPLICATION_ID: E2E_APPLICATION_ID,
        // A fixture string, not a credential: the stub verifies no signature.
        NEXT_PUBLIC_DEMO_CUSTOMER_TOKEN: DEMO_CUSTOMER_TOKEN,
        NEXT_TELEMETRY_DISABLED: "1"
      }
    }
  ]
});
