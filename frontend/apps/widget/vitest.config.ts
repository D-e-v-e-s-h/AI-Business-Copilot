import { defineConfig } from "vitest/config";

/**
 * The widget's test runner, added in Milestone 55.
 *
 * **A separate file rather than a `test` block in `vite.config.ts`, and the
 * build config is untouched.** Vitest resolves `vitest.config.ts` ahead of
 * `vite.config.ts` and, having found one, does not load the other — which is
 * what this file is relying on, for two reasons.
 *
 * 1. **Two Vite majors.** This app builds on Vite 8, whose plugin types are
 *    rolldown-based, while Vitest 3 builds on Vite 7, whose types are
 *    rollup-based. Putting a `test` block in the build config means typing the
 *    whole config — `@vitejs/plugin-react` included — against `vitest/config`,
 *    and `tsc` then rejects the plugin: "Property 'rolldownVersion' is missing
 *    in type PluginContextMeta". The same mismatch Milestone 52 hit in the
 *    dashboard, from the other side.
 *
 * 2. **`define`.** The build substitutes `process.env.NODE_ENV` with
 *    `"production"`, because React reads it at runtime and the IIFE bundle would
 *    otherwise throw `process is not defined` in a plain customer page. Under a
 *    test run that substitution hands Vitest the production React, whose `act`
 *    is a no-op that warns "act(...) is not supported in production builds of
 *    React" — so Testing Library renders would flush outside `act` and the DOM
 *    suites would assert against half-rendered trees while appearing to pass.
 *    A separate config does not inherit it.
 *
 * No `@vitejs/plugin-react` here, exactly as in the dashboard and the ui
 * package: it provides Fast Refresh and a Babel JSX transform, and a test run
 * needs neither. esbuild transforms the JSX, reading `jsx: "react-jsx"` from the
 * app's own `tsconfig.json`.
 */
export default defineConfig({
  test: {
    /**
     * The default environment stays `node`, which is what the three suites
     * written before Milestone 55 — `describe-error`, `widget-chat-state` and
     * `resolve-config` — have always run under. They test pure functions and a
     * pure reducer, need no DOM, and this milestone does not touch them.
     *
     * The DOM suites opt in per file with a `@vitest-environment jsdom`
     * docblock, so adding them costs the pure suites nothing: no jsdom to build
     * up and tear down, and no shared setup file that could change what they
     * see. `test/dom.tsx` carries the setup those files need and they import it.
     */
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    // Explicit imports rather than injected globals, matching the api-client,
    // dashboard and ui suites.
    globals: false,
    restoreMocks: true,
    /**
     * Matching the dashboard's budget, and for the same reason: a DOM test here
     * mounts a real React tree and drives it with `user-event`, which dispatches
     * a full keyboard and pointer sequence per interaction against real timers.
     * A timeout that trips on machine load rather than on a hang tests the
     * runner rather than the widget.
     */
    testTimeout: 20_000
  }
});
