import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

const testDatabaseUrl = process.env.JURISAI_TEST_DATABASE_URL;
if (testDatabaseUrl) {
  const parsed = new URL(testDatabaseUrl);
  if (!["localhost", "127.0.0.1", "::1"].includes(parsed.hostname) || parsed.pathname !== "/jurisai_review_test") throw new Error("JURISAI_TEST_DATABASE_URL must point to the local jurisai_review_test database.");
  process.env.DATABASE_URL = testDatabaseUrl;
}

describe("multi-reviewer collaboration persistence and approval guards", { skip: !testDatabaseUrl }, () => {
  it("enforces sign-off quorum and blocker resolution, isolates tenants, and records collaboration history", async () => {
    const [{ pool }, service] = await Promise.all([import("../../db/index.js"), import("./service.js")]);
    const orgA = randomUUID(); const orgB = randomUUID(); const modelA = randomUUID(); const modelB = randomUUID(); const versionA = randomUUID(); const versionB = randomUUID(); const docA = randomUUID(); const docB = randomUUID();
    const ownerA = `signoff-owner-${randomUUID()}`; const ownerB = `signoff-owner-${randomUUID()}`; const reviewerA = `signoff-legal-${randomUUID()}`; const reviewerB = `signoff-technical-${randomUUID()}`; const editorA = `signoff-editor-${randomUUID()}`; const viewerA = `signoff-viewer-${randomUUID()}`;
    try {
      await pool.query(`INSERT INTO organizations(id,name,created_by_subject) VALUES($1,'Review A',$2),($3,'Review B',$4)`, [orgA, ownerA, orgB, ownerB]);
      await pool.query(`INSERT INTO organization_memberships(organization_id,user_subject,role) VALUES($1,$2,'owner'),($1,$3,'reviewer'),($1,$4,'reviewer'),($1,$5,'editor'),($1,$6,'viewer'),($7,$8,'owner')`, [orgA, ownerA, reviewerA, reviewerB, editorA, viewerA, orgB, ownerB]);
      await pool.query(`INSERT INTO models(id,organization_id,name,created_by_subject) VALUES($1,$2,'Model A',$3),($4,$5,'Model B',$6)`, [modelA, orgA, ownerA, modelB, orgB, ownerB]);
      await pool.query(`INSERT INTO model_versions(id,organization_id,model_id,version_label,created_by_subject) VALUES($1,$2,$3,'1.0',$4),($5,$6,$7,'1.0',$8)`, [versionA, orgA, modelA, ownerA, versionB, orgB, modelB, ownerB]);
      await pool.query(`INSERT INTO document_versions(id,organization_id,model_id,model_version_id,document_type,version_number,status,content,created_by_subject) VALUES($1,$2,$3,$4,'annex_xi',1,'in_review','{}'::jsonb,$5),($6,$7,$8,$9,'annex_xi',1,'draft','{}'::jsonb,$10)`, [docA, orgA, modelA, versionA, ownerA, docB, orgB, modelB, versionB, ownerB]);
      await pool.query(`INSERT INTO document_claims(organization_id,model_id,model_version_id,document_id,claim_id,claim_text,section,created_by_subject) VALUES($1,$2,$3,$4,'claim-a','Architecture has 48 layers','Architecture',$5)`, [orgA, modelA, versionA, docA, ownerA]);

      const workspaceMembers = await service.listWorkspaceMembers(ownerA, orgA);
      assert.deepEqual(new Set(workspaceMembers.map((member) => member.role)), new Set(["owner", "editor", "reviewer", "viewer"]));
      assert.ok(workspaceMembers.some((member) => member.subject === reviewerB && member.role === "reviewer"));
      assert.equal(workspaceMembers.some((member) => member.subject === ownerB), false);
      const task = await service.createReviewTask(ownerA, orgA, modelA, versionA, docA, { targetType: "claim", targetId: "claim-a", assigneeSubject: reviewerA, dueOn: "2026-12-10" });
      const viewerTask = await service.createReviewTask(ownerA, orgA, modelA, versionA, docA, { targetType: "claim", targetId: "claim-a", assigneeSubject: viewerA, dueOn: "2026-12-11" });
      assert.equal(viewerTask?.assigneeSubject, viewerA);
      await assert.rejects(service.createReviewTask(ownerA, orgA, modelA, versionA, docA, { targetType: "claim", targetId: "claim-a", assigneeSubject: ownerB }), /assignee_not_found/);
      assert.equal((await service.updateReviewTaskStatus(reviewerA, orgA, modelA, versionA, task!.id, "in_review"))!.status, "in_review");
      await assert.rejects(service.listReviewCollaboration(ownerB, orgA, modelA, versionA, docA), /workspace_not_found/);
      await assert.rejects(service.updateReviewTaskStatus(ownerB, orgB, modelB, versionB, task!.id, "signed_off"), /review_task_not_found/);
      await assert.rejects(service.createReviewTask(ownerB, orgA, modelA, versionA, docA, { targetType: "claim", targetId: "claim-a", assigneeSubject: ownerB }), /workspace_not_found/);
      await assert.rejects(service.addReviewComment(ownerB, orgB, modelB, versionB, docB, { targetType: "claim", targetId: "claim-a", body: "Cross-tenant attempt" }), /review_target_not_found/);

      const blocker = await service.addReviewComment(editorA, orgA, modelA, versionA, docA, { targetType: "claim", targetId: "claim-a", body: "Verify this claim against the technical source.", blocking: true });
      await service.addReviewComment(reviewerA, orgA, modelA, versionA, docA, { targetType: "claim", targetId: "claim-a", parentCommentId: blocker!.id, body: "I will check the source.", blocking: false });
      await service.configureReviewSignoffs(ownerA, orgA, modelA, versionA, [{ roleKey: "legal", requiredCount: 1 }, { roleKey: "technical", requiredCount: 1 }]);
      await service.recordReviewSignoff(reviewerA, orgA, modelA, versionA, "legal", "Reviewed scope and disclosure language.");
      await assert.rejects(service.recordReviewSignoff(ownerB, orgB, modelB, versionA, "legal", "Cross-tenant attempt"), /signoff_requirement_not_found/);
      await assert.rejects(service.transitionDocumentReview(reviewerA, orgA, modelA, versionA, docA, "approve", "Ready."), /signoff_quorum_missing:technical/);
      await service.recordReviewSignoff(reviewerB, orgA, modelA, versionA, "technical", "Checked architecture evidence.");
      await assert.rejects(service.transitionDocumentReview(reviewerA, orgA, modelA, versionA, docA, "approve", "Ready."), /unresolved_blocking_review_comments/);
      await service.setReviewCommentResolved(reviewerA, orgA, blocker!.id, true);
      const reopened = await service.setReviewCommentResolved(reviewerA, orgA, blocker!.id, false);
      assert.equal(reopened!.resolutionStatus, "open");
      await service.setReviewCommentResolved(reviewerA, orgA, blocker!.id, true);
      assert.equal((await service.transitionDocumentReview(reviewerA, orgA, modelA, versionA, docA, "approve", "Quorum complete; source checked and blocker resolved.")).status, "approved");

      const data = await service.listReviewCollaboration(ownerA, orgA, modelA, versionA, docA);
      assert.equal(data.tasks.find((item) => item.id === task!.id)?.status, "in_review");
      assert.equal(data.tasks.find((item) => item.id === viewerTask!.id)?.assigneeSubject, viewerA);
      assert.equal(data.comments.length, 2);
      assert.equal(data.requirements.find((item) => item.roleKey === "legal")?.signoffs.length, 1);
      const audit = await pool.query(`SELECT action FROM audit_events WHERE organization_id=$1 AND entity_id IN ($2,$3) ORDER BY occurred_at`, [orgA, task!.id, blocker!.id]);
      assert.ok(audit.rows.some((row) => row.action === "review.task_assigned"));
      assert.ok(audit.rows.some((row) => row.action === "review.comment_added"));
      assert.ok(audit.rows.some((row) => row.action === "review.comment_resolved"));
      assert.ok(audit.rows.some((row) => row.action === "review.comment_reopened"));
      assert.equal((await pool.query(`SELECT count(*)::int AS count FROM audit_events WHERE organization_id=$1`, [orgB])).rows[0]?.count, 0);
    } finally {
      await pool.query("DELETE FROM organizations WHERE id = ANY($1::uuid[])", [[orgA, orgB]]);
      await pool.end();
    }
  });
});
