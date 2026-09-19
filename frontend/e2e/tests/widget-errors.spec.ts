import { CHAT_TRIGGERS, E2E_APPLICATION_ID, HOSTILE_REQUEST_ID, INTERNAL_ERROR_MESSAGE } from "../stub/config";
import { expect, gotoDemoHost, launcher, openWidgetPanel, sendMessage, test } from "../fixtures/test";
import { unhandledRejections, windowErrors } from "../fixtures/probes";
import { requestsTo } from "../fixtures/stub-client";
import { widgetIn } from "../fixtures/shadow";

/**
 * Scenario 7 — the asynchronous failure path (Milestones 56 and 57), contained
 * inside a page the widget does not own.
 *
 * **What this file deliberately does not claim.** Milestone 58 also contains
 * *render* failures, and that half is **not** covered here: forcing a render
 * crash means mocking a module inside the bundle, which would need a second,
 * differently-built `widget.js` and would stop this suite driving the shipped
 * one. M58's fourteen jsdom tests cover it; this file covers what a browser adds
 * — a real `window` error event, a real unhandled rejection, a real console.
 */

const SEND_PATH = `/api/chat/applications/${E2E_APPLICATION_ID}/messages`;

test.beforeEach(async ({ page }) => {
  await gotoDemoHost(page);
});

test.describe("error containment", () => {
  test("a 500 shows a safe sentence and never the backend's own words", async ({
    page,
    pageErrors,
    consoleMessages
  }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, CHAT_TRIGGERS.serverError);

    await expect(widget.getByRole("alert")).toContainText(
      "The assistant is having trouble right now. Please try again in a moment."
    );

    // Not in the widget, not anywhere in the customer's document, and not in the
    // page's serialised HTML either.
    const html = await page.content();
    const widgetText = await widget.innerText();

    expect(widgetText).not.toContain("SQLSTATE");
    expect(widgetText).not.toContain(INTERNAL_ERROR_MESSAGE);
    expect(html).not.toContain("SQLSTATE");

    // Containment, as the browser sees it.
    expect(pageErrors).toEqual([]);
    expect(await windowErrors(page)).toEqual([]);
    expect(await unhandledRejections(page)).toEqual([]);
    expect(consoleMessages.filter((message) => message.text.includes("SQLSTATE"))).toEqual([]);
  });

  test("the failing turn leaves the customer's page and the widget working", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, CHAT_TRIGGERS.serverError);
    await expect(widget.getByRole("alert")).toBeVisible();

    // The host page is untouched.
    await expect(page.getByRole("heading", { name: "Northwind Supplies", level: 1 })).toBeVisible();

    // The panel still closes, and reopening still works.
    await widget.getByRole("button", { name: "Close", exact: true }).click();
    await expect(widget.getByRole("heading", { name: "AI Assistant" })).toHaveCount(0);

    await launcher(page).click();
    await expect(widgetIn(page).getByRole("heading", { name: "AI Assistant" })).toBeVisible();
  });

  test("a rate-limited turn keeps the text the user typed", async ({ page }) => {
    const widget = await openWidgetPanel(page);
    const composer = widget.getByLabel("Message");

    await sendMessage(widget, CHAT_TRIGGERS.rateLimited);

    await expect(widget.getByRole("alert")).toContainText(
      "That was a lot of messages at once. Please wait a moment and try again."
    );

    // A 429 never reaches the use case that stores the message, so the text is
    // still the user's to resend.
    await expect(composer).toHaveValue(CHAT_TRIGGERS.rateLimited);
  });

  test("an unparseable body is described as a transport failure, not quoted", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, CHAT_TRIGGERS.malformed);

    await expect(widget.getByRole("alert")).toContainText(
      "The assistant's reply could not be read. Please try again."
    );

    const widgetText = await widget.innerText();

    expect(widgetText).not.toContain("Gateway interstitial");
    expect(widgetText).not.toContain("doctype");
  });

  test("a hostile echoed correlation id is replaced by the one this client sent", async ({ page }) => {
    /**
     * Milestone 57's case, in the browser it was written for: the response is
     * not necessarily the backend's, so the `X-Request-Id` it echoes is not
     * necessarily bounded — and the widget prints that value as `Reference:`
     * inside the customer's own page.
     *
     * The assertion is about the fallback's **identity**, not merely the absence
     * of the hostile string: a fresh id would satisfy "not the hostile string"
     * while correlating nothing. So the id this client actually sent is captured
     * from the outgoing request and compared against what is rendered.
     */
    const sentRequestIds: string[] = [];

    page.on("request", (request) => {
      if (new URL(request.url()).pathname !== SEND_PATH) {
        return;
      }

      const headerValue = request.headers()["x-request-id"];

      if (headerValue !== undefined) {
        sentRequestIds.push(headerValue);
      }
    });

    const widget = await openWidgetPanel(page);

    await sendMessage(widget, CHAT_TRIGGERS.hostileRequestId);

    const alert = widget.getByRole("alert");

    await expect(alert).toContainText("The assistant is having trouble right now.");
    await expect(alert).toContainText("Reference:");

    await expect.poll(() => sentRequestIds.length).toBe(1);

    const outboundId = sentRequestIds[0] ?? "";
    const alertText = await alert.innerText();

    expect(outboundId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect(alertText).toContain(`Reference: ${outboundId}`);

    // Both halves at once: an implementation that leaked one while fixing the
    // other would still fail here.
    expect(alertText).not.toContain("quoted");
    expect(alertText).not.toContain("markup");
    expect(alertText).not.toContain(HOSTILE_REQUEST_ID);
    expect(await page.content()).not.toContain("<b>markup</b>");
  });

  test("the failure is reported once and the request is not retried", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, CHAT_TRIGGERS.serverError);
    await expect(widget.getByRole("alert")).toBeVisible();

    await page.waitForTimeout(1_500);

    // Nothing here retries on its own; the user decides.
    expect(await requestsTo(SEND_PATH)).toHaveLength(1);
  });
});
