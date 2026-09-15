"use client";

import { useState } from "react";
import { Button, Dialog, Input, tokens } from "@copilot/ui";
import { MAX_CONVERSATION_TITLE_LENGTH, type Conversation } from "@copilot/types";

import {
  useArchiveConversation,
  useDeleteConversation,
  useRenameConversation
} from "../../hooks/use-chat-mutations";

export interface ConversationActionsProps {
  conversation: Conversation;
  onArchived: () => void;
  onDeleted: () => void;
}

export const ConversationActions = ({ conversation, onArchived, onDeleted }: ConversationActionsProps) => {
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(conversation.title);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const rename = useRenameConversation();
  const archive = useArchiveConversation();
  const remove = useDeleteConversation();

  const busy = rename.isPending || archive.isPending || remove.isPending;

  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: tokens.space(2) }}>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setTitle(conversation.title);
            setRenaming(true);
          }}
        >
          Rename
        </Button>

        {/* Archiving is one-way here: the backend defines no un-archive route. */}
        {conversation.status === "ARCHIVED" ? null : (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              archive.mutate(conversation.conversationId, { onSuccess: onArchived });
            }}
          >
            Archive
          </Button>
        )}

        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setConfirmingDelete(true);
          }}
        >
          Delete
        </Button>
      </div>

      <Dialog
        open={renaming}
        title="Rename conversation"
        onClose={() => {
          setRenaming(false);
        }}
      >
        <div style={{ display: "grid", gap: tokens.space(3) }}>
          <Input
            value={title}
            maxLength={MAX_CONVERSATION_TITLE_LENGTH}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
          />
          <div style={{ display: "flex", gap: tokens.space(2) }}>
            <Button
              disabled={rename.isPending || title.trim() === ""}
              onClick={() => {
                rename.mutate(
                  { conversationId: conversation.conversationId, title: title.trim() },
                  {
                    onSuccess: () => {
                      setRenaming(false);
                    }
                  }
                );
              }}
            >
              {rename.isPending ? "Saving…" : "Save"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setRenaming(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={confirmingDelete}
        title="Delete conversation?"
        onClose={() => {
          setConfirmingDelete(false);
        }}
      >
        <div style={{ display: "grid", gap: tokens.space(3), fontFamily: tokens.font.family }}>
          <p style={{ margin: 0, fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
            &ldquo;{conversation.title}&rdquo; and its messages will no longer be reachable. This cannot be undone from
            the dashboard.
          </p>
          <div style={{ display: "flex", gap: tokens.space(2) }}>
            <Button
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate(conversation.conversationId, {
                  onSuccess: () => {
                    setConfirmingDelete(false);
                    onDeleted();
                  }
                });
              }}
            >
              {remove.isPending ? "Deleting…" : "Delete"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setConfirmingDelete(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
};
