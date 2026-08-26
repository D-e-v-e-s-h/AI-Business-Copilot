import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_WHATSAPP_API_BASE_URL,
  DEFAULT_WHATSAPP_TEMPLATE_LANGUAGE,
  REQUIRED_WHATSAPP_VARIABLES,
  resolveWhatsAppConfig,
  whatsAppAccessTokenSchema,
  whatsAppApiBaseUrlSchema,
  whatsAppPhoneNumberIdSchema,
  whatsAppTemplateLanguageSchema,
  whatsAppTemplateNameSchema,
  type WhatsAppEnvironment
} from "../src/config/whatsapp.js";

/**
 * This file deliberately never imports `config/env.ts`, which calls
 * `process.exit(1)` on invalid configuration — the `queue.config` and
 * `embedding.config` precedent.
 */

const environment = (overrides: Partial<WhatsAppEnvironment> = {}): WhatsAppEnvironment => ({
  WHATSAPP_API_BASE_URL: DEFAULT_WHATSAPP_API_BASE_URL,
  WHATSAPP_TEMPLATE_LANGUAGE: DEFAULT_WHATSAPP_TEMPLATE_LANGUAGE,
  ...overrides
});

const configured = (): WhatsAppEnvironment =>
  environment({
    WHATSAPP_ACCESS_TOKEN: "test-token",
    WHATSAPP_PHONE_NUMBER_ID: "1234567890",
    WHATSAPP_TEMPLATE_NAME: "daily_business_report"
  });

// --------------------------------------------------------------------------
// The individual schemas
// --------------------------------------------------------------------------

test("the API base URL defaults to the Graph API and must be https", () => {
  assert.equal(whatsAppApiBaseUrlSchema.parse(undefined), DEFAULT_WHATSAPP_API_BASE_URL);
  assert.equal(whatsAppApiBaseUrlSchema.safeParse("https://graph.facebook.com/v22.0").success, true);
  // The access token travels in a header on every call, so plaintext is refused.
  assert.equal(whatsAppApiBaseUrlSchema.safeParse("http://graph.facebook.com/v21.0").success, false);
  assert.equal(whatsAppApiBaseUrlSchema.safeParse("not-a-url").success, false);
});

test("a trailing slash on the base URL is rejected rather than silently doubling a slash", () => {
  assert.equal(whatsAppApiBaseUrlSchema.safeParse("https://graph.facebook.com/v21.0/").success, false);
});

test("every credential is optional, so the application boots with WhatsApp unset", () => {
  assert.equal(whatsAppAccessTokenSchema.safeParse(undefined).success, true);
  assert.equal(whatsAppPhoneNumberIdSchema.safeParse(undefined).success, true);
  assert.equal(whatsAppTemplateNameSchema.safeParse(undefined).success, true);
});

test("an empty access token is rejected rather than treated as configured", () => {
  assert.equal(whatsAppAccessTokenSchema.safeParse("   ").success, false);
});

test("the phone number id must be Meta's numeric id, not a phone number", () => {
  assert.equal(whatsAppPhoneNumberIdSchema.safeParse("123456789012345").success, true);
  assert.equal(whatsAppPhoneNumberIdSchema.safeParse("+919876543210").success, false);
});

test("the template name follows Meta's lowercase/underscore rule", () => {
  assert.equal(whatsAppTemplateNameSchema.safeParse("daily_business_report").success, true);
  assert.equal(whatsAppTemplateNameSchema.safeParse("Daily Business Report").success, false);
  assert.equal(whatsAppTemplateNameSchema.safeParse("daily-report").success, false);
});

test("the template language defaults to en and accepts a locale", () => {
  assert.equal(whatsAppTemplateLanguageSchema.parse(undefined), DEFAULT_WHATSAPP_TEMPLATE_LANGUAGE);
  assert.equal(whatsAppTemplateLanguageSchema.safeParse("en_US").success, true);
  assert.equal(whatsAppTemplateLanguageSchema.safeParse("pt_BR").success, true);
  assert.equal(whatsAppTemplateLanguageSchema.safeParse("english").success, false);
});

// --------------------------------------------------------------------------
// resolveWhatsAppConfig
// --------------------------------------------------------------------------

test("resolves a complete configuration", () => {
  const resolution = resolveWhatsAppConfig(configured());

  assert.equal(resolution.configured, true);
  assert(resolution.configured);
  assert.deepEqual(resolution.config, {
    apiBaseUrl: DEFAULT_WHATSAPP_API_BASE_URL,
    accessToken: "test-token",
    phoneNumberId: "1234567890",
    templateName: "daily_business_report",
    templateLanguage: "en"
  });
});

test("nothing set at all is 'delivery is off', with nothing to warn about", () => {
  const resolution = resolveWhatsAppConfig(environment());

  assert.equal(resolution.configured, false);
  assert(!resolution.configured);
  // Empty rather than all three: an operator who has not enabled WhatsApp is
  // not misconfigured, and warning them every boot would be noise.
  assert.deepEqual(resolution.missing, []);
});

test("a partial configuration is not usable and names the missing variables", () => {
  const resolution = resolveWhatsAppConfig(environment({ WHATSAPP_ACCESS_TOKEN: "test-token" }));

  assert.equal(resolution.configured, false);
  assert(!resolution.configured);
  assert.deepEqual(resolution.missing, ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_TEMPLATE_NAME"]);
});

test("each individually missing credential blocks delivery on its own", () => {
  for (const variable of REQUIRED_WHATSAPP_VARIABLES) {
    const source = configured();

    delete source[variable];

    const resolution = resolveWhatsAppConfig(source);

    assert.equal(resolution.configured, false, `${variable} should be required`);
    assert(!resolution.configured);
    assert.deepEqual(resolution.missing, [variable]);
  }
});

test("the missing list carries variable names only — never a value", () => {
  const resolution = resolveWhatsAppConfig(environment({ WHATSAPP_ACCESS_TOKEN: "super-secret-token" }));

  assert(!resolution.configured);
  assert.equal(JSON.stringify(resolution.missing).includes("super-secret-token"), false);
});

test("the base URL and template language never appear as missing, because they have defaults", () => {
  assert.equal((REQUIRED_WHATSAPP_VARIABLES as readonly string[]).includes("WHATSAPP_API_BASE_URL"), false);
  assert.equal((REQUIRED_WHATSAPP_VARIABLES as readonly string[]).includes("WHATSAPP_TEMPLATE_LANGUAGE"), false);
});
