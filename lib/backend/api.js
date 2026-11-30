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

export async function backendFetch(path, options = {}) {
  const cognitoTokens = await getCognitoAccessToken();
  if (!cognitoTokens) throw new Error("Sign-in expired. Please sign in again.");

  const requestHeaders = new Headers(options.headers);
  requestHeaders.set("accept", requestHeaders.get("accept") ?? "application/json");
  if (options.body && typeof options.body === "string" && !requestHeaders.has("content-type")) {
    requestHeaders.set("content-type", "application/json");
  }
  requestHeaders.set("authorization", `Bearer ${cognitoTokens.accessToken}`);
  if (cognitoTokens.identityToken) requestHeaders.set("x-jurisai-identity-token", cognitoTokens.identityToken);

  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: requestHeaders,
    cache: "no-store",
  });
  return response;
}

export async function backendRequest(path, options = {}) {
  const response = await backendFetch(path, options);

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
