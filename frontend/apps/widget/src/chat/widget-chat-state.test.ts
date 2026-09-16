import { describe, expect, it } from "vitest";

import {
  canSend,
  initialWidgetChatState,
  widgetChatReducer,
  type WidgetChatState
} from "./widget-chat-state";

const started = (message: string, state: WidgetChatState = initialWidgetChatState): WidgetChatState =>
  widgetChatReducer(state, { type: "SEND_STARTED", message, turnId: "u1", at: "2026-09-16T10:00:00.000Z" });

const succeeded = (state: WidgetChatState, conversationId: string, reply: string): WidgetChatState =>
  widgetChatReducer(state, {
    type: "SEND_SUCCEEDED",
    result: { conversationId, messageId: "m1", message: reply },
    turnId: "a1",
    at: "2026-09-16T10:00:05.000Z"
  });

describe("widgetChatReducer", () => {
  it("shows the user's message immediately as a local echo with no server id", () => {
    const state = started("what sold best last week?");

    expect(state.sending).toBe(true);
    expect(state.turns).toHaveLength(1);
    expect(state.turns[0]).toMatchObject({
      sender: "USER",
      content: "what sold best last week?",
      // The send endpoint returns the AI reply alone; the user's message is
      // persisted server-side and never echoed back.
      messageId: null
    });
  });

  it("appends the AI reply and adopts the conversation id", () => {
    const state = succeeded(started("hello"), "conv-1", "Hi there.");

    expect(state.sending).toBe(false);
    expect(state.conversationId).toBe("conv-1");
    expect(state.turns.map((turn) => turn.sender)).toEqual(["USER", "AI"]);
    expect(state.turns[1]).toMatchObject({ content: "Hi there.", messageId: "m1" });
  });

  it("reuses the stored conversation id across turns", () => {
    const first = succeeded(started("one"), "conv-1", "reply one");
    const second = succeeded(started("two", first), "conv-1", "reply two");

    expect(second.conversationId).toBe("conv-1");
    expect(second.turns).toHaveLength(4);
  });

  it("keeps the user's turn visible when the send fails", () => {
    const error = new Error("boom");
    const state = widgetChatReducer(started("hello"), { type: "SEND_FAILED", error, message: "hello" });

    expect(state.sending).toBe(false);
    expect(state.error).toBe(error);
    // A 504 has already persisted this message and a FAILED reply behind it;
    // removing it would show the user less than actually happened.
    expect(state.turns).toHaveLength(1);
    expect(state.turns[0]?.sender).toBe("USER");
  });

  it("offers the failed text back for an explicit retry", () => {
    const state = widgetChatReducer(started("hello"), {
      type: "SEND_FAILED",
      error: new Error("boom"),
      message: "hello"
    });

    expect(state.retryableMessage).toBe("hello");
  });

  it("leaves no conversation id when the very first turn fails", () => {
    const state = widgetChatReducer(started("hello"), {
      type: "SEND_FAILED",
      error: new Error("boom"),
      message: "hello"
    });

    // Known consequence of the session-scoped decision: a 504 on the first
    // message returns no conversationId, and the widget cannot read one back.
    // The next message therefore starts a new conversation.
    expect(state.conversationId).toBeNull();
  });

  it("clears the previous failure when a new turn starts", () => {
    const failed = widgetChatReducer(started("hello"), {
      type: "SEND_FAILED",
      error: new Error("boom"),
      message: "hello"
    });

    const retried = started("hello again", failed);

    expect(retried.error).toBeNull();
    expect(retried.retryableMessage).toBeNull();
  });

  it("dismisses an error without touching the transcript", () => {
    const failed = widgetChatReducer(started("hello"), {
      type: "SEND_FAILED",
      error: new Error("boom"),
      message: "hello"
    });

    const dismissed = widgetChatReducer(failed, { type: "ERROR_DISMISSED" });

    expect(dismissed.error).toBeNull();
    expect(dismissed.retryableMessage).toBeNull();
    expect(dismissed.turns).toHaveLength(1);
  });

  it("resets everything for a new conversation", () => {
    const state = succeeded(started("hello"), "conv-1", "Hi.");

    expect(widgetChatReducer(state, { type: "CONVERSATION_RESET" })).toEqual(initialWidgetChatState);
  });

  it("does not mutate the state it is given", () => {
    const before = succeeded(started("hello"), "conv-1", "Hi.");
    const snapshot = structuredClone(before);

    started("next", before);

    expect(before).toEqual(snapshot);
  });
});

describe("canSend", () => {
  const idle = initialWidgetChatState;

  it("rejects an empty or whitespace-only draft", () => {
    expect(canSend(idle, "", 4000)).toBe(false);
    expect(canSend(idle, "   \n ", 4000)).toBe(false);
  });

  it("rejects a draft past the backend's limit", () => {
    expect(canSend(idle, "x".repeat(4001), 4000)).toBe(false);
  });

  it("rejects while a turn is in flight", () => {
    expect(canSend({ ...idle, sending: true }, "hello", 4000)).toBe(false);
  });

  it("accepts an ordinary draft", () => {
    expect(canSend(idle, "hello", 4000)).toBe(true);
  });
});
