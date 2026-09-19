import { describe, expect, it } from "vitest";
import { ApiError } from "@copilot/api-client";

import { describeError } from "./describe-error";

/**
 * `describeError` is the widget's safety boundary: whatever it returns is
 * rendered verbatim to somebody using the customer's shop or CRM, who has no
 * idea the Copilot exists and no way to act on an internal detail.
 *
 * Milestone 55 found two branches passing raw text straight through — the
 * non-`ApiError` one and the `default` one — and pinned them rather than fixing
 * them. Milestone 56 fixes both, so those expectations are inverted here and the
 * bulk of this file is now the negative case: that a raw message put *in* does
 * not come back *out*.
 */

const apiError = (
  code: string,
  extra: { fields?: Record<string, string>; message?: string; status?: number } = {}
): ApiError =>
  new ApiError({
    message: extra.message ?? "backend message",
    code,
    status: extra.status ?? 400,
    fields: extra.fields ?? null,
    requestId: "req-1"
  });

/** An internal detail of the kind that must never reach a user-facing string. */
const INTERNAL = "SQLSTATE[08006] could not connect to session store at 10.0.3.7:5432";

describe("describeError", () => {
  it("does not offer a retry after a 504", () => {
    const described = describeError(apiError("GATEWAY_TIMEOUT"));

    // The backend persists the user's message before running the workflow, so
    // resending would store it twice and no idempotency key exists.
    expect(described.retryable).toBe(false);
    expect(described.message).toContain("took too long");
  });

  it("offers a retry after a rate limit", () => {
    expect(describeError(apiError("RATE_LIMITED")).retryable).toBe(true);
  });

  it("does not offer a retry on an expired session", () => {
    const described = describeError(apiError("UNAUTHORIZED"));

    // The JWT belongs to the host application; the widget has no login to retry.
    expect(described.retryable).toBe(false);
    expect(described.message).toContain("session has expired");
  });

  it("does not offer a retry on FORBIDDEN or NOT_FOUND", () => {
    expect(describeError(apiError("FORBIDDEN")).retryable).toBe(false);
    expect(describeError(apiError("NOT_FOUND")).retryable).toBe(false);
  });

  it("describes the client-side transport codes", () => {
    expect(describeError(apiError("CLIENT_TIMEOUT")).message).toContain("did not answer in time");
    expect(describeError(apiError("CLIENT_NETWORK_ERROR")).message).toContain("could not be reached");
    expect(describeError(apiError("CLIENT_ABORTED")).message).toContain("cancelled");
  });

  it("surfaces the correlation id for a failure that reached the backend", () => {
    expect(describeError(apiError("RATE_LIMITED")).requestId).toBe("req-1");
  });
});

/**
 * The exception, and the whole of it.
 *
 * A `VALIDATION_ERROR` message is written for the person who typed the request
 * and is the composer's only real length feedback — the client-side counter is
 * an affordance, not validation. It is also produced before any handler runs, so
 * it cannot carry an exception's text.
 */
describe("validation failures keep the backend's own wording", () => {
  it("renders the backend's field message", () => {
    const described = describeError(
      apiError("VALIDATION_ERROR", { fields: { "body.message": "message must be at most 4000 characters" } })
    );

    expect(described.message).toBe("message must be at most 4000 characters");
  });

  it("falls back to the envelope message when validation names no field", () => {
    expect(describeError(apiError("VALIDATION_ERROR", { message: "Invalid request." })).message).toBe(
      "Invalid request."
    );
  });

  it("still says something when a validation envelope carries no message at all", () => {
    expect(describeError(apiError("VALIDATION_ERROR", { message: "" })).message).toBe(
      "Something went wrong. Please try again."
    );
  });
});

/**
 * **The Milestone 55 findings, now inverted.**
 *
 * Each of these used to return the raw string it was handed. The assertion that
 * matters in every case is the `not.toContain` — the exact replacement wording
 * may be tuned, but a raw message reaching the user may not come back.
 */
describe("no raw message survives", () => {
  it("does not pass a non-ApiError's own message through", () => {
    const described = describeError(new Error(INTERNAL));

    expect(described.message).not.toContain("SQLSTATE");
    expect(described.message).toBe("Something went wrong. Please try again.");
    expect(described.requestId).toBeNull();
    // Still worth offering back: a host whose session lookup failed once may
    // well succeed on the next turn.
    expect(described.retryable).toBe(true);
  });

  it("does not pass a host tokenProvider's rejection message through", () => {
    // The shape `resolveToken` throws when a host resolves to something unusable.
    const described = describeError(new Error("tokenProvider must resolve to a non-empty string or null."));

    expect(described.message).toBe("Something went wrong. Please try again.");
  });

  it("does not pass a non-Error rejection through", () => {
    expect(describeError("nope").message).toBe("Something went wrong. Please try again.");
    expect(describeError({ detail: INTERNAL }).message).not.toContain("SQLSTATE");
  });

  it("does not pass a CONFLICT envelope's message through", () => {
    const described = describeError(apiError("CONFLICT", { message: INTERNAL, status: 409 }));

    expect(described.message).not.toContain("SQLSTATE");
    expect(described.message).toBe("That request could not be completed. Please try again.");
  });

  /**
   * `HTTP_<status>` is what the client synthesises when a response carries no
   * envelope — a proxy's HTML 502, a WAF page. No host bug is needed to reach
   * it, which is what made this the more likely of the two leaks.
   */
  it("does not pass an unenveloped HTTP_502 message through", () => {
    const described = describeError(
      apiError("HTTP_502", { message: "Request failed with status 502.", status: 502 })
    );

    expect(described.message).not.toContain("502");
    expect(described.message).toBe("The assistant is having trouble right now. Please try again in a moment.");
  });

  it("maps an unenveloped 503 to the same server sentence", () => {
    expect(describeError(apiError("HTTP_503", { message: "Service Unavailable", status: 503 })).message).toBe(
      "The assistant is having trouble right now. Please try again in a moment."
    );
  });

  it("maps an enveloped 500 to the server sentence rather than its own message", () => {
    const described = describeError(apiError("INTERNAL_SERVER_ERROR", { message: INTERNAL, status: 500 }));

    expect(described.message).not.toContain("SQLSTATE");
    expect(described.message).toContain("having trouble right now");
  });

  it("does not pass a malformed-response message through", () => {
    const described = describeError(
      apiError("CLIENT_MALFORMED_RESPONSE", { message: "Unexpected token < in JSON at position 0", status: 200 })
    );

    expect(described.message).not.toContain("JSON");
    expect(described.message).toBe("The assistant's reply could not be read. Please try again.");
  });

  it("does not pass an unrecognised code's message through", () => {
    const described = describeError(apiError("SOMETHING_NEW_ENTIRELY", { message: INTERNAL }));

    expect(described.message).not.toContain("SQLSTATE");
    expect(described.message).toBe("Something went wrong. Please try again.");
    expect(described.retryable).toBe(true);
  });

  /**
   * An unrecognised code is still described, because a failure with no sentence
   * at all is worse than a general one — but the sentence comes from the status,
   * which is structured and safe, never from the message.
   */
  it("derives an unrecognised code's description from its status alone", () => {
    expect(describeError(apiError("NEW_AUTH_CODE", { message: INTERNAL, status: 401 })).message).toContain(
      "session has expired"
    );
    expect(describeError(apiError("NEW_PERMISSION_CODE", { message: INTERNAL, status: 403 })).message).toContain(
      "permission"
    );
    expect(describeError(apiError("NEW_MISSING_CODE", { message: INTERNAL, status: 404 })).message).toContain(
      "not available"
    );
    expect(describeError(apiError("NEW_LIMIT_CODE", { message: INTERNAL, status: 429 })).message).toContain(
      "lot of messages"
    );
  });

  it("does not offer a retry after an unenveloped 504 either", () => {
    const described = describeError(apiError("HTTP_504", { message: "Gateway Time-out", status: 504 }));

    expect(described.message).toContain("took too long");
    expect(described.retryable).toBe(false);
  });

  it("falls back to the generic sentence when an unknown failure has no status", () => {
    // `status: null` is what the client records for a failure that never
    // produced a response, so there is nothing structured left to describe.
    const described = describeError(
      new ApiError({ message: INTERNAL, code: "MYSTERY", status: null, fields: null, requestId: null })
    );

    expect(described.message).toBe("Something went wrong. Please try again.");
    expect(described.requestId).toBeNull();
  });

  /**
   * The blanket guard. Anything a caller can construct, run through the whole
   * function, must not carry the internal string back out — so a branch added
   * later that forwards a message fails here even if nobody remembers to write
   * its own test.
   *
   * `VALIDATION_ERROR` is deliberately absent from this list, and it is the only
   * absence. It is the one sanctioned passthrough, argued for at its own branch
   * and covered by its own tests above; a backend that files an internal detail
   * under a 400 validation envelope is a backend bug, not a gap here. Adding any
   * second code to this exception list is the change this test exists to stop.
   */
  it("never returns the internal string, whatever the code", () => {
    const codes = [
      "UNAUTHORIZED",
      "FORBIDDEN",
      "NOT_FOUND",
      "CONFLICT",
      "RATE_LIMITED",
      "INTERNAL_SERVER_ERROR",
      "GATEWAY_TIMEOUT",
      "CLIENT_TIMEOUT",
      "CLIENT_ABORTED",
      "CLIENT_NETWORK_ERROR",
      "CLIENT_MALFORMED_RESPONSE",
      "HTTP_500",
      "HTTP_502",
      "HTTP_503",
      "HTTP_504",
      "UNHEARD_OF"
    ];

    for (const code of codes) {
      for (const status of [null, 400, 401, 403, 404, 409, 429, 500, 502, 503, 504]) {
        const described = describeError(
          new ApiError({ message: INTERNAL, code, status, fields: null, requestId: "req-1" })
        );

        expect(described.message, `${code} @ ${String(status)}`).not.toContain("SQLSTATE");
        expect(described.message, `${code} @ ${String(status)}`).not.toContain("10.0.3.7");
      }
    }
  });

  /**
   * The same guard for the `fields` path, which `VALIDATION_ERROR` is allowed
   * to read. It is allowed to read `body.message` — the composer's own field —
   * and nothing else, so an internal detail filed under another key is not a way
   * in.
   */
  it("reads only body.message from a validation envelope's fields", () => {
    const described = describeError(
      apiError("VALIDATION_ERROR", { fields: { "body.applicationId": INTERNAL }, message: "Invalid request." })
    );

    expect(described.message).toBe("Invalid request.");
  });
});
