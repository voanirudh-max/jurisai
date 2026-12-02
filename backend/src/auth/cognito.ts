import { CognitoJwtVerifier } from "aws-jwt-verify";
import { eq } from "drizzle-orm";
import type { FastifyReply, FastifyRequest } from "fastify";
import { withUserContext } from "../db/index.js";
import { organizationMemberships } from "../db/schema.js";
import { localDevAuthEnabled, validLocalDevSecret } from "./local-dev.js";

const userPoolId = process.env.COGNITO_USER_POOL_ID;
const clientId = process.env.COGNITO_CLIENT_ID;

const verifier = userPoolId && clientId
  ? CognitoJwtVerifier.create({ userPoolId, tokenUse: "access", clientId })
  : null;
const identityVerifier = userPoolId && clientId
  ? CognitoJwtVerifier.create({ userPoolId, tokenUse: "id", clientId })
  : null;

declare module "fastify" {
  interface FastifyRequest {
    principal: { subject: string; verifiedEmail?: string } | null;
  }
}

export async function authenticateWithVerifiedEmail(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (localDevAuthEnabled()) {
    reply.code(403).send({ error: "verified_email_requires_cognito" });
    return;
  }
  await authenticate(request, reply);
  if (reply.sent || !request.principal) return;
  if (!identityVerifier) {
    reply.code(503).send({ error: "identity_provider_not_configured" });
    return;
  }
  const identityToken = request.headers["x-jurisai-identity-token"];
  if (typeof identityToken !== "string") {
    reply.code(401).send({ error: "verified_email_required" });
    return;
  }
  try {
    const payload = await identityVerifier.verify(identityToken);
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    if (payload.sub !== request.principal.subject || payload.email_verified !== true || !email) {
      reply.code(401).send({ error: "verified_email_required" });
      return;
    }
    request.principal = { ...request.principal, verifiedEmail: email };
  } catch {
    reply.code(401).send({ error: "invalid_identity_token" });
  }
}

export async function authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (localDevAuthEnabled()) {
    const localAddress = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.ip);
    const secret = request.headers["x-jurisai-local-dev-secret"];
    const subject = request.headers["x-jurisai-local-dev-subject"];
    if (!localAddress || typeof secret !== "string" || !validLocalDevSecret(secret) || typeof subject !== "string" || !/^local-dev-(owner|editor|reviewer|viewer|counsel)$/.test(subject)) {
      reply.code(401).send({ error: "local_development_authentication_required" });
      return;
    }
    try {
      const membership = await withUserContext(subject, (tx) => tx.select({ subject: organizationMemberships.userSubject })
        .from(organizationMemberships).where(eq(organizationMemberships.userSubject, subject)).limit(1));
      if (!membership.length) {
        reply.code(401).send({ error: "local_development_user_not_seeded" });
        return;
      }
      request.principal = { subject };
      return;
    } catch {
      reply.code(503).send({ error: "local_development_auth_unavailable" });
      return;
    }
  }
  if (!verifier) {
    reply.code(503).send({ error: "identity_provider_not_configured" });
    return;
  }

  const authorization = request.headers.authorization;
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  if (!token) {
    reply.code(401).send({ error: "authentication_required" });
    return;
  }

  try {
    const payload = await verifier.verify(token);
    if (!payload.sub) {
      reply.code(401).send({ error: "invalid_access_token" });
      return;
    }
    request.principal = { subject: payload.sub };
  } catch {
    reply.code(401).send({ error: "invalid_access_token" });
  }
}
