"use client";

import { useState } from "react";
import { Card, tokens } from "@copilot/ui";

import { useSendMessage } from "../../hooks/use-chat-mutations";
import { ApplicationSelector } from "./application-selector";
import { ConversationList } from "./conversation-list";
import { MessageComposer } from "./message-composer";
import { Transcript } from "./transcript";

/**
 * Chat.
 *
 * One turn is one request and one answer — there is no streaming, no WebSocket
 * and no polling. The architecture names a WebSocket technology but defines no
 * connection, authentication, event schema or reconnect contract, and token
 * streaming would conflict with the frozen post-hoc Response Validation retry
 * rule. When a turn settles, the transcript and the conversation list are
 * refetched; that is the whole update mechanism.
 */
export const ChatWorkspace = () => {
  const [applicationId, setApplicationId] = useState("");
  // null means the next message starts a new conversation.
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [archived, setArchived] = useState(false);

  const sendMessage = useSendMessage();

  /**
   * `mutateAsync`, not `mutate`, because the composer needs the outcome: it
   * clears the box on success and keeps the typed text on any failure. The
   * rejection is handled there; nothing is swallowed here.
   */
  const handleSend = async (message: string): Promise<void> => {
    const result = await sendMessage.mutateAsync({
      applicationId,
      // Omitting conversationId is what starts a new conversation.
      body: conversationId === null ? { message } : { message, conversationId }
    });

    // A new conversation only gets its id once the backend has made one.
    setConversationId(result.conversationId);
  };

  const composerDisabledReason =
    applicationId === ""
      ? "Select an application first."
      : archived
        ? "This conversation is archived and cannot be continued."
        : undefined;

  return (
    <div style={{ display: "grid", gap: tokens.space(5), fontFamily: tokens.font.family }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: tokens.space(4) }}>
        <h1 style={{ margin: 0, fontSize: tokens.font.size.xl }}>Chat</h1>
        <ApplicationSelector
          value={applicationId}
          onChange={(next) => {
            setApplicationId(next);
            // Conversations belong to one application; carrying a selection
            // across would point at a conversation this application does not own.
            setConversationId(null);
            setArchived(false);
          }}
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(240px, 320px) 1fr", gap: tokens.space(5) }}>
        <Card title="Conversations">
          <ConversationList
            applicationId={applicationId}
            selectedConversationId={conversationId}
            onSelect={(next) => {
              setConversationId(next);
              setArchived(false);
            }}
            onSelectedStatusChange={setArchived}
          />
        </Card>

        <Card title={conversationId === null ? "New conversation" : "Conversation"}>
          <div style={{ display: "grid", gap: tokens.space(4) }}>
            {conversationId === null ? (
              <p style={{ margin: 0, color: tokens.color.textMuted, fontSize: tokens.font.size.md }}>
                {applicationId === ""
                  ? "Select an application to begin."
                  : "Send a message to start a new conversation."}
              </p>
            ) : (
              <Transcript conversationId={conversationId} />
            )}

            <MessageComposer
              disabled={applicationId === "" || archived}
              disabledReason={composerDisabledReason}
              sending={sendMessage.isPending}
              error={sendMessage.error}
              onSend={handleSend}
            />
          </div>
        </Card>
      </div>
    </div>
  );
};
