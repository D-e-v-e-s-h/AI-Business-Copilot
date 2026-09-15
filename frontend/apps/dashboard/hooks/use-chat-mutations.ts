"use client";

import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { ApiError } from "@copilot/api-client";
import type { Conversation, SendMessageRequest, SendMessageResult } from "@copilot/types";

import { useToast } from "../providers/toast-provider";
import { queryKeys } from "./query-keys";
import { useChatApi } from "./use-chat-api";

/**
 * The write half of Chat.
 *
 * Send is deliberately **not** grouped with the conversation mutations: a failed
 * send has its own vocabulary — 504 past the sixty-second deadline, 429 past
 * twenty messages a minute — and the composer renders those in place rather than
 * as a toast that scrolls away from the message the user just typed.
 */

/** Messages the backend's own codes deserve, rather than a raw envelope string. */
export const describeChatError = (error: unknown): string => {
  if (!(error instanceof ApiError)) {
    return error instanceof Error ? error.message : "Something went wrong.";
  }

  switch (error.code) {
    case "GATEWAY_TIMEOUT":
      // The backend stored a FAILED AI message; the turn is genuinely over.
      return "The assistant took too long to answer and the turn was cancelled. The failed turn is saved in this conversation.";
    case "RATE_LIMITED":
      return "Too many messages in the last minute. Wait a moment and try again.";
    case "CLIENT_TIMEOUT":
      return "The request timed out before the assistant answered.";
    case "CLIENT_NETWORK_ERROR":
      return "The API could not be reached. Check that the backend is running.";
    case "FORBIDDEN":
      return "Your role does not permit sending messages in this application.";
    case "NOT_FOUND":
      return "This application or conversation is no longer available.";
    default:
      return error.message;
  }
};

const requestIdOf = (error: unknown): string | null => (error instanceof ApiError ? error.requestId : null);

export interface SendMessageVariables {
  applicationId: string;
  body: SendMessageRequest;
}

/**
 * A turn writes the user's message, the AI's reply and the conversation's
 * `lastMessageAt`, so both the transcript and the conversation list are stale
 * afterwards — including on failure, because a failed turn still persists a
 * FAILED message the user should see.
 */
export const useSendMessage = (): UseMutationResult<SendMessageResult, unknown, SendMessageVariables> => {
  const api = useChatApi();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ applicationId, body }: SendMessageVariables) => api.sendMessage(applicationId, body),
    onSettled: async (_result, _error, variables) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.conversations.all });

      if (variables.body.conversationId !== undefined) {
        await queryClient.invalidateQueries({
          queryKey: queryKeys.messages.conversation(variables.body.conversationId)
        });
      }
    }
  });
};

const useConversationMutation = <TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
  successMessage: (result: TResult, variables: TVariables) => string
): UseMutationResult<TResult, unknown, TVariables> => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  return useMutation({
    mutationFn,
    onSuccess: async (result, variables) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.conversations.all });
      showToast({ tone: "success", message: successMessage(result, variables) });
    },
    onError: (error) => {
      showToast({ tone: "error", message: describeChatError(error), requestId: requestIdOf(error) });
    }
  });
};

export interface RenameConversationVariables {
  conversationId: string;
  title: string;
}

export const useRenameConversation = (): UseMutationResult<Conversation, unknown, RenameConversationVariables> => {
  const api = useChatApi();

  return useConversationMutation(
    async ({ conversationId, title }: RenameConversationVariables) =>
      api.renameConversation(conversationId, { title }),
    (conversation) => `Renamed to "${conversation.title}".`
  );
};

/**
 * An archived conversation stays fully readable but cannot be continued — the
 * backend refuses a new message on one.
 */
export const useArchiveConversation = (): UseMutationResult<Conversation, unknown, string> => {
  const api = useChatApi();

  return useConversationMutation(
    async (conversationId: string) => api.archiveConversation(conversationId),
    (conversation) => `"${conversation.title}" was archived.`
  );
};

/** Soft delete: the backend sets status DELETED, and the row then 404s. */
export const useDeleteConversation = (): UseMutationResult<void, unknown, string> => {
  const api = useChatApi();

  return useConversationMutation(
    async (conversationId: string) => api.deleteConversation(conversationId),
    () => "Conversation deleted."
  );
};
