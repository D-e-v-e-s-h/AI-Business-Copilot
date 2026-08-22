import type {
  ConnectionTester,
  ConnectionTestResult,
  ConnectionTestTarget
} from "../../modules/integrations/domain/repository/connection-tester.js";
import { buildAuthenticationHeaders } from "../../modules/integrations/domain/services/integration-authentication.service.js";

const REQUEST_TIMEOUT_MS = 5_000;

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
  public async test(target: ConnectionTestTarget): Promise<ConnectionTestResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(target.baseApiUrl, {
        method: "GET",
        headers: buildAuthHeaders(target),
        signal: controller.signal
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
      return {
        success: false,
        message: error instanceof Error ? error.message : "Failed to reach the target application."
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
