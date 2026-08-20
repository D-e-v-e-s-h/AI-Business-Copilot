import type { KeyInput } from "jose";

export type JwtVerificationKey = KeyInput;

export const getJwtVerificationKey = (): JwtVerificationKey => {
  const secret = process.env.MAIN_APP_JWT_SECRET?.trim();

  if (!secret) {
    throw new Error("MAIN_APP_JWT_SECRET is required for JWT authentication");
  }

  return new TextEncoder().encode(secret);
};
