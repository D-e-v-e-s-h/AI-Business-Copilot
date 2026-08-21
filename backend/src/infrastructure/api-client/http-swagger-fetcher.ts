import type { SwaggerFetcher } from "../../modules/integrations/domain/repository/swagger-fetcher.js";

const REQUEST_TIMEOUT_MS = 10_000;

export class HttpSwaggerFetcher implements SwaggerFetcher {
  public async fetch(swaggerUrl: string): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(swaggerUrl, { method: "GET", signal: controller.signal });

      if (!response.ok) {
        throw new Error(`Received HTTP ${response.status} from ${swaggerUrl}.`);
      }

      try {
        return await response.json();
      } catch {
        throw new Error(`The response from ${swaggerUrl} is not valid JSON.`);
      }
    } catch (error) {
      throw error instanceof Error
        ? error
        : new Error(`Failed to download the Swagger/OpenAPI document from ${swaggerUrl}.`);
    } finally {
      clearTimeout(timeout);
    }
  }
}
