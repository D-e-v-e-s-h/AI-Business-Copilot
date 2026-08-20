import type { RequestHandler } from "express";
import { jwtVerify, type JWTPayload } from "jose";
import { z } from "zod";

import { getJwtVerificationKey, type JwtVerificationKey } from "../../config/jwt.js";
import { AppError } from "../errors/app-error.js";
import { ERROR_CODES } from "../errors/error-codes.js";

const identitySchema = z.object({
  userId: z.string().trim().min(1),
  companyId: z.string().trim().min(1),
  role: z.string().trim().min(1),
  email: z.string().trim().email().optional()
}).strict();

export type AuthenticatedUser = z.infer<typeof identitySchema>;

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

const unauthorized = (): AppError => new AppError("Unauthorized", 401, ERROR_CODES.UNAUTHORIZED);

const bearerTokenFromHeader = (authorization: string | undefined): string => {
  if (!authorization) {
    throw unauthorized();
  }

  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);

  if (!match) {
    throw unauthorized();
  }

  return match[1];
};

const identityFromPayload = (payload: JWTPayload): AuthenticatedUser => {
  const candidate = {
    userId: payload.userId,
    companyId: payload.companyId,
    role: payload.role,
    ...(payload.email === undefined ? {} : { email: payload.email })
  };
  const result = identitySchema.safeParse(candidate);

  if (!result.success) {
    throw unauthorized();
  }

  return result.data;
};

export type JwtAuthenticationOptions = {
  verificationKey?: JwtVerificationKey;
};

export const authenticateJwt = (options: JwtAuthenticationOptions = {}): RequestHandler =>
  async (request, _response, next) => {
    try {
      const token = bearerTokenFromHeader(request.get("authorization"));
      const verificationKey = options.verificationKey ?? getJwtVerificationKey();
      const { payload } = await jwtVerify(token, verificationKey);

      if (typeof payload.exp !== "number" || payload.exp <= Math.floor(Date.now() / 1000)) {
        throw unauthorized();
      }

      request.user = identityFromPayload(payload);
      next();
    } catch (_error) {
      next(unauthorized());
    }
  };
