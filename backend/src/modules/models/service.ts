import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, isNull, notInArray, sql } from "drizzle-orm";
import { withUserContext } from "../../db/index.js";
import {
  auditEvents,
  documentClaimEvidence,
  documentClaims,
  documentVersions,
  evidenceFiles,
  evidenceExtractedFacts,
  evidenceDraftSections,
  evidenceDraftSectionSources,
  evidenceItems,
  obligationClaimLinks,
  modelVersions,
  models,
  organizationMemberships,
  organizationRetentionPolicies,
  organizations,
  workspaceObligations,
  reviewTasks,
  reviewComments,
  reviewSignoffRequirements,
  reviewSignoffs,
} from "../../db/schema.js";
import { ANNEX_XI_OBLIGATIONS, resolveObligationTransition, summarizeObligationBlockers, type AnnexXIObligationStatus } from "./annex-xi-obligations.js";
import { evidenceStorage, makeEvidenceStorageKey, validateEvidenceFile } from "./evidence-storage.js";
import { buildDraftSections, extractEvidencePassages } from "./evidence-ingestion.js";
import {
  resolveReviewTransition,
  resolveReviewTaskTransition,
  WorkspaceAccessError,
} from "./review-policy.js";
export { WorkspaceAccessError } from "./review-policy.js";

async function getMembership(
  tx: Parameters<Parameters<typeof withUserContext>[1]>[0],
  userSubject: string,
  organizationId: string,
) {
  const [membership] = await tx
    .select({ role: organizationMemberships.role })
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.userSubject, userSubject),
      ),
    )
    .limit(1);
  if (!membership) throw new WorkspaceAccessError(404, "workspace_not_found");
  return membership;
}

async function enableWorkspaceMemberDirectory(
  tx: Parameters<Parameters<typeof withUserContext>[1]>[0],
  organizationId: string,
) {
  await tx.execute(sql`select set_config('app.workspace_member_read_organization', ${organizationId}, true)`);
}

async function assertModelAccess(
  tx: Parameters<Parameters<typeof withUserContext>[1]>[0],
  userSubject: string,
  organizationId: string,
  modelId: string,
) {
  const membership = await getMembership(tx, userSubject, organizationId);
  const [model] = await tx
    .select({ id: models.id })
    .from(models)
    .where(
      and(eq(models.id, modelId), eq(models.organizationId, organizationId)),
    )
    .limit(1);
  if (!model) throw new WorkspaceAccessError(404, "model_not_found");
  return membership;
}

function requireEditor(role: string) {
  if (role !== "owner" && role !== "editor")
    throw new WorkspaceAccessError(403, "insufficient_role");
}

export async function listGenerationContexts(userSubject: string) {
  return withUserContext(userSubject, async (tx) =>
    tx
      .select({
        organizationId: organizations.id,
        organizationName: organizations.name,
        role: organizationMemberships.role,
        modelId: models.id,
        modelName: models.name,
        providerName: models.providerName,
        modelVersionId: modelVersions.id,
        versionLabel: modelVersions.versionLabel,
        releaseDate: modelVersions.releaseDate,
      })
      .from(organizationMemberships)
      .innerJoin(
        organizations,
        eq(organizations.id, organizationMemberships.organizationId),
      )
      .innerJoin(models, eq(models.organizationId, organizations.id))
      .innerJoin(
        modelVersions,
        and(
          eq(modelVersions.organizationId, organizations.id),
          eq(modelVersions.modelId, models.id),
        ),
      )
      .where(
        and(
          eq(organizationMemberships.userSubject, userSubject),
          inArray(organizationMemberships.role, ["owner", "editor"]),
        ),
      )
      .orderBy(
        desc(organizations.createdAt),
        desc(models.createdAt),
        desc(modelVersions.createdAt),
      ),
  );
}

export async function authorizeDocumentGeneration(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
) {
  return withUserContext(userSubject, async (tx) => {
    const membership = await assertModelAccess(
      tx,
      userSubject,
      organizationId,
      modelId,
    );
    requireEditor(membership.role);

    const [modelVersion] = await tx
      .select({
        modelName: models.name,
        providerName: models.providerName,
        versionLabel: modelVersions.versionLabel,
        releaseDate: modelVersions.releaseDate,
      })
      .from(modelVersions)
      .innerJoin(models, eq(models.id, modelVersions.modelId))
      .where(
        and(
          eq(modelVersions.id, modelVersionId),
          eq(modelVersions.modelId, modelId),
          eq(modelVersions.organizationId, organizationId),
          eq(models.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!modelVersion)
      throw new WorkspaceAccessError(404, "model_version_not_found");

    return { allowed: true as const, ...modelVersion };
  });
}

export async function listModelVersions(
  userSubject: string,
  organizationId: string,
  modelId: string,
) {
  return withUserContext(userSubject, async (tx) => {
    await assertModelAccess(tx, userSubject, organizationId, modelId);
    return tx
      .select({
        id: modelVersions.id,
        organizationId: modelVersions.organizationId,
        modelId: modelVersions.modelId,
        versionLabel: modelVersions.versionLabel,
        releaseDate: modelVersions.releaseDate,
        createdAt: modelVersions.createdAt,
      })
      .from(modelVersions)
      .where(
        and(
          eq(modelVersions.organizationId, organizationId),
          eq(modelVersions.modelId, modelId),
        ),
      )
      .orderBy(desc(modelVersions.createdAt));
  });
}

export async function createModelVersion(
  userSubject: string,
  organizationId: string,
  modelId: string,
  input: { versionLabel: string; releaseDate?: string; templatePackId?: string },
) {
  return withUserContext(userSubject, async (tx) => {
    const membership = await assertModelAccess(
      tx,
      userSubject,
      organizationId,
      modelId,
    );
    requireEditor(membership.role);
    const [version] = await tx
      .insert(modelVersions)
      .values({
        organizationId,
        modelId,
        versionLabel: input.versionLabel,
        templatePackId: input.templatePackId,
        releaseDate: input.releaseDate
          ? new Date(`${input.releaseDate}T00:00:00.000Z`)
          : null,
        createdBySubject: userSubject,
      })
      .returning({
        id: modelVersions.id,
        organizationId: modelVersions.organizationId,
        modelId: modelVersions.modelId,
        versionLabel: modelVersions.versionLabel,
        releaseDate: modelVersions.releaseDate,
        createdAt: modelVersions.createdAt,
      });
    if (!version) throw new Error("Model version insert returned no row");
    if (!input.templatePackId) await tx.insert(workspaceObligations).values(ANNEX_XI_OBLIGATIONS.map((obligation) => ({
      organizationId,
      modelId,
      modelVersionId: version.id,
      obligationKey: obligation.key,
      updatedBySubject: userSubject,
    }))).onConflictDoNothing();
    return version;
  });
}

export async function listWorkspaceMembers(userSubject: string, organizationId: string) {
  return withUserContext(userSubject, async (tx) => {
    await getMembership(tx, userSubject, organizationId);
    await enableWorkspaceMemberDirectory(tx, organizationId);
    return tx.select({ subject: organizationMemberships.userSubject, role: organizationMemberships.role })
      .from(organizationMemberships)
      .where(eq(organizationMemberships.organizationId, organizationId))
      .orderBy(organizationMemberships.role, organizationMemberships.userSubject);
  });
}

async function findAnnexXIDocument(
  tx: Parameters<Parameters<typeof withUserContext>[1]>[0],
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  documentId?: string,
) {
  const [document] = await tx.select({ id: documentVersions.id, status: documentVersions.status, documentType: documentVersions.documentType })
    .from(documentVersions)
    .where(and(
      eq(documentVersions.organizationId, organizationId),
      eq(documentVersions.modelId, modelId),
      eq(documentVersions.modelVersionId, modelVersionId),
      ...(documentId ? [eq(documentVersions.id, documentId)] : []),
    ))
    .orderBy(desc(documentVersions.createdAt))
    .limit(1);
  if (documentId && !document) throw new WorkspaceAccessError(404, "document_not_found");
  return document ?? null;
}

async function getObligationCoverage(
  tx: Parameters<Parameters<typeof withUserContext>[1]>[0],
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  obligationId: string,
  documentId?: string,
) {
  if (!documentId) return { claimIds: [] as string[], evidence: [] as { claimId: string; reviewStatus: "unreviewed" | "reviewed" | "conflicting" }[] };
  const claimLinks = await tx.select({
    claimId: obligationClaimLinks.claimId,
    evidenceId: evidenceItems.id,
    reviewStatus: evidenceItems.reviewStatus,
  }).from(obligationClaimLinks)
    .leftJoin(documentClaimEvidence, and(
      eq(documentClaimEvidence.organizationId, obligationClaimLinks.organizationId),
      eq(documentClaimEvidence.modelId, obligationClaimLinks.modelId),
      eq(documentClaimEvidence.modelVersionId, obligationClaimLinks.modelVersionId),
      eq(documentClaimEvidence.documentId, obligationClaimLinks.documentId),
      eq(documentClaimEvidence.claimId, obligationClaimLinks.claimId),
    ))
    .leftJoin(evidenceItems, and(
      eq(evidenceItems.id, documentClaimEvidence.evidenceId),
      eq(evidenceItems.organizationId, organizationId),
      eq(evidenceItems.modelId, modelId),
      eq(evidenceItems.modelVersionId, modelVersionId),
    ))
    .where(and(
      eq(obligationClaimLinks.organizationId, organizationId),
      eq(obligationClaimLinks.modelId, modelId),
      eq(obligationClaimLinks.modelVersionId, modelVersionId),
      eq(obligationClaimLinks.obligationId, obligationId),
      eq(obligationClaimLinks.documentId, documentId),
    ));
  const evidenceIds = [...new Set(claimLinks.flatMap((item) => item.evidenceId ? [item.evidenceId] : []))];
  const files = await listActiveEvidenceFiles(tx, organizationId, modelId, modelVersionId, evidenceIds);
  const claimIds = [...new Set(claimLinks.map((item) => item.claimId))];
  return {
    claimIds,
    evidence: claimLinks.filter((item) => item.evidenceId && item.reviewStatus).map((item) => ({
      claimId: item.claimId,
      reviewStatus: item.reviewStatus!,
      fileCount: files.filter((file) => file.evidenceId === item.evidenceId).length,
    })),
  };
}

export async function listAnnexXIObligations(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  documentId?: string,
) {
  return withUserContext(userSubject, async (tx) => {
    await assertModelAccess(tx, userSubject, organizationId, modelId);
    const [version] = await tx.select({ id: modelVersions.id }).from(modelVersions).where(and(
      eq(modelVersions.id, modelVersionId),
      eq(modelVersions.organizationId, organizationId),
      eq(modelVersions.modelId, modelId),
    )).limit(1);
    if (!version) throw new WorkspaceAccessError(404, "model_version_not_found");
    const document = await findAnnexXIDocument(tx, organizationId, modelId, modelVersionId, documentId);
    const rows = await tx.select({
      id: workspaceObligations.id,
      key: workspaceObligations.obligationKey,
      section: workspaceObligations.sectionLabel,
      title: workspaceObligations.title,
      description: workspaceObligations.description,
      status: workspaceObligations.status,
      assigneeSubject: workspaceObligations.assigneeSubject,
      updatedAt: workspaceObligations.updatedAt,
    }).from(workspaceObligations).where(and(
      eq(workspaceObligations.organizationId, organizationId),
      eq(workspaceObligations.modelId, modelId),
      eq(workspaceObligations.modelVersionId, modelVersionId),
    ));
    const claims = document ? await tx.select({
      claimId: documentClaims.claimId,
      text: documentClaims.claimText,
      section: documentClaims.section,
    }).from(documentClaims).where(and(
      eq(documentClaims.organizationId, organizationId),
      eq(documentClaims.modelId, modelId),
      eq(documentClaims.modelVersionId, modelVersionId),
      eq(documentClaims.documentId, document.id),
    )) : [];
    const links = document ? await tx.select({ obligationId: obligationClaimLinks.obligationId, claimId: obligationClaimLinks.claimId })
      .from(obligationClaimLinks).where(and(
        eq(obligationClaimLinks.organizationId, organizationId),
        eq(obligationClaimLinks.modelId, modelId),
        eq(obligationClaimLinks.modelVersionId, modelVersionId),
        eq(obligationClaimLinks.documentId, document.id),
      )) : [];
    const evidence = document && links.length ? await tx.select({
      obligationId: obligationClaimLinks.obligationId,
      claimId: obligationClaimLinks.claimId,
      evidenceId: evidenceItems.id,
      reviewStatus: evidenceItems.reviewStatus,
    }).from(obligationClaimLinks)
      .innerJoin(documentClaimEvidence, and(
        eq(documentClaimEvidence.organizationId, obligationClaimLinks.organizationId),
        eq(documentClaimEvidence.modelId, obligationClaimLinks.modelId),
        eq(documentClaimEvidence.modelVersionId, obligationClaimLinks.modelVersionId),
        eq(documentClaimEvidence.documentId, obligationClaimLinks.documentId),
        eq(documentClaimEvidence.claimId, obligationClaimLinks.claimId),
      ))
      .innerJoin(evidenceItems, and(
        eq(evidenceItems.id, documentClaimEvidence.evidenceId),
        eq(evidenceItems.organizationId, organizationId),
        eq(evidenceItems.modelId, modelId),
        eq(evidenceItems.modelVersionId, modelVersionId),
      ))
      .where(and(
        eq(obligationClaimLinks.organizationId, organizationId),
        eq(obligationClaimLinks.modelId, modelId),
        eq(obligationClaimLinks.modelVersionId, modelVersionId),
        eq(obligationClaimLinks.documentId, document.id),
      )) : [];
    const evidenceFilesByEvidence = await listActiveEvidenceFiles(tx, organizationId, modelId, modelVersionId, [...new Set(evidence.map((item) => item.evidenceId))]);
    const audit = rows.length ? await tx.select({
      id: auditEvents.id,
      entityId: auditEvents.entityId,
      action: auditEvents.action,
      actorSubject: auditEvents.actorSubject,
      comment: auditEvents.comment,
      occurredAt: auditEvents.occurredAt,
    }).from(auditEvents).where(and(
      eq(auditEvents.organizationId, organizationId),
      eq(auditEvents.entityType, "annex_xi_obligation"),
      inArray(auditEvents.entityId, rows.map((row) => row.id)),
    )).orderBy(desc(auditEvents.occurredAt)) : [];

    return rows.map((row) => {
      const catalogItem = ANNEX_XI_OBLIGATIONS.find((item) => item.key === row.key);
      if (!catalogItem && (!row.section || !row.title || !row.description)) throw new Error(`Missing obligation metadata: ${row.key}`);
      const linkedClaimIds = [...new Set(links.filter((item) => item.obligationId === row.id).map((item) => item.claimId))];
      const linkedEvidence = evidence.filter((item) => item.obligationId === row.id);
      const blockers = summarizeObligationBlockers(linkedClaimIds, linkedEvidence);
      return {
        key: row.key,
        section: row.section ?? catalogItem?.section ?? row.key,
        title: row.title ?? catalogItem?.title ?? row.key,
        description: row.description ?? catalogItem?.description ?? "",
        id: row.id,
        status: row.status,
        assigneeSubject: row.assigneeSubject,
        updatedAt: row.updatedAt,
        documentId: document?.id ?? null,
        documentStatus: document?.status ?? null,
        claimCount: linkedClaimIds.length,
        evidenceCount: new Set(linkedEvidence.map((item) => item.evidenceId)).size,
        evidenceFileCount: evidenceFilesByEvidence.filter((file) => linkedEvidence.some((item) => item.evidenceId === file.evidenceId)).length,
        blockers,
        allClaims: claims,
        claims: linkedClaimIds.map((claimId) => {
          const claim = claims.find((item) => item.claimId === claimId);
          const claimEvidence = linkedEvidence.filter((item) => item.claimId === claimId);
          return {
            claimId,
            text: claim?.text ?? "Claim unavailable",
            section: claim?.section ?? "",
            evidenceCount: new Set(claimEvidence.map((item) => item.evidenceId)).size,
            evidenceFileCount: evidenceFilesByEvidence.filter((file) => claimEvidence.some((item) => item.evidenceId === file.evidenceId)).length,
            blockers: summarizeObligationBlockers([claimId], claimEvidence),
          };
        }),
        audit: audit.filter((event) => event.entityId === row.id),
      };
    });
  });
}

export async function updateAnnexXIObligation(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  obligationKey: string,
  input: { documentId?: string; status?: AnnexXIObligationStatus; assigneeSubject?: string | null; claimIds?: string[] },
) {
  if (!/^[a-z][a-z0-9_-]{0,79}$/.test(obligationKey)) throw new WorkspaceAccessError(404, "obligation_not_found");
  if (input.claimIds && (input.claimIds.length > 100 || new Set(input.claimIds).size !== input.claimIds.length)) throw new WorkspaceAccessError(400, "invalid_obligation_claims");
  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
    if (membership.role === "viewer") throw new WorkspaceAccessError(403, "insufficient_role");
    await enableWorkspaceMemberDirectory(contextTx, organizationId);
    const [version] = await contextTx.select({ id: modelVersions.id }).from(modelVersions).where(and(
      eq(modelVersions.id, modelVersionId), eq(modelVersions.organizationId, organizationId), eq(modelVersions.modelId, modelId),
    )).limit(1);
    if (!version) throw new WorkspaceAccessError(404, "model_version_not_found");
    return contextTx.transaction(async (tx) => {
      const [row] = await tx.select({
        id: workspaceObligations.id,
        status: workspaceObligations.status,
        assigneeSubject: workspaceObligations.assigneeSubject,
      }).from(workspaceObligations).where(and(
        eq(workspaceObligations.organizationId, organizationId),
        eq(workspaceObligations.modelId, modelId),
        eq(workspaceObligations.modelVersionId, modelVersionId),
        eq(workspaceObligations.obligationKey, obligationKey),
      )).limit(1).for("update");
      if (!row) throw new WorkspaceAccessError(404, "obligation_not_found");
      const canEdit = membership.role === "owner" || membership.role === "editor";
      if (membership.role === "reviewer" && input.status !== "approved") throw new WorkspaceAccessError(403, "obligation_transition_role_required");
      if (row.status === "approved" && membership.role !== "owner") throw new WorkspaceAccessError(403, "obligation_reopen_owner_required");
      const requestedStatus = input.status ?? row.status;
      if (input.status && input.status !== row.status) resolveObligationTransition({ role: membership.role, fromStatus: row.status, toStatus: input.status });
      if (("assigneeSubject" in input || input.claimIds) && !canEdit) throw new WorkspaceAccessError(403, "insufficient_role");

      let document: { id: string; status: string } | null = null;
      if (input.documentId || input.claimIds) {
        document = await findAnnexXIDocument(tx, organizationId, modelId, modelVersionId, input.documentId);
        if (!document) throw new WorkspaceAccessError(404, "document_not_found");
      }
      const previousClaimIds = document ? (await tx.select({ claimId: obligationClaimLinks.claimId }).from(obligationClaimLinks).where(and(
        eq(obligationClaimLinks.organizationId, organizationId),
        eq(obligationClaimLinks.modelId, modelId),
        eq(obligationClaimLinks.modelVersionId, modelVersionId),
        eq(obligationClaimLinks.obligationId, row.id),
        eq(obligationClaimLinks.documentId, document.id),
      ))).map((item) => item.claimId).sort() : [];
      let claimIds: string[] | undefined;
      if (input.claimIds) {
        if (document!.status !== "draft" && document!.status !== "changes_requested") throw new WorkspaceAccessError(409, "document_locked_for_review");
        const validClaims = await tx.select({ claimId: documentClaims.claimId }).from(documentClaims).where(and(
          eq(documentClaims.organizationId, organizationId), eq(documentClaims.modelId, modelId),
          eq(documentClaims.modelVersionId, modelVersionId), eq(documentClaims.documentId, document!.id),
          inArray(documentClaims.claimId, input.claimIds.length ? input.claimIds : ["__none__"]),
        ));
        if (validClaims.length !== input.claimIds.length) throw new WorkspaceAccessError(400, "claim_not_found_in_document");
        claimIds = [...input.claimIds].sort();
        await tx.delete(obligationClaimLinks).where(and(
          eq(obligationClaimLinks.organizationId, organizationId),
          eq(obligationClaimLinks.modelId, modelId),
          eq(obligationClaimLinks.modelVersionId, modelVersionId),
          eq(obligationClaimLinks.obligationId, row.id),
          eq(obligationClaimLinks.documentId, document!.id),
        ));
        if (claimIds.length) await tx.insert(obligationClaimLinks).values(claimIds.map((claimId) => ({
          organizationId, modelId, modelVersionId, obligationId: row.id,
          documentId: document!.id, claimId, linkedBySubject: userSubject,
        })));
      }
      const assigneeSubject = "assigneeSubject" in input ? (input.assigneeSubject || null) : row.assigneeSubject;
      if (assigneeSubject) {
        const [assignee] = await tx.select({ userSubject: organizationMemberships.userSubject }).from(organizationMemberships).where(and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.userSubject, assigneeSubject),
        )).limit(1);
        if (!assignee) throw new WorkspaceAccessError(400, "assignee_not_in_workspace");
      }
      if (input.status === "ready_for_review" || input.status === "approved") {
        const coverage = await getObligationCoverage(tx, organizationId, modelId, modelVersionId, row.id, document?.id ?? input.documentId);
        const blockers = summarizeObligationBlockers(coverage.claimIds, coverage.evidence);
        if (blockers.length) throw new WorkspaceAccessError(409, `obligation_evidence_blockers:${blockers.join(",")}`);
      }
      const before = { status: row.status, assigneeSubject: row.assigneeSubject, claimIds: input.claimIds ? previousClaimIds : undefined };
      const after = { status: requestedStatus, assigneeSubject, claimIds: input.claimIds ? claimIds : undefined };
      const changed = row.status !== requestedStatus || row.assigneeSubject !== assigneeSubject || (claimIds && JSON.stringify(previousClaimIds) !== JSON.stringify(claimIds));
      if (!changed) return { id: row.id, key: obligationKey, status: row.status, assigneeSubject: row.assigneeSubject, changed: false };
      const [updated] = await tx.update(workspaceObligations).set({
        status: requestedStatus,
        assigneeSubject,
        updatedBySubject: userSubject,
        updatedAt: new Date(),
      }).where(eq(workspaceObligations.id, row.id)).returning({ id: workspaceObligations.id, status: workspaceObligations.status, assigneeSubject: workspaceObligations.assigneeSubject, updatedAt: workspaceObligations.updatedAt });
      if (!updated) throw new Error("Annex XI obligation update returned no row");
      await tx.insert(auditEvents).values({
        organizationId,
        actorSubject: userSubject,
        action: "annex_xi_obligation_updated",
        entityType: "annex_xi_obligation",
        entityId: row.id,
        comment: JSON.stringify({ before, after }),
      });
      return { ...updated, key: obligationKey, changed: true };
    });
  });
}

export async function listDocuments(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  documentType?: "annex_xi" | "annex_xii" | "annex_iv" | "model_card" | "risk_assessment",
) {
  return withUserContext(userSubject, async (tx) => {
    await assertModelAccess(tx, userSubject, organizationId, modelId);
    return tx
      .select({
        id: documentVersions.id,
        modelVersionId: documentVersions.modelVersionId,
        documentType: documentVersions.documentType,
        versionNumber: documentVersions.versionNumber,
        status: documentVersions.status,
        content: documentVersions.content,
        generationMetadata: documentVersions.generationMetadata,
        createdAt: documentVersions.createdAt,
        createdBySubject: documentVersions.createdBySubject,
      })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.organizationId, organizationId),
          eq(documentVersions.modelId, modelId),
          eq(documentVersions.modelVersionId, modelVersionId),
          ...(documentType ? [eq(documentVersions.documentType, documentType)] : []),
        ),
      )
      .orderBy(desc(documentVersions.versionNumber));
  });
}

export async function listDocumentAuditEvents(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  documentId: string,
) {
  return withUserContext(userSubject, async (tx) => {
    await assertModelAccess(tx, userSubject, organizationId, modelId);
    const [document] = await tx
      .select({ id: documentVersions.id })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.id, documentId),
          eq(documentVersions.organizationId, organizationId),
          eq(documentVersions.modelId, modelId),
          eq(documentVersions.modelVersionId, modelVersionId),
        ),
      )
      .limit(1);
    if (!document) throw new WorkspaceAccessError(404, "document_not_found");

    return tx
      .select({
        id: auditEvents.id,
        actorSubject: auditEvents.actorSubject,
        action: auditEvents.action,
        entityType: auditEvents.entityType,
        entityId: auditEvents.entityId,
        fromStatus: auditEvents.fromStatus,
        toStatus: auditEvents.toStatus,
        comment: auditEvents.comment,
        occurredAt: auditEvents.occurredAt,
      })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.organizationId, organizationId),
          eq(auditEvents.entityId, documentId),
        ),
      )
      .orderBy(desc(auditEvents.occurredAt));
  });
}

async function listActiveEvidenceFiles(
  tx: Parameters<Parameters<typeof withUserContext>[1]>[0],
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  evidenceIds: string[],
) {
  if (!evidenceIds.length) return [];
  return tx.select({
    id: evidenceFiles.id,
    evidenceId: evidenceFiles.evidenceId,
    fileName: evidenceFiles.fileName,
    mimeType: evidenceFiles.mimeType,
    byteSize: evidenceFiles.byteSize,
    sha256: evidenceFiles.sha256,
    uploadedBySubject: evidenceFiles.uploadedBySubject,
    uploadedAt: evidenceFiles.uploadedAt,
  }).from(evidenceFiles).where(and(
    eq(evidenceFiles.organizationId, organizationId),
    eq(evidenceFiles.modelId, modelId),
    eq(evidenceFiles.modelVersionId, modelVersionId),
    inArray(evidenceFiles.evidenceId, evidenceIds),
    isNull(evidenceFiles.deletedAt),
  )).orderBy(desc(evidenceFiles.uploadedAt));
}

export async function uploadEvidenceFile(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  evidenceId: string,
  input: { fileName: string; mimeType: string; bytes: Buffer },
) {
  let metadata: ReturnType<typeof validateEvidenceFile>;
  try {
    metadata = validateEvidenceFile(input.fileName, input.mimeType, input.bytes);
  } catch (error) {
    const message = error instanceof Error ? error.message : "invalid_evidence_file";
    throw new WorkspaceAccessError(400, message);
  }
  const fileId = randomUUID();
  const storageKey = makeEvidenceStorageKey(organizationId, evidenceId, fileId);
  let stored = false;
  try {
    return await withUserContext(userSubject, async (contextTx) => {
      const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
      requireEditor(membership.role);
      const [evidence] = await contextTx.select({ id: evidenceItems.id }).from(evidenceItems).where(and(
        eq(evidenceItems.id, evidenceId),
        eq(evidenceItems.organizationId, organizationId),
        eq(evidenceItems.modelId, modelId),
        eq(evidenceItems.modelVersionId, modelVersionId),
      )).limit(1);
      if (!evidence) throw new WorkspaceAccessError(404, "evidence_not_found");

      await evidenceStorage.put(storageKey, input.bytes, metadata.mimeType);
      stored = true;
      const [file] = await contextTx.insert(evidenceFiles).values({
        id: fileId,
        organizationId,
        modelId,
        modelVersionId,
        evidenceId,
        fileName: metadata.fileName,
        mimeType: metadata.mimeType,
        byteSize: metadata.byteSize,
        sha256: metadata.sha256,
        storageKey,
        uploadedBySubject: userSubject,
      }).returning({
        id: evidenceFiles.id,
        evidenceId: evidenceFiles.evidenceId,
        fileName: evidenceFiles.fileName,
        mimeType: evidenceFiles.mimeType,
        byteSize: evidenceFiles.byteSize,
        sha256: evidenceFiles.sha256,
        uploadedBySubject: evidenceFiles.uploadedBySubject,
        uploadedAt: evidenceFiles.uploadedAt,
      });
      if (!file) throw new Error("Evidence file metadata insert returned no row");
      const passages = extractEvidencePassages(metadata.fileName, metadata.mimeType, input.bytes);
      if (passages.length) await contextTx.insert(evidenceExtractedFacts).values(passages.map((passage) => ({
        organizationId, modelId, modelVersionId, evidenceId, fileId,
        passage: passage.text,
        sourceOffset: passage.sourceOffset,
        endOffset: Math.max(passage.endOffset, passage.sourceOffset + 1),
        lineNumber: passage.lineNumber,
        pageNumber: passage.pageNumber,
        sourceSection: passage.section,
        obligationKey: passage.obligationKey,
        confidencePermille: Math.round(passage.confidence * 1000),
      })));
      await contextTx.insert(auditEvents).values({
        organizationId,
        actorSubject: userSubject,
        action: "evidence.file_uploaded",
        entityType: "evidence_file",
        entityId: fileId,
        comment: JSON.stringify({ evidenceId, fileName: metadata.fileName, mimeType: metadata.mimeType, byteSize: metadata.byteSize, sha256: metadata.sha256, extractedFactCount: passages.length }),
      });
      return file;
    });
  } catch (error) {
    if (stored) await evidenceStorage.delete(storageKey).catch(() => undefined);
    throw error;
  }
}

export async function listEvidenceDrafting(userSubject: string, organizationId: string, modelId: string, modelVersionId: string) {
  return withUserContext(userSubject, async (tx) => {
    await assertModelAccess(tx, userSubject, organizationId, modelId);
    const [version] = await tx.select({ id: modelVersions.id }).from(modelVersions).where(and(
      eq(modelVersions.id, modelVersionId), eq(modelVersions.organizationId, organizationId), eq(modelVersions.modelId, modelId),
    )).limit(1);
    if (!version) throw new WorkspaceAccessError(404, "model_version_not_found");
    const facts = await tx.select({
      id: evidenceExtractedFacts.id,
      evidenceId: evidenceExtractedFacts.evidenceId,
      fileId: evidenceExtractedFacts.fileId,
      passage: evidenceExtractedFacts.passage,
      sourceOffset: evidenceExtractedFacts.sourceOffset,
      endOffset: evidenceExtractedFacts.endOffset,
      lineNumber: evidenceExtractedFacts.lineNumber,
      pageNumber: evidenceExtractedFacts.pageNumber,
      sourceSection: evidenceExtractedFacts.sourceSection,
      obligationKey: evidenceExtractedFacts.obligationKey,
      confidencePermille: evidenceExtractedFacts.confidencePermille,
      reviewStatus: evidenceExtractedFacts.reviewStatus,
      reviewedBySubject: evidenceExtractedFacts.reviewedBySubject,
      reviewedAt: evidenceExtractedFacts.reviewedAt,
      createdAt: evidenceExtractedFacts.createdAt,
      fileName: evidenceFiles.fileName,
      sha256: evidenceFiles.sha256,
    }).from(evidenceExtractedFacts).innerJoin(evidenceFiles, and(
      eq(evidenceFiles.id, evidenceExtractedFacts.fileId),
      eq(evidenceFiles.organizationId, evidenceExtractedFacts.organizationId),
      eq(evidenceFiles.modelId, evidenceExtractedFacts.modelId),
      eq(evidenceFiles.modelVersionId, evidenceExtractedFacts.modelVersionId),
      eq(evidenceFiles.evidenceId, evidenceExtractedFacts.evidenceId),
    )).where(and(
      eq(evidenceExtractedFacts.organizationId, organizationId),
      eq(evidenceExtractedFacts.modelId, modelId),
      eq(evidenceExtractedFacts.modelVersionId, modelVersionId),
      isNull(evidenceFiles.deletedAt),
    )).orderBy(evidenceFiles.fileName, evidenceExtractedFacts.sourceOffset).limit(2000);
    const sections = await tx.select({
      id: evidenceDraftSections.id,
      obligationKey: evidenceDraftSections.obligationKey,
      content: evidenceDraftSections.content,
      updatedAt: evidenceDraftSections.updatedAt,
      generatedBySubject: evidenceDraftSections.generatedBySubject,
      factId: evidenceDraftSectionSources.factId,
    }).from(evidenceDraftSections).leftJoin(evidenceDraftSectionSources, and(
      eq(evidenceDraftSectionSources.sectionId, evidenceDraftSections.id),
      eq(evidenceDraftSectionSources.organizationId, organizationId),
    )).where(and(
      eq(evidenceDraftSections.organizationId, organizationId),
      eq(evidenceDraftSections.modelId, modelId),
      eq(evidenceDraftSections.modelVersionId, modelVersionId),
    )).orderBy(evidenceDraftSections.obligationKey);
    return {
      facts,
      sections: [...new Map(sections.map((section) => [section.id, {
        id: section.id, obligationKey: section.obligationKey, content: section.content,
        updatedAt: section.updatedAt, generatedBySubject: section.generatedBySubject,
        sourceFactIds: sections.filter((source) => source.id === section.id && source.factId).map((source) => source.factId!),
      }])).values()],
      warnings: (await tx.select({ key: workspaceObligations.obligationKey }).from(workspaceObligations).where(and(
        eq(workspaceObligations.organizationId, organizationId),
        eq(workspaceObligations.modelId, modelId),
        eq(workspaceObligations.modelVersionId, modelVersionId),
      ))).map((obligation) => ({
        obligationKey: obligation.key,
        warning: facts.some((fact) => fact.obligationKey === obligation.key && fact.reviewStatus === "accepted")
          ? null : "No human-accepted source fact is available; draft content remains an explicit gap.",
      })),
    };
  });
}

export async function reviewExtractedFact(userSubject: string, organizationId: string, modelId: string, modelVersionId: string, factId: string, reviewStatus: "accepted" | "rejected") {
  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
    if (!["owner", "reviewer"].includes(membership.role)) throw new WorkspaceAccessError(403, "fact_review_role_required");
    return contextTx.transaction(async (tx) => {
      const [fact] = await tx.select({ id: evidenceExtractedFacts.id, reviewStatus: evidenceExtractedFacts.reviewStatus })
        .from(evidenceExtractedFacts).where(and(
          eq(evidenceExtractedFacts.id, factId), eq(evidenceExtractedFacts.organizationId, organizationId),
          eq(evidenceExtractedFacts.modelId, modelId), eq(evidenceExtractedFacts.modelVersionId, modelVersionId),
        )).limit(1).for("update");
      if (!fact) throw new WorkspaceAccessError(404, "extracted_fact_not_found");
      await tx.update(evidenceExtractedFacts).set({ reviewStatus, reviewedBySubject: userSubject, reviewedAt: new Date() }).where(eq(evidenceExtractedFacts.id, factId));
      await tx.insert(auditEvents).values({ organizationId, actorSubject: userSubject, action: `evidence.fact_${reviewStatus}`, entityType: "evidence_extracted_fact", entityId: factId });
      return { id: factId, from: fact.reviewStatus, reviewStatus };
    });
  });
}

export async function generateEvidenceDraftSections(userSubject: string, organizationId: string, modelId: string, modelVersionId: string) {
  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
    requireEditor(membership.role);
    return contextTx.transaction(async (tx) => {
      const [version] = await tx.select({ id: modelVersions.id }).from(modelVersions).where(and(
        eq(modelVersions.id, modelVersionId), eq(modelVersions.organizationId, organizationId), eq(modelVersions.modelId, modelId),
      )).limit(1);
      if (!version) throw new WorkspaceAccessError(404, "model_version_not_found");
      const facts = await tx.select({ id: evidenceExtractedFacts.id, text: evidenceExtractedFacts.passage, obligationKey: evidenceExtractedFacts.obligationKey, reviewStatus: evidenceExtractedFacts.reviewStatus })
        .from(evidenceExtractedFacts).where(and(
          eq(evidenceExtractedFacts.organizationId, organizationId), eq(evidenceExtractedFacts.modelId, modelId), eq(evidenceExtractedFacts.modelVersionId, modelVersionId),
        ));
      const generated = buildDraftSections(facts);
      const persisted: Array<{ id: string; obligationKey: string; content: string; sourceFactIds: string[] }> = [];
      const generatedKeys = generated.map((section) => section.obligationKey);
      await tx.delete(evidenceDraftSections).where(and(
        eq(evidenceDraftSections.organizationId, organizationId),
        eq(evidenceDraftSections.modelId, modelId),
        eq(evidenceDraftSections.modelVersionId, modelVersionId),
        ...(generatedKeys.length ? [notInArray(evidenceDraftSections.obligationKey, generatedKeys)] : []),
      ));
      for (const section of generated) {
        const [row] = await tx.insert(evidenceDraftSections).values({
          organizationId, modelId, modelVersionId, obligationKey: section.obligationKey,
          content: section.content.slice(0, 24000), generatedBySubject: userSubject,
        }).onConflictDoUpdate({
          target: [evidenceDraftSections.organizationId, evidenceDraftSections.modelId, evidenceDraftSections.modelVersionId, evidenceDraftSections.obligationKey],
          set: { content: section.content.slice(0, 24000), generatedBySubject: userSubject, updatedAt: new Date() },
        }).returning({ id: evidenceDraftSections.id, obligationKey: evidenceDraftSections.obligationKey, content: evidenceDraftSections.content });
        if (!row) continue;
        await tx.delete(evidenceDraftSectionSources).where(and(
          eq(evidenceDraftSectionSources.organizationId, organizationId), eq(evidenceDraftSectionSources.sectionId, row.id),
        ));
        if (section.sourceFactIds.length) await tx.insert(evidenceDraftSectionSources).values(section.sourceFactIds.map((factId) => ({ organizationId, modelId, modelVersionId, sectionId: row.id, factId, addedBySubject: userSubject })));
        persisted.push({ ...row, sourceFactIds: section.sourceFactIds });
      }
      await tx.insert(auditEvents).values({ organizationId, actorSubject: userSubject, action: "evidence.draft_sections_generated", entityType: "model_version", entityId: modelVersionId, comment: JSON.stringify({ sectionCount: persisted.length }) });
      return { sections: persisted, warnings: ANNEX_XI_OBLIGATIONS.filter((obligation) => !persisted.some((section) => section.obligationKey === obligation.key)).map((obligation) => ({ obligationKey: obligation.key, warning: "No human-accepted source fact is available; section needs evidence or manual drafting." })) };
    });
  });
}

export async function downloadEvidenceFile(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  evidenceId: string,
  fileId: string,
) {
  const file = await withUserContext(userSubject, async (tx) => {
    await assertModelAccess(tx, userSubject, organizationId, modelId);
    const [row] = await tx.select({
      id: evidenceFiles.id,
      evidenceId: evidenceFiles.evidenceId,
      fileName: evidenceFiles.fileName,
      mimeType: evidenceFiles.mimeType,
      byteSize: evidenceFiles.byteSize,
      sha256: evidenceFiles.sha256,
      storageKey: evidenceFiles.storageKey,
      uploadedAt: evidenceFiles.uploadedAt,
    }).from(evidenceFiles).where(and(
      eq(evidenceFiles.id, fileId),
      eq(evidenceFiles.evidenceId, evidenceId),
      eq(evidenceFiles.organizationId, organizationId),
      eq(evidenceFiles.modelId, modelId),
      eq(evidenceFiles.modelVersionId, modelVersionId),
      isNull(evidenceFiles.deletedAt),
    )).limit(1);
    if (!row) throw new WorkspaceAccessError(404, "evidence_file_not_found");
    return row;
  });

  let bytes: Buffer;
  try {
    bytes = await evidenceStorage.get(file.storageKey);
  } catch {
    throw new WorkspaceAccessError(503, "evidence_file_unavailable");
  }
  const checksum = createHash("sha256").update(bytes).digest("hex");
  if (bytes.length !== file.byteSize || checksum !== file.sha256) throw new WorkspaceAccessError(503, "evidence_file_integrity_check_failed");
  await withUserContext(userSubject, async (tx) => {
    await assertModelAccess(tx, userSubject, organizationId, modelId);
    const [active] = await tx.select({ id: evidenceFiles.id }).from(evidenceFiles).where(and(
      eq(evidenceFiles.id, fileId),
      eq(evidenceFiles.organizationId, organizationId),
      eq(evidenceFiles.evidenceId, evidenceId),
      isNull(evidenceFiles.deletedAt),
    )).limit(1);
    if (!active) throw new WorkspaceAccessError(404, "evidence_file_not_found");
    await tx.insert(auditEvents).values({
      organizationId,
      actorSubject: userSubject,
      action: "evidence.file_downloaded",
      entityType: "evidence_file",
      entityId: fileId,
      comment: JSON.stringify({ evidenceId, fileName: file.fileName, sha256: file.sha256 }),
    });
  });
  return { ...file, bytes };
}

export async function deleteEvidenceFile(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  evidenceId: string,
  fileId: string,
) {
  return withUserContext(userSubject, async (tx) => {
    const membership = await assertModelAccess(tx, userSubject, organizationId, modelId);
    requireEditor(membership.role);
    const [file] = await tx.select({ id: evidenceFiles.id, fileName: evidenceFiles.fileName, mimeType: evidenceFiles.mimeType, sha256: evidenceFiles.sha256 })
      .from(evidenceFiles).where(and(
        eq(evidenceFiles.id, fileId), eq(evidenceFiles.evidenceId, evidenceId),
        eq(evidenceFiles.organizationId, organizationId), eq(evidenceFiles.modelId, modelId),
        eq(evidenceFiles.modelVersionId, modelVersionId), isNull(evidenceFiles.deletedAt),
      )).limit(1).for("update");
    if (!file) throw new WorkspaceAccessError(404, "evidence_file_not_found");
    const now = new Date();
    const [policy] = await tx.select({ evidenceRetentionDays: organizationRetentionPolicies.evidenceRetentionDays })
      .from(organizationRetentionPolicies).where(eq(organizationRetentionPolicies.organizationId, organizationId)).limit(1);
    const evidenceRetentionDays = policy?.evidenceRetentionDays ?? DEFAULT_EVIDENCE_RETENTION_DAYS;
    const purgeAfter = new Date(now.getTime() + evidenceRetentionDays * 24 * 60 * 60 * 1000);
    await tx.update(evidenceFiles).set({ deletedBySubject: userSubject, deletedAt: now }).where(and(
      eq(evidenceFiles.id, fileId), eq(evidenceFiles.organizationId, organizationId), isNull(evidenceFiles.deletedAt),
    ));
    await tx.insert(auditEvents).values({
      organizationId, actorSubject: userSubject, action: "evidence.file_deleted",
      entityType: "evidence_file", entityId: fileId,
      comment: JSON.stringify({ evidenceId, fileName: file.fileName, mimeType: file.mimeType, sha256: file.sha256 }),
    });
    return { id: fileId, deletedAt: now, purgeAfter };
  });
}

const DEFAULT_EVIDENCE_RETENTION_DAYS = 30;

export async function getOrganizationRetention(userSubject: string, organizationId: string) {
  return withUserContext(userSubject, async (tx) => {
    await getMembership(tx, userSubject, organizationId);
    const [policy] = await tx.select({ evidenceRetentionDays: organizationRetentionPolicies.evidenceRetentionDays, updatedAt: organizationRetentionPolicies.updatedAt })
      .from(organizationRetentionPolicies).where(eq(organizationRetentionPolicies.organizationId, organizationId)).limit(1);
    return { organizationId, evidenceRetentionDays: policy?.evidenceRetentionDays ?? DEFAULT_EVIDENCE_RETENTION_DAYS, updatedAt: policy?.updatedAt ?? null };
  });
}

export async function listDeletedEvidenceFiles(userSubject: string, organizationId: string) {
  return withUserContext(userSubject, async (tx) => {
    const membership = await getMembership(tx, userSubject, organizationId);
    if (membership.role !== "owner") throw new WorkspaceAccessError(403, "insufficient_role");
    const [policy] = await tx.select({ evidenceRetentionDays: organizationRetentionPolicies.evidenceRetentionDays })
      .from(organizationRetentionPolicies).where(eq(organizationRetentionPolicies.organizationId, organizationId)).limit(1);
    const retentionDays = policy?.evidenceRetentionDays ?? DEFAULT_EVIDENCE_RETENTION_DAYS;
    const rows = await tx.select({
      id: evidenceFiles.id, evidenceId: evidenceFiles.evidenceId, fileName: evidenceFiles.fileName,
      mimeType: evidenceFiles.mimeType, byteSize: evidenceFiles.byteSize, sha256: evidenceFiles.sha256,
      uploadedAt: evidenceFiles.uploadedAt, deletedAt: evidenceFiles.deletedAt,
    }).from(evidenceFiles).where(and(
      eq(evidenceFiles.organizationId, organizationId), isNull(evidenceFiles.purgedAt),
      isNotNull(evidenceFiles.deletedAt),
    )).orderBy(desc(evidenceFiles.deletedAt));
    return rows.map((row) => ({
      ...row,
      purgeAfter: row.deletedAt ? new Date(row.deletedAt.getTime() + retentionDays * 24 * 60 * 60 * 1000) : null,
    }));
  });
}

export async function updateOrganizationRetention(userSubject: string, organizationId: string, evidenceRetentionDays: number) {
  if (!Number.isInteger(evidenceRetentionDays) || evidenceRetentionDays < 1 || evidenceRetentionDays > 3650) {
    throw new WorkspaceAccessError(400, "invalid_evidence_retention_days");
  }
  return withUserContext(userSubject, async (tx) => {
    const membership = await getMembership(tx, userSubject, organizationId);
    if (membership.role !== "owner") throw new WorkspaceAccessError(403, "insufficient_role");
    const now = new Date();
    await tx.insert(organizationRetentionPolicies).values({ organizationId, evidenceRetentionDays, updatedBySubject: userSubject, updatedAt: now })
      .onConflictDoUpdate({
        target: organizationRetentionPolicies.organizationId,
        set: { evidenceRetentionDays, updatedBySubject: userSubject, updatedAt: now },
      });
    await tx.insert(auditEvents).values({
      organizationId, actorSubject: userSubject, action: "organization.retention_updated",
      entityType: "organization_retention_policy", entityId: organizationId,
      comment: JSON.stringify({ evidenceRetentionDays }),
    });
    return { organizationId, evidenceRetentionDays, updatedAt: now };
  });
}

export async function purgeEvidenceFile(userSubject: string, organizationId: string, fileId: string, purgeTime = new Date()) {
  return withUserContext(userSubject, async (tx) => {
    const membership = await getMembership(tx, userSubject, organizationId);
    if (membership.role !== "owner") throw new WorkspaceAccessError(403, "insufficient_role");
    const [file] = await tx.select({ id: evidenceFiles.id, storageKey: evidenceFiles.storageKey, deletedAt: evidenceFiles.deletedAt, purgedAt: evidenceFiles.purgedAt })
      .from(evidenceFiles).where(and(eq(evidenceFiles.id, fileId), eq(evidenceFiles.organizationId, organizationId))).limit(1).for("update");
    if (!file) throw new WorkspaceAccessError(404, "evidence_file_not_found");
    if (!file.deletedAt) throw new WorkspaceAccessError(409, "evidence_file_must_be_deleted_before_purge");
    if (file.purgedAt) return { id: fileId, purgedAt: file.purgedAt, alreadyPurged: true };
    const [policy] = await tx.select({ evidenceRetentionDays: organizationRetentionPolicies.evidenceRetentionDays })
      .from(organizationRetentionPolicies).where(eq(organizationRetentionPolicies.organizationId, organizationId)).limit(1);
    const retentionDays = policy?.evidenceRetentionDays ?? DEFAULT_EVIDENCE_RETENTION_DAYS;
    const purgeAfter = new Date(file.deletedAt.getTime() + retentionDays * 24 * 60 * 60 * 1000);
    if (purgeTime < purgeAfter) throw new WorkspaceAccessError(409, "evidence_file_retention_grace_period_active");

    // DeleteObject is idempotent; keeping the tombstone makes retries safe if the DB commit is interrupted.
    try {
      await evidenceStorage.delete(file.storageKey);
    } catch {
      throw new WorkspaceAccessError(503, "evidence_file_purge_unavailable");
    }
    await tx.update(evidenceFiles).set({ purgedBySubject: userSubject, purgedAt: purgeTime }).where(and(
      eq(evidenceFiles.id, fileId), eq(evidenceFiles.organizationId, organizationId), isNull(evidenceFiles.purgedAt),
    ));
    await tx.insert(auditEvents).values({
      organizationId, actorSubject: userSubject, action: "evidence.file_purged",
      entityType: "evidence_file", entityId: fileId,
    });
    return { id: fileId, purgedAt: purgeTime, alreadyPurged: false };
  });
}

export async function listDocumentClaimEvidence(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  documentId: string,
) {
  return withUserContext(userSubject, async (tx) => {
    await assertModelAccess(tx, userSubject, organizationId, modelId);
    const [document] = await tx.select({ id: documentVersions.id })
      .from(documentVersions)
      .where(and(
        eq(documentVersions.id, documentId),
        eq(documentVersions.organizationId, organizationId),
        eq(documentVersions.modelId, modelId),
        eq(documentVersions.modelVersionId, modelVersionId),
      )).limit(1);
    if (!document) throw new WorkspaceAccessError(404, "document_not_found");
    const links = await tx.select({
      claimId: documentClaimEvidence.claimId,
      evidenceId: evidenceItems.id,
      sourceName: evidenceItems.sourceName,
      sourceLocation: evidenceItems.sourceLocation,
      sourceType: evidenceItems.sourceType,
      sourceValue: evidenceItems.sourceValue,
      reviewStatus: evidenceItems.reviewStatus,
      reviewedAt: evidenceItems.reviewedAt,
      linkedAt: documentClaimEvidence.linkedAt,
    }).from(documentClaimEvidence)
      .innerJoin(evidenceItems, eq(evidenceItems.id, documentClaimEvidence.evidenceId))
      .where(and(
        eq(documentClaimEvidence.organizationId, organizationId),
        eq(documentClaimEvidence.modelId, modelId),
        eq(documentClaimEvidence.modelVersionId, modelVersionId),
        eq(documentClaimEvidence.documentId, documentId),
      )).orderBy(desc(documentClaimEvidence.linkedAt));
    const evidenceIds = [...new Set(links.map((link) => link.evidenceId))];
    const history = evidenceIds.length
      ? await tx.select({
          id: auditEvents.id,
          entityId: auditEvents.entityId,
          action: auditEvents.action,
          comment: auditEvents.comment,
          occurredAt: auditEvents.occurredAt,
        }).from(auditEvents).where(and(
          eq(auditEvents.organizationId, organizationId),
          inArray(auditEvents.entityId, evidenceIds),
        )).orderBy(desc(auditEvents.occurredAt))
      : [];
    const files = await listActiveEvidenceFiles(tx, organizationId, modelId, modelVersionId, evidenceIds);
    return links.map((link) => ({
      ...link,
      files: files.filter((file) => file.evidenceId === link.evidenceId),
      history: history.filter((event) => event.entityId === link.evidenceId),
    }));
  });
}

export async function listModelVersionEvidence(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
) {
  return withUserContext(userSubject, async (tx) => {
    await assertModelAccess(tx, userSubject, organizationId, modelId);
    const [version] = await tx.select({ id: modelVersions.id }).from(modelVersions).where(and(
      eq(modelVersions.id, modelVersionId),
      eq(modelVersions.organizationId, organizationId),
      eq(modelVersions.modelId, modelId),
    )).limit(1);
    if (!version) throw new WorkspaceAccessError(404, "model_version_not_found");
    const rows = await tx.select({
      id: evidenceItems.id,
      sourceName: evidenceItems.sourceName,
      sourceLocation: evidenceItems.sourceLocation,
      sourceType: evidenceItems.sourceType,
      sourceValue: evidenceItems.sourceValue,
      reviewStatus: evidenceItems.reviewStatus,
      createdAt: evidenceItems.createdAt,
    }).from(evidenceItems).where(and(
      eq(evidenceItems.organizationId, organizationId),
      eq(evidenceItems.modelId, modelId),
      eq(evidenceItems.modelVersionId, modelVersionId),
    )).orderBy(desc(evidenceItems.createdAt)).limit(100);
    const files = await listActiveEvidenceFiles(tx, organizationId, modelId, modelVersionId, rows.map((row) => row.id));
    return rows.map((row) => ({ ...row, files: files.filter((file) => file.evidenceId === row.id) }));
  });
}

export async function listDocumentClaims(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  documentId: string,
) {
  return withUserContext(userSubject, async (tx) => {
    await assertModelAccess(tx, userSubject, organizationId, modelId);
    const [document] = await tx.select({ id: documentVersions.id })
      .from(documentVersions)
      .where(and(
        eq(documentVersions.id, documentId),
        eq(documentVersions.organizationId, organizationId),
        eq(documentVersions.modelId, modelId),
        eq(documentVersions.modelVersionId, modelVersionId),
      )).limit(1);
    if (!document) throw new WorkspaceAccessError(404, "document_not_found");
    return tx.select({
      claimId: documentClaims.claimId,
      claimText: documentClaims.claimText,
      section: documentClaims.section,
      ruleCitation: documentClaims.ruleCitation,
      ruleVersion: documentClaims.ruleVersion,
      origin: documentClaims.origin,
      createdAt: documentClaims.createdAt,
    }).from(documentClaims).where(and(
      eq(documentClaims.organizationId, organizationId),
      eq(documentClaims.modelId, modelId),
      eq(documentClaims.modelVersionId, modelVersionId),
      eq(documentClaims.documentId, documentId),
    )).orderBy(desc(documentClaims.createdAt));
  });
}

export async function createDocumentClaim(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  documentId: string,
  input: { claimId: string; claimText: string; section: string; ruleCitation?: string; ruleVersion?: string },
) {
  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
    requireEditor(membership.role);
    return contextTx.transaction(async (tx) => {
      const [document] = await tx.select({ id: documentVersions.id, status: documentVersions.status })
        .from(documentVersions)
        .where(and(
          eq(documentVersions.id, documentId),
          eq(documentVersions.organizationId, organizationId),
          eq(documentVersions.modelId, modelId),
          eq(documentVersions.modelVersionId, modelVersionId),
        )).limit(1).for("update");
      if (!document) throw new WorkspaceAccessError(404, "document_not_found");
      if (document.status !== "draft" && document.status !== "changes_requested")
        throw new WorkspaceAccessError(409, "document_locked_for_review");
      const [claim] = await tx.insert(documentClaims).values({
        organizationId, modelId, modelVersionId, documentId,
        claimId: input.claimId,
        claimText: input.claimText,
        section: input.section,
        ruleCitation: input.ruleCitation || null,
        ruleVersion: input.ruleVersion || null,
        createdBySubject: userSubject,
      }).returning({
        claimId: documentClaims.claimId,
        claimText: documentClaims.claimText,
        section: documentClaims.section,
        ruleCitation: documentClaims.ruleCitation,
        ruleVersion: documentClaims.ruleVersion,
        createdAt: documentClaims.createdAt,
      });
      if (!claim) throw new Error("Document claim insert returned no row");
      await tx.insert(auditEvents).values({
        organizationId, actorSubject: userSubject,
        action: "document_claim_added", entityType: "document_version", entityId: documentId,
      });
      return claim;
    });
  });
}

export async function attachClaimEvidence(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  documentId: string,
  input: { claimId: string; sourceName: string; sourceLocation: string },
) {
  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
    requireEditor(membership.role);
    return contextTx.transaction(async (tx) => {
      const [document] = await tx.select({ id: documentVersions.id, status: documentVersions.status })
        .from(documentVersions)
        .where(and(
          eq(documentVersions.id, documentId),
          eq(documentVersions.organizationId, organizationId),
          eq(documentVersions.modelId, modelId),
          eq(documentVersions.modelVersionId, modelVersionId),
        )).limit(1).for("update");
      if (!document) throw new WorkspaceAccessError(404, "document_not_found");
      if (document.status !== "draft" && document.status !== "changes_requested")
        throw new WorkspaceAccessError(409, "document_locked_for_review");
      const [claim] = await tx.select({ claimId: documentClaims.claimId }).from(documentClaims).where(and(
        eq(documentClaims.organizationId, organizationId),
        eq(documentClaims.modelId, modelId),
        eq(documentClaims.modelVersionId, modelVersionId),
        eq(documentClaims.documentId, documentId),
        eq(documentClaims.claimId, input.claimId),
      )).limit(1);
      if (!claim) throw new WorkspaceAccessError(400, "claim_not_found_in_document");

      const [evidence] = await tx.insert(evidenceItems).values({
        organizationId, modelId, modelVersionId,
        sourceName: input.sourceName,
        sourceLocation: input.sourceLocation,
        createdBySubject: userSubject,
      }).returning({ id: evidenceItems.id });
      if (!evidence) throw new Error("Evidence insert returned no row");
      await tx.insert(documentClaimEvidence).values({
        organizationId, modelId, modelVersionId, documentId,
        claimId: input.claimId, evidenceId: evidence.id, linkedBySubject: userSubject,
      });
      await tx.insert(auditEvents).values({
        organizationId, actorSubject: userSubject,
        action: "claim_evidence_attached", entityType: "evidence_item", entityId: evidence.id,
      });
      return { evidenceId: evidence.id, claimId: input.claimId, reviewStatus: "unreviewed" as const };
    });
  });
}

export async function linkExistingClaimEvidence(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  documentId: string,
  input: { claimId: string; evidenceId: string },
) {
  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
    requireEditor(membership.role);
    return contextTx.transaction(async (tx) => {
      const [document] = await tx.select({ id: documentVersions.id, status: documentVersions.status })
        .from(documentVersions)
        .where(and(
          eq(documentVersions.id, documentId),
          eq(documentVersions.organizationId, organizationId),
          eq(documentVersions.modelId, modelId),
          eq(documentVersions.modelVersionId, modelVersionId),
        )).limit(1).for("update");
      if (!document) throw new WorkspaceAccessError(404, "document_not_found");
      if (document.status !== "draft" && document.status !== "changes_requested")
        throw new WorkspaceAccessError(409, "document_locked_for_review");
      const [claim] = await tx.select({ claimId: documentClaims.claimId }).from(documentClaims).where(and(
        eq(documentClaims.organizationId, organizationId),
        eq(documentClaims.modelId, modelId),
        eq(documentClaims.modelVersionId, modelVersionId),
        eq(documentClaims.documentId, documentId),
        eq(documentClaims.claimId, input.claimId),
      )).limit(1);
      if (!claim) throw new WorkspaceAccessError(400, "claim_not_found_in_document");
      const [evidence] = await tx.select({ id: evidenceItems.id }).from(evidenceItems).where(and(
        eq(evidenceItems.id, input.evidenceId),
        eq(evidenceItems.organizationId, organizationId),
        eq(evidenceItems.modelId, modelId),
        eq(evidenceItems.modelVersionId, modelVersionId),
      )).limit(1);
      if (!evidence) throw new WorkspaceAccessError(400, "evidence_not_found_in_model_version");

      await tx.insert(documentClaimEvidence).values({
        organizationId, modelId, modelVersionId, documentId,
        claimId: input.claimId, evidenceId: input.evidenceId, linkedBySubject: userSubject,
      });
      await tx.insert(auditEvents).values({
        organizationId, actorSubject: userSubject,
        action: "claim_evidence_attached", entityType: "evidence_item", entityId: input.evidenceId,
      });
      return { evidenceId: input.evidenceId, claimId: input.claimId, reviewStatus: "unreviewed" as const };
    });
  });
}

export async function reviewEvidenceReference(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  evidenceId: string,
  status: "reviewed" | "conflicting",
  comment?: string,
) {
  const normalizedComment = comment?.trim();
  if (
    (status === "conflicting" && !normalizedComment) ||
    (normalizedComment && normalizedComment.length > 2000)
  ) {
    throw new WorkspaceAccessError(400, status === "conflicting" ? "conflict_comment_required" : "review_comment_too_long");
  }

  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
    if (membership.role !== "owner" && membership.role !== "reviewer")
      throw new WorkspaceAccessError(403, "insufficient_role");
    return contextTx.transaction(async (tx) => {
      const [evidence] = await tx.select({ reviewStatus: evidenceItems.reviewStatus, createdBySubject: evidenceItems.createdBySubject })
        .from(evidenceItems)
        .where(and(
          eq(evidenceItems.id, evidenceId),
          eq(evidenceItems.organizationId, organizationId),
          eq(evidenceItems.modelId, modelId),
          eq(evidenceItems.modelVersionId, modelVersionId),
        )).limit(1).for("update");
      if (!evidence) throw new WorkspaceAccessError(404, "evidence_not_found");
      if (evidence.createdBySubject === userSubject)
        throw new WorkspaceAccessError(403, "self_review_not_allowed");
      const [updated] = await tx.update(evidenceItems).set({
        reviewStatus: status,
        reviewedBySubject: userSubject,
        reviewedAt: new Date(),
      }).where(and(
        eq(evidenceItems.id, evidenceId),
        eq(evidenceItems.organizationId, organizationId),
      )).returning({ id: evidenceItems.id, reviewStatus: evidenceItems.reviewStatus, reviewedAt: evidenceItems.reviewedAt });
      if (!updated) throw new Error("Evidence review update returned no row");
      await tx.insert(auditEvents).values({
        organizationId, actorSubject: userSubject,
        action: status === "reviewed" ? "evidence_marked_reviewed" : "evidence_marked_conflicting",
        entityType: "evidence_item", entityId: evidenceId,
        ...(normalizedComment ? { comment: normalizedComment } : {}),
      });
      return updated;
    });
  });
}

export async function transitionDocumentReview(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  documentId: string,
  action: "submit_for_review" | "request_changes" | "approve",
  comment?: string,
) {
  const normalizedComment = comment?.trim();
  if (action === "request_changes" && (!normalizedComment || normalizedComment.length > 2000)) {
    throw new WorkspaceAccessError(400, "review_comment_required");
  }
  if (action === "approve" && (!normalizedComment || normalizedComment.length > 2000)) {
    throw new WorkspaceAccessError(400, "approval_rationale_required");
  }

  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(
      contextTx,
      userSubject,
      organizationId,
      modelId,
    );
    return contextTx.transaction(async (tx) => {
      const [document] = await tx
        .select({
          id: documentVersions.id,
          status: documentVersions.status,
          createdBySubject: documentVersions.createdBySubject,
        })
        .from(documentVersions)
        .where(
          and(
            eq(documentVersions.id, documentId),
            eq(documentVersions.organizationId, organizationId),
            eq(documentVersions.modelId, modelId),
            eq(documentVersions.modelVersionId, modelVersionId),
          ),
        )
        .limit(1)
        .for("update");
      if (!document) throw new WorkspaceAccessError(404, "document_not_found");

      const toStatus = resolveReviewTransition({
        role: membership.role,
        action,
        currentStatus: document.status,
        actorSubject: userSubject,
        authorSubject: document.createdBySubject,
      });

      if (action === "approve") {
        const requirements = await tx.select({ id: reviewSignoffRequirements.id, roleKey: reviewSignoffRequirements.roleKey, requiredCount: reviewSignoffRequirements.requiredCount })
          .from(reviewSignoffRequirements).where(and(eq(reviewSignoffRequirements.organizationId, organizationId), eq(reviewSignoffRequirements.modelId, modelId), eq(reviewSignoffRequirements.modelVersionId, modelVersionId)));
        for (const requirement of requirements) {
          const [count] = await tx.select({ value: sql<number>`count(*)::int` }).from(reviewSignoffs).where(and(eq(reviewSignoffs.requirementId, requirement.id), eq(reviewSignoffs.organizationId, organizationId)));
          if ((count?.value ?? 0) < requirement.requiredCount) throw new WorkspaceAccessError(409, `signoff_quorum_missing:${requirement.roleKey}`);
        }
        const [openBlocker] = await tx.select({ id: reviewComments.id }).from(reviewComments).where(and(eq(reviewComments.organizationId, organizationId), eq(reviewComments.modelId, modelId), eq(reviewComments.modelVersionId, modelVersionId), eq(reviewComments.documentId, documentId), eq(reviewComments.blocking, true), eq(reviewComments.resolutionStatus, "open"))).limit(1);
        if (openBlocker) throw new WorkspaceAccessError(409, "unresolved_blocking_review_comments");
      }

      const [updated] = await tx
        .update(documentVersions)
        .set({ status: toStatus })
        .where(
          and(
            eq(documentVersions.id, documentId),
            eq(documentVersions.organizationId, organizationId),
          ),
        )
        .returning({
          id: documentVersions.id,
          status: documentVersions.status,
        });
      if (!updated) throw new Error("Document status update returned no row");

      await tx.insert(auditEvents).values({
        organizationId,
        actorSubject: userSubject,
        action,
        entityType: "document_version",
        entityId: documentId,
        fromStatus: document.status,
        toStatus,
        ...(action === "submit_for_review" ? {} : { comment: normalizedComment! }),
      });
      return updated;
    });
  });
}

type ReviewTarget = { targetType: "obligation" | "claim" | "draft_section"; targetId: string };
async function assertReviewTarget(tx: Parameters<Parameters<typeof withUserContext>[1]>[0], userSubject: string, organizationId: string, modelId: string, modelVersionId: string, documentId: string, target: ReviewTarget) {
  if (target.targetType === "obligation") {
    const [row] = await tx.select({ id: workspaceObligations.id }).from(workspaceObligations).where(and(eq(workspaceObligations.organizationId, organizationId), eq(workspaceObligations.modelId, modelId), eq(workspaceObligations.modelVersionId, modelVersionId), eq(workspaceObligations.id, target.targetId))).limit(1);
    if (!row) throw new WorkspaceAccessError(404, "review_target_not_found");
  } else if (target.targetType === "claim") {
    const [row] = await tx.select({ claimId: documentClaims.claimId }).from(documentClaims).where(and(eq(documentClaims.organizationId, organizationId), eq(documentClaims.modelId, modelId), eq(documentClaims.modelVersionId, modelVersionId), eq(documentClaims.documentId, documentId), eq(documentClaims.claimId, target.targetId))).limit(1);
    if (!row) throw new WorkspaceAccessError(404, "review_target_not_found");
  } else {
    const [row] = await tx.select({ id: evidenceDraftSections.id }).from(evidenceDraftSections).where(and(eq(evidenceDraftSections.organizationId, organizationId), eq(evidenceDraftSections.modelId, modelId), eq(evidenceDraftSections.modelVersionId, modelVersionId), eq(evidenceDraftSections.id, target.targetId))).limit(1);
    if (!row) throw new WorkspaceAccessError(404, "review_target_not_found");
  }
}

export async function listReviewCollaboration(userSubject: string, organizationId: string, modelId: string, modelVersionId: string, documentId: string) {
  return withUserContext(userSubject, async (tx) => {
    await assertModelAccess(tx, userSubject, organizationId, modelId);
    const [document] = await tx.select({ id: documentVersions.id }).from(documentVersions).where(and(eq(documentVersions.id, documentId), eq(documentVersions.organizationId, organizationId), eq(documentVersions.modelId, modelId), eq(documentVersions.modelVersionId, modelVersionId))).limit(1);
    if (!document) throw new WorkspaceAccessError(404, "document_not_found");
    const scope = and(eq(reviewTasks.organizationId, organizationId), eq(reviewTasks.modelId, modelId), eq(reviewTasks.modelVersionId, modelVersionId));
    const [tasks, comments, requirements, signoffs] = await Promise.all([
      tx.select().from(reviewTasks).where(scope).orderBy(reviewTasks.dueOn),
      tx.select().from(reviewComments).where(and(eq(reviewComments.organizationId, organizationId), eq(reviewComments.modelId, modelId), eq(reviewComments.modelVersionId, modelVersionId), eq(reviewComments.documentId, documentId))).orderBy(reviewComments.createdAt),
      tx.select().from(reviewSignoffRequirements).where(and(eq(reviewSignoffRequirements.organizationId, organizationId), eq(reviewSignoffRequirements.modelId, modelId), eq(reviewSignoffRequirements.modelVersionId, modelVersionId))),
      tx.select().from(reviewSignoffs).where(and(eq(reviewSignoffs.organizationId, organizationId), eq(reviewSignoffs.modelId, modelId), eq(reviewSignoffs.modelVersionId, modelVersionId))).orderBy(desc(reviewSignoffs.signedAt)),
    ]);
    return { currentSubject: userSubject, tasks, comments, requirements: requirements.map((item) => ({ ...item, signoffs: signoffs.filter((signoff) => signoff.requirementId === item.id) })), signoffHistory: signoffs };
  });
}

export async function createReviewTask(userSubject: string, organizationId: string, modelId: string, modelVersionId: string, documentId: string, input: ReviewTarget & { assigneeSubject: string; dueOn?: string }) {
  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
    requireEditor(membership.role);
    await enableWorkspaceMemberDirectory(contextTx, organizationId);
    return contextTx.transaction(async (tx) => {
      const [version] = await tx.select({ id: modelVersions.id }).from(modelVersions).where(and(eq(modelVersions.id, modelVersionId), eq(modelVersions.organizationId, organizationId), eq(modelVersions.modelId, modelId))).limit(1);
      if (!version) throw new WorkspaceAccessError(404, "model_version_not_found");
      await assertReviewTarget(tx, userSubject, organizationId, modelId, modelVersionId, documentId, input);
      const [assigned] = await tx.select({ userSubject: organizationMemberships.userSubject }).from(organizationMemberships).where(and(eq(organizationMemberships.organizationId, organizationId), eq(organizationMemberships.userSubject, input.assigneeSubject))).limit(1);
      if (!assigned) throw new WorkspaceAccessError(404, "assignee_not_found");
      const [task] = await tx.insert(reviewTasks).values({ organizationId, modelId, modelVersionId, targetType: input.targetType, targetId: input.targetId, assigneeSubject: input.assigneeSubject, dueOn: input.dueOn, createdBySubject: userSubject, updatedBySubject: userSubject }).returning();
      await tx.insert(auditEvents).values({ organizationId, actorSubject: userSubject, action: "review.task_assigned", entityType: "review_task", entityId: task!.id, comment: JSON.stringify({ targetType: input.targetType, targetId: input.targetId, assignee: input.assigneeSubject, dueOn: input.dueOn ?? null }) });
      return task;
    });
  });
}

export async function updateReviewTaskStatus(userSubject: string, organizationId: string, modelId: string, modelVersionId: string, taskId: string, status: "pending" | "in_review" | "changes_requested" | "signed_off") {
  return withUserContext(userSubject, async (contextTx) => {
    const [task] = await contextTx.select().from(reviewTasks).where(and(eq(reviewTasks.organizationId, organizationId), eq(reviewTasks.modelId, modelId), eq(reviewTasks.modelVersionId, modelVersionId), eq(reviewTasks.id, taskId))).limit(1).for("update");
    if (!task) throw new WorkspaceAccessError(404, "review_task_not_found");
    const membership = await getMembership(contextTx, userSubject, organizationId);
    resolveReviewTaskTransition({ role: membership.role, actorSubject: userSubject, assigneeSubject: task.assigneeSubject, fromStatus: task.status as "pending" | "in_review" | "changes_requested" | "signed_off", toStatus: status });
    const [updated] = await contextTx.update(reviewTasks).set({ status, updatedBySubject: userSubject, updatedAt: new Date() }).where(eq(reviewTasks.id, taskId)).returning();
    await contextTx.insert(auditEvents).values({ organizationId, actorSubject: userSubject, action: "review.task_status_changed", entityType: "review_task", entityId: taskId, comment: JSON.stringify({ from: task.status, to: status }) });
    return updated;
  });
}

export async function addReviewComment(userSubject: string, organizationId: string, modelId: string, modelVersionId: string, documentId: string, input: ReviewTarget & { body: string; blocking?: boolean; parentCommentId?: string }) {
  const body = input.body.trim();
  if (!body || body.length > 2000) throw new WorkspaceAccessError(400, "review_comment_invalid");
  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
    if (membership.role === "viewer") throw new WorkspaceAccessError(403, "insufficient_role");
    return contextTx.transaction(async (tx) => {
      await assertReviewTarget(tx, userSubject, organizationId, modelId, modelVersionId, documentId, input);
      if (input.parentCommentId) {
        const [parent] = await tx.select({ id: reviewComments.id, targetType: reviewComments.targetType, targetId: reviewComments.targetId }).from(reviewComments).where(and(eq(reviewComments.organizationId, organizationId), eq(reviewComments.modelId, modelId), eq(reviewComments.modelVersionId, modelVersionId), eq(reviewComments.documentId, documentId), eq(reviewComments.id, input.parentCommentId))).limit(1);
        if (!parent || parent.targetType !== input.targetType || parent.targetId !== input.targetId) throw new WorkspaceAccessError(404, "review_comment_parent_not_found");
      }
      const [comment] = await tx.insert(reviewComments).values({ organizationId, modelId, modelVersionId, documentId, targetType: input.targetType, targetId: input.targetId, parentCommentId: input.parentCommentId, body, blocking: input.blocking ?? false, createdBySubject: userSubject }).returning();
      await tx.insert(auditEvents).values({ organizationId, actorSubject: userSubject, action: "review.comment_added", entityType: "review_comment", entityId: comment!.id, comment: JSON.stringify({ targetType: input.targetType, targetId: input.targetId, blocking: input.blocking ?? false, parentCommentId: input.parentCommentId ?? null }) });
      return comment;
    });
  });
}

export async function setReviewCommentResolved(userSubject: string, organizationId: string, commentId: string, resolved: boolean) {
  return withUserContext(userSubject, async (tx) => {
    const membership = await getMembership(tx, userSubject, organizationId);
    if (membership.role !== "owner" && membership.role !== "reviewer") throw new WorkspaceAccessError(403, "reviewer_role_required");
    const [comment] = await tx.select().from(reviewComments).where(and(eq(reviewComments.organizationId, organizationId), eq(reviewComments.id, commentId))).limit(1).for("update");
    if (!comment) throw new WorkspaceAccessError(404, "review_comment_not_found");
    const [updated] = await tx.update(reviewComments).set({ resolutionStatus: resolved ? "resolved" : "open", resolvedBySubject: resolved ? userSubject : null, resolvedAt: resolved ? new Date() : null }).where(eq(reviewComments.id, commentId)).returning();
    await tx.insert(auditEvents).values({ organizationId, actorSubject: userSubject, action: resolved ? "review.comment_resolved" : "review.comment_reopened", entityType: "review_comment", entityId: commentId });
    return updated;
  });
}

export async function configureReviewSignoffs(userSubject: string, organizationId: string, modelId: string, modelVersionId: string, requirements: Array<{ roleKey: string; requiredCount: number }>) {
  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
    if (membership.role !== "owner") throw new WorkspaceAccessError(403, "owner_role_required");
    return contextTx.transaction(async (tx) => {
      const [version] = await tx.select({ id: modelVersions.id }).from(modelVersions).where(and(eq(modelVersions.organizationId, organizationId), eq(modelVersions.modelId, modelId), eq(modelVersions.id, modelVersionId))).limit(1);
      if (!version) throw new WorkspaceAccessError(404, "model_version_not_found");
      const saved = requirements.length ? await tx.insert(reviewSignoffRequirements).values(requirements.map((item) => ({ organizationId, modelId, modelVersionId, roleKey: item.roleKey, requiredCount: item.requiredCount, configuredBySubject: userSubject }))).onConflictDoUpdate({ target: [reviewSignoffRequirements.organizationId, reviewSignoffRequirements.modelId, reviewSignoffRequirements.modelVersionId, reviewSignoffRequirements.roleKey], set: { requiredCount: sql`excluded.required_count`, configuredBySubject: userSubject, configuredAt: new Date() } }).returning() : [];
      await tx.insert(auditEvents).values({ organizationId, actorSubject: userSubject, action: "review.signoff_requirements_configured", entityType: "model_version", entityId: modelVersionId, comment: `Configured ${requirements.length} sign-off role requirement(s).` });
      return saved;
    });
  });
}

export async function recordReviewSignoff(userSubject: string, organizationId: string, modelId: string, modelVersionId: string, roleKey: string, rationale: string) {
  const normalized = rationale.trim();
  if (!normalized || normalized.length > 2000) throw new WorkspaceAccessError(400, "signoff_rationale_required");
  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(contextTx, userSubject, organizationId, modelId);
    if (membership.role !== "owner" && membership.role !== "reviewer") throw new WorkspaceAccessError(403, "reviewer_role_required");
    return contextTx.transaction(async (tx) => {
      const [requirement] = await tx.select().from(reviewSignoffRequirements).where(and(eq(reviewSignoffRequirements.organizationId, organizationId), eq(reviewSignoffRequirements.modelId, modelId), eq(reviewSignoffRequirements.modelVersionId, modelVersionId), eq(reviewSignoffRequirements.roleKey, roleKey))).limit(1);
      if (!requirement) throw new WorkspaceAccessError(404, "signoff_requirement_not_found");
      const [signoff] = await tx.insert(reviewSignoffs).values({ organizationId, modelId, modelVersionId, requirementId: requirement.id, roleKey, actorSubject: userSubject, rationale: normalized }).returning();
      await tx.insert(auditEvents).values({ organizationId, actorSubject: userSubject, action: "review.signoff_recorded", entityType: "review_signoff", entityId: signoff!.id, comment: normalized });
      return signoff;
    });
  });
}

export async function createDocumentDraft(
  userSubject: string,
  organizationId: string,
  modelId: string,
  modelVersionId: string,
  input: {
    documentType: "annex_xi" | "annex_xii" | "annex_iv" | "model_card" | "risk_assessment";
    content: Record<string, unknown>;
    generationMetadata: Record<string, unknown>;
    evidenceIntake?: Array<{ field: string; value: string }>;
  },
) {
  return withUserContext(userSubject, async (contextTx) => {
    const membership = await assertModelAccess(
      contextTx,
      userSubject,
      organizationId,
      modelId,
    );
    requireEditor(membership.role);

    return contextTx.transaction(async (tx) => {
      // Serialize sequence allocation for this exact model version and document type.
      const lockKey = `${organizationId}:${modelId}:${modelVersionId}:${input.documentType}`;
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
      );
      const [modelVersion] = await tx
        .select({ id: modelVersions.id })
        .from(modelVersions)
        .where(
          and(
            eq(modelVersions.id, modelVersionId),
            eq(modelVersions.modelId, modelId),
            eq(modelVersions.organizationId, organizationId),
          ),
        )
        .limit(1);
      if (!modelVersion)
        throw new WorkspaceAccessError(404, "model_version_not_found");

      const [latest] = await tx
        .select({ versionNumber: documentVersions.versionNumber })
        .from(documentVersions)
        .where(
          and(
            eq(documentVersions.organizationId, organizationId),
            eq(documentVersions.modelId, modelId),
            eq(documentVersions.modelVersionId, modelVersionId),
            eq(documentVersions.documentType, input.documentType),
          ),
        )
        .orderBy(desc(documentVersions.versionNumber))
        .limit(1);
      const [document] = await tx
        .insert(documentVersions)
        .values({
          organizationId,
          modelId,
          modelVersionId,
          documentType: input.documentType,
          versionNumber: (latest?.versionNumber ?? 0) + 1,
          status: "draft",
          content: input.content,
          generationMetadata: input.generationMetadata,
          createdBySubject: userSubject,
        })
        .returning({
          id: documentVersions.id,
          modelVersionId: documentVersions.modelVersionId,
          documentType: documentVersions.documentType,
          versionNumber: documentVersions.versionNumber,
          status: documentVersions.status,
          content: documentVersions.content,
          generationMetadata: documentVersions.generationMetadata,
          createdAt: documentVersions.createdAt,
        });
      if (!document) throw new Error("Document insert returned no row");
      const evidenceMap = input.content.evidenceMap && typeof input.content.evidenceMap === "object"
        ? (input.content.evidenceMap as { claims?: unknown }).claims
        : null;
      const initialClaims = Array.isArray(evidenceMap) ? evidenceMap.slice(0, 100).flatMap((value) => {
        if (!value || typeof value !== "object") return [];
        const claim = value as { id?: unknown; text?: unknown; section?: unknown; origin?: unknown; rule?: { citation?: unknown; version?: unknown } };
        const claimId = typeof claim.id === "string" ? claim.id.trim().slice(0, 120) : "";
        const claimText = typeof claim.text === "string" ? claim.text.trim().slice(0, 2000) : "";
        const section = typeof claim.section === "string" ? claim.section.trim().slice(0, 160) : "Unspecified section";
        if (!/^[A-Za-z0-9._:-]{1,120}$/.test(claimId) || !claimText || !section) return [];
        const ruleCitation = typeof claim.rule?.citation === "string" ? claim.rule.citation.trim().slice(0, 180) : "";
        const ruleVersion = typeof claim.rule?.version === "string" ? claim.rule.version.trim().slice(0, 80) : "";
        return [{
          organizationId, modelId, modelVersionId, documentId: document.id,
          claimId, claimText, section,
          origin: claim.origin === "draft_candidate" ? "draft_candidate" : "manual",
          ruleCitation: ruleCitation || null,
          ruleVersion: ruleVersion || null,
          createdBySubject: userSubject,
        }];
      }) : [];
      if (initialClaims.length) {
        const uniqueClaims = [...new Map(initialClaims.map((claim) => [claim.claimId, claim])).values()];
        await tx.insert(documentClaims).values(uniqueClaims);
      }
      const intakeEvidence = (input.evidenceIntake ?? []).slice(0, 100).flatMap((entry) => {
        if (!entry || typeof entry.field !== "string" || typeof entry.value !== "string") return [];
        const field = entry.field.trim().slice(0, 160);
        if (!field || !entry.value.trim() || entry.value.length > 12000) return [];
        return [{
          organizationId, modelId, modelVersionId,
          sourceName: "Generation intake answer",
          sourceLocation: `Generation form · ${field}`.slice(0, 240),
          sourceType: "generation_intake",
          sourceValue: entry.value,
          createdBySubject: userSubject,
        }];
      });
      if (intakeEvidence.length) {
        const insertedEvidence = await tx.insert(evidenceItems).values(intakeEvidence).returning({ id: evidenceItems.id });
        if (insertedEvidence.length) {
          await tx.insert(auditEvents).values(insertedEvidence.map(({ id }) => ({
            organizationId,
            actorSubject: userSubject,
            action: "generation_intake_evidence_recorded",
            entityType: "evidence_item",
            entityId: id,
          })));
        }
      }
      await tx.insert(auditEvents).values({
        organizationId,
        actorSubject: userSubject,
        action: "document_draft_created",
        entityType: "document_version",
        entityId: document.id,
        toStatus: "draft",
      });
      return document;
    });
  });
}

export async function listModelsForWorkspace(
  userSubject: string,
  organizationId: string,
) {
  return withUserContext(userSubject, async (tx) => {
    await getMembership(tx, userSubject, organizationId);
    return tx
      .select({
        id: models.id,
        organizationId: models.organizationId,
        name: models.name,
        providerName: models.providerName,
        createdAt: models.createdAt,
      })
      .from(models)
      .where(eq(models.organizationId, organizationId))
      .orderBy(desc(models.createdAt));
  });
}

export async function createModelForWorkspace(
  userSubject: string,
  organizationId: string,
  input: { name: string; providerName?: string },
) {
  return withUserContext(userSubject, async (tx) => {
    const membership = await getMembership(tx, userSubject, organizationId);
    if (membership.role !== "owner" && membership.role !== "editor") {
      throw new WorkspaceAccessError(403, "insufficient_role");
    }

    const [model] = await tx
      .insert(models)
      .values({
        organizationId,
        name: input.name,
        providerName: input.providerName || null,
        createdBySubject: userSubject,
      })
      .returning({
        id: models.id,
        organizationId: models.organizationId,
        name: models.name,
        providerName: models.providerName,
        createdAt: models.createdAt,
      });
    if (!model) throw new Error("Model insert returned no row");
    return model;
  });
}
