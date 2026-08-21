/**
 * Downloads the raw Swagger/OpenAPI document from a URL and returns it parsed
 * as JSON. Implementations must throw a plain Error (network failure, non-2xx
 * response, invalid JSON, timeout) — GenerateToolsUseCase is responsible for
 * translating that into an AppError for the HTTP boundary.
 */
export interface SwaggerFetcher {
  fetch(swaggerUrl: string): Promise<unknown>;
}
