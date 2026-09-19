import { CHAT_REPLY } from "../stub/data";
import { DEMO_CUSTOMER_TOKEN, E2E_APPLICATION_ID, STUB_BASE_URL } from "../stub/config";
import { expect, gotoDemoHost, openWidgetPanel, sendMessage, test, transcript } from "../fixtures/test";
import { requestsTo } from "../fixtures/stub-client";

/**
 * Scenario 6 — `tokenProvider` and the Authorization header.
 *
 * The frozen authentication model: the Copilot has no login and issues no
 * tokens. demo-host's `tokenProvider` hands over the session the customer's own
 * application already has, and the widget asks for it **per request** rather than
 * once at mount, so a host that rotates its token needs no cooperation.
 *
 * What a browser adds over jsdom is real storage. "The token is never persisted"
 * is a claim about `localStorage`, `sessionStorage` and `document.cookie` as the
 * browser actually implements them, not as a test double reports them.
 */

const SEND_PATH = `/api/chat/applications/${E2E_APPLICATION_ID}/messages`;

/** The backend's own bound on a correlation id (`logger.middleware.ts`). */
const VALID_REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;

test.beforeEach(async ({ page }) => {
  await gotoDemoHost(page);
});

test.describe("authentication", () => {
  test("attaches the host's token as a Bearer credential", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "How many orders today?");
    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();

    const [send] = await requestsTo(SEND_PATH);

    expect(send?.authorization).toBe(`Bearer ${DEMO_CUSTOMER_TOKEN}`);
  });

  test("asks the host for a token on every request, not once at mount", async ({ page }) => {
    /**
     * The page's own `tokenProvider` is replaced here through the **public**
     * `init` API — the same call demo-host makes — so what is under test is
     * still the shipped widget. Each call answers with a different token, which
     * is only observable if the widget asks again.
     */
    await page.evaluate(
      ({ applicationId, apiBaseUrl }) => {
        const global = window as unknown as {
          AIBusinessCopilot: {
            init: (config: {
              applicationId: string;
              apiBaseUrl: string;
              tokenProvider: () => Promise<string>;
            }) => unknown;
          };
        };

        let calls = 0;

        global.AIBusinessCopilot.init({
          applicationId,
          apiBaseUrl,
          tokenProvider: async () => {
            calls += 1;

            return `rotating-token-${String(calls)}`;
          }
        });
      },
      { applicationId: E2E_APPLICATION_ID, apiBaseUrl: STUB_BASE_URL }
    );

    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "First question");
    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();

    await sendMessage(widget, "Second question");
    await expect(transcript(widget).getByText("Second question")).toBeVisible();

    const sends = await requestsTo(SEND_PATH);

    expect(sends).toHaveLength(2);
    expect(sends[0]?.authorization).toBe("Bearer rotating-token-1");
    expect(sends[1]?.authorization).toBe("Bearer rotating-token-2");
  });

  test("never persists the token in the browser", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "How many orders today?");
    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();

    const persisted = await page.evaluate(() => ({
      local: Object.entries({ ...localStorage }),
      session: Object.entries({ ...sessionStorage }),
      cookie: document.cookie
    }));

    const serialised = JSON.stringify(persisted);

    expect(serialised).not.toContain("e2e-customer-token");
    expect(persisted.local).toEqual([]);
    expect(persisted.session).toEqual([]);
  });

  test("carries a bounded correlation id on every request", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "How many orders today?");
    await expect(transcript(widget).getByText(CHAT_REPLY)).toBeVisible();

    const [send] = await requestsTo(SEND_PATH);

    expect(send?.requestId ?? "").toMatch(VALID_REQUEST_ID);
  });

  test("a rejecting tokenProvider sends nothing and says so safely", async ({ page }) => {
    await page.evaluate(
      ({ applicationId, apiBaseUrl }) => {
        const global = window as unknown as {
          AIBusinessCopilot: {
            init: (config: {
              applicationId: string;
              apiBaseUrl: string;
              tokenProvider: () => Promise<string>;
            }) => unknown;
          };
        };

        global.AIBusinessCopilot.init({
          applicationId,
          apiBaseUrl,
          // The shape of a host's own failure: a message written for an
          // operator, carrying internals no end user should read.
          tokenProvider: async () => {
            throw new Error("SQLSTATE[08006] session store unreachable at 10.0.0.14:5432");
          }
        });
      },
      { applicationId: E2E_APPLICATION_ID, apiBaseUrl: STUB_BASE_URL }
    );

    const widget = await openWidgetPanel(page);

    await sendMessage(widget, "How many orders today?");

    await expect(widget.getByRole("alert")).toContainText("Something went wrong. Please try again.");

    // Nothing was sent: the failure happened before the request was built.
    expect(await requestsTo(SEND_PATH)).toHaveLength(0);

    // And the host's own words never reached the customer's end user.
    const documentText = await page.evaluate(() => document.documentElement.innerText);
    const widgetText = (await widget.innerText()) ?? "";

    expect(widgetText).not.toContain("SQLSTATE");
    expect(documentText).not.toContain("SQLSTATE");
  });
});
