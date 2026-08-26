import "dotenv/config";

import { z } from "zod";

import { embeddingDimensionsSchema, embeddingModelSchema } from "./embedding.js";
import { reportWorkerConcurrencySchema, swaggerSyncWorkerConcurrencySchema } from "./queue.js";
import {
  whatsAppAccessTokenSchema,
  whatsAppApiBaseUrlSchema,
  whatsAppPhoneNumberIdSchema,
  whatsAppTemplateLanguageSchema,
  whatsAppTemplateNameSchema
} from "./whatsapp.js";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  FIREBASE_PROJECT_ID: z.string().trim().min(1, "FIREBASE_PROJECT_ID is required"),
  GOOGLE_APPLICATION_CREDENTIALS: z.string().trim().min(1).optional(),
  MAIN_APP_JWT_SECRET: z.string().trim().min(1).optional(),
  INTEGRATION_CREDENTIALS_ENCRYPTION_KEY: z
    .string()
    .trim()
    .refine((value) => Buffer.from(value, "base64").length === 32, {
      message: "INTEGRATION_CREDENTIALS_ENCRYPTION_KEY must be a base64-encoded 32-byte key"
    })
    .optional(),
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
});

const parsedEnvironment = environmentSchema.safeParse(process.env);

if (!parsedEnvironment.success) {
  console.error("Invalid environment configuration:", parsedEnvironment.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsedEnvironment.data;
