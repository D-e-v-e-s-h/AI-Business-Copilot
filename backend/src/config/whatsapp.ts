import { z } from "zod";

/**
 * Meta WhatsApp Cloud API configuration for report delivery (Milestone 26).
 *
 * Declared here rather than inline in `config/env.ts` so it can be validated in
 * tests without importing the environment module, which exits the process on
 * invalid configuration — the `config/queue.ts` and `config/embedding.ts`
 * precedent.
 *
 * Credentials are **platform-level**: one WhatsApp Business Account sends every
 * tenant's report. They live only in the environment — never in Firestore, never
 * in a response, never in a log line or a notification message. Nothing in this
 * module or its callers ever prints a token; the partial-configuration warning
 * names the missing *variables* and never their values.
 */

/**
 * The Graph API version is part of the base URL, so an operator can move to a
 * newer version without a code change. HTTPS is required rather than merely
 * conventional: the access token travels in an `Authorization` header on every
 * call, and a plaintext base URL would put it on the wire.
 */
export const DEFAULT_WHATSAPP_API_BASE_URL = "https://graph.facebook.com/v21.0";

export const DEFAULT_WHATSAPP_TEMPLATE_LANGUAGE = "en";

export const whatsAppApiBaseUrlSchema = z
  .string()
  .trim()
  .url("WHATSAPP_API_BASE_URL must be a valid URL")
  // Zod still runs later refinements after `.url()` has failed, so this one has
  // to tolerate a value that is not a URL at all rather than throwing out of the
  // schema — the `timezoneSchema` precedent.
  .refine(
    (value) => {
      try {
        return new URL(value).protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "WHATSAPP_API_BASE_URL must use https://" }
  )
  .refine((value) => !value.endsWith("/"), {
    message: "WHATSAPP_API_BASE_URL must not end with a trailing slash"
  })
  .default(DEFAULT_WHATSAPP_API_BASE_URL);

/** Optional: WhatsApp delivery is opt-in and the application boots without it. */
export const whatsAppAccessTokenSchema = z
  .string()
  .trim()
  .min(1, "WHATSAPP_ACCESS_TOKEN must not be empty")
  .optional();

/** Meta's phone number id is a numeric string, not the phone number itself. */
export const whatsAppPhoneNumberIdSchema = z
  .string()
  .trim()
  .regex(/^\d{1,32}$/, "WHATSAPP_PHONE_NUMBER_ID must be a numeric WhatsApp phone number id")
  .optional();

/** Meta restricts template names to lowercase letters, digits and underscores. */
export const whatsAppTemplateNameSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9_]{1,512}$/, "WHATSAPP_TEMPLATE_NAME must contain only lowercase letters, digits and underscores")
  .optional();

/** A Meta language code: "en", or a locale such as "en_US" / "pt_BR". */
export const whatsAppTemplateLanguageSchema = z
  .string()
  .trim()
  .regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, "WHATSAPP_TEMPLATE_LANGUAGE must be a language code such as en or en_US")
  .default(DEFAULT_WHATSAPP_TEMPLATE_LANGUAGE);

export type WhatsAppConfig = {
  apiBaseUrl: string;
  accessToken: string;
  phoneNumberId: string;
  templateName: string;
  templateLanguage: string;
};

/**
 * `missing` is empty when WhatsApp is simply not set up at all, and lists the
 * absent variable names when it is *partly* set up. The two cases are different
 * operator situations — "not enabled" versus "enabled wrong" — and only the
 * second is worth warning about.
 */
export type WhatsAppConfigResolution =
  | { configured: true; config: WhatsAppConfig }
  | { configured: false; missing: string[] };

/**
 * The three variables that carry no default and cannot be guessed. The base URL
 * and template language both have working defaults, so they never appear here.
 */
export const REQUIRED_WHATSAPP_VARIABLES = [
  "WHATSAPP_ACCESS_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_TEMPLATE_NAME"
] as const;

export type WhatsAppEnvironment = {
  WHATSAPP_API_BASE_URL: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_TEMPLATE_NAME?: string;
  WHATSAPP_TEMPLATE_LANGUAGE: string;
};

/**
 * Pure: reads already-validated environment values and reports whether report
 * delivery can run. Deliberately not a throw and not a `process.exit` — the
 * approved decision is that WhatsApp configuration is optional and the
 * application must still boot without it, so an unconfigured platform is a
 * supported state rather than a startup failure.
 */
export const resolveWhatsAppConfig = (source: WhatsAppEnvironment): WhatsAppConfigResolution => {
  const values: Record<(typeof REQUIRED_WHATSAPP_VARIABLES)[number], string | undefined> = {
    WHATSAPP_ACCESS_TOKEN: source.WHATSAPP_ACCESS_TOKEN,
    WHATSAPP_PHONE_NUMBER_ID: source.WHATSAPP_PHONE_NUMBER_ID,
    WHATSAPP_TEMPLATE_NAME: source.WHATSAPP_TEMPLATE_NAME
  };

  const missing = REQUIRED_WHATSAPP_VARIABLES.filter((variable) => !values[variable]);

  if (missing.length > 0) {
    // Nothing set at all is "delivery is off", which needs no operator
    // attention; a partial set is a mistake, and the caller warns about it.
    return { configured: false, missing: missing.length === REQUIRED_WHATSAPP_VARIABLES.length ? [] : [...missing] };
  }

  return {
    configured: true,
    config: {
      apiBaseUrl: source.WHATSAPP_API_BASE_URL,
      accessToken: values.WHATSAPP_ACCESS_TOKEN!,
      phoneNumberId: values.WHATSAPP_PHONE_NUMBER_ID!,
      templateName: values.WHATSAPP_TEMPLATE_NAME!,
      templateLanguage: source.WHATSAPP_TEMPLATE_LANGUAGE
    }
  };
};
