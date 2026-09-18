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
interface TranscriptPageState {
  /** The conversation this position belongs to. */
  conversationId: string;
  /** null means "follow the newest page"; a number is the reader's own choice. */
  explicitPage: number | null;
  newestPage: number;
}

/** The starting position for a conversation nothing has been resolved for yet. */
const unresolved = (conversationId: string): TranscriptPageState => ({
  conversationId,
  explicitPage: null,
  newestPage: 1
});

export const useTranscript = (conversationId: string): Transcript => {
  const api = useChatApi();

  const [pageState, setPageState] = useState<TranscriptPageState>(() => unresolved(conversationId));

  /**
   * The position is stored together with the conversation it belongs to, and
   * read back only while the two still match — the pattern `ConversationList`
   * uses for its own page.
   *
   * Derived during render rather than reset in an effect: an effect runs *after*
   * the first render for a new conversation, which is long enough to fire a
   * request for a page that conversation may not have. Switching from a
   * three-page conversation to a one-page one used to ask for page 3 of the new
   * one and only then correct itself to page 1 — a wasted round trip whose
   * answer is an empty array, and a frame that reads as "no messages yet".
   */
  const position = pageState.conversationId === conversationId ? pageState : unresolved(conversationId);

  const page = position.explicitPage ?? position.newestPage;

  const query = useQuery({
    queryKey: queryKeys.messages.page(conversationId, page),
    queryFn: async () => api.listMessages(conversationId, { page, limit: MESSAGES_PAGE_SIZE }),
    enabled: conversationId !== ""
  });

  const totalPages = query.data?.pagination.totalPages ?? 0;

  // The pin. `totalPages` is 0 until this conversation's own page has arrived,
  // so a conversation being switched to cannot be moved by the previous one's
  // count.
  useEffect(() => {
    if (position.explicitPage === null && totalPages > 0 && totalPages !== position.newestPage) {
      setPageState({ conversationId, explicitPage: null, newestPage: totalPages });
    }
  }, [conversationId, position.explicitPage, position.newestPage, totalPages]);

  /**
   * Both writers re-stamp the state with the current conversation, and discard a
   * `newestPage` resolved for a previous one rather than carrying it across.
   */
  const goToPage = useCallback(
    (next: number) => {
      setPageState((stored) => ({
        conversationId,
        explicitPage: next,
        newestPage: stored.conversationId === conversationId ? stored.newestPage : 1
      }));
    },
    [conversationId]
  );

  const resetToNewest = useCallback(() => {
    setPageState((stored) => ({
      conversationId,
      explicitPage: null,
      newestPage: stored.conversationId === conversationId ? stored.newestPage : 1
    }));
  }, [conversationId]);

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
