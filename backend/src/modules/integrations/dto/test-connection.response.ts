import type { ConnectionTestResult } from "../domain/repository/connection-tester.js";

export interface TestConnectionResponse {
  success: boolean;
  statusCode?: number;
  message: string;
}

export const toTestConnectionResponse = (result: ConnectionTestResult): TestConnectionResponse => ({
  success: result.success,
  ...(result.statusCode !== undefined ? { statusCode: result.statusCode } : {}),
  message: result.message
});
