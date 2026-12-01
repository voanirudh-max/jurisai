import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { withUserContext } from "../../db/index.js";
import {
  auditEvents,
  organizationMemberships,
  organizations,
  workspaceInvitations,
} from "../../db/schema.js";

export type InviteRole = "editor" | "reviewer" | "viewer";

export class InvitationError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}

async function requireOwner(tx: Parameters<Parameters<typeof withUserContext>[1]>[0], organizationId: string, subject: string) {
  const [owner] = await tx
    .select({ role: organizationMemberships.role })
    .from(organizationMemberships)
    .where(and(
      eq(organizationMemberships.organizationId, organizationId),
      eq(organizationMemberships.userSubject, subject),
    ))
    .limit(1);
  if (!owner) throw new InvitationError(404, "workspace_not_found");
  if (owner.role !== "owner") throw new InvitationError(403, "owner_role_required");
}

export async function listWorkspaceInvitations(subject: string, organizationId: string) {
  return withUserContext(subject, async (tx) => {
    await requireOwner(tx, organizationId, subject);
    return tx.select({ id: workspaceInvitations.id, email: workspaceInvitations.emailNormalized, role: workspaceInvitations.role, createdAt: workspaceInvitations.createdAt, expiresAt: workspaceInvitations.expiresAt, acceptedAt: workspaceInvitations.acceptedAt, revokedAt: workspaceInvitations.revokedAt })
      .from(workspaceInvitations)
      .where(eq(workspaceInvitations.organizationId, organizationId))
      .orderBy(desc(workspaceInvitations.createdAt));
  });
}

export async function createWorkspaceInvitation(subject: string, organizationId: string, email: string, role: InviteRole) {
  const normalizedEmail = email.trim().toLowerCase();
  return withUserContext(subject, async (tx) => {
    await requireOwner(tx, organizationId, subject);
    const [workspace] = await tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, organizationId)).limit(1);
    if (!workspace) throw new InvitationError(404, "workspace_not_found");
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${organizationId + ":" + normalizedEmail}, 0))`);
    await tx.update(workspaceInvitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(workspaceInvitations.organizationId, organizationId), eq(workspaceInvitations.emailNormalized, normalizedEmail), isNull(workspaceInvitations.acceptedAt), isNull(workspaceInvitations.revokedAt), sql`${workspaceInvitations.expiresAt} <= now()`));
    const [active] = await tx.select({ id: workspaceInvitations.id }).from(workspaceInvitations).where(and(
      eq(workspaceInvitations.organizationId, organizationId), eq(workspaceInvitations.emailNormalized, normalizedEmail),
      isNull(workspaceInvitations.acceptedAt), isNull(workspaceInvitations.revokedAt), gt(workspaceInvitations.expiresAt, new Date()),
    )).limit(1);
    if (active) throw new InvitationError(409, "active_invitation_exists");
    const rawToken = randomBytes(32).toString("base64url");
    const [invitation] = await tx.insert(workspaceInvitations).values({
      organizationId, emailNormalized: normalizedEmail, role,
      tokenHash: createHash("sha256").update(rawToken).digest("hex"), invitedBySubject: subject,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    }).returning({ id: workspaceInvitations.id, email: workspaceInvitations.emailNormalized, role: workspaceInvitations.role, createdAt: workspaceInvitations.createdAt, expiresAt: workspaceInvitations.expiresAt });
    if (!invitation) throw new Error("Invitation insert returned no row");
    await tx.insert(auditEvents).values({ organizationId, actorSubject: subject, action: "workspace.invitation_created", entityType: "workspace_invitation", entityId: invitation.id });
    return { ...invitation, token: rawToken };
  });
}

export async function revokeWorkspaceInvitation(subject: string, organizationId: string, invitationId: string) {
  return withUserContext(subject, async (tx) => {
    await requireOwner(tx, organizationId, subject);
    const [invitation] = await tx.update(workspaceInvitations).set({ revokedAt: new Date() }).where(and(
      eq(workspaceInvitations.id, invitationId), eq(workspaceInvitations.organizationId, organizationId),
      isNull(workspaceInvitations.acceptedAt), isNull(workspaceInvitations.revokedAt),
    )).returning({ id: workspaceInvitations.id });
    if (!invitation) throw new InvitationError(404, "pending_invitation_not_found");
    await tx.insert(auditEvents).values({ organizationId, actorSubject: subject, action: "workspace.invitation_revoked", entityType: "workspace_invitation", entityId: invitation.id });
    return { id: invitation.id, revoked: true };
  });
}

export async function acceptWorkspaceInvitation(subject: string, verifiedEmail: string, rawToken: string) {
  const email = verifiedEmail.trim().toLowerCase();
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  return withUserContext(subject, async (tx) => {
    const [invitation] = await tx.update(workspaceInvitations).set({ acceptedAt: new Date(), acceptedBySubject: subject }).where(and(
      eq(workspaceInvitations.tokenHash, tokenHash), eq(workspaceInvitations.emailNormalized, email),
      isNull(workspaceInvitations.acceptedAt), isNull(workspaceInvitations.revokedAt), gt(workspaceInvitations.expiresAt, new Date()),
    )).returning({ id: workspaceInvitations.id, organizationId: workspaceInvitations.organizationId, role: workspaceInvitations.role });
    if (!invitation) throw new InvitationError(404, "invitation_invalid_or_expired");
    await tx.insert(organizationMemberships).values({ organizationId: invitation.organizationId, userSubject: subject, role: invitation.role });
    await tx.insert(auditEvents).values({ organizationId: invitation.organizationId, actorSubject: subject, action: "workspace.invitation_accepted", entityType: "workspace_invitation", entityId: invitation.id });
    return { organizationId: invitation.organizationId, role: invitation.role };
  }, email);
}
