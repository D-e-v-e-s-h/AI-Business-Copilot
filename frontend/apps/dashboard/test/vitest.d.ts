import type { TestingLibraryMatchers } from "@testing-library/jest-dom/matchers";

/**
 * Wires jest-dom's matchers into Vitest 3's type for custom matchers.
 *
 * `test/setup.ts` imports `@testing-library/jest-dom/vitest`, which registers
 * the matchers at runtime and ships an augmentation of its own - but that
 * augmentation declares `interface Assertion` on the `vitest` module, which is
 * how Vitest 1 and 2 were extended. Vitest 3 builds `Assertion` from
 * `@vitest/expect` and exposes `Matchers` as the interface to extend, so the
 * shipped augmentation merges into nothing and `tsc` reports every
 * `toBeInTheDocument` as missing while the tests themselves pass.
 *
 * This is the documented Vitest 3 shape. It is types only: it registers
 * nothing, and deleting it would break the typecheck rather than the suite.
 */
declare module "vitest" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  interface Matchers<T = any> extends TestingLibraryMatchers<any, T> {}
}
