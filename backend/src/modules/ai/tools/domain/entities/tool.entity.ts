/**
 * The Tool Registry's own vocabulary for a generated tool — structurally identical
 * to (and a pure re-export of) Milestone 9's GeneratedTool. Per this milestone's
 * scope, the metadata shape produced in Milestone 9 must not be redesigned.
 */
export type {
  GeneratedTool as Tool,
  OpenApiParameter,
  OpenApiParameterLocation
} from "../../../../integrations/domain/entities/generated-tool.entity.js";
