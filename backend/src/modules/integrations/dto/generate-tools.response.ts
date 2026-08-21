import type { GeneratedTool, OpenApiParameter } from "../domain/entities/generated-tool.entity.js";
import type { GenerateToolsResult } from "../usecase/generate-tools.usecase.js";
import { toIntegrationResponse, type IntegrationResponse } from "./integration.response.js";

export interface GeneratedToolResponse {
  toolId: string;
  toolName: string;
  description: string;
  endpoint: string;
  method: string;
  parameters: OpenApiParameter[];
  keywords: string[];
  applicationId: string;
}

export interface GenerateToolsResponse {
  integration: IntegrationResponse;
  toolsGenerated: number;
  tools: GeneratedToolResponse[];
}

const toGeneratedToolResponse = (tool: GeneratedTool): GeneratedToolResponse => ({ ...tool });

export const toGenerateToolsResponse = (result: GenerateToolsResult): GenerateToolsResponse => ({
  integration: toIntegrationResponse(result.integration),
  toolsGenerated: result.tools.length,
  tools: result.tools.map(toGeneratedToolResponse)
});
