import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

const testDatabaseUrl = process.env.JURISAI_TEST_DATABASE_URL;
if (testDatabaseUrl) {
  const parsed = new URL(testDatabaseUrl);
  if (!["localhost", "127.0.0.1", "::1"].includes(parsed.hostname) || parsed.pathname !== "/jurisai_review_test") {
    throw new Error("JURISAI_TEST_DATABASE_URL must point to the local jurisai_review_test database.");
  }
  process.env.DATABASE_URL = testDatabaseUrl;
}

describe("Annex XI obligation persistence, evidence gaps, and tenant isolation", { skip: !testDatabaseUrl }, () => {
  it("persists role-checked transitions, assignees, claim links, blockers, and append-only audit events per tenant", async () => {
    const [{ pool }, service, { WorkspaceAccessError }] = await Promise.all([
      import("../../db/index.js"),
      import("./service.js"),
      import("./review-policy.js"),
    ]);
    const orgA = randomUUID();
    const orgB = randomUUID();
    const modelA = randomUUID();
    const modelB = randomUUID();
    const versionA = randomUUID();
    const versionB = randomUUID();
    const docA = randomUUID();
    const docB = randomUUID();
    const evidenceA = randomUUID();
    const ownerA = `obligation-owner-a-${randomUUID()}`;
    const editorA = `obligation-editor-a-${randomUUID()}`;
    const reviewerA = `obligation-reviewer-a-${randomUUID()}`;
    const ownerB = `obligation-owner-b-${randomUUID()}`;
    const editorB = `obligation-editor-b-${randomUUID()}`;

    try {
      await pool.query(`INSERT INTO organizations (id, name, created_by_subject) VALUES ($1, 'Obligation Org A', $2), ($3, 'Obligation Org B', $4)`, [orgA, ownerA, orgB, ownerB]);
      await pool.query(`INSERT INTO organization_memberships (organization_id, user_subject, role) VALUES ($1,$2,'owner'),($1,$3,'editor'),($1,$4,'reviewer'),($5,$6,'owner'),($5,$7,'editor')`, [orgA, ownerA, editorA, reviewerA, orgB, ownerB, editorB]);
      await pool.query(`INSERT INTO models (id, organization_id, name, created_by_subject) VALUES ($1,$2,'Obligation model A',$3),($4,$5,'Obligation model B',$6)`, [modelA, orgA, ownerA, modelB, orgB, ownerB]);
      await pool.query(`INSERT INTO model_versions (id, organization_id, model_id, version_label, created_by_subject) VALUES ($1,$2,$3,'1.0',$4),($5,$6,$7,'1.0',$8)`, [versionA, orgA, modelA, ownerA, versionB, orgB, modelB, ownerB]);
      await pool.query(`INSERT INTO document_versions (id, organization_id, model_id, model_version_id, document_type, version_number, status, content, created_by_subject) VALUES ($1,$2,$3,$4,'annex_xi',1,'draft','{}'::jsonb,$5),($6,$7,$8,$9,'annex_xi',1,'draft','{}'::jsonb,$10)`, [docA, orgA, modelA, versionA, ownerA, docB, orgB, modelB, versionB, ownerB]);
      await pool.query(`INSERT INTO document_claims (organization_id, model_id, model_version_id, document_id, claim_id, claim_text, section, created_by_subject) VALUES ($1,$2,$3,$4,'claim-a','Architecture is a decoder-only transformer','2. Architecture',$5),($6,$7,$8,$9,'claim-b','Training data includes curated text','3. Data',$10)`, [orgA, modelA, versionA, docA, ownerA, orgB, modelB, versionB, docB, ownerB]);
      await pool.query(`INSERT INTO evidence_items (id, organization_id, model_id, model_version_id, source_name, source_location, created_by_subject) VALUES ($1,$2,$3,$4,'Architecture note','Section 2',$5)`, [evidenceA, orgA, modelA, versionA, ownerA]);
      await pool.query(`INSERT INTO document_claim_evidence (organization_id, model_id, model_version_id, document_id, claim_id, evidence_id, linked_by_subject) VALUES ($1,$2,$3,$4,'claim-a',$5,$6)`, [orgA, modelA, versionA, docA, evidenceA, editorA]);

      const expectHidden = (promise: Promise<unknown>) => assert.rejects(promise, (error) => error instanceof WorkspaceAccessError && error.statusCode === 404);
      await expectHidden(service.listAnnexXIObligations(ownerB, orgA, modelA, versionA));
      await expectHidden(service.listAnnexXIObligations(ownerA, orgB, modelB, versionB));
      await expectHidden(service.listAnnexXIObligations(ownerA, orgA, modelA, versionA, docB));
      await expectHidden(service.updateAnnexXIObligation(editorB, orgA, modelA, versionA, "architecture_design", { status: "in_progress" }));
      await expectHidden(service.updateAnnexXIObligation(editorA, orgA, modelB, versionB, "architecture_design", { status: "in_progress" }));
      await expectHidden(service.updateAnnexXIObligation(ownerA, orgA, modelA, versionA, "architecture_design", { documentId: docB, status: "in_progress" }));

      const before = await service.listAnnexXIObligations(ownerA, orgA, modelA, versionA);
      const architecture = before.find((item) => item.key === "architecture_design");
      assert.equal(architecture?.status, "missing");
      assert.deepEqual(architecture?.blockers, ["claims_missing"]);

      await assert.rejects(service.updateAnnexXIObligation(reviewerA, orgA, modelA, versionA, "architecture_design", { documentId: docA, status: "in_progress" }), (error) => error instanceof WorkspaceAccessError && error.statusCode === 403);
      await assert.rejects(service.updateAnnexXIObligation(editorA, orgA, modelA, versionA, "architecture_design", { documentId: docA, status: "ready_for_review" }), (error) => error instanceof WorkspaceAccessError && error.statusCode === 409);

      const started = await service.updateAnnexXIObligation(editorA, orgA, modelA, versionA, "architecture_design", {
        documentId: docA,
        status: "in_progress",
        assigneeSubject: reviewerA,
        claimIds: ["claim-a"],
      });
      assert.equal(started.assigneeSubject, reviewerA);
      const linked = await service.listAnnexXIObligations(ownerA, orgA, modelA, versionA);
      const linkedArchitecture = linked.find((item) => item.key === "architecture_design");
      assert.equal(linkedArchitecture?.claimCount, 1);
      assert.equal(linkedArchitecture?.evidenceCount, 1);
      assert.deepEqual(linkedArchitecture?.blockers, ["evidence_unreviewed"]);
      await assert.rejects(service.updateAnnexXIObligation(editorA, orgA, modelA, versionA, "architecture_design", { documentId: docA, status: "ready_for_review" }), (error) => error instanceof WorkspaceAccessError && error.statusCode === 409 && error.message.includes("evidence_unreviewed"));

      await assert.rejects(service.updateAnnexXIObligation(editorA, orgA, modelA, versionA, "architecture_design", { assigneeSubject: editorB }), (error) => error instanceof WorkspaceAccessError && error.statusCode === 400 && error.message === "assignee_not_in_workspace");
      await assert.rejects(service.updateAnnexXIObligation(editorA, orgA, modelA, versionA, "architecture_design", { documentId: docA, claimIds: ["claim-b"] }), (error) => error instanceof WorkspaceAccessError && error.statusCode === 400 && error.message === "claim_not_found_in_document");
      await assert.rejects(service.updateAnnexXIObligation(ownerA, orgA, modelA, versionA, "architecture_design", { documentId: docA, claimIds: ["claim-a", "claim-b"] }), (error) => error instanceof WorkspaceAccessError && error.statusCode === 400 && error.message === "claim_not_found_in_document");

      await service.reviewEvidenceReference(reviewerA, orgA, modelA, versionA, evidenceA, "reviewed");
      const ready = await service.updateAnnexXIObligation(editorA, orgA, modelA, versionA, "architecture_design", { documentId: docA, status: "ready_for_review" });
      assert.equal(ready.status, "ready_for_review");
      const approved = await service.updateAnnexXIObligation(reviewerA, orgA, modelA, versionA, "architecture_design", { documentId: docA, status: "approved" });
      assert.equal(approved.status, "approved");

      const finalBoard = await service.listAnnexXIObligations(ownerA, orgA, modelA, versionA);
      const finalArchitecture = finalBoard.find((item) => item.key === "architecture_design");
      assert.equal(finalArchitecture?.status, "approved");
      assert.deepEqual(finalArchitecture?.blockers, []);
      assert.equal(finalArchitecture?.audit.length, 3);
      assert.ok(finalArchitecture?.audit.every((event) => event.action === "annex_xi_obligation_updated"));
      assert.equal(finalArchitecture?.audit.some((event) => event.actorSubject === editorB), false);

      const auditId = finalArchitecture!.audit[0]!.id;
      await assert.rejects(pool.query("UPDATE audit_events SET comment = 'rewritten' WHERE id = $1", [auditId]), /audit_events are append-only/);
    } finally {
      await pool.end();
    }
  });
});
