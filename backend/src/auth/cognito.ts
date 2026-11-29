import { CognitoJwtVerifier } from "aws-jwt-verify";
import type { FastifyReply, FastifyRequest } from "fastify";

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
