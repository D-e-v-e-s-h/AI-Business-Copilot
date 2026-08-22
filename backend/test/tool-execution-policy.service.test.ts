import assert from "node:assert/strict";
import test from "node:test";

import { MAX_TOOL_EXECUTION_RETRIES } from "../src/modules/ai/tools/domain/constants/tool-execution.constants.js";
import {
  isRetryableStatus,
  isStoppingStatus,
  shouldRetryToolExecution
} from "../src/modules/ai/tools/domain/services/tool-execution-policy.service.js";

test("Chapter 8 stopping statuses are never retried", () => {
  for (const statusCode of [400, 401, 403, 404]) {
    assert.equal(isStoppingStatus(statusCode), true);
    assert.equal(isRetryableStatus(statusCode), false);
    assert.equal(shouldRetryToolExecution(statusCode, 1), false);
  }
});

test("Chapter 8 retryable statuses are retried while the retry budget lasts", () => {
  for (const statusCode of [429, 500, 502, 503, 504]) {
    assert.equal(isRetryableStatus(statusCode), true);
    assert.equal(shouldRetryToolExecution(statusCode, 1), true);
  }
});

test("MAX_RETRIES = 2 bounds the retries, so a call is attempted at most three times", () => {
  assert.equal(MAX_TOOL_EXECUTION_RETRIES, 2);
  assert.equal(shouldRetryToolExecution(503, 1), true);
  assert.equal(shouldRetryToolExecution(503, 2), true);
  assert.equal(shouldRetryToolExecution(503, 3), false);
});

test("a transport failure with no status code is retried under the same bound", () => {
  assert.equal(shouldRetryToolExecution(null, 1), true);
  assert.equal(shouldRetryToolExecution(null, 2), true);
  assert.equal(shouldRetryToolExecution(null, 3), false);
});

test("statuses outside the frozen lists are not retried", () => {
  for (const statusCode of [409, 418, 422, 501]) {
    assert.equal(shouldRetryToolExecution(statusCode, 1), false);
  }
});
