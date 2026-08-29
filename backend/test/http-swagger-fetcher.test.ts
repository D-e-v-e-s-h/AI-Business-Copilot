import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import test from "node:test";

import { HttpSwaggerFetcher } from "../src/infrastructure/api-client/http-swagger-fetcher.js";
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

test("downloads and parses a valid JSON Swagger/OpenAPI document", async () => {
  const document = { openapi: "3.0.0", paths: {} };

  await withTestServer(
    (_request, response) => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(document));
    },
    async (baseUrl) => {
      const fetcher = new HttpSwaggerFetcher(loopbackRequester);
      const result = await fetcher.fetch(baseUrl);

      assert.deepEqual(result, document);
    }
  );
});

test("throws when the server returns a non-2xx status", async () => {
  await withTestServer(
    (_request, response) => {
      response.statusCode = 404;
      response.end("Not Found");
    },
    async (baseUrl) => {
      const fetcher = new HttpSwaggerFetcher(loopbackRequester);

      await assert.rejects(() => fetcher.fetch(baseUrl), /HTTP 404/);
    }
  );
});

test("throws a clear error when the response body is not valid JSON", async () => {
  await withTestServer(
    (_request, response) => {
      response.statusCode = 200;
      response.end("<html>not json</html>");
    },
    async (baseUrl) => {
      const fetcher = new HttpSwaggerFetcher(loopbackRequester);

      await assert.rejects(() => fetcher.fetch(baseUrl), /not valid JSON/);
    }
  );
});

test("throws when the target is unreachable", async () => {
  const fetcher = new HttpSwaggerFetcher(loopbackRequester);

  await assert.rejects(() => fetcher.fetch("http://127.0.0.1:1"));
});
