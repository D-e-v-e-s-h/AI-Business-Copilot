import { describe, expect, it } from "vitest";
import { ApiError } from "@copilot/api-client";

import { describeError } from "./describe-error";

const apiError = (code: string, extra: { fields?: Record<string, string>; message?: string } = {}): ApiError =>
  new ApiError({
    message: extra.message ?? "backend message",
    code,
    status: 400,
    fields: extra.fields ?? null,
    requestId: "req-1"
  });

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

  it("renders the backend's own field message for a validation failure", () => {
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

  it("describes the client-side transport codes", () => {
    expect(describeError(apiError("CLIENT_TIMEOUT")).message).toContain("did not answer in time");
    expect(describeError(apiError("CLIENT_NETWORK_ERROR")).message).toContain("could not be reached");
  });

  it("surfaces the correlation id for a failure that reached the backend", () => {
    expect(describeError(apiError("RATE_LIMITED")).requestId).toBe("req-1");
  });

  it("does not crash on an error code it has never seen", () => {
    const described = describeError(apiError("SOMETHING_NEW_ENTIRELY", { message: "A new failure." }));

    expect(described.message).toBe("A new failure.");
    expect(described.retryable).toBe(true);
  });

  it("reports a throwing tokenProvider as the host's own error", () => {
    const described = describeError(new Error("No session available."));

    expect(described.message).toBe("No session available.");
    expect(described.requestId).toBeNull();
  });

  it("handles a non-Error rejection", () => {
    expect(describeError("nope").message).toBe("Something went wrong. Please try again.");
  });
});
