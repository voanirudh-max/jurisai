import "server-only";
import { headers } from "next/headers";
import { getToken } from "next-auth/jwt";

const apiBaseUrl = (process.env.JURISAI_API_URL ?? "http://127.0.0.1:4000").replace(/\/$/, "");

async function getCognitoAccessToken() {
  const requestHeaders = await headers();
  const token = await getToken({
    req: { headers: { cookie: requestHeaders.get("cookie") ?? "" } },
    secret: process.env.AUTH_SECRET,
    secureCookie: process.env.NODE_ENV === "production",
  });
  if (typeof token?.accessToken !== "string") return null;
  if (token.accessTokenExpiresAt && Date.now() >= token.accessTokenExpiresAt) return null;
  return {
    accessToken: token.accessToken,
    identityToken: typeof token.identityToken === "string" ? token.identityToken : null,
  };
}

export async function backendRequest(path, options = {}) {
  const cognitoTokens = await getCognitoAccessToken();
  if (!cognitoTokens) throw new Error("Sign-in expired. Please sign in again.");

  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      accept: "application/json",
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...options.headers,
      authorization: `Bearer ${cognitoTokens.accessToken}`,
      ...(cognitoTokens.identityToken ? { "x-jurisai-identity-token": cognitoTokens.identityToken } : {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const message = response.status === 503
      ? "The JurisAI API is not ready. Check that the local API and database are running."
      : response.status === 401
        ? "Sign-in expired. Please sign in again."
        : "The JurisAI API could not complete that request.";
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}
