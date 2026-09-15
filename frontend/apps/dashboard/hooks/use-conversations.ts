"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { ApiPaginatedResponse, Conversation, ListConversationsQuery } from "@copilot/types";

import { queryKeys } from "./query-keys";
import { useChatApi } from "./use-chat-api";

export const CONVERSATIONS_PAGE_SIZE = 20;

/**
 * Conversations are per-application: the backend requires `applicationId`, so
 * the query stays disabled until one is selected rather than firing a request
 * that would be a guaranteed 400.
 */
export const useConversations = (
  query: ListConversationsQuery
): UseQueryResult<ApiPaginatedResponse<Conversation>> => {
  const api = useChatApi();

  return useQuery({
    queryKey: queryKeys.conversations.list(query),
    queryFn: async () => api.listConversations(query),
    enabled: query.applicationId !== "",
    placeholderData: (previous) => previous
  });
};
