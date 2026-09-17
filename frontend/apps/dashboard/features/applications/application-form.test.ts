import { describe, expect, it } from "vitest";

import {
  buildCredentials,
  emptyFormValues,
  parseAllowedOrigins,
  toCreateRequest,
  toUpdateRequest,
  type ApplicationFormValues
} from "./application-form";

/**
 * Milestone 43's form mapping — the first helper this dashboard exported pure
 * and left untested, and the one every later slice cited as precedent.
 *
 * Two rules carry real consequences. Credentials are **write-only**: the API
 * returns `hasCredentials` and never the values, so an edit that does not
 * retype them must not send them. And `allowedOrigins` is a **full
 * replacement** on PATCH, so an unchanged list is omitted rather than resent.
 */

const values = (overrides: Partial<ApplicationFormValues> = {}): ApplicationFormValues => ({
  ...emptyFormValues,
  ...overrides
});

describe("parseAllowedOrigins", () => {
  it("takes one origin per line", () => {
    expect(parseAllowedOrigins("https://a.example\nhttps://b.example")).toEqual([
      "https://a.example",
      "https://b.example"
    ]);
  });

  it("trims each line and drops the blank ones", () => {
    expect(parseAllowedOrigins("  https://a.example  \n\n\n  https://b.example\n")).toEqual([
      "https://a.example",
      "https://b.example"
    ]);
  });

  it("reads an empty box as the closed state, not as 'unset'", () => {
    expect(parseAllowedOrigins("")).toEqual([]);
    expect(parseAllowedOrigins("\n  \n")).toEqual([]);
  });

  it("never splits on a comma, which can appear inside a URL", () => {
    expect(parseAllowedOrigins("https://a.example,https://b.example")).toEqual([
      "https://a.example,https://b.example"
    ]);
  });
});

describe("buildCredentials", () => {
  it("sends nothing for NONE, which the backend rejects credentials on", () => {
    expect(buildCredentials(values({ authenticationType: "NONE", bearerToken: "t" }))).toBeUndefined();
  });

  it("sends a bearer token only once one is typed", () => {
    expect(buildCredentials(values({ authenticationType: "BEARER" }))).toBeUndefined();
    expect(buildCredentials(values({ authenticationType: "BEARER", bearerToken: "t" }))).toEqual({
      bearerToken: "t"
    });
  });

  it("sends an API key pair once either half is typed, so the backend reports the missing half", () => {
    expect(buildCredentials(values({ authenticationType: "API_KEY" }))).toBeUndefined();
    expect(buildCredentials(values({ authenticationType: "API_KEY", apiKey: "k" }))).toEqual({
      apiKey: "k",
      headerName: ""
    });
  });

  it("sends the OAuth2 triple once any part is typed", () => {
    expect(buildCredentials(values({ authenticationType: "OAUTH2" }))).toBeUndefined();
    expect(buildCredentials(values({ authenticationType: "OAUTH2", clientId: "c" }))).toEqual({
      clientId: "c",
      clientSecret: "",
      tokenUrl: ""
    });
  });
});

describe("toCreateRequest", () => {
  it("always sends allowedOrigins, since [] is a real value — the closed state", () => {
    expect(toCreateRequest(values())).toMatchObject({ allowedOrigins: [] });
  });

  it("omits settingsPath unless injectSettings is on and a path was typed", () => {
    expect(toCreateRequest(values({ settingsPath: "/settings" }))).not.toHaveProperty("settingsPath");
    expect(toCreateRequest(values({ injectSettings: true }))).not.toHaveProperty("settingsPath");
    expect(toCreateRequest(values({ injectSettings: true, settingsPath: "/settings" }))).toMatchObject({
      settingsPath: "/settings"
    });
  });

  it("omits credentials entirely when none were entered", () => {
    expect(toCreateRequest(values({ authenticationType: "BEARER" }))).not.toHaveProperty("credentials");
  });
});

describe("toUpdateRequest", () => {
  const initial = values({
    applicationName: "Shop",
    baseApiUrl: "https://api.example",
    swaggerUrl: "https://api.example/openapi.json",
    allowedOrigins: "https://shop.example",
    authenticationType: "BEARER"
  });

  it("sends nothing when nothing changed", () => {
    expect(toUpdateRequest(initial, initial)).toEqual({});
  });

  it("omits allowedOrigins when unchanged — the PATCH replaces, so resending is not free", () => {
    expect(toUpdateRequest({ ...initial, applicationName: "Shop 2" }, initial)).toEqual({
      applicationName: "Shop 2"
    });
  });

  it("sends the whole parsed list when the origins changed", () => {
    const edited = { ...initial, allowedOrigins: "https://shop.example\nhttps://admin.example" };

    expect(toUpdateRequest(edited, initial)).toEqual({
      allowedOrigins: ["https://shop.example", "https://admin.example"]
    });
  });

  it("sends an emptied origin list as [], a real revocation", () => {
    expect(toUpdateRequest({ ...initial, allowedOrigins: "" }, initial)).toEqual({ allowedOrigins: [] });
  });

  it("does not resend credentials the user did not retype", () => {
    // The edit form starts blank because the API never returns the values.
    expect(toUpdateRequest(initial, initial)).not.toHaveProperty("credentials");
  });

  it("sends authenticationType alongside any credentials, since the backend refuses one without the other", () => {
    const edited = { ...initial, bearerToken: "new-token" };

    expect(toUpdateRequest(edited, initial)).toEqual({
      authenticationType: "BEARER",
      credentials: { bearerToken: "new-token" }
    });
  });

  it("sends authenticationType alone when the type changed but no credential was typed", () => {
    const edited = { ...initial, authenticationType: "NONE" as const };

    expect(toUpdateRequest(edited, initial)).toEqual({ authenticationType: "NONE" });
  });
});
