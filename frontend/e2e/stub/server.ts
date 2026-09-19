import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { STUB_PORT } from "./config";
import { applyCors, decideCors } from "./cors";
import { resolveRoute, routeCount, type StubRequest } from "./routes";

/**
 * The E2E stub API.
 *
 * **Test-only, and not a second backend.** It answers the frozen Chapter 9
 * envelopes on the handful of routes the specs reach, mirrors the frozen CORS
 * policy so the browser's own enforcement is observable, and does nothing else:
 * no persistence, no authentication, no validation, no clock. It verifies no JWT
 * and decodes none — `Authorization` is recorded so a spec can assert what was
 * sent, never inspected to decide an answer.
 *
 * The real backend is out of scope for CI by decision: booting it requires
 * Firestore, Redis and a real `OPENAI_API_KEY`, and a chat turn's answer is model
 * output, so no assertion about it could be stable. What these specs exist to
 * prove lives in the **browser** — real Shadow DOM scoping, real focus, real
 * CORS, a real script tag — and every one of those is observable against a
 * deterministic server.
 */

/** One request as the stub saw it. Read by specs through `GET /__stub/requests`. */
export interface RecordedRequest {
  method: string;
  pathname: string;
  query: Record<string, string>;
  origin: string | null;
  authorization: string | null;
  requestId: string | null;
  /** The parsed JSON body, or `null` for a bodyless request. */
  body: unknown;
  /** False when nothing in the route table matched — a finding, not a missing stub. */
  matched: boolean;
}

let recorded: RecordedRequest[] = [];

/** The backend's own bound on an echoed correlation id (`logger.middleware.ts`). */
const VALID_REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;

const readBody = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }

  if (chunks.length === 0) {
    return undefined;
  }

  const text = Buffer.concat(chunks).toString("utf8");

  if (text.trim() === "") {
    return undefined;
  }

  try {
    return JSON.parse(text);
  } catch {
    // The stub never receives a malformed body from the code under test; if it
    // ever does, the route handler sees `undefined` and answers its default.
    return undefined;
  }
};

const send = (
  response: ServerResponse,
  status: number,
  payload: { body?: unknown; rawBody?: string; contentType?: string; headers?: Record<string, string> }
): void => {
  const contentType = payload.contentType ?? "application/json";
  const text = payload.rawBody ?? JSON.stringify(payload.body ?? null);

  for (const [name, value] of Object.entries(payload.headers ?? {})) {
    response.setHeader(name, value);
  }

  response.statusCode = status;
  response.setHeader("Content-Type", contentType);
  response.end(text);
};

/**
 * The test-only control surface, namespaced so it can never be mistaken for a
 * product route. It is read-only plus a reset; nothing here changes how the API
 * routes answer, because those are stateless by design.
 */
const handleControl = (pathname: string, method: string, response: ServerResponse): boolean => {
  if (pathname === "/__stub/requests" && method === "GET") {
    send(response, 200, { body: recorded });
    return true;
  }

  if (pathname === "/__stub/requests" && method === "DELETE") {
    recorded = [];
    send(response, 200, { body: { cleared: true } });
    return true;
  }

  if (pathname === "/__stub/health" && method === "GET") {
    send(response, 200, { body: { ok: true, routes: routeCount } });
    return true;
  }

  return false;
};

const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
  const url = new URL(request.url ?? "/", `http://localhost:${String(STUB_PORT)}`);
  const method = request.method ?? "GET";
  const origin = typeof request.headers.origin === "string" ? request.headers.origin : undefined;

  const decision = decideCors(
    method,
    url.pathname,
    origin,
    typeof request.headers["access-control-request-method"] === "string"
      ? request.headers["access-control-request-method"]
      : undefined
  );

  applyCors(response, origin, decision);

  if (decision.isPreflight) {
    // Answered here either way, and deliberately 204 even when refused: a
    // preflight asks about a request that has not been made, so it must never
    // reach a route. A refused one simply carries no CORS headers, which is what
    // makes the browser block the call it was asking about.
    response.statusCode = 204;
    response.end();
    return;
  }

  if (handleControl(url.pathname, method, response)) {
    return;
  }

  const incomingRequestId = request.headers["x-request-id"];
  const requestId =
    typeof incomingRequestId === "string" && VALID_REQUEST_ID.test(incomingRequestId)
      ? incomingRequestId
      : randomUUID();

  const authorization = typeof request.headers.authorization === "string" ? request.headers.authorization : null;

  const stubRequest: StubRequest = {
    method,
    pathname: url.pathname,
    query: url.searchParams,
    body: await readBody(request)
  };

  const resolved = resolveRoute(stubRequest);

  recorded.push({
    method,
    pathname: url.pathname,
    query: Object.fromEntries(url.searchParams.entries()),
    origin: origin ?? null,
    authorization,
    requestId: typeof incomingRequestId === "string" ? incomingRequestId : null,
    body: stubRequest.body ?? null,
    matched: resolved !== null
  });

  if (resolved === null) {
    /**
     * **Unknown routes fail loudly.** A stub that answers a route nobody
     * intended teaches the suite a contract the backend does not have, so an
     * unmatched path is written to stderr *and* recorded — `expectNoUnexpectedRequests`
     * in `fixtures/stub.ts` fails the test that caused it, rather than leaving a
     * silent 404 to be read as a product behaviour.
     */
    process.stderr.write(`[e2e-stub] UNEXPECTED ROUTE: ${method} ${url.pathname}${url.search}\n`);

    send(response, 404, {
      body: {
        success: false,
        message: `The E2E stub has no route for ${method} ${url.pathname}. Add it deliberately or fix the caller.`,
        error: { code: "NOT_FOUND" }
      },
      headers: { "X-Request-Id": requestId }
    });
    return;
  }

  send(response, resolved.status, {
    ...resolved,
    headers: {
      // The backend echoes the id it actually used; a route may override this to
      // answer with one it should not have (the Milestone 57 case).
      "X-Request-Id": requestId,
      ...resolved.headers
    }
  });
};

export const startStubServer = async (port: number = STUB_PORT): Promise<Server> => {
  recorded = [];

  const server = createServer((request, response) => {
    void handle(request, response).catch((error: unknown) => {
      process.stderr.write(`[e2e-stub] handler failure: ${String(error)}\n`);
      response.statusCode = 500;
      response.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    // `127.0.0.1` rather than every interface: the suite only ever reaches it
    // from this machine, and a test server should not be listening on the LAN.
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  return server;
};

export const stopStubServer = async (server: Server): Promise<void> => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error === undefined) {
        resolve();
      } else {
        reject(error);
      }
    });

    // Chromium keeps connections alive between requests, and `close` waits for
    // every one of them; without this the teardown hangs until they time out.
    server.closeAllConnections();
  });
};
