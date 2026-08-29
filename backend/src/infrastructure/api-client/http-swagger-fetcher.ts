import type { SwaggerFetcher } from "../../modules/integrations/domain/repository/swagger-fetcher.js";
import { safeHttpsRequest, type SafeHttpsRequester } from "./safe-http-client.js";

const REQUEST_TIMEOUT_MS = 10_000;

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
