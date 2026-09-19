import { CHAT_REPLY } from "../stub/data";
import { DEMO_HOST_BASE_URL, E2E_APPLICATION_ID, STUB_BASE_URL, UNREGISTERED_APPLICATION_ID } from "../stub/config";
import {
  expect,
  gotoDemoHost,
  openWidgetPanel,
  reinitWidget,
  sendMessage,
  test,
  transcript
} from "../fixtures/test";
import { requestsTo, stubRequests } from "../fixtures/stub-client";

/**
 * Scenario 8 — browser-enforced CORS.
 *
 * The frozen policy splits origins in two: platform origins come from
 * `ALLOWED_ORIGINS`, and a widget's origins come from **its own integration's**
 * `allowedOrigins`, consulted only on the `/api/chat/applications/:id/…` route
 * shape — so registering an origin for one application cannot unlock another's
 * chat endpoint, let alone the platform API surface.
 *
 * Both halves are exercised from the same page at the same origin: one
 * application that lists demo-host, and one that lists nothing. **No jsdom suite
 * can observe this** — jsdom implements no CORS at all, so every one of these
 * requests would simply succeed there.
 */

const SEND_PATH = `/api/chat/applications/${E2E_APPLICATION_ID}/messages`;
const REFUSED_SEND_PATH = `/api/chat/applications/${UNREGISTERED_APPLICATION_ID}/messages`;

test.beforeEach(async ({ page }) => {
  await gotoDemoHost(page);
});

test.describe("cross-origin policy", () => {
  test("a registered origin is permitted and the turn completes", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "How many orders today?");
    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();

    const sends = await requestsTo(SEND_PATH);

    expect(sends).toHaveLength(1);
    expect(sends[0]?.origin).toBe(DEMO_HOST_BASE_URL);
  });

  test("an application with no registered origin is blocked by the browser", async ({ page }) => {
    await reinitWidget(page, { applicationId: UNREGISTERED_APPLICATION_ID, apiBaseUrl: STUB_BASE_URL });

    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "How many orders today?");

    await expect(widget.getByRole("alert")).toContainText(
      "The assistant could not be reached. Please check your connection and try again."
    );

    /**
     * The proof that this was the browser and not the server: the preflight for
     * this application's route carried no `Access-Control-Allow-Origin`, so
     * Chromium never issued the POST at all. The stub therefore recorded no send
     * on either path, and the widget saw a transport failure rather than an HTTP
     * status — which is exactly what `CLIENT_NETWORK_ERROR` means.
     */
    expect(await requestsTo(REFUSED_SEND_PATH)).toHaveLength(0);
    expect(await requestsTo(SEND_PATH)).toHaveLength(0);

    const allRequests = await stubRequests();

    expect(allRequests.filter((request) => request.method === "POST")).toEqual([]);
  });

  test("the refusal is described in the widget's own safe vocabulary", async ({ page }) => {
    await reinitWidget(page, { applicationId: UNREGISTERED_APPLICATION_ID, apiBaseUrl: STUB_BASE_URL });

    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "How many orders today?");
    await expect(widget.getByRole("alert")).toBeVisible();

    const widgetText = await widget.innerText();

    expect(widgetText).not.toContain("CORS");
    expect(widgetText).not.toContain("Access-Control");
    expect(widgetText).not.toContain("Failed to fetch");
  });

  test("the customer's page keeps working when its origin is refused", async ({ page }) => {
    await reinitWidget(page, { applicationId: UNREGISTERED_APPLICATION_ID, apiBaseUrl: STUB_BASE_URL });

    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "How many orders today?");
    await expect(widget.getByRole("alert")).toBeVisible();

    await expect(page.getByRole("heading", { name: "Northwind Supplies", level: 1 })).toBeVisible();
    await expect(widget.getByLabel("Message")).toBeEnabled();
  });
});
