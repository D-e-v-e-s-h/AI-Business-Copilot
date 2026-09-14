import "dotenv/config";

import { z } from "zod";

import { allowedOriginsSchema } from "./cors.js";

import { embeddingDimensionsSchema, embeddingModelSchema } from "./embedding.js";
import { logLevelSchema } from "./logger.js";
import { reportWorkerConcurrencySchema, swaggerSyncWorkerConcurrencySchema } from "./queue.js";
import { trustProxySchema } from "./rate-limit.js";
import {
  integrationCredentialsEncryptionKeySchema,
  mainAppJwtSecretSchema,
  productionSecretIssues
} from "./secrets.js";
import { firebaseStorageBucketSchema } from "./storage.js";
import {
  whatsAppAccessTokenSchema,
  whatsAppApiBaseUrlSchema,
  whatsAppPhoneNumberIdSchema,
  whatsAppTemplateLanguageSchema,
  whatsAppTemplateNameSchema
} from "./whatsapp.js";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Architecture_Design.excalidraw, LOCAL DEVELOPMENT / DEMO FLOW puts this
  // process on 5000 and the dashboard on 3000. The default matched the
  // dashboard's port until Milestone 42, which meant a developer who set no
  // PORT at all collided with the frontend the canvas puts beside it.
  PORT: z.coerce.number().int().min(1).max(65_535).default(5000),
  // Milestone 42 — CORS. Declared here so a malformed origin fails startup with
  // the variable named; `config/cors.ts` reads `process.env` directly, because
  // `app.ts` is imported by tests that never load an environment.
  ALLOWED_ORIGINS: allowedOriginsSchema,
  // Milestone 28 — operational logging. Optional, defaulting to `info`, so no
  // deployment has to set it. Declared here so an unrecognised value fails
  // startup with a named variable; `config/logger.ts` reads `process.env`
  // directly and defensively, because it must also work before this module has
  // run and in tests that never load it.
  LOG_LEVEL: logLevelSchema,
  // Milestone 29 — rate limiting. Optional and unset by default, which is
  // Express's own default (`false`). The pre-auth layer counts against
  // `request.ip`, and behind a proxy that is only meaningful once Express is
  // told which hops to trust; there is no safe default, so a deployment behind a
  // load balancer must set this. The six limits themselves are NOT configurable:
  // the Excalidraw states them as architecture, not as configuration.
  TRUST_PROXY: trustProxySchema,
  FIREBASE_PROJECT_ID: z.string().trim().min(1, "FIREBASE_PROJECT_ID is required"),
  GOOGLE_APPLICATION_CREDENTIALS: z.string().trim().min(1).optional(),
  // Milestone 27 — report storage. Required, unlike the WhatsApp credentials
  // below: "Store Report is a required step and cannot proceed without a
  // configured storage bucket", and delivery is gated behind storage, so a
  // deployment without a bucket could not produce a report at all.
  FIREBASE_STORAGE_BUCKET: firebaseStorageBucketSchema,
  // Milestone 34. Both stay optional at the field level — development and the
  // test suite must keep booting without them — and become required in
  // production through the refinement below. See config/secrets.ts.
  MAIN_APP_JWT_SECRET: mainAppJwtSecretSchema,
  INTEGRATION_CREDENTIALS_ENCRYPTION_KEY: integrationCredentialsEncryptionKeySchema,
  REDIS_URL: z
    .string()
    .trim()
    .url("REDIS_URL must be a valid Redis URL")
    .refine((value) => ["redis:", "rediss:"].includes(new URL(value).protocol), {
      message: "REDIS_URL must use redis:// or rediss://"
    }),
  OPENAI_API_KEY: z.string().trim().min(1, "OPENAI_API_KEY is required"),
  OPENAI_MODEL: z.string().trim().min(1).default("gpt-4o-mini"),
  OPENAI_EMBEDDING_MODEL: embeddingModelSchema,
  OPENAI_EMBEDDING_DIMENSIONS: embeddingDimensionsSchema,
  REPORT_WORKER_CONCURRENCY: reportWorkerConcurrencySchema,
  SWAGGER_SYNC_WORKER_CONCURRENCY: swaggerSyncWorkerConcurrencySchema,
  // Milestone 26 — WhatsApp report delivery. All three credentials are
  // optional: delivery is opt-in and the application boots without it.
  WHATSAPP_API_BASE_URL: whatsAppApiBaseUrlSchema,
  WHATSAPP_ACCESS_TOKEN: whatsAppAccessTokenSchema,
  WHATSAPP_PHONE_NUMBER_ID: whatsAppPhoneNumberIdSchema,
  WHATSAPP_TEMPLATE_NAME: whatsAppTemplateNameSchema,
  WHATSAPP_TEMPLATE_LANGUAGE: whatsAppTemplateLanguageSchema
}).superRefine((value, context) => {
  // Milestone 34. Attached to the object rather than to the fields because the
  // rule depends on NODE_ENV, which a field-level schema cannot see. Each issue
  // carries the variable as its `path`, so it lands in `fieldErrors` under its
  // own name and the failure printed below names it like any other.
  for (const issue of productionSecretIssues(value)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: [issue.variable], message: issue.message });
  }
});

const parsedEnvironment = environmentSchema.safeParse(process.env);

if (!parsedEnvironment.success) {
  // The one deliberate exception to Milestone 28's migration onto the
  // operational logger. This runs *before* the environment is valid, and
  // `LOG_LEVEL` is one of the values being validated — a logger configured from
  // the configuration that just failed is not a logger to depend on here. It is
  // also the last thing this process does: a startup failure printed
  // unstructured to stderr, followed immediately by exit.
  //
  // The field errors are variable *names* and Zod messages, never values.
  console.error("Invalid environment configuration:", parsedEnvironment.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsedEnvironment.data;
