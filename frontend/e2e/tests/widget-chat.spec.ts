import { CHAT_REPLY } from "../stub/data";
import { E2E_APPLICATION_ID } from "../stub/config";
import { expect, gotoDemoHost, openWidgetPanel, sendMessage, test, transcript } from "../fixtures/test";
import { requestsTo } from "../fixtures/stub-client";

/**
 * Scenario 5 — one real chat turn through a real browser.
 *
 * The frozen rule is that **one turn is one request and one answer**: no
 * streaming, no WebSocket, no polling, and nothing arriving afterwards. jsdom
 * proved that against a stubbed `fetch`; here it is the browser's own network
 * stack, a cross-origin request with a preflight, and the real
 * `@copilot/api-client` built inside the IIFE bundle.
 */

const SEND_PATH = `/api/chat/applications/${E2E_APPLICATION_ID}/messages`;

test.beforeEach(async ({ page }) => {
  await gotoDemoHost(page);
});

test.describe("chat turn", () => {
  test("sends one request and renders the one answer", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "How many orders today?");

    // The user's own turn is echoed locally; the reply comes from the response.
    await expect(transcript(widget).getByText("How many orders today?")).toBeVisible();
    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();

    const sends = await requestsTo(SEND_PATH);

    expect(sends).toHaveLength(1);
    expect(sends[0]?.method).toBe("POST");
    expect(sends[0]?.body).toEqual({ message: "How many orders today?" });
  });

  test("nothing arrives after the answer", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "How many orders today?");
    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();

    // A poll or an automatic retry would land in this window. Real time rather
    // than a fake clock: there is no timer in the widget to advance, and the
    // claim is that none exists.
    await page.waitForTimeout(1_500);

    expect(await requestsTo(SEND_PATH)).toHaveLength(1);
  });

  test("omits conversationId on the first turn and returns it on the second", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "First question");
    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();

    await sendMessage(widget, "Second question");
    await expect(transcript(widget).getByText("Second question")).toBeVisible();

    const sends = await requestsTo(SEND_PATH);

    expect(sends).toHaveLength(2);
    expect(sends[0]?.body).toEqual({ message: "First question" });
    // The id the first answer carried, sent back to continue the same conversation.
    expect(sends[1]?.body).toEqual({ message: "Second question", conversationId: "conversation-e2e" });
  });

  test("the composer clears only once a turn is accepted", async ({ page }) => {
    const widget = await openWidgetPanel(page);
    const composer = widget.getByLabel("Message");

    await composer.fill("How many orders today?");
    await expect(composer).toHaveValue("How many orders today?");

    await composer.press("Enter");

    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();
    await expect(composer).toHaveValue("");
  });

  test("\"New chat\" drops the conversation id", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "First question");
    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();

    await widget.getByRole("button", { name: "New chat" }).click();

    // The transcript is session-scoped and there is no history read, so the
    // greeting is what an emptied panel shows.
    await expect(transcript(widget).getByText("Ask a question about your data to get started.")).toBeVisible();
    await expect(transcript(widget).getByText("First question")).toHaveCount(0);

    await sendMessage(widget, "Fresh start");
    await expect(transcript(widget).getByText("Fresh start")).toBeVisible();

    const sends = await requestsTo(SEND_PATH);

    expect(sends).toHaveLength(2);
    expect(sends[1]?.body).toEqual({ message: "Fresh start" });
  });

  test("the transcript survives closing and reopening the panel", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "How many orders today?");
    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();

    await widget.getByRole("button", { name: "Close", exact: true }).click();
    await expect(widget.getByRole("heading", { name: "AI Assistant" })).toHaveCount(0);

    await openWidgetPanel(page);

    // Chat state lives above the open/close toggle, and there is no server-side
    // history to recover it from if it did not.
    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();
    expect(await requestsTo(SEND_PATH)).toHaveLength(1);
  });
});
