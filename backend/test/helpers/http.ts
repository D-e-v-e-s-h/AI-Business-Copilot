import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

/**
 * A real local HTTP server standing in for the customer's Main Application API.
 *
 * The existing adapter tests (http-tool-executor, http-connection-tester,
 * http-swagger-fetcher) already test against a real `node:http` server rather
 * than patching `fetch`, so the integration tests follow the same convention:
 * the outbound call, its headers, its retries and its timeouts are genuinely
 * exercised end to end, and a test can assert exactly what the customer API
 * received — including that it received nothing at all.
 */
export type ReceivedRequest = {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
};

export type CustomerApiHandler = (
  request: ReceivedRequest,
  attempt: number
) => { status: number; body?: unknown; contentType?: string };

export class CustomerApi {
  private server?: Server;

  private port = 0;

  public readonly received: ReceivedRequest[] = [];

  public constructor(private readonly handler: CustomerApiHandler) {}

  public async start(): Promise<void> {
    this.server = createServer((request: IncomingMessage, response: ServerResponse) => {
      // Milestone 33 tests make the client cut the connection mid-body once a
      // response passes its size cap. The resulting write failure surfaces here
      // as a ServerResponse 'error'; unhandled, it would take the test process
      // down instead of the request.
      response.on("error", () => undefined);

      const chunks: Buffer[] = [];

      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const received: ReceivedRequest = {
          method: request.method ?? "GET",
          url: request.url ?? "/",
          headers: request.headers,
          body: Buffer.concat(chunks).toString("utf8")
        };

        this.received.push(received);

        const result = this.handler(received, this.received.length);
        const payload = result.body === undefined ? "" : JSON.stringify(result.body);

        response.writeHead(result.status, { "content-type": result.contentType ?? "application/json" });
        response.end(payload);
      });
    });

    this.server.listen(0, "127.0.0.1");
    await once(this.server, "listening");

    const address = this.server.address();

    if (!address || typeof address === "string") {
      throw new Error("Customer API failed to bind a port.");
    }

    this.port = address.port;
  }

  public get baseUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** Requests aimed at a given path, for asserting which tools actually ran. */
  public receivedFor(pathPrefix: string): ReceivedRequest[] {
    return this.received.filter((request) => request.url.startsWith(pathPrefix));
  }

  public async stop(): Promise<void> {
    if (!this.server) {
      return;
    }

    this.server.close();
    await once(this.server, "close");
    this.server = undefined;
  }
}

export type HttpResponse = {
  status: number;
  contentType: string;
  body: string;
  json: any;
  /** Lower-cased response header names, for the Milestone 28 X-Request-Id echo. */
  headers: Record<string, string>;
};

/**
 * Issues a real request against an Express app mounted on a real server, so the
 * full middleware chain — including body parsing, which is where two of the
 * Milestone 17 conformance fixes live — runs exactly as it does in production.
 */
export const request = async (
  app: (request: IncomingMessage, response: ServerResponse) => void,
  path: string,
  options: { method?: string; token?: string; body?: unknown; rawBody?: string; headers?: Record<string, string> } = {}
): Promise<HttpResponse> => {
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Test server failed to bind a port.");
  }

  try {
    const hasBody = options.body !== undefined || options.rawBody !== undefined;
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method: options.method ?? (hasBody ? "POST" : "GET"),
      headers: {
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...(hasBody ? { "content-type": "application/json" } : {}),
        ...options.headers
      },
      body: options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body))
    });

    const body = await response.text();
    let json: unknown;

    try {
      json = JSON.parse(body);
    } catch {
      json = undefined;
    }

    const headers: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      headers[name.toLowerCase()] = value;
    });

    return {
      status: response.status,
      contentType: response.headers.get("content-type") ?? "",
      body,
      json,
      headers
    };
  } finally {
    server.close();
    await once(server, "close");
  }
};
