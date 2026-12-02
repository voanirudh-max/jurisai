import NextAuth from "next-auth";
import Cognito from "next-auth/providers/cognito";
import Credentials from "next-auth/providers/credentials";
import { assertLocalDevAuthSafe, isLocalDevAuthEnabled as isLocalDevAuthEnabledFlag, LOCAL_DEV_PERSONAS } from "@/lib/local-dev-auth";

assertLocalDevAuthSafe();
const localDevAuthEnabled = isLocalDevAuthEnabledFlag();

const cognitoReady = Boolean(
  process.env.AUTH_COGNITO_ID &&
  process.env.AUTH_COGNITO_SECRET &&
  process.env.AUTH_COGNITO_ISSUER,
);

async function refreshAccessToken(token) {
  if (!token.refreshToken || !process.env.AUTH_COGNITO_DOMAIN) {
    return { ...token, authError: "RefreshTokenUnavailable" };
  }

  try {
    const credentials = Buffer.from(
      `${process.env.AUTH_COGNITO_ID}:${process.env.AUTH_COGNITO_SECRET}`,
    ).toString("base64");
    const response = await fetch(`${process.env.AUTH_COGNITO_DOMAIN.replace(/\/$/, "")}/oauth2/token`, {
      method: "POST",
      headers: {
        authorization: `Basic ${credentials}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: token.refreshToken,
      }),
      cache: "no-store",
    });
    if (!response.ok) return { ...token, authError: "RefreshTokenError" };

    const refreshed = await response.json();
    return {
      ...token,
      accessToken: refreshed.access_token,
      identityToken: refreshed.id_token ?? token.identityToken,
      refreshToken: refreshed.refresh_token ?? token.refreshToken,
      accessTokenExpiresAt: Date.now() + Number(refreshed.expires_in ?? 3600) * 1000,
      authError: undefined,
    };
  } catch {
    return { ...token, authError: "RefreshTokenError" };
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    ...(cognitoReady ? [Cognito({
        clientId: process.env.AUTH_COGNITO_ID,
        clientSecret: process.env.AUTH_COGNITO_SECRET,
        issuer: process.env.AUTH_COGNITO_ISSUER,
        authorization: { params: { scope: "openid email profile" } },
        checks: ["pkce", "state", "nonce"],
      })] : []),
    ...(localDevAuthEnabled ? [Credentials({
      id: "local-dev",
      name: "Local development",
      credentials: { role: { label: "Local persona", type: "text" } },
      authorize(credentials) {
        const role = typeof credentials?.role === "string" ? credentials.role : "";
        if (!localDevAuthEnabled || !LOCAL_DEV_PERSONAS.includes(role)) return null;
        const display = { editor: "Lead AI Engineer", reviewer: "EU Compliance Officer", counsel: "External Counsel", owner: "Workspace Owner", viewer: "Read-only Viewer" }[role];
        return { id: `local-dev-${role}`, name: display, email: `local-${role}@jurisai.invalid`, devRole: role === "counsel" ? "reviewer" : role, devPersona: role };
      },
    })] : []),
  ],
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 7 },
  callbacks: {
    async jwt({ token, account, user }) {
      if (account?.provider === "local-dev") {
        return { ...token, sub: user.id, devRole: user.devRole, devPersona: user.devPersona, localDevAuth: true };
      }
      if (account?.provider === "cognito") {
        return {
          ...token,
          accessToken: account.access_token,
          identityToken: account.id_token,
          refreshToken: account.refresh_token,
          accessTokenExpiresAt: Date.now() + Number(account.expires_in ?? 3600) * 1000,
        };
      }
      if (token.localDevAuth === true) return token;
      if (token.accessTokenExpiresAt && Date.now() < token.accessTokenExpiresAt - 60_000) return token;
      return refreshAccessToken(token);
    },
    async session({ session, token }) {
      // Keep provider tokens inside Auth.js's encrypted, HttpOnly session cookie.
      // The session endpoint only returns basic profile data to the browser.
      if (session.user && token.sub) session.user.id = token.sub;
      if (session.user && token.localDevAuth === true) {
        session.user.devRole = token.devRole;
        session.user.devPersona = token.devPersona;
        session.user.localDevAuth = true;
      }
      return session;
    },
  },
});

export function isCognitoConfigured() {
  return Boolean(
    process.env.AUTH_SECRET &&
    process.env.AUTH_COGNITO_ID &&
    process.env.AUTH_COGNITO_SECRET &&
    process.env.AUTH_COGNITO_ISSUER &&
    process.env.AUTH_COGNITO_DOMAIN,
  );
}

export function isAuthConfigured() {
  return isCognitoConfigured() || localDevAuthEnabled;
}

export function isLocalDevAuthEnabled() {
  return localDevAuthEnabled;
}
