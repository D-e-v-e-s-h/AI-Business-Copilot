import { defineConfig } from "vitest/config";

/**
 * The dashboard's test runner, added in Milestone 52.
 *
 * Eight feature slices shipped before this file existed. `tsc --noEmit` and
 * `next build` proved they compiled and rendered; neither can prove that a
 * pager shows the page the reader asked for, that a 403 names the permission
 * its routes actually require, or that a selection is seeded during render
 * rather than after paint. Those are the defects review kept finding, and they
 * are what this runner exists to catch.
 *
 * `jsdom` rather than the `node` environment the api-client and widget suites
 * use: this app's rules live in components, and there is no way to observe them
 * without a DOM. Those two suites are deliberately left alone - they test pure
 * transport and a pure reducer, and neither needs one. jsdom 30 rather than
 * something older because the shared API client calls `AbortSignal.any`, which
 * jsdom did not implement until recently; on an older one every request fails
 * as a transport error and every test lies.
 *
 * **No `@vitejs/plugin-react`.** It exists to provide Fast Refresh and a Babel
 * JSX transform, and this suite needs neither: nothing hot-reloads in a test
 * run, and esbuild transforms the JSX below. Its current major also requires
 * Vite 8 while Vitest 3 builds on Vite 7, so adding it would put two Vite
 * versions in one workspace to buy nothing.
 */
export default defineConfig({
  // The app's tsconfig sets `jsx: "preserve"`, meaning "Next will compile
  // this", and esbuild reads it literally - it hands the JSX through
  // untransformed and the runtime fails on `React is not defined`. Naming the
  // automatic runtime here states what Next does anyway, without editing the
  // tsconfig the build uses.
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    // Co-located beside the code they cover, the way the api-client and widget
    // suites are. `test/` holds the harness, not tests.
    include: ["**/*.test.ts", "**/*.test.tsx"],
    exclude: ["node_modules/**", ".next/**"],
    // Explicit imports rather than injected globals, matching the other two
    // suites in this workspace.
    globals: false,
    restoreMocks: true,
    /**
     * Four times Vitest's 5-second default, raised in Milestone 54.
     *
     * These tests are slow for a reason that is not going away: each one mounts
     * a real component tree in jsdom and drives it with `user-event`, which
     * dispatches a full keyboard and pointer sequence per interaction against
     * real timers. Under M52's 13 files the slowest already ran to 3.9s, and
     * adding M54's seven pushed several past 5s - not because they wait on
     * anything, but because twenty files now compete for the same cores. Every
     * one of them passes comfortably when its file is run alone.
     *
     * A timeout that trips on machine load rather than on a hang tests the
     * runner, not the dashboard, and it would trip hardest on a two-core CI
     * runner. This is the headroom to let a genuinely stuck test still fail.
     */
    testTimeout: 20_000
  }
});
