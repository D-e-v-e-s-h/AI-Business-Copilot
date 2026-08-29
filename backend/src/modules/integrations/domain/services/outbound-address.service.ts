import { isIPv4, isIPv6 } from "node:net";

/**
 * Outbound destination policy — Milestone 31.
 *
 * Chapter 8 "Tool Security" makes the Copilot responsible for what it calls on a
 * customer's behalf, and three shipped paths take a URL straight from a tenant
 * admin: the Swagger download (both the endpoint and the six-hourly sync job),
 * the connection test, and tool execution. Without a destination policy those
 * are a server-side request forgery primitive: the Copilot would fetch
 * `http://169.254.169.254/` — the cloud metadata service — or probe
 * `http://127.0.0.1:6379` on its own host, and hand the result back to the
 * caller or into an OpenAI prompt.
 *
 * The policy is deliberately small and has two halves, because neither is
 * sufficient alone:
 *
 *  - **This module** is the pure part: is a scheme allowed, and is a literal IP
 *    address one we refuse to talk to. It runs in the request DTOs, so a bad URL
 *    is rejected at the edge with a field-level validation error.
 *  - **`infrastructure/api-client/safe-http-client.ts`** applies the same
 *    address rule again at *connection* time, against the address DNS actually
 *    resolved. That is the authoritative check: a hostname check alone is
 *    bypassed by a name that resolves to a blocked address, and by DNS
 *    rebinding between the check and the connection.
 *
 * Everything here is pure: no Node HTTP, no DNS, no Express.
 */

/** Locked decision D1: https only. No plaintext, and no environment override. */
export const ALLOWED_OUTBOUND_PROTOCOL = "https:";

/**
 * The one message a client ever sees for a rejected destination.
 *
 * Deliberately a *policy* statement rather than a transport detail (locked
 * decision D5): it tells an admin what is required, and reveals nothing about
 * what the Copilot found at the address — no status, no timing, no
 * `ECONNREFUSED`. Without that distinction the connection test is an internal
 * port scanner.
 */
export const OUTBOUND_POLICY_MESSAGE =
  "The URL must use https and must not point at a local, private, link-local or multicast address.";

const IPV4_OCTETS = 4;

const toIPv4Octets = (address: string): number[] | null => {
  if (!isIPv4(address)) {
    return null;
  }

  const octets = address.split(".").map(Number);

  return octets.length === IPV4_OCTETS && octets.every((octet) => Number.isInteger(octet)) ? octets : null;
};

/**
 * The five blocked IPv4 categories of locked decision D2, plus the reserved
 * range that contains the broadcast address.
 *
 * Ranges outside these — CGNAT (100.64/10) and the documentation/benchmark
 * networks — are deliberately *not* blocked: the decision names five
 * categories, and refusing more than it says would break customers whose API
 * legitimately sits behind carrier-grade NAT.
 */
const isBlockedIPv4 = (address: string): boolean => {
  const octets = toIPv4Octets(address);

  if (!octets) {
    return false;
  }

  const [first, second] = octets as [number, number, number, number];

  // 0.0.0.0/8 — unspecified / "this network".
  if (first === 0) {
    return true;
  }

  // 127.0.0.0/8 — loopback.
  if (first === 127) {
    return true;
  }

  // 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 — private.
  if (first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168)) {
    return true;
  }

  // 169.254.0.0/16 — link-local, which is where every cloud metadata service lives.
  if (first === 169 && second === 254) {
    return true;
  }

  // 224.0.0.0/4 — multicast. 240.0.0.0/4 — reserved, and holds 255.255.255.255.
  if (first >= 224) {
    return true;
  }

  return false;
};

/**
 * Expands an IPv6 address to its eight 16-bit groups, or null if unparseable.
 *
 * `net.isIPv6` has already accepted the shape, so this only has to expand it:
 * one optional `::` run of zeroes, and an optional trailing dotted-quad, which
 * is always the final token and occupies the last two groups.
 */
const toIPv6Groups = (address: string): number[] | null => {
  if (!isIPv6(address)) {
    return null;
  }

  const sides = address.toLowerCase().split("::");

  if (sides.length > 2) {
    return null;
  }

  const split = (side: string): string[] => (side === "" ? [] : side.split(":"));
  const head = split(sides[0]!);
  const tail = sides.length === 2 ? split(sides[1]!) : [];

  // The dotted-quad, when present, is the last token of the address — which is
  // the tail when there is one, and the head otherwise.
  const tokens = sides.length === 2 && tail.length > 0 ? tail : head;
  const last = tokens[tokens.length - 1];
  let embedded: number[] = [];

  if (last !== undefined && last.includes(".")) {
    const octets = toIPv4Octets(last);

    if (!octets) {
      return null;
    }

    embedded = [(octets[0]! << 8) | octets[1]!, (octets[2]! << 8) | octets[3]!];
    tokens.pop();
  }

  const toGroups = (parts: readonly string[]): number[] => parts.map((part) => Number.parseInt(part, 16));

  let groups: number[];

  if (sides.length === 1) {
    groups = [...toGroups(head), ...embedded];
  } else {
    const leading = toGroups(head);
    const trailing = [...toGroups(tail), ...embedded];
    const missing = 8 - leading.length - trailing.length;

    if (missing < 0) {
      return null;
    }

    groups = [...leading, ...Array.from({ length: missing }, () => 0), ...trailing];
  }

  return groups.length === 8 && groups.every((group) => Number.isInteger(group) && group >= 0 && group <= 0xffff)
    ? groups
    : null;
};

/** The dotted-quad carried in the last two groups, for mapped/translated forms. */
const embeddedIPv4 = (groups: readonly number[]): string => {
  const [seventh, eighth] = [groups[6]!, groups[7]!];

  return [seventh >> 8, seventh & 0xff, eighth >> 8, eighth & 0xff].join(".");
};

const isBlockedIPv6 = (address: string): boolean => {
  const groups = toIPv6Groups(address);

  if (!groups) {
    return false;
  }

  const [first] = groups as [number, ...number[]];

  // ::  — unspecified.  ::1 — loopback.
  if (groups.every((group) => group === 0)) {
    return true;
  }

  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) {
    return true;
  }

  // ff00::/8 — multicast.
  if ((first & 0xff00) === 0xff00) {
    return true;
  }

  // fe80::/10 — link-local.
  if ((first & 0xffc0) === 0xfe80) {
    return true;
  }

  // fc00::/7 — unique local, the IPv6 equivalent of the private ranges.
  if ((first & 0xfe00) === 0xfc00) {
    return true;
  }

  // Forms that carry an IPv4 address inside an IPv6 one are classified by the
  // address they actually reach, or `::ffff:127.0.0.1` would sail straight past
  // every rule above.
  const isMapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  const isCompatible = groups.slice(0, 6).every((group) => group === 0);
  const isNat64 = first === 0x0064 && groups[1] === 0xff9b && groups.slice(2, 6).every((group) => group === 0);

  if (isMapped || isCompatible || isNat64) {
    return isBlockedIPv4(embeddedIPv4(groups));
  }

  return false;
};

/**
 * Whether an IP address is one this backend refuses to connect to.
 *
 * Takes an *address*, never a hostname: this is the predicate the connect-time
 * DNS hook applies to whatever the resolver returned, which is what makes the
 * policy hold against a name that resolves inward and against rebinding.
 */
export const isBlockedOutboundAddress = (address: string): boolean =>
  isBlockedIPv4(address) || isBlockedIPv6(address);

/**
 * Whether a URL *hostname* is a literal address we already know to be blocked.
 *
 * False for a real hostname — that is not a decision this layer can make, and
 * pretending otherwise is what makes hostname-based SSRF filters bypassable.
 * The connect-time check is the authority; this only fails the obvious cases
 * early, where the user gets a proper field-level validation error.
 */
export const isBlockedOutboundHost = (hostname: string): boolean => {
  // `new URL()` keeps IPv6 literals in brackets.
  const candidate = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;

  return isBlockedOutboundAddress(candidate);
};

/**
 * The DTO-layer check: a stable message when the URL breaks the outbound
 * policy, or null when it is acceptable *so far*.
 *
 * "So far" is the point — passing here is not permission to connect. The
 * connection is still made through the guarded client, which re-applies the
 * address rule against the resolved IP.
 */
export const findOutboundUrlError = (value: string): string | null => {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    return "The URL is not valid.";
  }

  if (url.protocol !== ALLOWED_OUTBOUND_PROTOCOL) {
    return OUTBOUND_POLICY_MESSAGE;
  }

  return isBlockedOutboundHost(url.hostname) ? OUTBOUND_POLICY_MESSAGE : null;
};
