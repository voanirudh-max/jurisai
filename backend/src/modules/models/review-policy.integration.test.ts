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

describe("document review transition persistence", { skip: !testDatabaseUrl }, () => {
  it("checks membership and roles, persists valid transitions and audit events atomically, and rejects audit mutation", async () => {
    const [{ pool }, { transitionDocumentReview, WorkspaceAccessError }] =
      await Promise.all([
        import("../../db/index.js"),
        import("./service.js"),
      ]);
    const organizationId = randomUUID();
    const modelId = randomUUID();
    const modelVersionId = randomUUID();
    const documentId = randomUUID();
    const rollbackDocumentId = randomUUID();
    const ownerSubject = `test-owner-${randomUUID()}`;
    const editorSubject = `test-editor-${randomUUID()}`;
    const reviewerSubject = `test-reviewer-${randomUUID()}`;
    const viewerSubject = `test-viewer-${randomUUID()}`;
    const outsiderSubject = `test-outsider-${randomUUID()}`;

    try {
      await pool.query(
        `INSERT INTO organizations (id, name, created_by_subject)
         VALUES ($1, 'Review policy integration test', $2)`,
        [organizationId, ownerSubject],
      );
      await pool.query(
        `INSERT INTO organization_memberships (organization_id, user_subject, role)
         VALUES ($1, $2, 'owner'), ($1, $3, 'editor'), ($1, $4, 'reviewer'), ($1, $5, 'viewer')`,
        [organizationId, ownerSubject, editorSubject, reviewerSubject, viewerSubject],
      );
      await pool.query(
        `INSERT INTO models (id, organization_id, name, created_by_subject)
         VALUES ($1, $2, 'Integration test model', $3)`,
        [modelId, organizationId, ownerSubject],
      );
      await pool.query(
        `INSERT INTO model_versions (id, organization_id, model_id, version_label, created_by_subject)
         VALUES ($1, $2, $3, 'integration-test', $4)`,
        [modelVersionId, organizationId, modelId, ownerSubject],
      );
      await pool.query(
        `INSERT INTO document_versions
           (id, organization_id, model_id, model_version_id, document_type, version_number, status, content, created_by_subject)
         VALUES ($1, $2, $3, $4, 'annex_xi', 1, 'draft', '{}'::jsonb, $5),
                ($6, $2, $3, $4, 'annex_xi', 2, 'draft', '{}'::jsonb, $5)`,
        [documentId, organizationId, modelId, modelVersionId, editorSubject, rollbackDocumentId],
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
      assert.equal((await transition(reviewerSubject, "approve")).status, "approved");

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
          [reviewerSubject, "approve", "in_review", "approved", null],
        ],
      );

      const auditEvent = auditRows[0];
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
