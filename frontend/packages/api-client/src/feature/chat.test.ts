import { describe, expect, it } from "vitest";

import { createApiClient } from "../api-client";
import { ApiError } from "../errors";
import { CHAT_SEND_TIMEOUT_MS, createChatApi } from "./chat";

type Recorded = { url: string; method: string; body: string | null };

const apiWith = (calls: Recorded[], payload: unknown = { data: {} }, status = 200) => {
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : null
    });

    const envelope = status >= 400 ? payload : { success: true, message: "ok", ...(payload as object) };

    return new Response(JSON.stringify(envelope), {
      status,
      headers: { "Content-Type": "application/json", "X-Request-Id": "req-1" }
    });
  }) as unknown as typeof fetch;

  return createChatApi(
    createApiClient({ baseUrl: "http://localhost:5000", tokenProvider: async () => "jwt", fetchImpl })
  );
};

const pathOf = (call: Recorded | undefined): string =>
  `${call?.method ?? ""} ${(call?.url ?? "").replace("http://localhost:5000", "")}`;

describe("route coverage", () => {
  it("maps each method onto the chat route the backend already defines", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: {}, pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });

    await api.sendMessage("app-1", { message: "hello" });
    await api.listConversations({ applicationId: "app-1" });
    await api.getConversation("conv-1");
    await api.renameConversation("conv-1", { title: "Renamed" });
    await api.archiveConversation("conv-1");
    await api.deleteConversation("conv-1");
    await api.listMessages("conv-1");
    await api.getMessage("msg-1");

    expect(calls.map(pathOf)).toEqual([
      "POST /api/chat/applications/app-1/messages",
      "GET /api/chat/conversations?applicationId=app-1",
      "GET /api/chat/conversations/conv-1",
      "PATCH /api/chat/conversations/conv-1",
      "PATCH /api/chat/conversations/conv-1/archive",
      "DELETE /api/chat/conversations/conv-1",
      "GET /api/chat/conversations/conv-1/messages",
      "GET /api/chat/messages/msg-1"
    ]);
  });

  it("encodes ids that would otherwise change the path", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: {} });

    await api.getConversation("conv/1");
    await api.sendMessage("app/1", { message: "hi" });

    expect(calls[0]?.url).toContain("/conversations/conv%2F1");
    expect(calls[1]?.url).toContain("/applications/app%2F1/messages");
  });
});

describe("sending a message", () => {
  it("omits conversationId to start a new conversation and sends it to continue one", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: { conversationId: "conv-1", messageId: "msg-1", message: "reply" } });

    await api.sendMessage("app-1", { message: "first" });
    await api.sendMessage("app-1", { message: "second", conversationId: "conv-1" });

    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({ message: "first" });
    expect(JSON.parse(calls[1]?.body ?? "{}")).toEqual({ message: "second", conversationId: "conv-1" });
  });

  it("returns the AI reply, not an echo of the user's message", async () => {
    const api = apiWith([], { data: { conversationId: "conv-1", messageId: "msg-2", message: "The AI answer" } });

    const result = await api.sendMessage("app-1", { message: "what is my stock level?" });

    expect(result).toEqual({ conversationId: "conv-1", messageId: "msg-2", message: "The AI answer" });
  });

  it("never sends companyId or userId, which the backend rejects in the body", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: {} });

    await api.sendMessage("app-1", { message: "hello" });

    const body = JSON.parse(calls[0]?.body ?? "{}") as Record<string, unknown>;

    expect(Object.keys(body)).toEqual(["message"]);
  });

  it("waits longer than the backend's own 60-second deadline", async () => {
    // At the shared 30s default the request would abort client-side first, and
    // the user would see a network error instead of the real 504 — while the
    // backend still stored a FAILED message they never heard about.
    expect(CHAT_SEND_TIMEOUT_MS).toBeGreaterThan(60_000);
  });
});

describe("error handling", () => {
  it("surfaces a 504 past the chat deadline as GATEWAY_TIMEOUT", async () => {
    const api = apiWith(
      [],
      { success: false, message: "The request timed out.", error: { code: "GATEWAY_TIMEOUT" } },
      504
    );

    const error = await api.sendMessage("app-1", { message: "slow" }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "GATEWAY_TIMEOUT", status: 504, requestId: "req-1" });
  });

  it("surfaces a 429 past the twenty-messages-a-minute limit as RATE_LIMITED", async () => {
    const api = apiWith([], { success: false, message: "Too many requests.", error: { code: "RATE_LIMITED" } }, 429);

    await expect(api.sendMessage("app-1", { message: "again" })).rejects.toMatchObject({
      code: "RATE_LIMITED",
      status: 429
    });
  });

  it("surfaces another user's conversation as a plain 404, not a 403", async () => {
    // The backend answers 404 for another user's, another company's, another
    // application's and a soft-deleted conversation identically, so nothing can
    // be probed apart.
    const api = apiWith([], { success: false, message: "Conversation not found.", error: { code: "NOT_FOUND" } }, 404);

    await expect(api.getConversation("someone-elses")).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  });
});

describe("listings", () => {
  it("keeps the pagination block for conversations", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, {
      data: [{ conversationId: "conv-1" }],
      pagination: { page: 2, limit: 20, total: 25, totalPages: 2 }
    });

    const result = await api.listConversations({ applicationId: "app-1", page: 2, limit: 20 });

    expect(result.pagination).toEqual({ page: 2, limit: 20, total: 25, totalPages: 2 });
    expect(calls[0]?.url).toBe("http://localhost:5000/api/chat/conversations?applicationId=app-1&page=2&limit=20");
  });

  it("keeps the pagination block for messages, which the transcript needs to land on the newest page", async () => {
    const api = apiWith([], {
      data: [{ messageId: "msg-1" }],
      pagination: { page: 3, limit: 20, total: 55, totalPages: 3 }
    });

    const result = await api.listMessages("conv-1", { page: 3 });

    expect(result.pagination.totalPages).toBe(3);
  });

  it("sends no page or limit when none is given", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });

    await api.listMessages("conv-1");

    expect(calls[0]?.url).toBe("http://localhost:5000/api/chat/conversations/conv-1/messages");
  });
});
