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
  | "TIMEOUT"
  | "UNREACHABLE";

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
    case "TIMEOUT":
    case "UNREACHABLE":
      return "The target application could not be reached.";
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

export type SafeHttpsRequest = {
  url: string;
  method: string;
  headers?: Readonly<Record<string, string>>;
  body?: string | null;
  timeoutMs: number;
  /**
   * Which outbound path this is, for operational logs. A fixed label — never a
   * URL, host or address, none of which the "identifiers only" rule admits.
   */
  label: string;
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

        const chunks: Buffer[] = [];

        response.on("data", (chunk: Buffer) => chunks.push(chunk));

        response.on("end", () => {
          if (settled) {
            return;
          }

          settled = true;
          resolve({
            status,
            contentType: response.headers["content-type"] ?? "",
            body: Buffer.concat(chunks).toString("utf8")
          });
        });

        response.on("error", () => fail("UNREACHABLE"));
      }
    );

    request.on("timeout", () => {
      request.destroy();
      fail("TIMEOUT");
    });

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
