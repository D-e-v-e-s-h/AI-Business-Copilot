"use client";

import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ApiPaginatedResponse, ChatMessage } from "@copilot/types";

import { queryKeys } from "./query-keys";
import { useChatApi } from "./use-chat-api";

export const MESSAGES_PAGE_SIZE = 20;

export interface Transcript {
  data: ApiPaginatedResponse<ChatMessage> | undefined;
  error: unknown;
  isPending: boolean;
  isFetching: boolean;
  page: number;
  totalPages: number;
  goToPage: (page: number) => void;
  /** Return to following the newest page after the reader has paged away. */
  resetToNewest: () => void;
}

/**
 * The transcript, landed on its newest page.
 *
 * `GET /conversations/:id/messages` orders **oldest first** with `page`/`limit`,
 * so page 1 is the start of the conversation — the opposite of where a reader
 * wants to arrive. There is no ordering parameter and none was added: the last
 * page is derived here, client-side, from `pagination.totalPages`.
 *
 * That costs one extra round trip when opening a conversation longer than a
 * page: page 1 is fetched to learn how many pages exist, then the last page is
 * fetched. Page 1 stays cached, so paging back to the beginning is free.
 *
 * The reader is **pinned to the newest page until they navigate away from it**.
 * That is what makes a new turn appear without anything having to poke this
 * hook: sending invalidates the transcript, `totalPages` grows, and the pin
 * follows it. Once they page back to read history, the pin is released and they
 * are not yanked forward mid-sentence by an answer arriving.
 *
 * There is deliberately **no `placeholderData`**, unlike the listings: keeping
 * the previous query's data would show one conversation's messages under
 * another's header, and would let a stale `totalPages` drive the jump.
 */
export const useTranscript = (conversationId: string): Transcript => {
  const api = useChatApi();

  // null means "follow the newest page"; a number is the reader's own choice.
  const [explicitPage, setExplicitPage] = useState<number | null>(null);
  const [newestPage, setNewestPage] = useState(1);

  const page = explicitPage ?? newestPage;

  const query = useQuery({
    queryKey: queryKeys.messages.page(conversationId, page),
    queryFn: async () => api.listMessages(conversationId, { page, limit: MESSAGES_PAGE_SIZE }),
    enabled: conversationId !== ""
  });

  const totalPages = query.data?.pagination.totalPages ?? 0;

  // Switching conversations starts the resolution over, so the previous
  // conversation's page number is never carried into the next one.
  useEffect(() => {
    setExplicitPage(null);
    setNewestPage(1);
  }, [conversationId]);

  useEffect(() => {
    if (explicitPage === null && totalPages > 0 && totalPages !== newestPage) {
      setNewestPage(totalPages);
    }
  }, [explicitPage, totalPages, newestPage]);

  const goToPage = useCallback((next: number) => {
    setExplicitPage(next);
  }, []);

  const resetToNewest = useCallback(() => {
    setExplicitPage(null);
  }, []);

  return {
    data: query.data,
    error: query.error,
    isPending: query.isPending,
    isFetching: query.isFetching,
    page,
    totalPages,
    goToPage,
    resetToNewest
  };
};
