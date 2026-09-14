/**
 * Workspace packages are published as TypeScript source rather than a compiled
 * dist, so Next has to transpile them. This is what removes the build step from
 * `packages/*` entirely: editing a shared type or component is picked up by
 * `next dev` immediately, with no watcher to keep running alongside it.
 */

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@copilot/api-client", "@copilot/types", "@copilot/ui"]
};

export default nextConfig;
