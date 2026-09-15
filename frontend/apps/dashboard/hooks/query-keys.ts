import type { ListApplicationsQuery } from "@copilot/types";

/**
 * TanStack Query cache keys, defined in one place so an invalidation after a
 * mutation cannot miss a list because its key was spelled differently at the
 * call site.
 *
 * `applications.lists()` is the prefix every list query shares, so invalidating
 * it clears every page and every status filter at once — which is what a create,
 * a rename or a status change actually affects.
 */
export const queryKeys = {
  applications: {
    all: ["applications"] as const,
    lists: () => [...queryKeys.applications.all, "list"] as const,
    list: (query: ListApplicationsQuery) => [...queryKeys.applications.lists(), query] as const,
    details: () => [...queryKeys.applications.all, "detail"] as const,
    detail: (integrationId: string) => [...queryKeys.applications.details(), integrationId] as const
  }
} as const;
