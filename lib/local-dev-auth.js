const PRODUCTION_MARKERS = ["VERCEL_ENV", "APP_ENV", "DEPLOYMENT_ENV", "ENVIRONMENT", "RAILWAY_ENVIRONMENT", "FLY_APP_ENV"];

export function isLocalDevAuthEnabled(env = process.env) {
  return env.LOCAL_DEV_AUTH === "true";
}

export function assertLocalDevAuthSafe(env = process.env) {
  if (!isLocalDevAuthEnabled(env)) return;
  const productionFlag = env.NODE_ENV === "production" ||
    PRODUCTION_MARKERS.some((key) => env[key]?.toLowerCase() === "production") ||
    ["PRODUCTION", "IS_PRODUCTION"].some((key) => ["1", "true", "yes"].includes(env[key]?.toLowerCase() ?? ""));
  if (productionFlag) throw new Error("LOCAL_DEV_AUTH cannot be enabled in a production environment");
  if (!env.LOCAL_DEV_AUTH_SECRET || env.LOCAL_DEV_AUTH_SECRET.length < 32) {
    throw new Error("LOCAL_DEV_AUTH_SECRET must contain at least 32 characters when LOCAL_DEV_AUTH=true");
  }
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) throw new Error("AUTH_SECRET must contain at least 32 characters when LOCAL_DEV_AUTH=true");
}

assertLocalDevAuthSafe();

export const LOCAL_DEV_PERSONAS = ["owner", "editor", "reviewer", "viewer", "counsel"];
