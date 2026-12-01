import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

const testDatabaseUrl = process.env.JURISAI_TEST_DATABASE_URL;
if (testDatabaseUrl) {
  const parsed = new URL(testDatabaseUrl);
  if (!["localhost", "127.0.0.1", "::1"].includes(parsed.hostname) || parsed.pathname !== "/jurisai_review_test") throw new Error("JURISAI_TEST_DATABASE_URL must point to the local jurisai_review_test database.");
  process.env.DATABASE_URL = testDatabaseUrl;
}

describe("private evidence file persistence and audit", { skip: !testDatabaseUrl }, () => {
  it("uploads, downloads with checksum verification, isolates tenants and roles, and records append-only audit events", async () => {
    const storageRoot = await mkdtemp(join(tmpdir(), "jurisai-evidence-integration-"));
    process.env.EVIDENCE_STORAGE_ROOT = storageRoot;
    const [{ pool }, service, { WorkspaceAccessError }] = await Promise.all([
      import("../../db/index.js"),
      import("./service.js"),
      import("./review-policy.js"),
    ]);
    const orgA = randomUUID(); const orgB = randomUUID();
    const modelA = randomUUID(); const modelB = randomUUID();
    const versionA = randomUUID(); const versionB = randomUUID();
    const evidenceA = randomUUID(); const evidenceB = randomUUID();
    const ownerA = `file-owner-a-${randomUUID()}`; const editorA = `file-editor-a-${randomUUID()}`; const viewerA = `file-viewer-a-${randomUUID()}`;
    const ownerB = `file-owner-b-${randomUUID()}`; const editorB = `file-editor-b-${randomUUID()}`;
    const bytes = Buffer.from("%PDF-1.7\nSynthetic private evidence\n");
    try {
      await pool.query(`INSERT INTO organizations (id, name, created_by_subject) VALUES ($1,'File Org A',$2),($3,'File Org B',$4)`, [orgA, ownerA, orgB, ownerB]);
      await pool.query(`INSERT INTO organization_memberships (organization_id,user_subject,role) VALUES ($1,$2,'owner'),($1,$3,'editor'),($1,$4,'viewer'),($5,$6,'owner'),($5,$7,'editor')`, [orgA, ownerA, editorA, viewerA, orgB, ownerB, editorB]);
      await pool.query(`INSERT INTO models (id,organization_id,name,created_by_subject) VALUES ($1,$2,'File model A',$3),($4,$5,'File model B',$6)`, [modelA, orgA, ownerA, modelB, orgB, ownerB]);
      await pool.query(`INSERT INTO model_versions (id,organization_id,model_id,version_label,created_by_subject) VALUES ($1,$2,$3,'1.0',$4),($5,$6,$7,'1.0',$8)`, [versionA, orgA, modelA, ownerA, versionB, orgB, modelB, ownerB]);
      await pool.query(`INSERT INTO evidence_items (id,organization_id,model_id,model_version_id,source_name,source_location,created_by_subject) VALUES ($1,$2,$3,$4,'Evidence A','Test',$5),($6,$7,$8,$9,'Evidence B','Test',$10)`, [evidenceA, orgA, modelA, versionA, ownerA, evidenceB, orgB, modelB, versionB, ownerB]);

      const file = await service.uploadEvidenceFile(editorA, orgA, modelA, versionA, evidenceA, { fileName: "proof.pdf", mimeType: "application/pdf", bytes });
      assert.equal(file.sha256, createHash("sha256").update(bytes).digest("hex"));
      assert.equal(file.byteSize, bytes.length);
      const downloaded = await service.downloadEvidenceFile(viewerA, orgA, modelA, versionA, evidenceA, file.id);
      assert.deepEqual(downloaded.bytes, bytes);
      await assert.rejects(service.downloadEvidenceFile(ownerB, orgA, modelA, versionA, evidenceA, file.id), (error) => error instanceof WorkspaceAccessError && error.statusCode === 404);
      await assert.rejects(service.uploadEvidenceFile(editorB, orgB, modelB, versionB, evidenceA, { fileName: "proof.pdf", mimeType: "application/pdf", bytes }), (error) => error instanceof WorkspaceAccessError && error.statusCode === 404);
      await assert.rejects(service.downloadEvidenceFile(ownerA, orgA, modelA, versionA, evidenceB, file.id), (error) => error instanceof WorkspaceAccessError && error.statusCode === 404);
      await assert.rejects(service.uploadEvidenceFile(viewerA, orgA, modelA, versionA, evidenceA, { fileName: "proof.pdf", mimeType: "application/pdf", bytes }), (error) => error instanceof WorkspaceAccessError && error.statusCode === 403);
      await assert.rejects(service.deleteEvidenceFile(viewerA, orgA, modelA, versionA, evidenceA, file.id), (error) => error instanceof WorkspaceAccessError && error.statusCode === 403);

      assert.equal((await service.getOrganizationRetention(ownerA, orgA)).evidenceRetentionDays, 30);
      assert.equal((await service.updateOrganizationRetention(ownerA, orgA, 180)).evidenceRetentionDays, 180);
      await assert.rejects(service.updateOrganizationRetention(editorA, orgA, 90), (error) => error instanceof WorkspaceAccessError && error.statusCode === 403);
      await assert.rejects(service.getOrganizationRetention(ownerB, orgA), (error) => error instanceof WorkspaceAccessError && error.statusCode === 404);
      await assert.rejects(service.updateOrganizationRetention(ownerA, orgA, 0), (error) => error instanceof WorkspaceAccessError && error.statusCode === 400);

      const listed = await service.listModelVersionEvidence(ownerA, orgA, modelA, versionA);
      assert.equal(listed.find((item) => item.id === evidenceA)?.files?.[0]?.sha256, file.sha256);
      const audit = await pool.query("SELECT action, actor_subject FROM audit_events WHERE organization_id = $1 AND entity_id = $2 ORDER BY occurred_at", [orgA, file.id]);
      assert.deepEqual(audit.rows.map((row) => row.action), ["evidence.file_uploaded", "evidence.file_downloaded"]);
      assert.equal(audit.rows.some((row) => row.actor_subject === ownerB), false);
      const auditId = (await pool.query("SELECT id FROM audit_events WHERE organization_id = $1 AND entity_id = $2 AND action = 'evidence.file_uploaded'", [orgA, file.id])).rows[0].id;
      await assert.rejects(pool.query("UPDATE audit_events SET comment = 'rewrite' WHERE id = $1", [auditId]), /audit_events are append-only/);

      const deleted = await service.deleteEvidenceFile(editorA, orgA, modelA, versionA, evidenceA, file.id);
      assert.ok(deleted.deletedAt);
      assert.equal(deleted.purgeAfter.getTime() - deleted.deletedAt.getTime(), 180 * 24 * 60 * 60 * 1000);
      await assert.rejects(service.downloadEvidenceFile(ownerA, orgA, modelA, versionA, evidenceA, file.id), (error) => error instanceof WorkspaceAccessError && error.statusCode === 404);
      const deletedFiles = await service.listDeletedEvidenceFiles(ownerA, orgA);
      assert.equal(deletedFiles.length, 1);
      assert.equal(deletedFiles[0]?.id, file.id);
      assert.equal(deletedFiles[0]?.purgeAfter?.getTime(), deleted.purgeAfter.getTime());
      await assert.rejects(service.listDeletedEvidenceFiles(editorA, orgA), (error) => error instanceof WorkspaceAccessError && error.statusCode === 403);
      await assert.rejects(service.listDeletedEvidenceFiles(ownerB, orgA), (error) => error instanceof WorkspaceAccessError && error.statusCode === 404);
      const finalAudit = await pool.query("SELECT action FROM audit_events WHERE organization_id = $1 AND entity_id = $2 ORDER BY occurred_at", [orgA, file.id]);
      assert.deepEqual(finalAudit.rows.map((row) => row.action), ["evidence.file_uploaded", "evidence.file_downloaded", "evidence.file_deleted"]);
      await assert.rejects(service.purgeEvidenceFile(editorA, orgA, file.id), (error) => error instanceof WorkspaceAccessError && error.statusCode === 403);
      await assert.rejects(service.purgeEvidenceFile(ownerB, orgA, file.id), (error) => error instanceof WorkspaceAccessError && error.statusCode === 404);
      await assert.rejects(service.purgeEvidenceFile(ownerA, orgA, file.id), (error) => error instanceof WorkspaceAccessError && error.statusCode === 409);
      const purged = await service.purgeEvidenceFile(ownerA, orgA, file.id, new Date(deleted.purgeAfter.getTime() + 1));
      assert.equal(purged.alreadyPurged, false);
      assert.ok(purged.purgedAt);
      assert.equal((await service.purgeEvidenceFile(ownerA, orgA, file.id, new Date(deleted.purgeAfter.getTime() + 1))).alreadyPurged, true);
      assert.equal((await service.listDeletedEvidenceFiles(ownerA, orgA)).length, 0);
      const purgedAudit = await pool.query("SELECT action FROM audit_events WHERE organization_id = $1 AND entity_id = $2 ORDER BY occurred_at", [orgA, file.id]);
      assert.deepEqual(purgedAudit.rows.map((row) => row.action), ["evidence.file_uploaded", "evidence.file_downloaded", "evidence.file_deleted", "evidence.file_purged"]);
      const retentionAudit = await pool.query("SELECT action, comment FROM audit_events WHERE organization_id = $1 AND entity_type = 'organization_retention_policy'", [orgA]);
      assert.equal(retentionAudit.rows[0]?.action, "organization.retention_updated");
      assert.deepEqual(JSON.parse(retentionAudit.rows[0]!.comment), { evidenceRetentionDays: 180 });
    } finally {
      await pool.end();
      await rm(storageRoot, { recursive: true, force: true });
    }
  });
});
