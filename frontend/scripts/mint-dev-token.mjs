#!/usr/bin/env node
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * DEVELOPMENT UTILITY — NOT AN AUTHENTICATION SYSTEM.
 *
 * AUTHENTICATION MODEL (Architecture_Design.excalidraw): the Copilot does not
 * provide login or signup. The customer's main application authenticates users
 * and issues the JWT; the Copilot only validates it.
 *
 * This script stands in for that main application on a developer's machine, and
 * for nothing else. It signs a token with the backend's existing
 * MAIN_APP_JWT_SECRET and prints it. It adds no endpoint, no UI, no user store
 * and no runtime code path: nothing in the dashboard, the widget or any package
 * imports it, and it is never bundled.
 *
 * It invents no claim the backend does not already read. `auth.middleware.ts`
 * verifies the signature and requires exactly `userId`, `companyId` and `role`;
 * it validates **no issuer and no audience**, because the main application has
 * not defined them (Milestone 40, decision A1). None is added here.
 *
 * The secret is read from the environment or from backend/.env at run time. It
 * is never written to a file this script creates, never printed, and never
 * committed — backend/.env is gitignored, and so is every .env.local this token
 * would be pasted into.
 *
 * Usage:
 *   node scripts/mint-dev-token.mjs [--company company-1] [--user user-1]
 *                                   [--role "Super Admin"] [--hours 12]
 */

const here = dirname(fileURLToPath(import.meta.url));
const SECRET_VARIABLE = "MAIN_APP_JWT_SECRET";

const parseArguments = (argv) => {
  const options = {};

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument.startsWith("--")) {
      options[argument.slice(2)] = argv[index + 1];
      index += 1;
    }
  }

  return options;
};

/**
 * Reads the secret without depending on dotenv and without ever echoing it.
 * Environment first, so a developer can supply it without a file at all.
 */
const readSecret = () => {
  if (typeof process.env[SECRET_VARIABLE] === "string" && process.env[SECRET_VARIABLE] !== "") {
    return process.env[SECRET_VARIABLE];
  }

  const envPath = join(here, "..", "..", "backend", ".env");

  if (!existsSync(envPath)) {
    return null;
  }

  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();

    if (trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }

    const separator = trimmed.indexOf("=");
    const key = trimmed.slice(0, separator).trim();

    if (key !== SECRET_VARIABLE) {
      continue;
    }

    // Strip surrounding quotes if the value carries them.
    const value = trimmed.slice(separator + 1).trim().replace(/^["']|["']$/g, "");

    return value === "" ? null : value;
  }

  return null;
};

const base64Url = (input) =>
  Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const sign = (payload, secret) => {
  // HS256: the backend verifies with a symmetric secret, so the same key signs.
  const header = base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64Url(JSON.stringify(payload));
  const signature = createHmac("sha256", secret)
    .update(`${header}.${body}`)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  return `${header}.${body}.${signature}`;
};

const secret = readSecret();

if (secret === null) {
  console.error(
    `${SECRET_VARIABLE} is not set and was not found in backend/.env.\n` +
      `Set it in your shell or in backend/.env, then run this again. Its value is never printed or written by this script.`
  );
  process.exit(1);
}

const options = parseArguments(process.argv.slice(2));
const hours = Number(options.hours ?? 12);

if (!Number.isFinite(hours) || hours <= 0) {
  console.error("--hours must be a positive number.");
  process.exit(1);
}

const issuedAt = Math.floor(Date.now() / 1000);

const token = sign(
  {
    // Exactly the three claims auth.middleware.ts reads, plus standard
    // expiry/issued-at. "Super Admin" is a default role in the frozen
    // permission matrix and holds every integration permission.
    userId: options.user ?? "dev-user-1",
    companyId: options.company ?? "dev-company-1",
    role: options.role ?? "Super Admin",
    iat: issuedAt,
    exp: issuedAt + Math.round(hours * 3600)
  },
  secret
);

console.log(token);
console.error(
  `\nDevelopment token only. Paste into frontend/apps/dashboard/.env.local as:\n` +
    `  NEXT_PUBLIC_DASHBOARD_DEV_TOKEN=<the token above>\n` +
    `.env.local is gitignored. Expires in ${hours} hour(s).`
);
