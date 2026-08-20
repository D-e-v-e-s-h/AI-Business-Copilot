import type { AuthenticationType, IntegrationCredentials } from "../entities/integration.entity.js";

export type ConnectionTestTarget = {
  baseApiUrl: string;
  authenticationType: AuthenticationType;
  credentials: IntegrationCredentials | null;
};

export type ConnectionTestResult = {
  success: boolean;
  statusCode?: number;
  message: string;
};

/**
 * Basic reachability/credential check against baseApiUrl. Deliberately does not
 * perform Swagger/OpenAPI parsing or tool generation — that is later-milestone work.
 */
export interface ConnectionTester {
  test(target: ConnectionTestTarget): Promise<ConnectionTestResult>;
}
