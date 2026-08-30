import OpenAI from "openai";

import { env } from "../../config/env.js";
import { OPENAI_MAX_RETRIES, OPENAI_REQUEST_TIMEOUT_MS } from "../../config/openai.js";

let client: OpenAI | undefined;

/**
 * Lazily-constructed, deliberately not built at module import time so files
 * that only need the narrow ChatCompletionsClient interface (tests) never
 * trigger a real client construction or require OPENAI_API_KEY — same pattern
 * as infrastructure/firestore/client.ts and infrastructure/redis/client.ts.
 */
export const getOpenAiClient = (): OpenAI => {
  // Milestone 33. Both bounds are passed explicitly: left off, the SDK applies
  // its own ten-minute per-attempt timeout and two retries, which made a single
  // chat turn's worst case run to hours and left the Copilot's retry behaviour
  // owned by a dependency rather than by this project. See config/openai.ts.
  client ??= new OpenAI({
    apiKey: env.OPENAI_API_KEY,
    timeout: OPENAI_REQUEST_TIMEOUT_MS,
    maxRetries: OPENAI_MAX_RETRIES
  });

  return client;
};
