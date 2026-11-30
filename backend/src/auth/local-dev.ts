import { timingSafeEqual } from "node:crypto";

const productionMarkers = ["VERCEL_ENV", "APP_ENV", "DEPLOYMENT_ENV", "ENVIRONMENT", "RAILWAY_ENVIRONMENT", "FLY_APP_ENV"];

export function localDevAuthEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.LOCAL_DEV_AUTH === "true";
}

export function localDevAuthSafetyError(env: NodeJS.ProcessEnv = process.env) {
  if (!localDevAuthEnabled(env)) return null;
  const productionFlag = env.NODE_ENV === "production" ||
    productionMarkers.some((key) => env[key]?.toLowerCase() === "production") ||
    ["PRODUCTION", "IS_PRODUCTION"].some((key) => ["1", "true", "yes"].includes(env[key]?.toLowerCase() ?? ""));
  if (productionFlag) return "LOCAL_DEV_AUTH cannot be enabled in a production environment";
  if (!env.LOCAL_DEV_AUTH_SECRET || env.LOCAL_DEV_AUTH_SECRET.length < 32) return "LOCAL_DEV_AUTH_SECRET must contain at least 32 characters when LOCAL_DEV_AUTH=true";
  return null;
}

export function assertLocalDevAuthSafe(env: NodeJS.ProcessEnv = process.env) {
  const error = localDevAuthSafetyError(env);
  if (error) throw new Error(error);
}

export function validLocalDevSecret(provided: string | undefined, expected = process.env.LOCAL_DEV_AUTH_SECRET) {
  if (!provided || !expected) return false;
  const givenBytes = Buffer.from(provided);
  const expectedBytes = Buffer.from(expected);
  return givenBytes.length === expectedBytes.length && timingSafeEqual(givenBytes, expectedBytes);
}

assertLocalDevAuthSafe();
