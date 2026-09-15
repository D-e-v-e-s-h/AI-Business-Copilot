"use client";

import { useState } from "react";
import { Badge, Button, tokens } from "@copilot/ui";
import type { Conversation } from "@copilot/types";

import { describeChatError } from "../../hooks/use-chat-mutations";
import { CONVERSATIONS_PAGE_SIZE, useConversations } from "../../hooks/use-conversations";
import { ConversationActions } from "./conversation-actions";

export interface ConversationListProps {
  applicationId: string;
  selectedConversationId: string | null;
  onSelect: (conversationId: string | null) => void;
  /**
   * Reports whether the selected conversation is archived. The list is what
   * holds the conversation records, and an ARCHIVED one stays fully readable but
   * cannot be continued — so the composer has to know.
   */
  onSelectedStatusChange: (archived: boolean) => void;
}

export const ConversationList = ({
  applicationId,
  selectedConversationId,
  onSelect,
  onSelectedStatusChange
}: ConversationListProps) => {
  // The page is stored together with the application it belongs to, and read
  // back only when the two still match. Derived during render rather than reset
  // in an effect: an effect runs *after* the first render for a new application,
  // which is long enough to fire a request for a page that application may not
  // have — answered with an empty array that reads as "no conversations yet".
  const [pageState, setPageState] = useState({ applicationId, page: 1 });

  const page = pageState.applicationId === applicationId ? pageState.page : 1;

  const setPage = (next: number): void => {
    setPageState({ applicationId, page: next });
  };

  const { data, error, isPending, isFetching } = useConversations({
    applicationId,
    page,
    limit: CONVERSATIONS_PAGE_SIZE
  });

  if (applicationId === "") {
    return (
      <p style={{ margin: 0, color: tokens.color.textMuted, fontSize: tokens.font.size.md }}>
        Select an application to see its conversations.
      </p>
    );
  }

  if (error) {
    return (
      <p style={{ margin: 0, color: tokens.color.danger, fontSize: tokens.font.size.md }}>{describeChatError(error)}</p>
    );
  }

  if (isPending) {
    return (
      <p style={{ margin: 0, color: tokens.color.textMuted, fontSize: tokens.font.size.md }}>Loading conversations…</p>
    );
  }

  const { data: conversations, pagination } = data;

  return (
    <div style={{ display: "grid", gap: tokens.space(3), fontFamily: tokens.font.family }}>
      <Button
        variant={selectedConversationId === null ? "primary" : "secondary"}
        onClick={() => {
          onSelect(null);
        }}
      >
        New conversation
      </Button>

      {conversations.length === 0 ? (
        <p style={{ margin: 0, color: tokens.color.textMuted, fontSize: tokens.font.size.md }}>
          No conversations yet. Send a message to start one.
        </p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: tokens.space(2) }}>
          {conversations.map((conversation: Conversation) => {
            const selected = conversation.conversationId === selectedConversationId;

            return (
              <li
                key={conversation.conversationId}
                style={{
                  border: `1px solid ${selected ? tokens.color.primary : tokens.color.border}`,
                  borderRadius: tokens.radius.md,
                  padding: tokens.space(3),
                  background: selected ? tokens.color.surface : tokens.color.background,
                  display: "grid",
                  gap: tokens.space(2)
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelect(conversation.conversationId);
                    onSelectedStatusChange(conversation.status === "ARCHIVED");
                  }}
                  style={{
                    all: "unset",
                    cursor: "pointer",
                    display: "grid",
                    gap: tokens.space(1)
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: tokens.space(2) }}>
                    <strong style={{ fontSize: tokens.font.size.md, color: tokens.color.text }}>
                      {conversation.title}
                    </strong>
                    {/* ARCHIVED stays readable but cannot be continued. */}
                    {conversation.status === "ARCHIVED" ? <Badge>ARCHIVED</Badge> : null}
                  </span>
                  <span style={{ fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
                    {new Date(conversation.lastMessageAt).toLocaleString()}
                  </span>
                </button>

                {selected ? (
                  <ConversationActions
                    conversation={conversation}
                    onArchived={() => {
                      onSelectedStatusChange(true);
                    }}
                    onDeleted={() => {
                      onSelect(null);
                    }}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {pagination.totalPages > 1 ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: tokens.space(2) }}>
          <Button
            variant="secondary"
            disabled={pagination.page <= 1 || isFetching}
            onClick={() => {
              setPage(pagination.page - 1);
            }}
          >
            Previous
          </Button>
          <span style={{ fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
            {pagination.page} / {pagination.totalPages}
          </span>
          <Button
            variant="secondary"
            disabled={pagination.page >= pagination.totalPages || isFetching}
            onClick={() => {
              setPage(pagination.page + 1);
            }}
          >
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
};
