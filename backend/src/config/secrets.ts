import { z } from "zod";

/**
 * The two secrets a production deployment cannot run without — Milestone 34.
 *
 * Both were declared `.optional()`, which is correct for the test suite and for
 * local development but was silently wrong for production: the process started,
 * reported itself healthy, and then failed every request it was actually there
 * to serve.
 *
 *  - Without `MAIN_APP_JWT_SECRET`, `getJwtVerificationKey()` throws inside the
 *    authentication middleware's own `try`, so every authenticated request
 *    becomes an ordinary **401** — indistinguishable, from the outside, from a
 *    caller sending a bad token.
 *  - Without `INTEGRATION_CREDENTIALS_ENCRYPTION_KEY`, the integrations
 *    composition root throws when it is first reached, so every integration
 *    operation becomes a **500**.
 *
 * Neither failure names the missing variable anywhere a deployer would look,
 * and both are knowable at startup. `config/env.ts` already exits the process
 * on invalid configuration; this milestone simply brings these two under that
 * rule when — and only when — `NODE_ENV` is `production`.
 *
 * Declared here rather than inline in `config/env.ts` so the rule can be
 * validated in tests without importing the environment module, which exits the
 * process: the `config/storage.ts`, `config/queue.ts`, `config/whatsapp.ts`,
 * `config/embedding.ts` and `config/openai.ts` precedent.
 *
 * No new environment variable is introduced. The gate is `NODE_ENV`, which
 * Chapter 2 already defines and `config/env.ts` already validates.
 */

/**
 * Verification secret for main-application JWTs. Optional at the schema level so
 * development and the test suite are unchanged; required in production by
 * `productionSecretIssues` below.
 */
export const mainAppJwtSecretSchema = z.string().trim().min(1).optional();

/**
 * AES-256-GCM key for Integration credentials at rest, base64-encoded.
 *
 * The 32-byte length rule is unchanged and still applies wherever the variable
 * is set at all — a malformed key fails startup in every environment, because a
 * key that cannot be used is a configuration error regardless of where it runs.
 */
export const integrationCredentialsEncryptionKeySchema = z
  .string()
  .trim()
  .refine((value) => Buffer.from(value, "base64").length === 32, {
    message: "INTEGRATION_CREDENTIALS_ENCRYPTION_KEY must be a base64-encoded 32-byte key"
  })
  .optional();

/** The environment shape this rule reads. Only what it needs, so it stays testable. */
export type ProductionSecretEnvironment = {
  NODE_ENV: string;
  MAIN_APP_JWT_SECRET?: string | undefined;
  INTEGRATION_CREDENTIALS_ENCRYPTION_KEY?: string | undefined;
};

/** One issue per missing production secret, keyed by the variable's own name. */
export type ProductionSecretIssue = {
  variable: "MAIN_APP_JWT_SECRET" | "INTEGRATION_CREDENTIALS_ENCRYPTION_KEY";
  message: string;
};

/**
 * Pure: which required secrets are missing for this environment.
 *
 * Returns nothing outside production, so `npm test`, `tsx watch` and any
 * `NODE_ENV=development` process behave exactly as they did before.
 *
 * Messages name the **variable**, never the value — the same rule
 * `config/env.ts` already follows when it prints Zod's field errors, and the
 * reason those errors are safe to print at all.
 */
export const productionSecretIssues = (source: ProductionSecretEnvironment): ProductionSecretIssue[] => {
  if (source.NODE_ENV !== "production") {
    return [];
  }

  const issues: ProductionSecretIssue[] = [];

  if (!source.MAIN_APP_JWT_SECRET?.trim()) {
    issues.push({
      variable: "MAIN_APP_JWT_SECRET",
      message: "MAIN_APP_JWT_SECRET is required when NODE_ENV is production"
    });
  }

  if (!source.INTEGRATION_CREDENTIALS_ENCRYPTION_KEY?.trim()) {
    issues.push({
      variable: "INTEGRATION_CREDENTIALS_ENCRYPTION_KEY",
      message: "INTEGRATION_CREDENTIALS_ENCRYPTION_KEY is required when NODE_ENV is production"
    });
  }

  return issues;
};
