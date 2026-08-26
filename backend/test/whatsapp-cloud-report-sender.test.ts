import assert from "node:assert/strict";
import test from "node:test";

import type { WhatsAppConfigResolution } from "../src/config/whatsapp.js";
import { WhatsAppCloudReportSender } from "../src/infrastructure/whatsapp/whatsapp-cloud-report-sender.js";
import { MAX_REPORT_DELIVERY_DOCUMENT_BYTES } from "../src/modules/reports/domain/constants/report-delivery.constants.js";
import type { ReportDeliveryRequest } from "../src/modules/reports/domain/ports/report-delivery.js";
import { CustomerApi, type ReceivedRequest } from "./helpers/http.js";

/**
 * Driven against a **real local `node:http` server** rather than a patched
 * `fetch`, following http-tool-executor.test.ts: the multipart upload, the
 * Authorization header, the retries and the backoff are genuinely exercised, and
 * the test can assert exactly what the provider received — including that it
 * received nothing at all.
 *
 * No real credentials and no real network: the access token is a literal, and
 * the base URL points at 127.0.0.1. The `https://` requirement lives on the
 * environment schema (see whatsapp.config.test.ts); the adapter is handed an
 * already-resolved config, which is what lets a local server stand in here.
 */

const PHONE_NUMBER_ID = "1234567890";
const ACCESS_TOKEN = "test-access-token";
const TEMPLATE_NAME = "daily_business_report";

const PDF = Buffer.from("%PDF-1.7 fake report bytes");

const aRequest = (overrides: Partial<ReportDeliveryRequest> = {}): ReportDeliveryRequest => ({
  companyId: "company-1",
  applicationId: "app-1",
  applicationName: "Inventory ERP",
  date: "2026-08-26",
  channel: "WHATSAPP",
  destination: "+919876543210",
  pdf: PDF,
  ...overrides
});

const configuredAt = (baseUrl: string): WhatsAppConfigResolution => ({
  configured: true,
  config: {
    apiBaseUrl: baseUrl,
    accessToken: ACCESS_TOKEN,
    phoneNumberId: PHONE_NUMBER_ID,
    templateName: TEMPLATE_NAME,
    templateLanguage: "en"
  }
});

type ProviderResponse = { status: number; body?: unknown };
type ProviderScript = (path: "media" | "messages", callsForPath: number) => ProviderResponse;

/** Records the delays a run asked for, without ever waiting them out. */
const recordingSleep = () => {
  const delays: number[] = [];

  return { delays, sleep: async (milliseconds: number) => void delays.push(milliseconds) };
};

const startProvider = async (script: ProviderScript) => {
  const counts = { media: 0, messages: 0 };

  const api = new CustomerApi((received: ReceivedRequest) => {
    const path = received.url.endsWith("/media") ? "media" : "messages";

    counts[path] += 1;

    const result = script(path, counts[path]);

    return { status: result.status, body: result.body ?? {} };
  });

  await api.start();

  return { api, counts };
};

const uploadsThenSends: ProviderScript = (path) =>
  path === "media" ? { status: 200, body: { id: "media-123" } } : { status: 200, body: { messages: [{ id: "wamid.1" }] } };

const mediaRequests = (api: CustomerApi) => api.received.filter((received) => received.url.endsWith("/media"));
const messageRequests = (api: CustomerApi) => api.received.filter((received) => received.url.endsWith("/messages"));

// --------------------------------------------------------------------------
// The happy path
// --------------------------------------------------------------------------

test("uploads the PDF and sends a template message carrying it", async () => {
  const { api, counts } = await startProvider(uploadsThenSends);

  try {
    const { delays, sleep } = recordingSleep();
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), sleep).deliver(aRequest());

    assert.deepEqual(result, { status: "DELIVERED", attempts: 1 });
    assert.deepEqual(counts, { media: 1, messages: 1 });
    assert.deepEqual(delays, [], "a successful first attempt must not back off");

    // Both calls hit the configured phone number id.
    assert.equal(mediaRequests(api)[0]!.url, `/${PHONE_NUMBER_ID}/media`);
    assert.equal(messageRequests(api)[0]!.url, `/${PHONE_NUMBER_ID}/messages`);
  } finally {
    await api.stop();
  }
});

test("authenticates both calls with the platform access token", async () => {
  const { api } = await startProvider(uploadsThenSends);

  try {
    await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), recordingSleep().sleep).deliver(aRequest());

    for (const received of api.received) {
      assert.equal(received.headers.authorization, `Bearer ${ACCESS_TOKEN}`);
    }
  } finally {
    await api.stop();
  }
});

test("uploads the report as a multipart PDF, bytes intact", async () => {
  const { api } = await startProvider(uploadsThenSends);

  try {
    await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), recordingSleep().sleep).deliver(aRequest());

    const upload = mediaRequests(api)[0]!;

    assert.match(String(upload.headers["content-type"]), /^multipart\/form-data; boundary=/);
    assert.match(upload.body, /name="messaging_product"[\s\S]*?whatsapp/);
    assert.match(upload.body, /name="type"[\s\S]*?application\/pdf/);
    // The rendered document itself, not a re-render or a placeholder.
    assert.ok(upload.body.includes(PDF.toString("utf8")), "the uploaded part must carry the rendered PDF bytes");
    assert.match(upload.body, /filename="Inventory-ERP-2026-08-26\.pdf"/);
  } finally {
    await api.stop();
  }
});

test("sends the configured template, addressed to the settings' destination", async () => {
  const { api } = await startProvider(uploadsThenSends);

  try {
    await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), recordingSleep().sleep).deliver(aRequest());

    const payload = JSON.parse(messageRequests(api)[0]!.body) as Record<string, any>;

    assert.equal(payload.messaging_product, "whatsapp");
    assert.equal(payload.to, "+919876543210");
    assert.equal(payload.type, "template");
    assert.equal(payload.template.name, TEMPLATE_NAME);
    assert.deepEqual(payload.template.language, { code: "en" });

    // The header carries the uploaded document by media id — never a public URL,
    // because no report is stored anywhere a URL could point at.
    assert.deepEqual(payload.template.components[0], {
      type: "header",
      parameters: [{ type: "document", document: { id: "media-123", filename: "Inventory-ERP-2026-08-26.pdf" } }]
    });

    // Which application and which day, and nothing else: no metric, product
    // name or narrative ever becomes a template parameter.
    assert.deepEqual(payload.template.components[1], {
      type: "body",
      parameters: [
        { type: "text", text: "Inventory ERP" },
        { type: "text", text: "2026-08-26" }
      ]
    });
  } finally {
    await api.stop();
  }
});

// --------------------------------------------------------------------------
// Missing configuration
// --------------------------------------------------------------------------

test("an unconfigured platform skips delivery without calling anything", async () => {
  const { api, counts } = await startProvider(uploadsThenSends);

  try {
    const result = await new WhatsAppCloudReportSender({ configured: false, missing: [] }).deliver(aRequest());

    assert.equal(result.status, "SKIPPED");
    assert(result.status === "SKIPPED");
    assert.match(result.reason, /not configured/);
    // A skip is not a failure: nobody in the tenant could act on a platform
    // credential, so no notification is raised for it.
    assert.deepEqual(counts, { media: 0, messages: 0 });
  } finally {
    await api.stop();
  }
});

test("a partly configured platform also skips rather than half-sending", async () => {
  const result = await new WhatsAppCloudReportSender({
    configured: false,
    missing: ["WHATSAPP_TEMPLATE_NAME"]
  }).deliver(aRequest());

  assert.equal(result.status, "SKIPPED");
});

test("a channel this sender does not serve is skipped, not failed", async () => {
  const { api } = await startProvider(uploadsThenSends);

  try {
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl)).deliver(
      // A future delivery channel, as the architecture's "supports future
      // delivery channels" note anticipates.
      aRequest({ channel: "EMAIL" as ReportDeliveryRequest["channel"] })
    );

    assert.equal(result.status, "SKIPPED");
    assert.equal(api.received.length, 0);
  } finally {
    await api.stop();
  }
});

// --------------------------------------------------------------------------
// Fail-closed guards, before any call is made
// --------------------------------------------------------------------------

test("refuses to send when the settings carry no destination", async () => {
  const { api } = await startProvider(uploadsThenSends);

  try {
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl)).deliver(
      aRequest({ destination: "" })
    );

    assert.equal(result.status, "FAILED");
    assert(result.status === "FAILED");
    assert.equal(result.attempts, 0);
    assert.equal(api.received.length, 0, "nothing may be sent when there is nowhere to send it");
  } finally {
    await api.stop();
  }
});

test("refuses to send to a destination that is not a bare E.164 number", async () => {
  const { api } = await startProvider(uploadsThenSends);

  try {
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl)).deliver(
      aRequest({ destination: "+91 98765 43210" })
    );

    assert.equal(result.status, "FAILED");
    assert.equal(api.received.length, 0);
  } finally {
    await api.stop();
  }
});

test("refuses to upload an empty document", async () => {
  const { api } = await startProvider(uploadsThenSends);

  try {
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl)).deliver(
      aRequest({ pdf: Buffer.alloc(0) })
    );

    assert.equal(result.status, "FAILED");
    assert(result.status === "FAILED");
    assert.match(result.reason, /empty/);
    assert.equal(api.received.length, 0);
  } finally {
    await api.stop();
  }
});

test("refuses to upload a document larger than the provider's limit", async () => {
  const { api } = await startProvider(uploadsThenSends);

  try {
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl)).deliver(
      aRequest({ pdf: Buffer.allocUnsafe(MAX_REPORT_DELIVERY_DOCUMENT_BYTES + 1) })
    );

    assert.equal(result.status, "FAILED");
    assert.equal(api.received.length, 0, "an over-sized upload must not be attempted");
  } finally {
    await api.stop();
  }
});

// --------------------------------------------------------------------------
// Retryable failures
// --------------------------------------------------------------------------

test("retries a retryable status and succeeds, backing off approximately one second", async () => {
  const { api, counts } = await startProvider((path, call) => {
    if (path === "media") {
      return { status: 200, body: { id: "media-123" } };
    }

    return call === 1 ? { status: 503 } : { status: 200, body: { messages: [{ id: "wamid.1" }] } };
  });

  try {
    const { delays, sleep } = recordingSleep();
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), sleep).deliver(aRequest());

    assert.deepEqual(result, { status: "DELIVERED", attempts: 2 });
    assert.deepEqual(delays, [1_000]);
    assert.equal(counts.messages, 2);
  } finally {
    await api.stop();
  }
});

test("stops after one attempt plus two retries and backs off 1s then 2s", async () => {
  const { api, counts } = await startProvider((path) =>
    path === "media" ? { status: 200, body: { id: "media-123" } } : { status: 500 }
  );

  try {
    const { delays, sleep } = recordingSleep();
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), sleep).deliver(aRequest());

    assert.equal(result.status, "FAILED");
    assert(result.status === "FAILED");
    assert.equal(result.attempts, 3, "one initial attempt plus at most two retries");
    assert.deepEqual(delays, [1_000, 2_000]);
    assert.equal(counts.messages, 3);
    assert.match(result.reason, /HTTP 500/);
  } finally {
    await api.stop();
  }
});

test("every retryable status is retried to the same bound", async () => {
  for (const status of [429, 500, 502, 503, 504]) {
    const { api, counts } = await startProvider((path) =>
      path === "media" ? { status: 200, body: { id: "media-123" } } : { status }
    );

    try {
      const { sleep } = recordingSleep();
      const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), sleep).deliver(aRequest());

      assert.equal(result.status, "FAILED");
      assert(result.status === "FAILED");
      assert.equal(result.attempts, 3, `HTTP ${status} should be retried`);
      assert.equal(counts.messages, 3);
    } finally {
      await api.stop();
    }
  }
});

test("a retryable failure on the upload retries the upload", async () => {
  const { api, counts } = await startProvider((path, call) => {
    if (path === "media") {
      return call === 1 ? { status: 429 } : { status: 200, body: { id: "media-123" } };
    }

    return { status: 200, body: { messages: [{ id: "wamid.1" }] } };
  });

  try {
    const { delays, sleep } = recordingSleep();
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), sleep).deliver(aRequest());

    assert.deepEqual(result, { status: "DELIVERED", attempts: 2 });
    assert.deepEqual(delays, [1_000]);
    assert.deepEqual(counts, { media: 2, messages: 1 });
  } finally {
    await api.stop();
  }
});

test("a transport failure is retried within the same budget", async () => {
  // A server that is started and immediately stopped leaves a port nothing is
  // listening on, so every attempt is refused at the transport level.
  const { api } = await startProvider(uploadsThenSends);
  const deadBaseUrl = api.baseUrl;
  await api.stop();

  const { delays, sleep } = recordingSleep();
  const result = await new WhatsAppCloudReportSender(configuredAt(deadBaseUrl), sleep).deliver(aRequest());

  assert.equal(result.status, "FAILED");
  assert(result.status === "FAILED");
  assert.equal(result.attempts, 3);
  assert.deepEqual(delays, [1_000, 2_000]);
  assert.match(result.reason, /could not be completed/);
});

// --------------------------------------------------------------------------
// Non-retryable failures
// --------------------------------------------------------------------------

test("never retries 400, 401 or 403", async () => {
  for (const status of [400, 401, 403]) {
    const { api, counts } = await startProvider((path) =>
      path === "media" ? { status: 200, body: { id: "media-123" } } : { status }
    );

    try {
      const { delays, sleep } = recordingSleep();
      const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), sleep).deliver(aRequest());

      assert.equal(result.status, "FAILED");
      assert(result.status === "FAILED");
      assert.equal(result.attempts, 1, `HTTP ${status} must not be retried`);
      assert.deepEqual(delays, [], `HTTP ${status} must not back off`);
      assert.equal(counts.messages, 1);
      assert.match(result.reason, new RegExp(`HTTP ${status}`));
    } finally {
      await api.stop();
    }
  }
});

test("does not retry an unrecognised refusal", async () => {
  const { api, counts } = await startProvider((path) =>
    path === "media" ? { status: 200, body: { id: "media-123" } } : { status: 404 }
  );

  try {
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), recordingSleep().sleep).deliver(
      aRequest()
    );

    assert.equal(result.status, "FAILED");
    assert(result.status === "FAILED");
    assert.equal(result.attempts, 1);
    assert.equal(counts.messages, 1);
  } finally {
    await api.stop();
  }
});

test("an upload that returns no media id fails without retrying", async () => {
  const { api, counts } = await startProvider((path) =>
    path === "media" ? { status: 200, body: { unexpected: true } } : { status: 200, body: {} }
  );

  try {
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), recordingSleep().sleep).deliver(
      aRequest()
    );

    assert.equal(result.status, "FAILED");
    assert(result.status === "FAILED");
    assert.match(result.reason, /no media id/);
    assert.deepEqual(counts, { media: 1, messages: 0 });
  } finally {
    await api.stop();
  }
});

// --------------------------------------------------------------------------
// The PDF is uploaded once, never re-rendered and never re-uploaded
// --------------------------------------------------------------------------

test("a retried send reuses the already-uploaded document instead of uploading it again", async () => {
  const { api, counts } = await startProvider((path, call) => {
    if (path === "media") {
      return { status: 200, body: { id: "media-123" } };
    }

    return call < 3 ? { status: 503 } : { status: 200, body: { messages: [{ id: "wamid.1" }] } };
  });

  try {
    const { sleep } = recordingSleep();
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), sleep).deliver(aRequest());

    assert.deepEqual(result, { status: "DELIVERED", attempts: 3 });
    assert.equal(counts.messages, 3);
    // The whole point: Meta already holds the document, so two retries of the
    // send cost nothing extra in bandwidth and the report is never re-rendered.
    assert.equal(counts.media, 1, "a retried send must not re-upload the PDF");

    // Every send referenced that one upload.
    for (const received of messageRequests(api)) {
      const payload = JSON.parse(received.body) as Record<string, any>;

      assert.equal(payload.template.components[0].parameters[0].document.id, "media-123");
    }
  } finally {
    await api.stop();
  }
});

// --------------------------------------------------------------------------
// Credential and tenant isolation
// --------------------------------------------------------------------------

test("a failure reason never carries the access token, the destination or the provider's body", async () => {
  const { api } = await startProvider((path) =>
    path === "media"
      ? { status: 200, body: { id: "media-123" } }
      : {
          status: 401,
          // Meta's error bodies echo the request, so a reason built from one
          // would leak both the credential and the recipient's phone number
          // into a stored notification.
          body: { error: { message: `Invalid token ${ACCESS_TOKEN} for +919876543210`, code: 190 } }
        }
  );

  try {
    const result = await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), recordingSleep().sleep).deliver(
      aRequest()
    );

    assert(result.status === "FAILED");
    assert.equal(result.reason.includes(ACCESS_TOKEN), false, "the reason must not contain the access token");
    assert.equal(result.reason.includes("+919876543210"), false, "the reason must not contain the destination");
    assert.equal(result.reason.includes("code"), false, "the reason must not echo the provider's body");
  } finally {
    await api.stop();
  }
});

test("the access token is sent as a header and never in a URL or a body", async () => {
  const { api } = await startProvider(uploadsThenSends);

  try {
    await new WhatsAppCloudReportSender(configuredAt(api.baseUrl), recordingSleep().sleep).deliver(aRequest());

    for (const received of api.received) {
      assert.equal(received.url.includes(ACCESS_TOKEN), false);
      assert.equal(received.body.includes(ACCESS_TOKEN), false);
    }
  } finally {
    await api.stop();
  }
});

test("one tenant's report is addressed only to that tenant's destination", async () => {
  const { api } = await startProvider(uploadsThenSends);

  try {
    const sender = new WhatsAppCloudReportSender(configuredAt(api.baseUrl), recordingSleep().sleep);

    await sender.deliver(aRequest({ companyId: "company-1", destination: "+919876543210" }));
    await sender.deliver(aRequest({ companyId: "company-2", destination: "+14155550123", applicationName: "Acme" }));

    const [first, second] = messageRequests(api).map((received) => JSON.parse(received.body) as Record<string, any>);

    assert.equal(first!.to, "+919876543210");
    assert.equal(second!.to, "+14155550123");
    // The sender is stateless across calls: no destination, name or media id
    // from the first tenant survives into the second.
    assert.equal(second!.template.components[1].parameters[0].text, "Acme");
  } finally {
    await api.stop();
  }
});

test("never throws, whatever the provider does", async () => {
  // The port's contract, relied on by GenerateReportUseCase: a rejected promise
  // here would fail a report that has already been generated.
  const results = await Promise.all([
    new WhatsAppCloudReportSender({ configured: false, missing: [] }).deliver(aRequest()),
    new WhatsAppCloudReportSender(configuredAt("http://127.0.0.1:1"), recordingSleep().sleep).deliver(aRequest()),
    new WhatsAppCloudReportSender(configuredAt("not-a-url"), recordingSleep().sleep).deliver(aRequest())
  ]);

  assert.deepEqual(
    results.map((result) => result.status),
    ["SKIPPED", "FAILED", "FAILED"]
  );
});
