import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

const testDatabaseUrl = process.env.JURISAI_TEST_DATABASE_URL;
if (testDatabaseUrl) {
  const parsed = new URL(testDatabaseUrl);
  if (!["localhost", "127.0.0.1", "::1"].includes(parsed.hostname) || parsed.pathname !== "/jurisai_review_test") throw new Error("JURISAI_TEST_DATABASE_URL must point to the local jurisai_review_test database.");
  process.env.DATABASE_URL = testDatabaseUrl;
}

describe("evidence ingestion provenance persistence and tenant isolation", { skip: !testDatabaseUrl }, () => {
  it("reviews tenant-scoped extracted facts, builds sourced sections, and detects release provenance changes", async () => {
    const [{ pool }, service] = await Promise.all([import("../../db/index.js"), import("./service.js")]);
    const orgA = randomUUID(); const orgB = randomUUID();
    const modelA = randomUUID(); const modelB = randomUUID();
    const versionA = randomUUID(); const versionA2 = randomUUID(); const versionB = randomUUID();
    const evidenceA = randomUUID(); const fileA = randomUUID(); const factA = randomUUID();
    const evidenceA2 = randomUUID(); const fileA2 = randomUUID(); const factA2 = randomUUID();
    const ownerA = `ingest-owner-a-${randomUUID()}`; const reviewerA = `ingest-reviewer-a-${randomUUID()}`; const editorA = `ingest-editor-a-${randomUUID()}`; const ownerB = `ingest-owner-b-${randomUUID()}`;
    try {
      await pool.query(`INSERT INTO organizations (id,name,created_by_subject) VALUES ($1,'Ingest A',$2),($3,'Ingest B',$4)`, [orgA, ownerA, orgB, ownerB]);
      await pool.query(`INSERT INTO organization_memberships (organization_id,user_subject,role) VALUES ($1,$2,'owner'),($1,$3,'reviewer'),($1,$4,'editor'),($5,$6,'owner')`, [orgA, ownerA, reviewerA, editorA, orgB, ownerB]);
      await pool.query(`INSERT INTO models (id,organization_id,name,created_by_subject) VALUES ($1,$2,'Ingest model A',$3),($4,$5,'Ingest model B',$6)`, [modelA, orgA, ownerA, modelB, orgB, ownerB]);
      await pool.query(`INSERT INTO model_versions (id,organization_id,model_id,version_label,created_by_subject) VALUES ($1,$2,$3,'1.0',$4),($5,$2,$3,'2.0',$4),($6,$7,$8,'1.0',$9)`, [versionA, orgA, modelA, ownerA, versionA2, versionB, orgB, modelB, ownerB]);
      await pool.query(`INSERT INTO evidence_items (id,organization_id,model_id,model_version_id,source_name,source_location,created_by_subject) VALUES ($1,$2,$3,$4,'Model facts','line 1',$5),($6,$2,$3,$7,'Model facts v2','line 1',$5)`, [evidenceA, orgA, modelA, versionA, ownerA, evidenceA2, versionA2]);
      await pool.query(`INSERT INTO evidence_files (id,organization_id,model_id,model_version_id,evidence_id,file_name,mime_type,byte_size,sha256,storage_key,uploaded_by_subject) VALUES ($1,$2,$3,$4,$5,'model.md','text/plain',30,repeat('a',64),$6,$7)`, [fileA, orgA, modelA, versionA, evidenceA, `${orgA}/${evidenceA}/${fileA}`, ownerA]);
      await pool.query(`INSERT INTO evidence_files (id,organization_id,model_id,model_version_id,evidence_id,file_name,mime_type,byte_size,sha256,storage_key,uploaded_by_subject) VALUES ($1,$2,$3,$4,$5,'model-v2.md','text/plain',30,repeat('b',64),$6,$7)`, [fileA2, orgA, modelA, versionA2, evidenceA2, `${orgA}/${evidenceA2}/${fileA2}`, ownerA]);
      await pool.query(`INSERT INTO evidence_extracted_facts (id,organization_id,model_id,model_version_id,evidence_id,file_id,passage,source_offset,end_offset,line_number,obligation_key,confidence_permille) VALUES ($1,$2,$3,$4,$5,$6,'Architecture uses a decoder-only transformer with 48 layers.',0,58,1,'architecture_design',800),($7,$2,$3,$8,$9,$10,'Architecture uses a decoder-only transformer with 64 layers.',0,58,1,'architecture_design',800)`, [factA, orgA, modelA, versionA, evidenceA, fileA, factA2, versionA2, evidenceA2, fileA2]);

      await assert.rejects(service.listEvidenceDrafting(ownerB, orgA, modelA, versionA), /workspace_not_found/);
      await assert.rejects(service.reviewExtractedFact(ownerB, orgA, modelA, versionA, factA, "accepted"), /workspace_not_found/);
      await assert.rejects(service.generateEvidenceDraftSections(ownerB, orgA, modelA, versionA), /workspace_not_found/);
      await assert.rejects(service.reviewExtractedFact(ownerA, orgA, modelB, versionB, factA, "accepted"), /model_not_found/);

      await assert.rejects(service.reviewExtractedFact(editorA, orgA, modelA, versionA, factA, "accepted"), /fact_review_role_required/);
      await service.reviewExtractedFact(reviewerA, orgA, modelA, versionA, factA, "accepted");
      const generated = await service.generateEvidenceDraftSections(ownerA, orgA, modelA, versionA);
      assert.equal(generated.sections.length, 1);
      assert.deepEqual(generated.sections[0]?.sourceFactIds, [factA]);
      const current = await service.listEvidenceDrafting(ownerA, orgA, modelA, versionA);
      assert.equal(current.sections[0]?.content, "Architecture uses a decoder-only transformer with 48 layers.");
      assert.equal(current.facts[0]?.fileName, "model.md");
      assert.equal(current.facts[0]?.sha256, "a".repeat(64));
      assert.equal(current.facts[0]?.reviewStatus, "accepted");
      assert.ok(current.warnings.find((item) => item.obligationKey === "architecture_design")?.warning === null);
      assert.ok(current.warnings.some((item) => item.obligationKey === "training_validation_data" && item.warning));
      const audit = await pool.query(`SELECT action FROM audit_events WHERE organization_id=$1 AND entity_id IN ($2,$3) ORDER BY occurred_at`, [orgA, factA, versionA]);
      assert.ok(audit.rows.some((row) => row.action === "evidence.fact_accepted"));
      assert.ok(audit.rows.some((row) => row.action === "evidence.draft_sections_generated"));
      assert.equal((await pool.query(`SELECT count(*)::int AS count FROM evidence_draft_section_sources WHERE organization_id=$1`, [orgA])).rows[0]?.count, 1);
      assert.equal((await pool.query(`SELECT count(*)::int AS count FROM evidence_draft_sections WHERE organization_id=$1`, [orgB])).rows[0]?.count, 0);

      await service.reviewExtractedFact(reviewerA, orgA, modelA, versionA2, factA2, "accepted");
      await service.generateEvidenceDraftSections(ownerA, orgA, modelA, versionA2);
      const nextRelease = await service.listEvidenceDrafting(ownerA, orgA, modelA, versionA2);
      const { compareDraftProvenance } = await import("./evidence-ingestion.js");
      const diff = compareDraftProvenance(current.sections, nextRelease.sections);
      assert.equal(diff.length, 1);
      assert.equal(diff[0]?.obligationKey, "architecture_design");
      assert.equal(diff[0]?.contentChanged, true);
    } finally {
      await pool.query("DELETE FROM organizations WHERE id = ANY($1::uuid[])", [[orgA, orgB]]);
      await pool.end();
    }
  });
});
