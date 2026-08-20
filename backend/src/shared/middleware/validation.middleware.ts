import type { RequestHandler } from "express";
import { z } from "zod";

import { AppError } from "../errors/app-error.js";
import { ERROR_CODES } from "../errors/error-codes.js";

const REQUEST_COMPONENTS = ["body", "query", "params"] as const;

type RequestComponent = (typeof REQUEST_COMPONENTS)[number];

export type RequestValidationSchema = Partial<Record<RequestComponent, z.ZodTypeAny>>;

export type ValidatedRequestData = Partial<Record<RequestComponent, unknown>>;

declare global {
  namespace Express {
    interface Request {
      validated: ValidatedRequestData;
    }
  }
}

const toFieldErrors = (component: RequestComponent, error: z.ZodError): Record<string, string> =>
  error.issues.reduce<Record<string, string>>((fields, issue) => {
    const field = [component, ...issue.path].join(".");

    if (!fields[field]) {
      fields[field] = issue.message;
    }

    return fields;
  }, {});

export const validateRequest = (schemas: RequestValidationSchema): RequestHandler =>
  (request, _response, next) => {
    const validated: ValidatedRequestData = {};
    const fields: Record<string, string> = {};

    for (const component of REQUEST_COMPONENTS) {
      const schema = schemas[component];

      if (!schema) {
        continue;
      }

      // Plain object schemas get strictness enforced here for convenience. Schemas
      // wrapped in refinements (e.g. via superRefine, used for cross-field DTO
      // rules) must already build strictness into their inner object themselves,
      // since .strict() does not exist on a ZodEffects wrapper.
      const strictSchema = schema instanceof z.ZodObject ? schema.strict() : schema;
      const result = strictSchema.safeParse(request[component]);

      if (result.success) {
        validated[component] = result.data;
      } else {
        Object.assign(fields, toFieldErrors(component, result.error));
      }
    }

    if (Object.keys(fields).length > 0) {
      next(new AppError("Validation failed", 400, ERROR_CODES.VALIDATION_ERROR, fields));
      return;
    }

    request.validated = validated;
    next();
  };
