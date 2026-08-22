import { buildAuthenticationHeaders } from "../../../../integrations/domain/services/integration-authentication.service.js";
import type { OpenApiParameter, Tool } from "../entities/tool.entity.js";
import type { ToolExecutionTarget } from "../ports/tool-executor.js";

export type ToolHttpRequest = {
  url: string;
  method: string;
  headers: Record<string, string>;
  /** Serialized JSON request body, or null when the tool takes no body. */
  body: string | null;
};

/** Thrown when the tool cannot be turned into a concrete request (e.g. an unfilled path template). */
export class ToolRequestBuildError extends Error {}

const CONTENT_TYPE_HEADER = "Content-Type";

/** HTTP header names are case-insensitive — compare them normalized. */
const toHeaderKey = (name: string): string => name.toLowerCase();

const withoutReservedHeaders = (
  headers: Readonly<Record<string, string>>,
  reservedHeaderNames: ReadonlySet<string>
): Record<string, string> =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !reservedHeaderNames.has(toHeaderKey(name))));

const isProvided = (value: unknown): boolean => value !== undefined && value !== null && value !== "";

const toParameterString = (value: unknown): string =>
  typeof value === "string" ? value : typeof value === "object" ? JSON.stringify(value) : String(value);

const parametersIn = (parameters: readonly OpenApiParameter[], location: OpenApiParameter["in"]): OpenApiParameter[] =>
  parameters.filter((parameter) => parameter.in === location);

/**
 * Substitutes OpenAPI `{name}` path templates. Milestone 9 stores `endpoint`
 * verbatim from the Swagger document's `paths` key, so the template syntax is
 * always OpenAPI's.
 */
const buildPath = (tool: Tool, parameters: Readonly<Record<string, unknown>>): string => {
  const path = parametersIn(tool.parameters, "path").reduce((current, parameter) => {
    const value = parameters[parameter.name];

    return isProvided(value)
      ? current.replaceAll(`{${parameter.name}}`, encodeURIComponent(toParameterString(value)))
      : current;
  }, tool.endpoint);

  if (/\{[^}]+\}/.test(path)) {
    throw new ToolRequestBuildError(`Missing value for a required path parameter in "${tool.endpoint}".`);
  }

  return path.startsWith("/") ? path : `/${path}`;
};

const buildQueryString = (tool: Tool, parameters: Readonly<Record<string, unknown>>): string => {
  const query = new URLSearchParams();

  for (const parameter of parametersIn(tool.parameters, "query")) {
    const value = parameters[parameter.name];

    if (!isProvided(value)) {
      continue;
    }

    if (Array.isArray(value)) {
      for (const item of value.filter(isProvided)) {
        query.append(parameter.name, toParameterString(item));
      }
    } else {
      query.append(parameter.name, toParameterString(value));
    }
  }

  return query.toString();
};

const buildHeaders = (tool: Tool, parameters: Readonly<Record<string, unknown>>): Record<string, string> => {
  const headers: Record<string, string> = {};

  for (const parameter of parametersIn(tool.parameters, "header")) {
    const value = parameters[parameter.name];

    if (isProvided(value)) {
      headers[parameter.name] = toParameterString(value);
    }
  }

  const cookies = parametersIn(tool.parameters, "cookie")
    .filter((parameter) => isProvided(parameters[parameter.name]))
    .map((parameter) => `${parameter.name}=${toParameterString(parameters[parameter.name])}`);

  if (cookies.length > 0) {
    headers.Cookie = cookies.join("; ");
  }

  return headers;
};

/**
 * Milestone 9 collapses an operation's whole `requestBody` into a single
 * synthetic `body` parameter, so at most one body parameter can exist.
 */
const buildBody = (tool: Tool, parameters: Readonly<Record<string, unknown>>): string | null => {
  const bodyParameter = parametersIn(tool.parameters, "body")[0];

  if (!bodyParameter) {
    return null;
  }

  const value = parameters[bodyParameter.name];

  return isProvided(value) ? JSON.stringify(value) : null;
};

/**
 * Turns a generated tool plus extracted parameter values into the concrete
 * HTTP request to send to the Main Application API, applying the owning
 * Integration's `baseApiUrl` and configured authentication.
 *
 * Pure and framework-free — the HTTP adapter only performs the call, so
 * parameter placement, URL assembly, and credential application stay unit
 * testable and reusable by any future executor.
 */
export const buildToolHttpRequest = (
  tool: Tool,
  parameters: Readonly<Record<string, unknown>>,
  target: ToolExecutionTarget
): ToolHttpRequest => {
  // baseApiUrl commonly carries a path prefix ("https://host/api"), which
  // `new URL(path, base)` would discard — so join the strings directly.
  const base = target.baseApiUrl.trim().replace(/\/+$/, "");
  const queryString = buildQueryString(tool, parameters);
  const body = buildBody(tool, parameters);

  const credentialHeaders = buildAuthenticationHeaders(target.authenticationType, target.credentials);

  // HTTP header names are case-insensitive, and `fetch` combines same-name
  // headers that differ only in case into one comma-joined value — so
  // spreading credentials last is NOT enough on its own: a Swagger-declared
  // `authorization` parameter would survive alongside `Authorization` and
  // prefix the Integration's credential with a user-influenced value. Reserve
  // the credential (and body content-type) names case-insensitively so an
  // extracted header parameter can never override, duplicate, or bypass them.
  const reservedHeaderNames = new Set(Object.keys(credentialHeaders).map(toHeaderKey));

  if (body !== null) {
    reservedHeaderNames.add(toHeaderKey(CONTENT_TYPE_HEADER));
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...withoutReservedHeaders(buildHeaders(tool, parameters), reservedHeaderNames),
    ...credentialHeaders
  };

  if (body !== null) {
    headers[CONTENT_TYPE_HEADER] = "application/json";
  }

  return {
    url: `${base}${buildPath(tool, parameters)}${queryString ? `?${queryString}` : ""}`,
    method: tool.method.toUpperCase(),
    headers,
    body
  };
};
