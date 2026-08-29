import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import test from "node:test";

import { HttpConnectionTester } from "../src/infrastructure/api-client/http-connection-tester.js";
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

test("reports success and echoes the status code for a healthy target", async () => {
  await withTestServer(
    (_request, response) => {
      response.statusCode = 200;
      response.end("ok");
    },
    async (baseUrl) => {
      const tester = new HttpConnectionTester(loopbackRequester);
      const result = await tester.test({ baseApiUrl: baseUrl, authenticationType: "NONE", credentials: null });

      assert.equal(result.success, true);
      assert.equal(result.statusCode, 200);
    }
  );
});

test("sends a Bearer Authorization header for BEARER credentials", async () => {
  let receivedAuthorization: string | undefined;

  await withTestServer(
    (request, response) => {
      receivedAuthorization = request.headers.authorization;
      response.statusCode = 200;
      response.end();
    },
    async (baseUrl) => {
      const tester = new HttpConnectionTester(loopbackRequester);
      await tester.test({
        baseApiUrl: baseUrl,
        authenticationType: "BEARER",
        credentials: { bearerToken: "secret-token" }
      });
    }
  );

  assert.equal(receivedAuthorization, "Bearer secret-token");
});

test("sends the configured header for API_KEY credentials", async () => {
  let receivedHeader: string | undefined;

  await withTestServer(
    (request, response) => {
      receivedHeader = request.headers["x-custom-key"] as string | undefined;
      response.statusCode = 200;
      response.end();
    },
    async (baseUrl) => {
      const tester = new HttpConnectionTester(loopbackRequester);
      await tester.test({
        baseApiUrl: baseUrl,
        authenticationType: "API_KEY",
        credentials: { apiKey: "key-123", headerName: "x-custom-key" }
      });
    }
  );

  assert.equal(receivedHeader, "key-123");
});

test("reports failure with statusCode when the target rejects credentials (401)", async () => {
  await withTestServer(
    (_request, response) => {
      response.statusCode = 401;
      response.end();
    },
    async (baseUrl) => {
      const tester = new HttpConnectionTester(loopbackRequester);
      const result = await tester.test({ baseApiUrl: baseUrl, authenticationType: "NONE", credentials: null });

      assert.equal(result.success, false);
      assert.equal(result.statusCode, 401);
    }
  );
});

test("reports failure with statusCode when the target returns a server error (500)", async () => {
  await withTestServer(
    (_request, response) => {
      response.statusCode = 502;
      response.end();
    },
    async (baseUrl) => {
      const tester = new HttpConnectionTester(loopbackRequester);
      const result = await tester.test({ baseApiUrl: baseUrl, authenticationType: "NONE", credentials: null });

      assert.equal(result.success, false);
      assert.equal(result.statusCode, 502);
    }
  );
});

test("reports failure without a statusCode when the target is unreachable", async () => {
  const tester = new HttpConnectionTester(loopbackRequester);

  const result = await tester.test({
    baseApiUrl: "http://127.0.0.1:1",
    authenticationType: "NONE",
    credentials: null
  });

  assert.equal(result.success, false);
  assert.equal(result.statusCode, undefined);
});
