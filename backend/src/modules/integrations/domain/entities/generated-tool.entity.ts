export type OpenApiParameterLocation = "path" | "query" | "header" | "cookie" | "body";

export type OpenApiParameter = {
  name: string;
  in: OpenApiParameterLocation;
  required: boolean;
  type: string;
};

/**
 * A LangGraph-compatible generated API tool, matching the Tool Registry metadata
 * shape from Architecture_Design.excalidraw (toolId, toolName, description,
 * endpoint, method, parameters, keywords, applicationId). Tool search/selection
 * and the Tool Registry query APIs are later-milestone work — this milestone only
 * generates and caches these objects.
 */
export type GeneratedTool = {
  toolId: string;
  toolName: string;
  description: string;
  endpoint: string;
  method: string;
  parameters: OpenApiParameter[];
  keywords: string[];
  applicationId: string;
};
