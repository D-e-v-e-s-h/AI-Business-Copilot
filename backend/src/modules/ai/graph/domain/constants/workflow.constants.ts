/**
 * Chapter 8 (frozen): "MAX_RETRIES = 2. No infinite retry/graph loops."
 * Applies to the Response Validation -> Response Generation retry edge.
 */
export const MAX_RESPONSE_RETRIES = 2;

export const FALLBACK_RESPONSE_MESSAGE =
  "I'm sorry, I wasn't able to generate a reliable response right now. Please try rephrasing your request.";
