import type { FastifyInstance } from "fastify";
import { Readable } from "node:stream";
import { z } from "zod";
import { authenticate, authenticateWithVerifiedEmail } from "../auth/cognito.js";
import {
  createDocumentDraft,
  createDocumentClaim,
  authorizeDocumentGeneration,
  attachClaimEvidence,
  linkExistingClaimEvidence,
  createModelForWorkspace,
  createModelVersion,
  listDocuments,
  listDocumentAuditEvents,
  listDocumentClaimEvidence,
  listDocumentClaims,
  listModelVersionEvidence,
  listAnnexXIObligations,
  updateAnnexXIObligation,
  listWorkspaceMembers,
  listGenerationContexts,
  listModelVersions,
  listModelsForWorkspace,
  WorkspaceAccessError,
  transitionDocumentReview,
  reviewEvidenceReference,
  uploadEvidenceFile,
  downloadEvidenceFile,
  deleteEvidenceFile,
  getOrganizationRetention,
  listDeletedEvidenceFiles,
  updateOrganizationRetention,
  purgeEvidenceFile,
  listEvidenceDrafting,
  reviewExtractedFact,
  generateEvidenceDraftSections,
  listReviewCollaboration,
  createReviewTask,
  updateReviewTaskStatus,
  addReviewComment,
  setReviewCommentResolved,
  configureReviewSignoffs,
  recordReviewSignoff,
} from "../modules/models/service.js";
import { createComplianceDemoPack, COMPLIANCE_DEMO_PACKS } from "../modules/models/compliance-demo-packs.js";
import { compareDraftProvenance } from "../modules/models/evidence-ingestion.js";
import {
  createWorkspaceForUser,
  listWorkspacesForUser,
} from "../modules/workspaces/service.js";
import {
  acceptWorkspaceInvitation,
  createWorkspaceInvitation,
  InvitationError,
  listWorkspaceInvitations,
  revokeWorkspaceInvitation,
} from "../modules/workspaces/invitations.js";
import { localDevAuthEnabled } from "../auth/local-dev.js";

const createWorkspaceBody = z
  .object({ name: z.string().trim().min(1).max(160) })
  .strict();
const createInvitationBody = z.object({
  email: z.email().max(320),
  role: z.enum(["editor", "reviewer", "viewer"]),
}).strict();
const acceptInvitationBody = z.object({ token: z.string().min(40).max(100) }).strict();
const createModelBody = z
  .object({
    name: z.string().trim().min(1).max(200),
    providerName: z.string().trim().max(200).optional(),
  })
  .strict();
const organizationParams = z.object({ organizationId: z.string().uuid() });
const purgeEvidenceParams = organizationParams.extend({ fileId: z.string().uuid() });
const retentionBody = z.object({ evidenceRetentionDays: z.number().int().min(1).max(3650) }).strict();
const invitationParams = organizationParams.extend({ invitationId: z.string().uuid() });
const modelParams = z.object({
  organizationId: z.string().uuid(),
  modelId: z.string().uuid(),
});
const versionParams = z.object({
  organizationId: z.string().uuid(),
  modelId: z.string().uuid(),
  modelVersionId: z.string().uuid(),
});
const documentParams = versionParams.extend({ documentId: z.string().uuid() });
const evidenceParams = versionParams.extend({ evidenceId: z.string().uuid() });
const evidenceFileParams = evidenceParams.extend({ fileId: z.string().uuid() });
const extractedFactParams = versionParams.extend({ factId: z.string().uuid() });
const extractedFactReviewBody = z.object({ reviewStatus: z.enum(["accepted", "rejected"]) }).strict();
const reviewCollaborationQuery = z.object({ documentId: z.string().uuid() }).strict();
const reviewTarget = z.object({ targetType: z.enum(["obligation", "claim", "draft_section"]), targetId: z.string().trim().min(1).max(120) });
const createReviewTaskBody = reviewTarget.extend({ assigneeSubject: z.string().trim().min(1).max(255), dueOn: z.iso.date().optional() }).strict();
const reviewTaskStatusBody = z.object({ status: z.enum(["pending", "in_review", "changes_requested", "signed_off"]) }).strict();
const reviewCommentBody = reviewTarget.extend({ body: z.string().trim().min(1).max(2000), blocking: z.boolean().optional(), parentCommentId: z.string().uuid().optional() }).strict();
const reviewCommentResolutionBody = z.object({ resolved: z.boolean() }).strict();
const signoffRequirementsBody = z.object({ requirements: z.array(z.object({ roleKey: z.string().regex(/^[a-z][a-z0-9_-]{0,79}$/), requiredCount: z.number().int().min(1).max(20) }).strict()).max(20) }).strict();
const signoffBody = z.object({ roleKey: z.string().regex(/^[a-z][a-z0-9_-]{0,79}$/), rationale: z.string().trim().min(1).max(2000) }).strict();
const obligationParams = versionParams.extend({ obligationKey: z.string().regex(/^[a-z][a-z0-9_-]{0,79}$/) });
const obligationQuery = z.object({ documentId: z.string().uuid().optional() });
const obligationUpdateBody = z.object({
  documentId: z.string().uuid().optional(),
  status: z.enum(["missing", "in_progress", "ready_for_review", "approved"]).optional(),
  assigneeSubject: z.string().trim().max(255).nullable().optional(),
  claimIds: z.array(z.string().trim().min(1).max(120)).max(100).optional(),
}).strict().refine((value) => value.status !== undefined || value.assigneeSubject !== undefined || value.claimIds !== undefined, "At least one obligation field is required.");
const documentTransitionBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit_for_review") }).strict(),
  z.object({
    action: z.literal("approve"),
    comment: z.string().trim().min(1).max(2000),
  }).strict(),
  z.object({
    action: z.literal("request_changes"),
    comment: z.string().trim().min(1).max(2000),
  }).strict(),
]);
const createModelVersionBody = z
  .object({
    versionLabel: z.string().trim().min(1).max(120),
    releaseDate: z.iso.date().optional(),
  })
  .strict();
const documentTypeSchema = z.enum([
  "annex_xi",
  "annex_xii",
  "annex_iv",
  "model_card",
  "risk_assessment",
]);
const documentQuery = z.object({ documentType: documentTypeSchema });
const createDocumentBody = z
  .object({
    documentType: documentTypeSchema,
    content: z.record(z.string(), z.unknown()),
    generationMetadata: z.record(z.string(), z.unknown()).default({}),
    evidenceIntake: z.array(z.object({
      field: z.string().trim().min(1).max(160),
      value: z.string().min(1).max(12000),
    }).strict()).max(100).default([]),
  })
  .strict();
const attachEvidenceBody = z.union([
  z.object({
    sourceName: z.string().trim().min(1).max(200),
    sourceLocation: z.string().trim().min(1).max(240),
  }).strict(),
  z.object({ evidenceId: z.string().uuid() }).strict(),
]);
const createClaimBody = z.object({
  claimId: z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9._:-]+$/),
  claimText: z.string().trim().min(1).max(2000),
  section: z.string().trim().min(1).max(160),
  ruleCitation: z.string().trim().max(180).optional(),
  ruleVersion: z.string().trim().max(80).optional(),
}).strict();
const reviewEvidenceBody = z.object({
  status: z.enum(["reviewed", "conflicting"]),
  comment: z.string().trim().max(2000).optional(),
}).strict().superRefine((value, context) => {
  if (value.status === "conflicting" && !value.comment) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["comment"], message: "A rationale is required when marking evidence conflicting." });
  }
});
const MAX_DOCUMENT_CONTENT_BYTES = 256 * 1024;
const MAX_GENERATION_METADATA_BYTES = 8 * 1024;

export async function registerWorkspaceRoutes(
  app: FastifyInstance,
): Promise<void> {
  app.get("/v1/workspaces/demo-packs", { preHandler: authenticate }, async (_request, reply) => {
    if (!localDevAuthEnabled()) return reply.code(404).send({ error: "not_found" });
    return COMPLIANCE_DEMO_PACKS;
  });
  app.post("/v1/workspaces/demo-packs", { preHandler: authenticate }, async (request, reply) => {
    if (!localDevAuthEnabled()) return reply.code(404).send({ error: "not_found" });
    const body = z.object({ packId: z.string().min(1).max(80), name: z.string().trim().max(160).optional() }).strict().safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_request" });
    try { return reply.code(201).send(await createComplianceDemoPack(request.principal!.subject, body.data.packId, body.data.name)); }
    catch (error) {
      if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
      if (error instanceof Error && error.message.startsWith("demo_pack_")) return reply.code(error.message === "demo_pack_not_found" ? 404 : 403).send({ error: error.message });
      throw error;
    }
  });
  app.get("/v1/workspaces/:organizationId/retention", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try { return await getOrganizationRetention(request.principal!.subject, params.data.organizationId); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
  app.put("/v1/workspaces/:organizationId/retention", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParams.safeParse(request.params);
    const body = retentionBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request" });
    try { return await updateOrganizationRetention(request.principal!.subject, params.data.organizationId, body.data.evidenceRetentionDays); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
  app.get("/v1/workspaces/:organizationId/evidence-files/deleted", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try { return await listDeletedEvidenceFiles(request.principal!.subject, params.data.organizationId); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
  app.post("/v1/workspaces/:organizationId/evidence-files/:fileId/purge", { preHandler: authenticate }, async (request, reply) => {
    const params = purgeEvidenceParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try { return await purgeEvidenceFile(request.principal!.subject, params.data.organizationId, params.data.fileId); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });

  app.get("/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/evidence-drafting", { preHandler: authenticate }, async (request, reply) => {
    const params = versionParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try { return await listEvidenceDrafting(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
  app.post("/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/evidence-facts/:factId/review", { preHandler: authenticate }, async (request, reply) => {
    const params = extractedFactParams.safeParse(request.params);
    const body = extractedFactReviewBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request" });
    try { return await reviewExtractedFact(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, params.data.factId, body.data.reviewStatus); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
  app.post("/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/evidence-drafting/generate", { preHandler: authenticate }, async (request, reply) => {
    const params = versionParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try { return await generateEvidenceDraftSections(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });

  const evidenceFileBase = "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/evidence/:evidenceId/files";
  app.post(evidenceFileBase, { preHandler: authenticate, bodyLimit: 11 * 1024 * 1024 }, async (request, reply) => {
    const params = evidenceParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const part = await request.file();
      if (!part) return reply.code(400).send({ error: "file_required" });
      const bytes = await part.toBuffer();
      if (part.file.truncated) return reply.code(413).send({ error: "file_too_large" });
      const file = await uploadEvidenceFile(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, params.data.evidenceId, {
        fileName: part.filename, mimeType: part.mimetype, bytes,
      });
      return reply.code(201).send(file);
    } catch (error) {
      if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
      if (error && typeof error === "object" && "code" in error && error.code === "FST_REQ_FILE_TOO_LARGE") return reply.code(413).send({ error: "file_too_large" });
      throw error;
    }
  });
  app.get(`${evidenceFileBase}/:fileId`, { preHandler: authenticate }, async (request, reply) => {
    const params = evidenceFileParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const file = await downloadEvidenceFile(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, params.data.evidenceId, params.data.fileId);
      const safeName = file.fileName.replace(/[^A-Za-z0-9._-]/g, "_");
      return reply.header("content-type", file.mimeType).header("content-length", file.byteSize)
        .header("content-disposition", `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`)
        .header("cache-control", "private, no-store").send(Readable.from([file.bytes]));
    } catch (error) {
      if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
      throw error;
    }
  });
  app.delete(`${evidenceFileBase}/:fileId`, { preHandler: authenticate }, async (request, reply) => {
    const params = evidenceFileParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      return await deleteEvidenceFile(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, params.data.evidenceId, params.data.fileId);
    } catch (error) {
      if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
      throw error;
    }
  });
  app.post("/v1/invitations/accept", { preHandler: authenticateWithVerifiedEmail }, async (request, reply) => {
    const body = acceptInvitationBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_request", issues: body.error.issues });
    try {
      return await acceptWorkspaceInvitation(request.principal!.subject, request.principal!.verifiedEmail!, body.data.token);
    } catch (error) {
      if (error instanceof InvitationError) return reply.code(error.statusCode).send({ error: error.message });
      if (error instanceof Error && error.message.includes("organization_memberships_pkey")) return reply.code(409).send({ error: "already_a_workspace_member" });
      throw error;
    }
  });

  app.get("/v1/workspaces", { preHandler: authenticate }, async (request) => {
    return listWorkspacesForUser(request.principal!.subject);
  });

  app.get("/v1/workspaces/:organizationId/members", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request", issues: params.error.issues });
    try { return await listWorkspaceMembers(request.principal!.subject, params.data.organizationId); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });

  app.get("/v1/generation-contexts", { preHandler: authenticate }, async (request) => {
    return listGenerationContexts(request.principal!.subject);
  });

  app.get(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/annex-xi-obligations",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = versionParams.safeParse(request.params);
      const query = obligationQuery.safeParse(request.query);
      if (!params.success || !query.success) return reply.code(400).send({ error: "invalid_request" });
      try {
        return await listAnnexXIObligations(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, query.data.documentId);
      } catch (error) {
        if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.patch(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/annex-xi-obligations/:obligationKey",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = obligationParams.safeParse(request.params);
      const body = obligationUpdateBody.safeParse(request.body);
      if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request" });
      try {
        return await updateAnnexXIObligation(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, params.data.obligationKey, body.data);
      } catch (error) {
        if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.get(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/evidence",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = versionParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid_request", issues: params.error.issues });
      try {
        return await listModelVersionEvidence(
          request.principal!.subject,
          params.data.organizationId,
          params.data.modelId,
          params.data.modelVersionId,
        );
      } catch (error) {
        if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.post(
    "/v1/workspaces",
    { preHandler: authenticate },
    async (request, reply) => {
      const parsed = createWorkspaceBody.safeParse(request.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "invalid_request", issues: parsed.error.issues });

      const workspace = await createWorkspaceForUser(
        request.principal!.subject,
        parsed.data.name,
      );
      return reply.code(201).send(workspace);
    },
  );

  app.get("/v1/workspaces/:organizationId/invitations", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request", issues: params.error.issues });
    try { return await listWorkspaceInvitations(request.principal!.subject, params.data.organizationId); }
    catch (error) { if (error instanceof InvitationError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });

  app.post("/v1/workspaces/:organizationId/invitations", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParams.safeParse(request.params);
    const body = createInvitationBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request", issues: [...(params.error?.issues ?? []), ...(body.error?.issues ?? [])] });
    try { return reply.code(201).send(await createWorkspaceInvitation(request.principal!.subject, params.data.organizationId, body.data.email, body.data.role)); }
    catch (error) {
      if (error instanceof InvitationError) return reply.code(error.statusCode).send({ error: error.message });
      if (error && typeof error === "object" && "code" in error && error.code === "23505") return reply.code(409).send({ error: "active_invitation_exists" });
      throw error;
    }
  });

  app.delete("/v1/workspaces/:organizationId/invitations/:invitationId", { preHandler: authenticate }, async (request, reply) => {
    const params = invitationParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request", issues: params.error.issues });
    try { return await revokeWorkspaceInvitation(request.principal!.subject, params.data.organizationId, params.data.invitationId); }
    catch (error) { if (error instanceof InvitationError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });

  app.get(
    "/v1/workspaces/:organizationId/models",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = organizationParams.safeParse(request.params);
      if (!params.success)
        return reply
          .code(400)
          .send({ error: "invalid_request", issues: params.error.issues });

      try {
        return await listModelsForWorkspace(
          request.principal!.subject,
          params.data.organizationId,
        );
      } catch (error) {
        if (error instanceof WorkspaceAccessError)
          return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.post(
    "/v1/workspaces/:organizationId/models",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = organizationParams.safeParse(request.params);
      const body = createModelBody.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply
          .code(400)
          .send({
            error: "invalid_request",
            issues: [
              ...(params.error?.issues ?? []),
              ...(body.error?.issues ?? []),
            ],
          });
      }

      try {
        const model = await createModelForWorkspace(
          request.principal!.subject,
          params.data.organizationId,
          body.data,
        );
        return reply.code(201).send(model);
      } catch (error) {
        if (error instanceof WorkspaceAccessError)
          return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.get(
    "/v1/workspaces/:organizationId/models/:modelId/versions",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = modelParams.safeParse(request.params);
      if (!params.success)
        return reply
          .code(400)
          .send({ error: "invalid_request", issues: params.error.issues });
      try {
        return await listModelVersions(
          request.principal!.subject,
          params.data.organizationId,
          params.data.modelId,
        );
      } catch (error) {
        if (error instanceof WorkspaceAccessError)
          return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.get(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/generation-access",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = versionParams.safeParse(request.params);
      if (!params.success)
        return reply
          .code(400)
          .send({ error: "invalid_request", issues: params.error.issues });
      try {
        return await authorizeDocumentGeneration(
          request.principal!.subject,
          params.data.organizationId,
          params.data.modelId,
          params.data.modelVersionId,
        );
      } catch (error) {
        if (error instanceof WorkspaceAccessError)
          return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.post(
    "/v1/workspaces/:organizationId/models/:modelId/versions",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = modelParams.safeParse(request.params);
      const body = createModelVersionBody.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply
          .code(400)
          .send({
            error: "invalid_request",
            issues: [
              ...(params.error?.issues ?? []),
              ...(body.error?.issues ?? []),
            ],
          });
      }
      try {
        return reply
          .code(201)
          .send(
            await createModelVersion(
              request.principal!.subject,
              params.data.organizationId,
              params.data.modelId,
              body.data,
            ),
          );
      } catch (error) {
        if (error instanceof WorkspaceAccessError)
          return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.get(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/documents",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = versionParams.safeParse(request.params);
      const query = documentQuery.safeParse(request.query);
      if (!params.success || !query.success) {
        return reply
          .code(400)
          .send({
            error: "invalid_request",
            issues: [
              ...(params.error?.issues ?? []),
              ...(query.error?.issues ?? []),
            ],
          });
      }
      try {
        return await listDocuments(
          request.principal!.subject,
          params.data.organizationId,
          params.data.modelId,
          params.data.modelVersionId,
          query.data.documentType,
        );
      } catch (error) {
        if (error instanceof WorkspaceAccessError)
          return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.get(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/release-artifacts",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = versionParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid_request" });
      const { organizationId, modelId, modelVersionId } = params.data;
      const subject = request.principal!.subject;
      try {
        // listModelVersions first authorizes the model and verifies this version
        // belongs to the requested tenant/model before any snapshot is assembled.
        const versions = await listModelVersions(subject, organizationId, modelId);
        const currentIndex = versions.findIndex((version) => version.id === modelVersionId);
        if (currentIndex < 0) return reply.code(404).send({ error: "model_version_not_found" });

        const loadSnapshot = async (version: (typeof versions)[number]) => {
          const documents = await listDocuments(subject, organizationId, modelId, version.id);
          const [availableEvidence, obligations, evidenceDrafting] = await Promise.all([
            listModelVersionEvidence(subject, organizationId, modelId, version.id),
            listAnnexXIObligations(subject, organizationId, modelId, version.id, documents[0]?.id),
            listEvidenceDrafting(subject, organizationId, modelId, version.id),
          ]);
          const documentsWithReviewData = await Promise.all(documents.map(async (document) => {
            const [audit, evidence, claims, collaboration] = await Promise.all([
              listDocumentAuditEvents(subject, organizationId, modelId, version.id, document.id),
              listDocumentClaimEvidence(subject, organizationId, modelId, version.id, document.id),
              listDocumentClaims(subject, organizationId, modelId, version.id, document.id),
              listReviewCollaboration(subject, organizationId, modelId, version.id, document.id),
            ]);
            return { ...document, audit, evidence, claims, availableEvidence, collaboration };
          }));
          return { ...version, documents: documentsWithReviewData, obligations, evidenceDrafting };
        };

        const [current, previous] = await Promise.all([
          loadSnapshot(versions[currentIndex]!),
          versions[currentIndex + 1] ? loadSnapshot(versions[currentIndex + 1]!) : Promise.resolve(null),
        ]);
        return {
          current: { ...current, evidenceDraftingDiff: compareDraftProvenance(previous?.evidenceDrafting.sections ?? [], current.evidenceDrafting.sections ?? []) },
          previous,
        };
      } catch (error) {
        if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.post(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/documents/:documentId/claims",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = documentParams.safeParse(request.params);
      const body = createClaimBody.safeParse(request.body);
      if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request" });
      try {
        return reply.code(201).send(await createDocumentClaim(
          request.principal!.subject,
          params.data.organizationId,
          params.data.modelId,
          params.data.modelVersionId,
          params.data.documentId,
          body.data,
        ));
      } catch (error) {
        if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
        if (error && typeof error === "object" && "code" in error && error.code === "23505") return reply.code(409).send({ error: "claim_id_already_exists" });
        throw error;
      }
    },
  );

  app.get(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/documents/:documentId/claims",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = documentParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid_request", issues: params.error.issues });
      try {
        return await listDocumentClaims(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, params.data.documentId);
      } catch (error) {
        if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.post(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/documents/:documentId/claims/:claimId/evidence",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = documentParams.extend({ claimId: z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9._:-]+$/) }).safeParse(request.params);
      const body = attachEvidenceBody.safeParse(request.body);
      if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request" });
      try {
        const result = "evidenceId" in body.data
          ? await linkExistingClaimEvidence(
              request.principal!.subject,
              params.data.organizationId,
              params.data.modelId,
              params.data.modelVersionId,
              params.data.documentId,
              { claimId: params.data.claimId, evidenceId: body.data.evidenceId },
            )
          : await attachClaimEvidence(
              request.principal!.subject,
              params.data.organizationId,
              params.data.modelId,
              params.data.modelVersionId,
              params.data.documentId,
              { claimId: params.data.claimId, sourceName: body.data.sourceName, sourceLocation: body.data.sourceLocation },
            );
        return reply.code(201).send(result);
      } catch (error) {
        if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
        if (error && typeof error === "object" && "code" in error && error.code === "23505") return reply.code(409).send({ error: "evidence_already_linked" });
        throw error;
      }
    },
  );

  app.get(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/documents/:documentId/evidence",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = documentParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid_request", issues: params.error.issues });
      try {
        return await listDocumentClaimEvidence(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, params.data.documentId);
      } catch (error) {
        if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.post(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/evidence/:evidenceId/review",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = evidenceParams.safeParse(request.params);
      const body = reviewEvidenceBody.safeParse(request.body);
      if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request" });
      try {
        return await reviewEvidenceReference(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, params.data.evidenceId, body.data.status, body.data.comment);
      } catch (error) {
        if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.post(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/documents",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = versionParams.safeParse(request.params);
      const body = createDocumentBody.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply
          .code(400)
          .send({
            error: "invalid_request",
            issues: [
              ...(params.error?.issues ?? []),
              ...(body.error?.issues ?? []),
            ],
          });
      }
      if (
        Buffer.byteLength(JSON.stringify(body.data.content), "utf8") >
          MAX_DOCUMENT_CONTENT_BYTES ||
        Buffer.byteLength(JSON.stringify(body.data.generationMetadata), "utf8") >
          MAX_GENERATION_METADATA_BYTES ||
        Buffer.byteLength(JSON.stringify(body.data.evidenceIntake), "utf8") >
          128 * 1024
      ) {
        return reply.code(413).send({ error: "document_payload_too_large" });
      }
      try {
        const { documentType, ...draft } = body.data;
        return reply
          .code(201)
          .send(
            await createDocumentDraft(
              request.principal!.subject,
              params.data.organizationId,
              params.data.modelId,
              params.data.modelVersionId,
              { documentType, ...draft },
            ),
          );
      } catch (error) {
        if (error instanceof WorkspaceAccessError)
          return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.get(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/documents/:documentId/audit",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = documentParams.safeParse(request.params);
      if (!params.success)
        return reply
          .code(400)
          .send({ error: "invalid_request", issues: params.error.issues });
      try {
        return await listDocumentAuditEvents(
          request.principal!.subject,
          params.data.organizationId,
          params.data.modelId,
          params.data.modelVersionId,
          params.data.documentId,
        );
      } catch (error) {
        if (error instanceof WorkspaceAccessError)
          return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  app.post(
    "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/documents/:documentId/transitions",
    { preHandler: authenticate },
    async (request, reply) => {
      const params = documentParams.safeParse(request.params);
      const body = documentTransitionBody.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply
          .code(400)
          .send({
            error: "invalid_request",
            issues: [
              ...(params.error?.issues ?? []),
              ...(body.error?.issues ?? []),
            ],
          });
      }
      try {
        return await transitionDocumentReview(
          request.principal!.subject,
          params.data.organizationId,
          params.data.modelId,
          params.data.modelVersionId,
          params.data.documentId,
          body.data.action,
          body.data.action === "submit_for_review" ? undefined : body.data.comment,
        );
      } catch (error) {
        if (error instanceof WorkspaceAccessError)
          return reply.code(error.statusCode).send({ error: error.message });
        throw error;
      }
    },
  );

  const collaborationBase = "/v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId";
  app.get(`${collaborationBase}/review-collaboration`, { preHandler: authenticate }, async (request, reply) => {
    const params = versionParams.safeParse(request.params); const query = reviewCollaborationQuery.safeParse(request.query);
    if (!params.success || !query.success) return reply.code(400).send({ error: "invalid_request" });
    try { return await listReviewCollaboration(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, query.data.documentId); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
  app.post(`${collaborationBase}/documents/:documentId/review-tasks`, { preHandler: authenticate }, async (request, reply) => {
    const params = documentParams.safeParse(request.params); const body = createReviewTaskBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request" });
    try { return reply.code(201).send(await createReviewTask(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, params.data.documentId, body.data)); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
  app.patch(`${collaborationBase}/review-tasks/:taskId`, { preHandler: authenticate }, async (request, reply) => {
    const params = versionParams.extend({ taskId: z.string().uuid() }).safeParse(request.params); const body = reviewTaskStatusBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request" });
    try { return await updateReviewTaskStatus(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, params.data.taskId, body.data.status); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
  app.post(`${collaborationBase}/documents/:documentId/review-comments`, { preHandler: authenticate }, async (request, reply) => {
    const params = documentParams.safeParse(request.params); const body = reviewCommentBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request" });
    try { return reply.code(201).send(await addReviewComment(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, params.data.documentId, body.data)); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
  app.patch(`${collaborationBase}/review-comments/:commentId/resolution`, { preHandler: authenticate }, async (request, reply) => {
    const params = versionParams.extend({ commentId: z.string().uuid() }).safeParse(request.params); const body = reviewCommentResolutionBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request" });
    try { return await setReviewCommentResolved(request.principal!.subject, params.data.organizationId, params.data.commentId, body.data.resolved); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
  app.put(`${collaborationBase}/review-signoff-requirements`, { preHandler: authenticate }, async (request, reply) => {
    const params = versionParams.safeParse(request.params); const body = signoffRequirementsBody.safeParse(request.body);
    if (!params.success || !body.success || new Set(body.data.requirements.map((item) => item.roleKey)).size !== body.data.requirements.length) return reply.code(400).send({ error: "invalid_request" });
    try { return await configureReviewSignoffs(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, body.data.requirements); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
  app.post(`${collaborationBase}/review-signoffs`, { preHandler: authenticate }, async (request, reply) => {
    const params = versionParams.safeParse(request.params); const body = signoffBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "invalid_request" });
    try { return reply.code(201).send(await recordReviewSignoff(request.principal!.subject, params.data.organizationId, params.data.modelId, params.data.modelVersionId, body.data.roleKey, body.data.rationale)); }
    catch (error) { if (error instanceof WorkspaceAccessError) return reply.code(error.statusCode).send({ error: error.message }); throw error; }
  });
}
