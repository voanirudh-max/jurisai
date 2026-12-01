import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

const testDatabaseUrl = process.env.JURISAI_TEST_DATABASE_URL;
if (testDatabaseUrl) {
  const parsed = new URL(testDatabaseUrl);
  if (
    !["localhost", "127.0.0.1", "::1"].includes(parsed.hostname) ||
    parsed.pathname !== "/jurisai_review_test"
  ) {
    throw new Error(
      "JURISAI_TEST_DATABASE_URL must point to the local jurisai_review_test database.",
    );
  }
  process.env.DATABASE_URL = testDatabaseUrl;
}

describe("document review transition and tenant isolation persistence", { skip: !testDatabaseUrl }, () => {
  it("checks membership, roles, cross-tenant isolation, atomic audit events, and append-only audit history", async () => {
    const [{ pool }, { transitionDocumentReview, WorkspaceAccessError }] =
      await Promise.all([
        import("../../db/index.js"),
        import("./service.js"),
      ]);
    const service = await import("./service.js");
    const organizationId = randomUUID();
    const otherOrganizationId = randomUUID();
    const modelId = randomUUID();
    const otherModelId = randomUUID();
    const modelVersionId = randomUUID();
    const otherModelVersionId = randomUUID();
    const documentId = randomUUID();
    const otherDocumentId = randomUUID();
    const rollbackDocumentId = randomUUID();
    const evidenceId = randomUUID();
    const otherEvidenceId = randomUUID();
    const ownerSubject = `test-owner-${randomUUID()}`;
    const editorSubject = `test-editor-${randomUUID()}`;
    const reviewerSubject = `test-reviewer-${randomUUID()}`;
    const viewerSubject = `test-viewer-${randomUUID()}`;
    const outsiderSubject = `test-outsider-${randomUUID()}`;
    const otherOwnerSubject = `test-other-owner-${randomUUID()}`;
    const otherEditorSubject = `test-other-editor-${randomUUID()}`;
    const otherReviewerSubject = `test-other-reviewer-${randomUUID()}`;

    try {
      await pool.query(
        `INSERT INTO organizations (id, name, created_by_subject)
         VALUES ($1, 'Review policy integration test A', $2),
                ($3, 'Review policy integration test B', $4)`,
        [organizationId, ownerSubject, otherOrganizationId, otherOwnerSubject],
      );
      await pool.query(
        `INSERT INTO organization_memberships (organization_id, user_subject, role)
         VALUES ($1, $2, 'owner'), ($1, $3, 'editor'), ($1, $4, 'reviewer'), ($1, $5, 'viewer')`,
        [organizationId, ownerSubject, editorSubject, reviewerSubject, viewerSubject],
      );
      await pool.query(
        `INSERT INTO organization_memberships (organization_id, user_subject, role)
         VALUES ($1, $2, 'owner'), ($1, $3, 'editor'), ($1, $4, 'reviewer')`,
        [otherOrganizationId, otherOwnerSubject, otherEditorSubject, otherReviewerSubject],
      );
      await pool.query(
        `INSERT INTO models (id, organization_id, name, created_by_subject)
         VALUES ($1, $2, 'Integration test model A', $3),
                ($4, $5, 'Integration test model B', $6)`,
        [modelId, organizationId, ownerSubject, otherModelId, otherOrganizationId, otherOwnerSubject],
      );
      await pool.query(
        `INSERT INTO model_versions (id, organization_id, model_id, version_label, created_by_subject)
         VALUES ($1, $2, $3, 'integration-test-a', $4),
                ($5, $6, $7, 'integration-test-b', $8)`,
        [modelVersionId, organizationId, modelId, ownerSubject, otherModelVersionId, otherOrganizationId, otherModelId, otherOwnerSubject],
      );
      await pool.query(
        `INSERT INTO document_versions
           (id, organization_id, model_id, model_version_id, document_type, version_number, status, content, created_by_subject)
         VALUES ($1, $2, $3, $4, 'annex_xi', 1, 'draft', '{}'::jsonb, $5),
                ($6, $2, $3, $4, 'annex_xi', 2, 'draft', '{}'::jsonb, $5),
                ($7, $8, $9, $10, 'annex_xi', 1, 'draft', '{}'::jsonb, $11)`,
        [documentId, organizationId, modelId, modelVersionId, editorSubject, rollbackDocumentId, otherDocumentId, otherOrganizationId, otherModelId, otherModelVersionId, otherEditorSubject],
      );
      await pool.query(
        `INSERT INTO document_claims
           (organization_id, model_id, model_version_id, document_id, claim_id, claim_text, section, created_by_subject)
         VALUES ($1, $2, $3, $4, 'claim-a', 'Tenant A claim', 'Section A', $5),
                ($6, $7, $8, $9, 'claim-b', 'Tenant B claim', 'Section B', $10)`,
        [organizationId, modelId, modelVersionId, documentId, ownerSubject, otherOrganizationId, otherModelId, otherModelVersionId, otherDocumentId, otherOwnerSubject],
      );
      await pool.query(
        `INSERT INTO evidence_items
           (id, organization_id, model_id, model_version_id, source_name, source_location, created_by_subject)
         VALUES ($1, $2, $3, $4, 'Evidence A', 'Section A', $5),
                ($6, $7, $8, $9, 'Evidence B', 'Section B', $10)`,
        [evidenceId, organizationId, modelId, modelVersionId, ownerSubject, otherEvidenceId, otherOrganizationId, otherModelId, otherModelVersionId, otherOwnerSubject],
      );
      await pool.query(
        `INSERT INTO document_claim_evidence
           (organization_id, model_id, model_version_id, document_id, claim_id, evidence_id, linked_by_subject)
         VALUES ($1, $2, $3, $4, 'claim-a', $5, $6)`,
        [organizationId, modelId, modelVersionId, documentId, evidenceId, ownerSubject],
      );

      const transition = (
        userSubject: string,
        action: "submit_for_review" | "request_changes" | "approve",
        comment?: string,
        targetDocumentId = documentId,
      ) =>
        transitionDocumentReview(
          userSubject,
          organizationId,
          modelId,
          modelVersionId,
          targetDocumentId,
          action,
          comment,
        );

      assert.equal((await transition(ownerSubject, "submit_for_review")).status, "in_review");
      await assert.rejects(
        transition(viewerSubject, "submit_for_review"),
        (error) => error instanceof WorkspaceAccessError && error.statusCode === 403,
      );
      await assert.rejects(
        transition(outsiderSubject, "submit_for_review"),
        (error) => error instanceof WorkspaceAccessError && error.statusCode === 404,
      );
      await assert.rejects(
        transition(editorSubject, "submit_for_review"),
        (error) => error instanceof WorkspaceAccessError && error.statusCode === 409,
      );
      await assert.rejects(
        transition(editorSubject, "request_changes", "Editor cannot review"),
        (error) => error instanceof WorkspaceAccessError && error.statusCode === 403,
      );
      assert.equal(
        (await transition(reviewerSubject, "request_changes", "Please add source details.")).status,
        "changes_requested",
      );
      await assert.rejects(
        transition(viewerSubject, "submit_for_review"),
        (error) => error instanceof WorkspaceAccessError && error.statusCode === 403,
      );
      assert.equal((await transition(editorSubject, "submit_for_review")).status, "in_review");
      await assert.rejects(
        transition(reviewerSubject, "approve", "   "),
        (error) => error instanceof WorkspaceAccessError && error.statusCode === 400 && error.message === "approval_rationale_required",
      );
      const approvalRationale = "Reviewed the evidence available; unresolved sources remain explicitly flagged for follow-up.";
      assert.equal((await transition(reviewerSubject, "approve", approvalRationale)).status, "approved");

      const { rows: auditRows } = await pool.query(
        `SELECT actor_subject, action, from_status, to_status, comment
           FROM audit_events
          WHERE organization_id = $1 AND entity_id = $2
          ORDER BY occurred_at, ctid`,
        [organizationId, documentId],
      );
      assert.deepEqual(
        auditRows.map(({ actor_subject, action, from_status, to_status, comment }) =>
          [actor_subject, action, from_status, to_status, comment]),
        [
          [ownerSubject, "submit_for_review", "draft", "in_review", null],
          [reviewerSubject, "request_changes", "in_review", "changes_requested", "Please add source details."],
          [editorSubject, "submit_for_review", "changes_requested", "in_review", null],
          [reviewerSubject, "approve", "in_review", "approved", approvalRationale],
        ],
      );

      // A legitimate Org B editor can read and link evidence inside Org B.
      const otherTenantContexts = await service.listGenerationContexts(otherOwnerSubject);
      assert.ok(otherTenantContexts.length > 0);
      assert.ok(otherTenantContexts.every((context) => context.organizationId === otherOrganizationId));
      assert.equal((await service.listDocumentClaims(otherOwnerSubject, otherOrganizationId, otherModelId, otherModelVersionId, otherDocumentId)).length, 1);
      assert.equal((await service.listModelVersionEvidence(otherOwnerSubject, otherOrganizationId, otherModelId, otherModelVersionId)).length, 1);
      assert.equal((await service.linkExistingClaimEvidence(otherEditorSubject, otherOrganizationId, otherModelId, otherModelVersionId, otherDocumentId, { claimId: "claim-b", evidenceId: otherEvidenceId })).evidenceId, otherEvidenceId);
      const otherTenantEvidenceLinks = await service.listDocumentClaimEvidence(otherOwnerSubject, otherOrganizationId, otherModelId, otherModelVersionId, otherDocumentId);
      assert.equal(otherTenantEvidenceLinks.length, 1);
      assert.deepEqual(otherTenantEvidenceLinks[0]?.history.map((event) => event.action), ["claim_evidence_attached"]);
      assert.equal((await service.listDocumentAuditEvents(otherOwnerSubject, otherOrganizationId, otherModelId, otherModelVersionId, otherDocumentId)).length, 0);

      const auditCountBeforeDeniedCalls = Number((await pool.query(
        "SELECT count(*) FROM audit_events WHERE organization_id IN ($1, $2)",
        [organizationId, otherOrganizationId],
      )).rows[0].count);
      const expectHidden = (promise: Promise<unknown>) => assert.rejects(
        promise,
        (error) => error instanceof WorkspaceAccessError && error.statusCode === 404,
      );

      // Org B users cannot read Org A data, including when the caller swaps
      // only the organization ID or only the resource IDs.
      await expectHidden(service.listDocuments(otherOwnerSubject, organizationId, modelId, modelVersionId, "annex_xi"));
      await expectHidden(service.listDocuments(otherOwnerSubject, otherOrganizationId, modelId, modelVersionId, "annex_xi"));
      await expectHidden(service.listDocuments(ownerSubject, otherOrganizationId, otherModelId, otherModelVersionId, "annex_xi"));
      await expectHidden(service.listDocumentAuditEvents(otherOwnerSubject, organizationId, modelId, modelVersionId, documentId));
      await expectHidden(service.listDocumentAuditEvents(otherOwnerSubject, otherOrganizationId, otherModelId, otherModelVersionId, documentId));
      await expectHidden(service.listDocumentClaimEvidence(otherOwnerSubject, otherOrganizationId, otherModelId, otherModelVersionId, documentId));
      await expectHidden(service.listDocumentClaims(otherOwnerSubject, otherOrganizationId, otherModelId, otherModelVersionId, documentId));
      await expectHidden(service.listModelVersionEvidence(otherOwnerSubject, otherOrganizationId, otherModelId, modelVersionId));

      // Org A's valid member also cannot use Org B's identifiers by pairing
      // them with either Org A's organization ID or Org B's organization ID.
      await expectHidden(service.listDocumentAuditEvents(ownerSubject, organizationId, otherModelId, otherModelVersionId, otherDocumentId));
      await expectHidden(service.listDocumentAuditEvents(ownerSubject, otherOrganizationId, otherModelId, otherModelVersionId, otherDocumentId));
      await expectHidden(service.listModelVersionEvidence(ownerSubject, organizationId, modelId, otherModelVersionId));
      await expectHidden(service.listDocumentClaims(ownerSubject, organizationId, modelId, otherModelVersionId, documentId));
      await expectHidden(service.listDocumentClaimEvidence(ownerSubject, organizationId, modelId, modelVersionId, otherDocumentId));

      await expectHidden(service.createDocumentClaim(otherEditorSubject, organizationId, modelId, modelVersionId, documentId, { claimId: "forged-a", claimText: "Cross tenant", section: "Section A" }));
      await expectHidden(service.createDocumentClaim(otherEditorSubject, otherOrganizationId, otherModelId, otherModelVersionId, documentId, { claimId: "forged-a", claimText: "Cross tenant", section: "Section A" }));
      await expectHidden(service.attachClaimEvidence(otherEditorSubject, otherOrganizationId, otherModelId, otherModelVersionId, documentId, { claimId: "claim-a", sourceName: "Forged source", sourceLocation: "Section A" }));
      await assert.rejects(
        service.linkExistingClaimEvidence(otherEditorSubject, otherOrganizationId, otherModelId, otherModelVersionId, otherDocumentId, { claimId: "claim-b", evidenceId }),
        (error) => error instanceof WorkspaceAccessError && error.statusCode === 400,
      );
      await expectHidden(service.reviewEvidenceReference(otherReviewerSubject, otherOrganizationId, otherModelId, otherModelVersionId, evidenceId, "reviewed"));
      await expectHidden(service.reviewEvidenceReference(otherReviewerSubject, organizationId, modelId, modelVersionId, evidenceId, "reviewed"));
      await expectHidden(service.reviewEvidenceReference(reviewerSubject, organizationId, modelId, modelVersionId, otherEvidenceId, "reviewed"));
      await expectHidden(service.transitionDocumentReview(otherOwnerSubject, otherOrganizationId, otherModelId, otherModelVersionId, documentId, "submit_for_review"));
      await expectHidden(service.transitionDocumentReview(otherOwnerSubject, organizationId, modelId, modelVersionId, documentId, "submit_for_review"));
      await expectHidden(service.transitionDocumentReview(ownerSubject, organizationId, modelId, modelVersionId, otherDocumentId, "submit_for_review"));

      assert.equal(Number((await pool.query(
        "SELECT count(*) FROM audit_events WHERE organization_id IN ($1, $2)",
        [organizationId, otherOrganizationId],
      )).rows[0].count), auditCountBeforeDeniedCalls);
      assert.equal((await service.listDocumentAuditEvents(ownerSubject, organizationId, modelId, modelVersionId, documentId)).length, auditRows.length);
      const otherTenantEvidenceHistory = await service.listDocumentClaimEvidence(otherOwnerSubject, otherOrganizationId, otherModelId, otherModelVersionId, otherDocumentId);
      assert.deepEqual(otherTenantEvidenceHistory[0]?.history.map((event) => event.entityId), [otherEvidenceId]);
      assert.equal((await service.listDocumentClaims(otherOwnerSubject, otherOrganizationId, otherModelId, otherModelVersionId, otherDocumentId)).map((claim) => claim.claimId).join(","), "claim-b");

      const auditEvent = auditRows[0]!;
      const auditEventId = (await pool.query(
        `SELECT id FROM audit_events WHERE organization_id = $1 AND entity_id = $2 AND action = 'submit_for_review' AND from_status = 'draft'`,
        [organizationId, documentId],
      )).rows[0].id;
      await assert.rejects(
        pool.query("UPDATE audit_events SET comment = 'rewritten' WHERE id = $1", [auditEventId]),
        /audit_events are append-only/,
      );
      assert.equal(auditEvent.actor_subject, ownerSubject);

      const failureTrigger = `fail_review_audit_${randomUUID().replaceAll("-", "")}`;
      const failureFunction = `${failureTrigger}_fn`;
      await pool.query(
        `CREATE FUNCTION ${failureFunction}() RETURNS trigger LANGUAGE plpgsql AS $$
         BEGIN RAISE EXCEPTION 'forced audit insert failure'; END $$`,
      );
      await pool.query(
        `CREATE TRIGGER ${failureTrigger} BEFORE INSERT ON audit_events
         FOR EACH ROW WHEN (NEW.entity_id = '${rollbackDocumentId}')
         EXECUTE FUNCTION ${failureFunction}()`,
      );
      try {
        await assert.rejects(
          transition(editorSubject, "submit_for_review", undefined, rollbackDocumentId),
        );
        const { rows: rollbackRows } = await pool.query(
          "SELECT status FROM document_versions WHERE id = $1",
          [rollbackDocumentId],
        );
        assert.equal(rollbackRows[0].status, "draft");
        const { rows: failedAuditRows } = await pool.query(
          "SELECT id FROM audit_events WHERE entity_id = $1",
          [rollbackDocumentId],
        );
        assert.equal(failedAuditRows.length, 0);
      } finally {
        await pool.query(`DROP TRIGGER IF EXISTS ${failureTrigger} ON audit_events`);
        await pool.query(`DROP FUNCTION IF EXISTS ${failureFunction}()`);
      }
    } finally {
      await pool.end();
    }
  });
});
