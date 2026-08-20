import type {
  ConnectionTester,
  ConnectionTestResult,
  ConnectionTestTarget
} from "../../modules/integrations/domain/repository/connection-tester.js";

const REQUEST_TIMEOUT_MS = 5_000;

/**
 * Injects the auth header appropriate for BEARER/API_KEY credentials. OAUTH2 token
 * exchange (POST to tokenUrl to obtain an access token) is out of scope for this
 * basic connection check — later milestones own Swagger/tool execution concerns.
 */
const buildAuthHeaders = (target: ConnectionTestTarget): Record<string, string> => {
  if (!target.credentials) {
    return {};
  }

  if (target.authenticationType === "BEARER" && "bearerToken" in target.credentials) {
    return { Authorization: `Bearer ${target.credentials.bearerToken}` };
  }

  if (target.authenticationType === "API_KEY" && "apiKey" in target.credentials) {
    return { [target.credentials.headerName]: target.credentials.apiKey };
  }

  return {};
};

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
