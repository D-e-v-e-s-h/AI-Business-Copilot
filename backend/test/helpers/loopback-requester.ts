import { request as httpRequest } from "node:http";

import {
  BoundedBodyReader,
  isRedirectStatus,
  OutboundRequestError,
  type SafeHttpsRequest,
  type SafeHttpsRequester,
  type SafeHttpsResponse
} from "../../src/infrastructure/api-client/safe-http-client.js";

/**
 * The transport the suite injects when a test points an outbound client at the
 * local `CustomerApi` server — Milestone 31.
 *
 * Milestone 31's policy is absolute in production: https only, no plaintext, no
 * loopback, no environment override. That is also, unavoidably, a policy against
 * `http://127.0.0.1:<port>`, which is what every integration test in this suite
 * has used since Milestone 17 to exercise the *real* outbound path — real
 * socket, real headers, real status codes, real retries, real timeouts. Serving
 * those tests over https instead would mean committing a private key to the
 * repository.
 *
 * So the seam is the **transport**, not the policy. The three clients take a
 * requester whose default is the guarded one; a test may substitute this, which
 * performs the same request over plain HTTP against loopback and keeps every
 * other behaviour identical — including refusing redirects and the same failure
 * type. Nothing in `src/` can reach it, and the destination policy itself is
 * covered against the real guarded client in `test/outbound-policy.test.ts`.
 */
export const loopbackRequester: SafeHttpsRequester = async (input: SafeHttpsRequest): Promise<SafeHttpsResponse> => {
  let url: URL;

  try {
    url = new URL(input.url);
  } catch {
    throw new OutboundRequestError("INVALID_URL");
  }

  return new Promise<SafeHttpsResponse>((resolve, reject) => {
    let settled = false;

    const fail = (reason: Parameters<typeof OutboundRequestError.prototype.constructor>[0]): void => {
      if (settled) {
        return;
      }

      settled = true;
      reject(new OutboundRequestError(reason));
    };

    const request = httpRequest(
      url,
      { method: input.method, headers: { ...input.headers }, timeout: input.timeoutMs },
      (response) => {
        const status = response.statusCode ?? 0;

        if (isRedirectStatus(status)) {
          response.destroy();
          fail("REDIRECT_REFUSED");

          return;
        }

        // Milestone 33. The size cap is shared with the guarded client through
        // `BoundedBodyReader` rather than copied: this transport exists to keep
        // every behaviour identical except the scheme, and a limit that only
        // the production path applied would leave the suite green over an
        // uncapped read.
        const reader = new BoundedBodyReader(input.maxResponseBytes);

        response.on("data", (chunk: Buffer) => {
          if (reader.push(chunk)) {
            return;
          }

          fail("RESPONSE_TOO_LARGE");
          response.destroy();
        });

        response.on("end", () => {
          if (settled) {
            return;
          }

          settled = true;
          resolve({
            status,
            contentType: response.headers["content-type"] ?? "",
            body: reader.toBody()
          });
        });

        response.on("error", () => fail("UNREACHABLE"));
      }
    );

    request.on("timeout", () => {
      request.destroy();
      fail("TIMEOUT");
    });

    request.on("error", () => fail("UNREACHABLE"));

    if (input.body !== undefined && input.body !== null) {
      request.write(input.body);
    }

    request.end();
  });
};
