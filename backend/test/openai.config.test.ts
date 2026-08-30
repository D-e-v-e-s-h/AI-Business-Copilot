import assert from "node:assert/strict";
import test from "node:test";

import OpenAI from "openai";

import { OPENAI_MAX_RETRIES, OPENAI_REQUEST_TIMEOUT_MS } from "../src/config/openai.js";
import { MAX_RESPONSE_RETRIES } from "../src/modules/ai/graph/domain/constants/workflow.constants.js";

/**
 * Milestone 33 — the OpenAI call budget.
 *
 * `config/openai.ts` is tested rather than `openai-client.ts` for the reason
 * `queue.config.test.ts` gives: the client module imports `config/env.ts`,
 * which exits the process on invalid configuration, so it cannot be imported by
 * a suite that never loads an environment.
 */

test("the budget is the approved pair", () => {
  assert.equal(OPENAI_REQUEST_TIMEOUT_MS, 30_000);
  assert.equal(OPENAI_MAX_RETRIES, 2);
});

test("the SDK still honours both options — the drift pin", () => {
  // The whole point of Milestone 33's change here is that these two numbers
  // stop being invisible vendor defaults. That only holds while the SDK keeps
  // accepting them under these names, so this asserts it does rather than
  // trusting it. A dependency bump that renamed or dropped either option fails
  // here instead of silently restoring a ten-minute timeout in production.
  const client = new OpenAI({
    apiKey: "test-key-not-used",
    timeout: OPENAI_REQUEST_TIMEOUT_MS,
    maxRetries: OPENAI_MAX_RETRIES
  });

  assert.equal(client.timeout, OPENAI_REQUEST_TIMEOUT_MS);
  assert.equal(client.maxRetries, OPENAI_MAX_RETRIES);
});

test("the configured timeout is materially tighter than the SDK's own default", () => {
  // The defect this closes: unconfigured, the SDK applied a ten-minute
  // per-attempt timeout. If a future default ever came in *below* what is
  // configured here, this constant would be doing nothing.
  const client = new OpenAI({ apiKey: "test-key-not-used" });

  assert.ok(
    client.timeout > OPENAI_REQUEST_TIMEOUT_MS,
    `the SDK default (${client.timeout}ms) must still be the looser of the two`
  );
});

test("a chat turn's OpenAI budget is finite and stated", () => {
  // Seven sequential calls at worst — intent analysis, the tool-search query
  // embedding, tool selection, parameter extraction, and response generation up
  // to 1 + MAX_RESPONSE_RETRIES times — each with 1 + OPENAI_MAX_RETRIES
  // attempts. This does not assert a wall-clock guarantee; it pins that the
  // worst case is bounded arithmetic rather than open-ended, which is what
  // Milestone 33 bought before the Express deadline lands.
  const callsPerTurn = 4 + (1 + MAX_RESPONSE_RETRIES);
  const attemptsPerCall = 1 + OPENAI_MAX_RETRIES;
  const worstCaseMs = callsPerTurn * attemptsPerCall * OPENAI_REQUEST_TIMEOUT_MS;

  assert.equal(callsPerTurn, 7);
  assert.equal(attemptsPerCall, 3);
  assert.ok(worstCaseMs <= 15 * 60_000, `worst case ${worstCaseMs}ms must stay within a stated ceiling`);
});
