import type {
  ConnectionTester,
  ConnectionTestResult,
  ConnectionTestTarget
} from "../../modules/integrations/domain/repository/connection-tester.js";
import { buildAuthenticationHeaders } from "../../modules/integrations/domain/services/integration-authentication.service.js";
import { OutboundRequestError, safeHttpsRequest, type SafeHttpsRequester } from "./safe-http-client.js";

const REQUEST_TIMEOUT_MS = 5_000;

/**
 * The tightest of the three outbound caps — Milestone 33.
 *
 * This method reads `response.status` and nothing else: the body is buffered
 * and discarded unread, so no amount of it is ever useful and the ceiling
 * exists purely to stop the unbounded case. It is also the cheapest path to
 * abuse, being the one endpoint whose entire purpose is making the backend
 * fetch an arbitrary URL.
 *
 * Not smaller than 1 MB, though, and that is the deliberate part. A customer's
 * `baseApiUrl` root does not always answer with a compact JSON error — it may
 * serve an HTML landing page or a single-page-app index. Capping below that
 * would report a perfectly reachable application as unreachable, which is a
 * false negative on the one button whose whole job is answering "can you reach
 * us?".
 */
export const MAX_CONNECTION_TEST_RESPONSE_BYTES = 1024 * 1024;

/**
 * Injects the auth header appropriate for BEARER/API_KEY credentials via the
 * shared domain helper (also used by tool execution), so both outbound paths
 * apply credentials identically. OAUTH2 token exchange (POST to tokenUrl to
 * obtain an access token) is not defined by the architecture and therefore
 * still contributes no headers here.
 */
const buildAuthHeaders = (target: ConnectionTestTarget): Record<string, string> =>
  buildAuthenticationHeaders(target.authenticationType, target.credentials);

export class HttpConnectionTester implements ConnectionTester {
  public constructor(private readonly requester: SafeHttpsRequester = safeHttpsRequest) {}

  public async test(target: ConnectionTestTarget): Promise<ConnectionTestResult> {
    try {
      // Milestone 31. Through the guarded client: this endpoint's entire purpose
      // is to report whether a URL is reachable, which is precisely what makes
      // it the sharpest SSRF oracle in the codebase if the destination is not
      // constrained and the failure text is not stable.
      const response = await this.requester({
        url: target.baseApiUrl,
        method: "GET",
        headers: buildAuthHeaders(target),
        timeoutMs: REQUEST_TIMEOUT_MS,
        maxResponseBytes: MAX_CONNECTION_TEST_RESPONSE_BYTES,
        label: "connection-test"
      });

      if (response.status === 401 || response.status === 403) {
        return {
          success: false,
          statusCode: response.status,
          message: "The target application is reachable but rejected the provided credentials."
        };
      }

      if (response.status >= 500) {
        return {
          success: false,
          statusCode: response.status,
          message: "The target application returned a server error."
        };
      }

      return { success: true, statusCode: response.status, message: "Connection verified successfully." };
    } catch (error) {
      // Locked decision D5: only the stable policy/unreachable text ever leaves
      // this method. `OutboundRequestError.message` is already one of those; an
      // unexpected error is collapsed into the same generic sentence rather than
      // reporting what the Copilot found at the address.
      return {
        success: false,
        message:
          error instanceof OutboundRequestError ? error.message : "The target application could not be reached."
      };
    }
  }
}
