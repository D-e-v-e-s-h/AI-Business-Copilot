import type { WhatsAppConfig, WhatsAppConfigResolution } from "../../config/whatsapp.js";
import {
  MAX_REPORT_DELIVERY_DOCUMENT_BYTES,
  REPORT_DELIVERY_TIMEOUT_MS
} from "../../modules/reports/domain/constants/report-delivery.constants.js";
import type {
  ReportDeliveryPort,
  ReportDeliveryRequest,
  ReportDeliveryResult
} from "../../modules/reports/domain/ports/report-delivery.js";
import {
  buildReportDocumentFileName,
  describeUndeliverableSettings,
  reportDeliveryRetryDelayMs,
  shouldRetryReportDelivery
} from "../../modules/reports/domain/services/report-delivery-policy.service.js";

/** The one channel this adapter serves. */
const WHATSAPP_CHANNEL = "WHATSAPP";

const PDF_CONTENT_TYPE = "application/pdf";

type CallOutcome =
  | { kind: "ok"; body: unknown }
  | { kind: "http"; statusCode: number }
  | { kind: "transport"; message: string };

export type SleepFn = (milliseconds: number) => Promise<void>;

const realSleep: SleepFn = (milliseconds) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, milliseconds);

    // Never hold the worker process open for a backoff.
    timer.unref?.();
  });

/**
 * Architecture_Design.excalidraw's "Send WhatsApp Report" node, over the Meta
 * WhatsApp Cloud API.
 *
 * Two calls make one delivery:
 *
 *   1. `POST {base}/{phoneNumberId}/media`    — upload the PDF, receive a media id
 *   2. `POST {base}/{phoneNumberId}/messages` — send a template message carrying it
 *
 * A scheduled daily report always arrives outside the 24-hour customer-service
 * window that free-form WhatsApp messages require, so the message *must* be a
 * pre-approved template. The template's name and language therefore come from
 * configuration: they are registered with Meta by whoever owns the WhatsApp
 * Business Account, and this code cannot invent them.
 *
 * Both calls share **one** retry budget, and a media id obtained by a successful
 * upload is reused across retries of the send. That is the approved decision
 * read literally — one initial attempt plus at most two retries of *the delivery
 * operation* — and it means a transient failure never re-uploads a PDF that the
 * provider already holds, just as it never re-renders one (decision 4).
 *
 * **Never throws**, and never puts a credential anywhere it could be seen: the
 * access token appears only in an `Authorization` header, no response body is
 * read into a failure reason, and the destination number is never included in a
 * message that gets stored or notified. Failure reasons name status codes and
 * fields only.
 */
export class WhatsAppCloudReportSender implements ReportDeliveryPort {
  public constructor(
    private readonly resolution: WhatsAppConfigResolution,
    private readonly sleep: SleepFn = realSleep
  ) {}

  public async deliver(request: ReportDeliveryRequest): Promise<ReportDeliveryResult> {
    if (request.channel !== WHATSAPP_CHANNEL) {
      return { status: "SKIPPED", reason: `"${request.channel}" is not a delivery channel this sender serves.` };
    }

    if (!this.resolution.configured) {
      // Not this company's problem and not this company's fix, so it is a skip
      // rather than a failure: nobody in the tenant is notified about a
      // platform credential they cannot set.
      return { status: "SKIPPED", reason: "WhatsApp delivery is not configured on this deployment." };
    }

    // Fails closed here as well as in GenerateReportUseCase, the same way
    // HttpToolExecutor re-checks the authentication type: this port is reachable
    // by any future caller, and sending to an unvalidated destination is the one
    // mistake that cannot be taken back.
    const undeliverable = describeUndeliverableSettings({
      deliveryChannel: request.channel,
      deliveryDestination: request.destination
    });

    if (undeliverable) {
      return { status: "FAILED", reason: undeliverable, attempts: 0 };
    }

    if (request.pdf.byteLength === 0) {
      return { status: "FAILED", reason: "The rendered report is empty.", attempts: 0 };
    }

    if (request.pdf.byteLength > MAX_REPORT_DELIVERY_DOCUMENT_BYTES) {
      return {
        status: "FAILED",
        reason: `The rendered report is larger than the ${MAX_REPORT_DELIVERY_DOCUMENT_BYTES}-byte WhatsApp document limit.`,
        attempts: 0
      };
    }

    return this.attemptDelivery(this.resolution.config, request);
  }

  private async attemptDelivery(config: WhatsAppConfig, request: ReportDeliveryRequest): Promise<ReportDeliveryResult> {
    const fileName = buildReportDocumentFileName(request.applicationName, request.date);

    let attempts = 0;
    // Survives across attempts on purpose: once Meta holds the document, a
    // retry of the send must not upload it again.
    let mediaId: string | null = null;

    for (;;) {
      const upload: CallOutcome | null = mediaId ? null : await this.uploadMedia(config, request.pdf, fileName);

      let outcome: CallOutcome;

      if (upload && upload.kind !== "ok") {
        outcome = upload;
      } else {
        if (upload) {
          const uploaded = readMediaId(upload.body);

          if (!uploaded) {
            // A 2xx with no usable id is a contract break, not a transient
            // fault; retrying an identical upload cannot produce one.
            return { status: "FAILED", reason: "WhatsApp accepted the upload but returned no media id.", attempts: attempts + 1 };
          }

          mediaId = uploaded;
        }

        outcome = await this.sendTemplate(config, request, mediaId!, fileName);
      }

      attempts += 1;

      if (outcome.kind === "ok") {
        return { status: "DELIVERED", attempts };
      }

      const statusCode = outcome.kind === "http" ? outcome.statusCode : null;

      if (!shouldRetryReportDelivery(statusCode, attempts)) {
        return {
          status: "FAILED",
          reason:
            outcome.kind === "http"
              ? `WhatsApp responded with HTTP ${outcome.statusCode}.`
              : `The WhatsApp request could not be completed: ${outcome.message}`,
          attempts
        };
      }

      await this.sleep(reportDeliveryRetryDelayMs(attempts));
    }
  }

  private async uploadMedia(config: WhatsAppConfig, pdf: Buffer, fileName: string): Promise<CallOutcome> {
    const form = new FormData();

    form.set("messaging_product", "whatsapp");
    form.set("type", PDF_CONTENT_TYPE);
    // A copy into a plain Uint8Array, because a Buffer can be a view onto a
    // larger pooled ArrayBuffer and Blob would otherwise capture the pool.
    form.set("file", new Blob([new Uint8Array(pdf)], { type: PDF_CONTENT_TYPE }), fileName);

    return this.call(`${config.apiBaseUrl}/${config.phoneNumberId}/media`, config.accessToken, form);
  }

  private async sendTemplate(
    config: WhatsAppConfig,
    request: ReportDeliveryRequest,
    mediaId: string,
    fileName: string
  ): Promise<CallOutcome> {
    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: request.destination,
      type: "template",
      template: {
        name: config.templateName,
        language: { code: config.templateLanguage },
        components: [
          {
            type: "header",
            parameters: [{ type: "document", document: { id: mediaId, filename: fileName } }]
          },
          {
            // The two body parameters the template is expected to take, in the
            // order the report is described everywhere else: which application,
            // then which day. No metric, product name or narrative is ever a
            // parameter — the numbers stay inside the PDF.
            type: "body",
            parameters: [
              { type: "text", text: request.applicationName },
              { type: "text", text: request.date }
            ]
          }
        ]
      }
    };

    return this.call(`${config.apiBaseUrl}/${config.phoneNumberId}/messages`, config.accessToken, JSON.stringify(payload));
  }

  private async call(url: string, accessToken: string, body: FormData | string): Promise<CallOutcome> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REPORT_DELIVERY_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          // FormData sets its own content-type, including the multipart boundary.
          ...(typeof body === "string" ? { "content-type": "application/json" } : {})
        },
        body,
        signal: controller.signal
      });

      if (!response.ok) {
        // The body is deliberately drained and discarded. Provider error bodies
        // echo the request — including the destination number — and this
        // reason is stored in a notification a human reads.
        await response.text().catch(() => "");

        return { kind: "http", statusCode: response.status };
      }

      return { kind: "ok", body: await readJson(response) };
    } catch (error) {
      return { kind: "transport", message: error instanceof Error ? error.message : "unknown transport failure" };
    } finally {
      clearTimeout(timeout);
    }
  }
}

const readJson = async (response: Response): Promise<unknown> => {
  const raw = await response.text().catch(() => "");

  if (raw.trim().length === 0) {
    return null;
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
};

const readMediaId = (body: unknown): string | null => {
  if (typeof body !== "object" || body === null) {
    return null;
  }

  const id = (body as { id?: unknown }).id;

  return typeof id === "string" && id.length > 0 ? id : null;
};
