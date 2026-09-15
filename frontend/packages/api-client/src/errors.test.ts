import { describe, expect, it } from "vitest";

import { ApiError, toApiError, toFieldErrors } from "./errors";

/**
 * The key shapes below are the backend's, not invented here. Its validation
 * middleware builds each key as `[component, ...issue.path].join(".")`
 * (`shared/middleware/validation.middleware.ts`), and its own tests assert
 * exactly these strings — `fields["body.baseApiUrl"]` in
 * `integration.controller.test.ts`, `fields["body.permissions.0"]` in
 * `ai-permission.controller.test.ts`.
 *
 * A form indexing these by its own field names is the bug this guards: reading
 * `fields.applicationName` against a key of `body.applicationName` silently
 * renders nothing, and the user sees a form that does not respond.
 */

/** Builds the error a real 400 produces, through the real normaliser. */
const validationError = (fields: Record<string, string>): ApiError =>
  toApiError(400, { success: false, message: "Validation failed", error: { code: "VALIDATION_ERROR", fields } }, "req-1");

describe("toFieldErrors", () => {
  it("strips the body prefix so a form can index by its own field names", () => {
    const fields = toFieldErrors(
      validationError({
        "body.applicationName": "applicationName is required",
        "body.baseApiUrl": "baseApiUrl must be a valid URL"
      })
    );

    expect(fields.applicationName).toBe("applicationName is required");
    expect(fields.baseApiUrl).toBe("baseApiUrl must be a valid URL");
  });

  it("maps every field the Applications form renders", () => {
    // The eight lookups in application-form.tsx, all in one envelope.
    const fields = toFieldErrors(
      validationError({
        "body.applicationName": "name",
        "body.applicationType": "type",
        "body.baseApiUrl": "base",
        "body.swaggerUrl": "swagger",
        "body.allowedOrigins": "origins",
        "body.authenticationType": "auth",
        "body.credentials": "creds",
        "body.settingsPath": "path"
      })
    );

    expect(fields).toEqual({
      applicationName: "name",
      applicationType: "type",
      baseApiUrl: "base",
      swaggerUrl: "swagger",
      allowedOrigins: "origins",
      authenticationType: "auth",
      credentials: "creds",
      settingsPath: "path"
    });
  });

  it("folds a nested credential path onto the credentials fieldset", () => {
    const fields = toFieldErrors(validationError({ "body.credentials.bearerToken": "bearerToken is required" }));

    // The form renders one error for the whole fieldset…
    expect(fields.credentials).toBe("bearerToken is required");
    // …and the precise path stays available for a form that wants it.
    expect(fields["credentials.bearerToken"]).toBe("bearerToken is required");
  });

  it("folds an indexed origin failure onto the single allowedOrigins field", () => {
    // The textarea holds every origin, so an error on the third one has to reach
    // it rather than a field called "allowedOrigins.2" that does not exist.
    const fields = toFieldErrors(validationError({ "body.allowedOrigins.2": 'Use the exact origin "https://a.test".' }));

    expect(fields.allowedOrigins).toBe('Use the exact origin "https://a.test".');
  });

  it("keeps the first message when a field reports both a nested and a top-level failure", () => {
    const fields = toFieldErrors(
      validationError({
        "body.credentials": "credentials must match the required shape for BEARER",
        "body.credentials.bearerToken": "bearerToken is required"
      })
    );

    expect(fields.credentials).toBe("credentials must match the required shape for BEARER");
  });

  it("strips the query and params prefixes too", () => {
    const fields = toFieldErrors(
      validationError({ "query.page": "page must be at least 1", "params.integrationId": "required" })
    );

    expect(fields.page).toBe("page must be at least 1");
    expect(fields.integrationId).toBe("required");
  });

  it('keeps a bare "body" key, which is how a malformed request body is reported', () => {
    // error.middleware.ts reports a body-parser failure as { body: type }.
    const fields = toFieldErrors(validationError({ body: "entity.parse.failed" }));

    expect(fields.body).toBe("entity.parse.failed");
  });

  it("returns an empty object for anything that is not a validation failure", () => {
    expect(toFieldErrors(toApiError(404, { success: false, message: "Not found", error: { code: "NOT_FOUND" } }, null))).toEqual(
      {}
    );
    expect(toFieldErrors(new Error("boom"))).toEqual({});
    expect(toFieldErrors(null)).toEqual({});
    expect(toFieldErrors(undefined)).toEqual({});
  });
});
