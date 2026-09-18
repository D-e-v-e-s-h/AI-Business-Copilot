import { defineConfig } from "vitest/config";

/**
 * The shared UI package's test runner, added in Milestone 55.
 *
 * `@copilot/ui` shipped in Milestone 41 and was consumed by both the dashboard
 * and the widget for eleven milestones with no tests of its own. What that cost
 * showed up in Milestone 54: `Dialog` rendered `role="dialog"` with
 * `aria-modal="true"` and no accessible name, so every dialog in both products
 * was announced without one. The defect was in this package and was found from a
 * consumer's suite, which is the wrong place to find it — a component used by
 * two apps needs a guard where it lives.
 *
 * `jsdom`, because every component here renders DOM and there is nothing else to
 * assert about them. Unlike the widget, this package has no pure Node suites to
 * keep off the DOM, so the environment is set globally rather than per file.
 *
 * No `@vitejs/plugin-react`: esbuild transforms the JSX, and the package's own
 * `tsconfig.json` already sets `jsx: "react-jsx"` so no `esbuild.jsx` override is
 * needed here the way the dashboard needs one.
 */
export default defineConfig({
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    // Co-located beside the components they cover, matching the api-client and
    // widget suites. `test/` holds the harness, not tests.
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    // Explicit imports rather than injected globals, matching every other suite
    // in this workspace.
    globals: false,
    restoreMocks: true
  }
});
