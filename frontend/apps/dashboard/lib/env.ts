/**
 * Runtime configuration for the dashboard.
 *
 * `NEXT_PUBLIC_*` variables are inlined at build time, so the whole expression
 * has to be written out rather than indexed dynamically.
 */

const DEFAULT_API_BASE_URL = "http://localhost:5000";

export const apiBaseUrl: string = process.env.NEXT_PUBLIC_API_BASE_URL ?? DEFAULT_API_BASE_URL;
