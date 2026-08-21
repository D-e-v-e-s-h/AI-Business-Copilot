import OpenAI from "openai";

import { env } from "../../config/env.js";

let client: OpenAI | undefined;

/**
 * Lazily-constructed, deliberately not built at module import time so files
 * that only need the narrow ChatCompletionsClient interface (tests) never
 * trigger a real client construction or require OPENAI_API_KEY — same pattern
 * as infrastructure/firestore/client.ts and infrastructure/redis/client.ts.
 */
export const getOpenAiClient = (): OpenAI => {
  client ??= new OpenAI({ apiKey: env.OPENAI_API_KEY });

  return client;
};
