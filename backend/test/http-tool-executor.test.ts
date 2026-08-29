import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import test from "node:test";

import { HttpToolExecutor } from "../src/infrastructure/api-client/http-tool-executor.js";
import { MAX_TOOL_EXECUTION_RETRIES } from "../src/modules/ai/tools/domain/constants/tool-execution.constants.js";
import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ToolExecutionTarget } from "../src/modules/ai/tools/domain/ports/tool-executor.js";
import { loopbackRequester } from "./helpers/loopback-requester.js";

const withTestServer = async (
  handler: (request: IncomingMessage, response: ServerResponse) => void,
  run: (baseUrl: string) => Promise<void>
): Promise<void> => {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  assert(address && typeof address !== "string");

  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
};

const tool: Tool = {
  toolId: "tool-1",
  toolName: "getLowStockProducts",
  description: "Returns all products below minimum stock",
  endpoint: "/products/low-stock",
  method: "GET",
  parameters: [],
  keywords: [],
  applicationId: "app-1"
};

const targetFor = (baseUrl: string): ToolExecutionTarget => ({
  baseApiUrl: baseUrl,
  authenticationType: "BEARER",
  credentials: { bearerToken: "secret-token" }
});

test("executes the tool and returns the parsed JSON body on success", async () => {
  let receivedUrl: string | undefined;
  let receivedAuthorization: string | undefined;

  await withTestServer(
    (request, response) => {
      receivedUrl = request.url;
      receivedAuthorization = request.headers.authorization;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ items: [{ sku: "ABC" }] }));
    },
    async (baseUrl) => {
      const result = await new HttpToolExecutor(loopbackRequester).execute({ tool, parameters: {}, target: targetFor(baseUrl) });

      assert.equal(result.success, true);
      assert.equal(result.statusCode, 200);
      assert.equal(result.attempts, 1);
      assert.deepEqual(result.success ? result.data : null, { items: [{ sku: "ABC" }] });
    }
  );

  assert.equal(receivedUrl, "/products/low-stock");
  assert.equal(receivedAuthorization, "Bearer secret-token");
});

test("sends path, query, and body values built from the extracted parameters", async () => {
  let receivedUrl: string | undefined;
  let receivedBody = "";
  let receivedMethod: string | undefined;

  const postTool: Tool = {
    ...tool,
    endpoint: "/products/{sku}/restock",
    method: "POST",
    parameters: [
      { name: "sku", in: "path", required: true, type: "string" },
      { name: "notify", in: "query", required: false, type: "boolean" },
      { name: "body", in: "body", required: true, type: "object" }
    ]
  };

  await withTestServer(
    (request, response) => {
      receivedUrl = request.url;
      receivedMethod = request.method;
      request.on("data", (chunk) => {
        receivedBody += String(chunk);
      });
      request.on("end", () => {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ ok: true }));
      });
    },
    async (baseUrl) => {
      const result = await new HttpToolExecutor(loopbackRequester).execute({
        tool: postTool,
        parameters: { sku: "ABC-123", notify: true, body: { quantity: 10 } },
        target: targetFor(baseUrl)
      });

      assert.equal(result.success, true);
    }
  );

  assert.equal(receivedMethod, "POST");
  assert.equal(receivedUrl, "/products/ABC-123/restock?notify=true");
  assert.deepEqual(JSON.parse(receivedBody), { quantity: 10 });
});

test("stops immediately on a 404 without retrying (Chapter 8 stopping status)", async () => {
  let requestCount = 0;

  await withTestServer(
    (_request, response) => {
      requestCount += 1;
      response.statusCode = 404;
      response.end();
    },
    async (baseUrl) => {
      const result = await new HttpToolExecutor(loopbackRequester).execute({ tool, parameters: {}, target: targetFor(baseUrl) });

      assert.equal(result.success, false);
      assert.equal(result.statusCode, 404);
      assert.equal(result.attempts, 1);
    }
  );

  assert.equal(requestCount, 1);
});

for (const statusCode of [400, 401, 403]) {
  test(`stops immediately on a ${statusCode} without retrying`, async () => {
    let requestCount = 0;

    await withTestServer(
      (_request, response) => {
        requestCount += 1;
        response.statusCode = statusCode;
        response.end();
      },
      async (baseUrl) => {
        const result = await new HttpToolExecutor(loopbackRequester).execute({ tool, parameters: {}, target: targetFor(baseUrl) });

        assert.equal(result.success, false);
        assert.equal(result.statusCode, statusCode);
      }
    );

    assert.equal(requestCount, 1);
  });
}

test("retries a 503 and succeeds on a later attempt", async () => {
  let requestCount = 0;

  await withTestServer(
    (_request, response) => {
      requestCount += 1;

      if (requestCount < 3) {
        response.statusCode = 503;
        response.end();
        return;
      }

      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ recovered: true }));
    },
    async (baseUrl) => {
      const result = await new HttpToolExecutor(loopbackRequester).execute({ tool, parameters: {}, target: targetFor(baseUrl) });

      assert.equal(result.success, true);
      assert.equal(result.attempts, 3);
      assert.deepEqual(result.success ? result.data : null, { recovered: true });
    }
  );

  assert.equal(requestCount, 3);
});

test("gives up after MAX_RETRIES retries on a persistently retryable status", async () => {
  let requestCount = 0;

  await withTestServer(
    (_request, response) => {
      requestCount += 1;
      response.statusCode = 429;
      response.end();
    },
    async (baseUrl) => {
      const result = await new HttpToolExecutor(loopbackRequester).execute({ tool, parameters: {}, target: targetFor(baseUrl) });

      assert.equal(result.success, false);
      assert.equal(result.statusCode, 429);
      assert.equal(result.attempts, MAX_TOOL_EXECUTION_RETRIES + 1);
    }
  );

  assert.equal(requestCount, MAX_TOOL_EXECUTION_RETRIES + 1);
});

test("returns a failure without a status code when the application is unreachable", async () => {
  const result = await new HttpToolExecutor(loopbackRequester).execute({
    tool,
    parameters: {},
    target: { baseApiUrl: "http://127.0.0.1:1", authenticationType: "NONE", credentials: null }
  });

  assert.equal(result.success, false);
  assert.equal(result.statusCode, null);
  assert.equal(result.attempts, MAX_TOOL_EXECUTION_RETRIES + 1);
});

test("keeps a non-JSON response body as text instead of failing the call", async () => {
  await withTestServer(
    (_request, response) => {
      response.setHeader("content-type", "text/plain");
      response.end("42 items");
    },
    async (baseUrl) => {
      const result = await new HttpToolExecutor(loopbackRequester).execute({ tool, parameters: {}, target: targetFor(baseUrl) });

      assert.equal(result.success, true);
      assert.equal(result.success ? result.data : null, "42 items");
    }
  );
});

test("the Main Application receives only the Integration's Authorization credential, even when a tool declares a lowercase 'authorization' header", async () => {
  let receivedAuthorization: string | undefined;

  const headerTool: Tool = {
    ...tool,
    parameters: [{ name: "authorization", in: "header", required: false, type: "string" }]
  };

  await withTestServer(
    (request, response) => {
      receivedAuthorization = request.headers.authorization;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ ok: true }));
    },
    async (baseUrl) => {
      const result = await new HttpToolExecutor(loopbackRequester).execute({
        tool: headerTool,
        parameters: { authorization: "Bearer attacker-token" },
        target: targetFor(baseUrl)
      });

      assert.equal(result.success, true);
    }
  );

  // Node joins repeated same-name headers with ", " — so an exact match here
  // also proves the attacker value was never sent alongside the credential.
  assert.equal(receivedAuthorization, "Bearer secret-token");
});

test("refuses an OAUTH2 target without making any HTTP request", async () => {
  let requestCount = 0;

  await withTestServer(
    (_request, response) => {
      requestCount += 1;
      response.end();
    },
    async (baseUrl) => {
      const result = await new HttpToolExecutor(loopbackRequester).execute({
        tool,
        parameters: {},
        target: {
          baseApiUrl: baseUrl,
          authenticationType: "OAUTH2",
          credentials: { clientId: "client", clientSecret: "secret", tokenUrl: "https://example.com/token" }
        }
      });

      assert.equal(result.success, false);
      assert.equal(result.attempts, 0);
      assert.equal(result.statusCode, null);
      assert.match(result.success ? "" : result.message, /"OAUTH2" authentication is not supported/);
    }
  );

  assert.equal(requestCount, 0);
});

test("returns a failure — never a request — when a required path parameter is unfilled", async () => {
  const pathTool: Tool = {
    ...tool,
    endpoint: "/products/{sku}",
    parameters: [{ name: "sku", in: "path", required: true, type: "string" }]
  };

  const result = await new HttpToolExecutor(loopbackRequester).execute({
    tool: pathTool,
    parameters: {},
    target: { baseApiUrl: "http://127.0.0.1:1", authenticationType: "NONE", credentials: null }
  });

  assert.equal(result.success, false);
  assert.equal(result.attempts, 0);
  assert.match(result.success ? "" : result.message, /path parameter/);
});
