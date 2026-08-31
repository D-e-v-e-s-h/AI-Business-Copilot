import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { Agent, request as httpsRequest } from "node:https";

import { logger } from "../../config/logger.js";
import {
  ALLOWED_OUTBOUND_PROTOCOL,
  isBlockedOutboundAddress,
  isBlockedOutboundHost,
  OUTBOUND_POLICY_MESSAGE
} from "../../modules/integrations/domain/services/outbound-address.service.js";

/**
 * The one way this backend makes an outbound request to a customer-controlled
 * URL — Milestone 31.
 *
 * Three shipped paths take a URL from a tenant admin: the Swagger download
 * (endpoint and six-hourly sync job), the connection test, and tool execution.
 * All three now go through here, which is what makes the destination policy a
 * property of the system rather than of three separate call sites.
 *
 * **`node:https` rather than `fetch`.** Global `fetch` cannot be given an agent
 * without adding `undici` as a dependency, and an agent is exactly what is
 * needed: `https.Agent` accepts a `lookup` hook, which is the only place the
 * *resolved address* can be inspected before the socket connects. A check on
 * the hostname alone is bypassed by a name that resolves inward, and by DNS
 * rebinding between the check and the connection — so the hostname check is
 * only the cheap first pass, and this is the authority.
 *
 * The agent does **not** keep connections alive, so every request re-resolves
 * and is re-checked; a pooled socket would skip the hook.
 *
 * **Redirects are refused, not followed** (locked decision D4). `https.request`
 * does not follow them, and a 3xx is turned into a failure here rather than
 * returned — otherwise a public https URL could 302 to the metadata service and
 * defeat every check above.
 */

export type OutboundFailureReason =
  | "INVALID_URL"
  | "INSECURE_SCHEME"
  | "BLOCKED_ADDRESS"
  | "REDIRECT_REFUSED"
  | "RESPONSE_TOO_LARGE"
  | "TIMEOUT"
  | "UNREACHABLE"
  /** The caller's deadline expired while this request was in flight — Milestone 37. */
  | "ABORTED";

/**
 * Client-safe failure text (locked decision D5).
 *
 * Every reason maps to a stable sentence that states policy or says the target
 * could not be reached. Nothing here varies with what was found at the address:
 * a refused connection, a timeout and a closed port must be indistinguishable,
 * or the connection test becomes an internal port scanner.
 */
export const outboundFailureMessage = (reason: OutboundFailureReason): string => {
  switch (reason) {
    case "INVALID_URL":
    case "INSECURE_SCHEME":
    case "BLOCKED_ADDRESS":
      return OUTBOUND_POLICY_MESSAGE;
    case "REDIRECT_REFUSED":
      return "The URL responded with a redirect, which is not permitted.";
    case "RESPONSE_TOO_LARGE":
      return "The target application's response was too large to process.";
    case "TIMEOUT":
    case "UNREACHABLE":
      return "The target application could not be reached.";
    case "ABORTED":
      return "The request was cancelled before it completed.";
  }
};

/**
 * Locked decision D4. Shared so the rule has one definition: a redirect is a
 * failure, never a hop to follow — otherwise an allowed origin could hand the
 * connection to a blocked one and defeat every check above.
 */
export const isRedirectStatus = (status: number): boolean => status >= 300 && status < 400;

export class OutboundRequestError extends Error {
  public readonly reason: OutboundFailureReason;

  public constructor(reason: OutboundFailureReason) {
    super(outboundFailureMessage(reason));
    this.name = "OutboundRequestError";
    this.reason = reason;
  }
}

/** A destination refusal is not retryable: the address will not become allowed. */
export const isOutboundPolicyFailure = (error: unknown): boolean =>
  error instanceof OutboundRequestError &&
  (error.reason === "BLOCKED_ADDRESS" || error.reason === "INSECURE_SCHEME" || error.reason === "INVALID_URL");

/**
 * Every failure for which repeating the identical request cannot change the
 * outcome — Milestone 33.
 *
 * A destination refusal (above), plus an over-cap response: the same URL will
 * return the same oversized body, so a retry would re-download it and spend the
 * Chapter 8 budget on a decided result. Kept as a *separate* predicate rather
 * than widened into `isOutboundPolicyFailure`, whose meaning is specifically
 * "the address is not permitted" — a size overrun is a property of the
 * response, not of the destination, and conflating the two would blur what
 * Milestone 31's policy refusal means.
 *
 * This adds a stop condition of the same class as Chapter 8's 400/401/403/404
 * ("retrying an identical request cannot change the outcome"). It never changes
 * the retry *bound*.
 */
export const isNonRetryableOutboundFailure = (error: unknown): boolean =>
  isOutboundPolicyFailure(error) ||
  (error instanceof OutboundRequestError &&
    // Milestone 37. A cancelled request must never be retried: the caller's
    // deadline has already expired, so a retry would spend the Chapter 8 budget
    // on an answer nobody is waiting for — which is the exact resource leak the
    // deadline exists to close.
    (error.reason === "RESPONSE_TOO_LARGE" || error.reason === "ABORTED"));

/**
 * The DNS hook. Refuses the connection if **any** address the resolver returned
 * is blocked — not merely the one that would be used.
 *
 * "Any" rather than "the first" on purpose: a name that returns one public and
 * one private address is the shape of a rebinding attack, and picking the
 * public one would let the attacker win on a later retry.
 */
type LookupCallback = (error: NodeJS.ErrnoException | null, address?: unknown, family?: number) => void;

const guardedLookup = (hostname: string, options: unknown, callback: LookupCallback): void => {
  const requested = (options ?? {}) as { all?: boolean; family?: number; hints?: number };

  dnsLookup(hostname, { ...requested, all: true, verbatim: true }, (error, addresses) => {
    if (error) {
      callback(error);

      return;
    }

    const resolved = addresses as LookupAddress[];

    if (resolved.length === 0 || resolved.some((entry) => isBlockedOutboundAddress(entry.address))) {
      callback(new OutboundRequestError("BLOCKED_ADDRESS") as NodeJS.ErrnoException);

      return;
    }

    if (requested.all === true) {
      callback(null, resolved);

      return;
    }

    const first = resolved[0]!;

    callback(null, first.address, first.family);
  });
};

const guardedAgent = new Agent({
  // Deliberately no keep-alive: a pooled socket would reuse a connection made
  // before an address changed, skipping the hook that authorises it.
  keepAlive: false,
  lookup: guardedLookup as never
});

/**
 * Accumulates a response body and refuses to buffer past a ceiling —
 * Milestone 33.
 *
 * Before this, `safeHttpsRequest` pushed every chunk into an array and joined
 * them at `end` with no limit at all. Two consequences, both reachable from a
 * URL a tenant admin controls: the buffer grew until the container was killed,
 * and past `buffer.constants.MAX_STRING_LENGTH` (~512 MiB) the joining
 * `toString` threw `ERR_STRING_TOO_LONG` *inside the `end` listener* — outside
 * the promise, where nothing could catch it — taking the process down.
 *
 * So the count happens per chunk, on arrival, and the caller destroys the
 * response the moment `push` returns false. Checking after `Buffer.concat`
 * would allocate the memory it was meant to prevent and still throw in a place
 * with no handler.
 *
 * Shared with the suite's loopback transport so the production path and the
 * tested path cannot drift on the one rule that keeps the process alive.
 */
export class BoundedBodyReader {
  private readonly chunks: Buffer[] = [];

  private totalBytes = 0;

  public constructor(private readonly maxBytes: number) {}

  /** @returns `false` once the ceiling is passed — the caller must stop the transfer. */
  public push(chunk: Buffer): boolean {
    this.totalBytes += chunk.length;

    if (this.totalBytes > this.maxBytes) {
      return false;
    }

    this.chunks.push(chunk);

    return true;
  }

  public toBody(): string {
    return Buffer.concat(this.chunks).toString("utf8");
  }
}

export type SafeHttpsRequest = {
  url: string;
  method: string;
  headers?: Readonly<Record<string, string>>;
  body?: string | null;
  timeoutMs: number;
  /**
   * Hard ceiling on the response body this call will buffer — Milestone 33.
   *
   * Required, never defaulted: a default is a bound a new call site can forget
   * it inherited, and every existing caller has a different legitimate ceiling
   * (a whole OpenAPI document, an unread reachability probe, a JSON result
   * bound for an OpenAI prompt). Each call site declares its own with its own
   * recorded rationale, exactly as each already declares `timeoutMs`.
   *
   * Note that `timeoutMs` does **not** subsume this. `https.request({timeout})`
   * is a socket *inactivity* timeout that every arriving byte resets, so a
   * server trickling bytes indefinitely never trips it while the buffer grows.
   * Size is the only bound on a slow, endless body.
   */
  maxResponseBytes: number;
  /**
   * Which outbound path this is, for operational logs. A fixed label — never a
   * URL, host or address, none of which the "identifiers only" rule admits.
   */
  label: string;
  /**
   * The caller's deadline — Milestone 37.
   *
   * Optional, and omitted by every caller that has no deadline of its own: the
   * Swagger download, the six-hourly sync job, the connection test and the
   * report pipeline are all unchanged. Only tool execution inside a chat turn
   * passes one today.
   *
   * An abort destroys the socket rather than merely abandoning the promise, so
   * the customer's API stops being asked for a body nobody will read.
   */
  signal?: AbortSignal;
};

export type SafeHttpsResponse = {
  status: number;
  contentType: string;
  body: string;
};

/**
 * The transport contract the three outbound clients depend on.
 *
 * Injectable so the suite can point a client at the local test server over
 * loopback; production always gets `safeHttpsRequest`, and nothing in `src/`
 * ever passes anything else. The destination policy has no other seam — no
 * environment variable, no flag, no allowlist.
 */
export type SafeHttpsRequester = (input: SafeHttpsRequest) => Promise<SafeHttpsResponse>;

const refuse = (label: string, reason: OutboundFailureReason): OutboundRequestError => {
  logger.warn("Outbound request refused by destination policy.", { outboundLabel: label, reason });

  return new OutboundRequestError(reason);
};

/**
 * Performs one https request against a customer-controlled URL, or throws an
 * `OutboundRequestError` whose message is already safe to return to a client.
 *
 * Never follows a redirect, never retries — retry policy belongs to the caller
 * (Chapter 8 bounds it at two for tool execution).
 */
export const safeHttpsRequest = async (input: SafeHttpsRequest): Promise<SafeHttpsResponse> => {
  let url: URL;

  try {
    url = new URL(input.url);
  } catch {
    throw refuse(input.label, "INVALID_URL");
  }

  // The cheap first pass. The `lookup` hook below is what actually authorises
  // the connection; this only avoids opening a socket for the obvious cases.
  if (url.protocol !== ALLOWED_OUTBOUND_PROTOCOL) {
    throw refuse(input.label, "INSECURE_SCHEME");
  }

  if (isBlockedOutboundHost(url.hostname)) {
    throw refuse(input.label, "BLOCKED_ADDRESS");
  }

  // Milestone 37. Checked before a socket is opened as well as after: a caller
  // whose deadline expired while an earlier attempt was retrying must not start
  // a fresh connection to the customer's API.
  if (input.signal?.aborted) {
    throw refuse(input.label, "ABORTED");
  }

  return new Promise<SafeHttpsResponse>((resolve, reject) => {
    let settled = false;

    const fail = (reason: OutboundFailureReason): void => {
      if (settled) {
        return;
      }

      settled = true;
      reject(refuse(input.label, reason));
    };

    const request = httpsRequest(
      url,
      {
        method: input.method,
        headers: { ...input.headers },
        agent: guardedAgent,
        timeout: input.timeoutMs
      },
      (response) => {
        const status = response.statusCode ?? 0;

        // Locked decision D4. A redirect is refused rather than followed, so an
        // allowed origin cannot hand the connection to a blocked one.
        if (isRedirectStatus(status)) {
          response.destroy();
          fail("REDIRECT_REFUSED");

          return;
        }

        const reader = new BoundedBodyReader(input.maxResponseBytes);

        response.on("data", (chunk: Buffer) => {
          if (reader.push(chunk)) {
            return;
          }

          // Milestone 33. Fail first (which latches `settled`), then cut the
          // transfer: the remaining bytes are never buffered, and the destroy's
          // own error event is already a no-op by the time it arrives.
          fail("RESPONSE_TOO_LARGE");
          response.destroy();
        });

        response.on("end", () => {
          if (settled) {
            return;
          }

          settled = true;
          resolve({
            status,
            contentType: response.headers["content-type"] ?? "",
            body: reader.toBody()
          });
        });

        response.on("error", () => fail("UNREACHABLE"));
      }
    );

    request.on("timeout", () => {
      request.destroy();
      fail("TIMEOUT");
    });

    // Milestone 37. `fail` first so the promise settles with ABORTED rather than
    // with the UNREACHABLE that `destroy` would otherwise produce through the
    // error handler below; `settled` then makes that handler a no-op. The
    // destroy is what actually frees the socket — abandoning the promise alone
    // would leave the customer's API still streaming a body nobody reads.
    const onAbort = (): void => {
      fail("ABORTED");
      request.destroy();
    };

    input.signal?.addEventListener("abort", onAbort, { once: true });

    // The listener must not outlive the request: a long-lived signal accumulating
    // one listener per call is a leak of exactly the kind this milestone closes.
    request.on("close", () => input.signal?.removeEventListener("abort", onAbort));

    // Covers the guarded lookup's refusal too: it surfaces here as a request
    // error carrying the reason it was refused for.
    request.on("error", (error: unknown) => {
      fail(error instanceof OutboundRequestError ? error.reason : "UNREACHABLE");
    });

    if (input.body !== undefined && input.body !== null) {
      request.write(input.body);
    }

    request.end();
  });
};
