import { z } from "zod";

import type { OpenApiParameter } from "../entities/generated-tool.entity.js";

/**
 * Thrown for any structurally-invalid or unsupported OpenAPI document. Kept as a
 * plain Error (not AppError) so this stays a pure, HTTP-framework-agnostic domain
 * service — the use case is responsible for translating it into an AppError.
 */
export class InvalidOpenApiDocumentError extends Error {}

const OPENAPI_3_VERSION_PATTERN = /^3\.\d+\.\d+$/;

/**
 * Intentionally NOT .strict()/.passthrough()-free: real-world OpenAPI documents
 * carry many fields (servers, components, tags, security, vendor x- extensions)
 * this backend does not model. Unlike our own request DTOs, unknown fields here
 * must be tolerated, not rejected — passthrough() only validates what we need.
 */
const openApiDocumentSchema = z
  .object({
    openapi: z.string(),
    info: z.record(z.string(), z.unknown()).optional(),
    paths: z.record(z.string(), z.record(z.string(), z.unknown())).default({})
  })
  .passthrough();

export type OpenApiDocument = z.infer<typeof openApiDocumentSchema>;

export type OpenApiOperation = {
  operationId: string;
  method: string;
  path: string;
  summary: string;
  parameters: OpenApiParameter[];
};

const HTTP_METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"] as const;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Validates that `raw` is a supported OpenAPI 3.x document. Swagger 2.0 and
 * anything missing the required shape are rejected — full JSON-schema-level
 * OpenAPI compliance validation is out of scope for this milestone.
 */
export const parseOpenApiDocument = (raw: unknown): OpenApiDocument => {
  if (!isPlainObject(raw)) {
    throw new InvalidOpenApiDocumentError("The Swagger/OpenAPI document must be a JSON object.");
  }

  if (!("openapi" in raw) && "swagger" in raw) {
    throw new InvalidOpenApiDocumentError(
      "Swagger 2.0 documents are not supported. Provide an OpenAPI 3.x document."
    );
  }

  const result = openApiDocumentSchema.safeParse(raw);

  if (!result.success) {
    throw new InvalidOpenApiDocumentError(
      "The document is not a valid OpenAPI document (missing or malformed required fields)."
    );
  }

  if (!OPENAPI_3_VERSION_PATTERN.test(result.data.openapi)) {
    throw new InvalidOpenApiDocumentError(
      `Unsupported OpenAPI version "${result.data.openapi}". Only OpenAPI 3.x is supported.`
    );
  }

  return result.data;
};

const extractParameters = (rawParameters: unknown, rawRequestBody: unknown): OpenApiParameter[] => {
  const parameters: OpenApiParameter[] = [];

  if (Array.isArray(rawParameters)) {
    for (const rawParameter of rawParameters) {
      // Skips $ref parameter objects and anything malformed — resolving
      // components/parameters $refs is out of scope for this milestone.
      if (!isPlainObject(rawParameter) || typeof rawParameter.name !== "string" || typeof rawParameter.in !== "string") {
        continue;
      }

      const location = rawParameter.in;

      if (location !== "path" && location !== "query" && location !== "header" && location !== "cookie") {
        continue;
      }

      const schema = isPlainObject(rawParameter.schema) ? rawParameter.schema : undefined;
      const type = typeof schema?.type === "string" ? schema.type : "unknown";

      parameters.push({ name: rawParameter.name, in: location, required: rawParameter.required === true, type });
    }
  }

  if (isPlainObject(rawRequestBody)) {
    parameters.push({ name: "body", in: "body", required: rawRequestBody.required === true, type: "object" });
  }

  return parameters;
};

const toPascalSegment = (segment: string): string => {
  const cleaned = segment.replace(/[{}]/g, "");
  return cleaned.length === 0 ? "" : cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
};

const synthesizeOperationId = (method: string, path: string): string => {
  const segments = path.split("/").filter(Boolean).map(toPascalSegment).filter(Boolean);
  return `${method.toLowerCase()}${segments.join("")}`;
};

/** Walks `document.paths`, extracting one OpenApiOperation per method defined on each path. */
export const extractOperations = (document: OpenApiDocument): OpenApiOperation[] => {
  const operations: OpenApiOperation[] = [];

  for (const [path, pathItem] of Object.entries(document.paths)) {
    if (!isPlainObject(pathItem)) {
      continue;
    }

    for (const method of HTTP_METHODS) {
      const rawOperation = pathItem[method];

      if (!isPlainObject(rawOperation)) {
        continue;
      }

      const operationId =
        typeof rawOperation.operationId === "string" && rawOperation.operationId.trim().length > 0
          ? rawOperation.operationId.trim()
          : synthesizeOperationId(method, path);

      const summary =
        (typeof rawOperation.summary === "string" && rawOperation.summary.trim()) ||
        (typeof rawOperation.description === "string" && rawOperation.description.trim()) ||
        `${method.toUpperCase()} ${path}`;

      operations.push({
        operationId,
        method: method.toUpperCase(),
        path,
        summary,
        parameters: extractParameters(rawOperation.parameters, rawOperation.requestBody)
      });
    }
  }

  return operations;
};
