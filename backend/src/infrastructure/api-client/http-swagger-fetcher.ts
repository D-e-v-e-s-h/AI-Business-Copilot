import type { SwaggerFetcher } from "../../modules/integrations/domain/repository/swagger-fetcher.js";
import { safeHttpsRequest, type SafeHttpsRequester } from "./safe-http-client.js";

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * The largest OpenAPI document this will download — Milestone 33.
 *
 * The most generous of the three outbound caps, because this is the largest
 * artifact any of them legitimately fetches and the one fetched least often: an
 * admin-triggered generate-tools call, plus one six-hourly sync per
 * integration. A business application's OpenAPI document is typically 50 KB to
 * 1 MB, so 5 MB is roughly 5-100x real headroom, and a multi-module ERP with
 * several hundred operations still fits comfortably.
 *
 * It deliberately does *not* stretch to cover hyperscale public API
 * descriptions (Stripe's is around 6 MB, GitHub's larger still). Those are not
 * what an Integration points at — the target is the customer's own application.
 *
 * Sized with the real memory cost in mind rather than the wire size: this body
 * is `JSON.parse`d, and the resulting object graph typically runs several times
 * the text it came from.
 */
export const MAX_SWAGGER_RESPONSE_BYTES = 5 * 1024 * 1024;

/**
 * Downloads a customer's OpenAPI document.
 *
 * Milestone 31 routed this through `safeHttpsRequest`: the URL is tenant-supplied
 * and is fetched again by the six-hourly sync job with no user present, so it is
 * the longest-lived of the three outbound paths and the one most worth guarding.
 *
 * No message here names the URL or carries a transport detail. This one's text
 * reaches the client — `SwaggerToolPipeline` folds it into a 400 — so a raw
 * `ECONNREFUSED 127.0.0.1:6379` would have made tool generation an internal port
 * scanner just as surely as the connection test would.
 */
export class HttpSwaggerFetcher implements SwaggerFetcher {
  public constructor(private readonly requester: SafeHttpsRequester = safeHttpsRequest) {}

  public async fetch(swaggerUrl: string): Promise<unknown> {
    const response = await this.requester({
      url: swaggerUrl,
      method: "GET",
      timeoutMs: REQUEST_TIMEOUT_MS,
      maxResponseBytes: MAX_SWAGGER_RESPONSE_BYTES,
      label: "swagger-fetch"
    });

    if (response.status < 200 || response.status >= 300) {
      throw new Error(`the document could not be downloaded (HTTP ${response.status}).`);
    }

    try {
      return JSON.parse(response.body) as unknown;
    } catch {
      throw new Error("the downloaded document is not valid JSON.");
    }
  }
}
