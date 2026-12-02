import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

const testDatabaseUrl = process.env.JURISAI_TEST_DATABASE_URL;
const localSecret = "local-demo-pack-integration-secret-012345";
if (testDatabaseUrl) {
  const parsed = new URL(testDatabaseUrl);
  if (!["localhost", "127.0.0.1", "::1"].includes(parsed.hostname) || parsed.pathname !== "/jurisai_review_test") throw new Error("JURISAI_TEST_DATABASE_URL must point to local jurisai_review_test.");
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.LOCAL_DEV_AUTH = "true";
  process.env.LOCAL_DEV_AUTH_SECRET = localSecret;
  process.env.EVIDENCE_STORAGE_DRIVER = "local";
}

describe("persistent compliance demo pack API", { skip: !testDatabaseUrl }, () => {
  it("creates all three tenant-scoped packs with source facts, private files, open GPAI gap thread, and quorum requirements", async () => {
    const storageRoot = await mkdtemp(join(tmpdir(), "jurisai-demo-packs-"));
    process.env.EVIDENCE_STORAGE_ROOT = storageRoot;
    const [{ Pool }, { seedLocalDevData }, { buildApp }, { pool, withUserContext }, schema, { eq }] = await Promise.all([
      import("pg"), import("../../dev/seed-local-dev.js"), import("../../app.js"), import("../../db/index.js"), import("../../db/schema.js"), import("drizzle-orm"),
    ]);
    const seedPool = new Pool({ connectionString: testDatabaseUrl, max: 1 });
    await seedLocalDevData(seedPool);
    await seedPool.end();
    const app = buildApp();
    await app.ready();
    const created: Array<{ id: string; modelId: string; modelVersionId: string; documentId: string; packId: string }> = [];
    try {
      for (const packId of ["gpai-annex-xi", "annex-xii-downstream", "annex-iv-high-risk"]) {
        const response = await app.inject({ method: "POST", url: "/v1/workspaces/demo-packs", remoteAddress: "127.0.0.1", headers: { "x-jurisai-local-dev-secret": localSecret, "x-jurisai-local-dev-subject": "local-dev-owner" }, payload: { packId } });
        assert.equal(response.statusCode, 201, response.payload);
        created.push(response.json());
      }
      const viewerResponse = await app.inject({ method: "GET", url: "/v1/workspaces", remoteAddress: "127.0.0.1", headers: { "x-jurisai-local-dev-secret": localSecret, "x-jurisai-local-dev-subject": "local-dev-viewer" } });
      const outsiderWorkspaces = viewerResponse.json<Array<{ id: string }>>();
      assert.equal(created.some((pack) => outsiderWorkspaces.some((item) => item.id === pack.id)), false);

      const ownerRequest = await app.inject({ method: "GET", url: "/v1/workspaces", remoteAddress: "127.0.0.1", headers: { "x-jurisai-local-dev-secret": localSecret, "x-jurisai-local-dev-subject": "local-dev-owner" } });
      assert.equal(ownerRequest.statusCode, 200);
      for (const pack of created) {
        const listed = ownerRequest.json<Array<{ id: string }>>();
        assert.ok(listed.some((workspace) => workspace.id === pack.id));
        const collabResponse = await app.inject({ method: "GET", url: `/v1/workspaces/${pack.id}/models/${pack.modelId}/versions/${pack.modelVersionId}/release-artifacts`, remoteAddress: "127.0.0.1", headers: { "x-jurisai-local-dev-secret": localSecret, "x-jurisai-local-dev-subject": "local-dev-owner" } });
        assert.equal(collabResponse.statusCode, 200, collabResponse.payload);
        const snapshot = collabResponse.json<{ current: { documents: Array<{ id: string; documentType: string; evidence: Array<{ files: Array<{ fileName: string; sha256: string; storageKey?: string }> }> }>; obligations: Array<{ key: string; section: string; blockers: string[] }>; evidenceDrafting: { facts: Array<{ fileName: string; sourceOffset: number; reviewStatus: string }> } } }>().current;
        assert.equal(snapshot.documents[0]?.id, pack.documentId);
        assert.ok(snapshot.documents[0]!.evidence.some((item) => item.files.some((file) => file.sha256.length === 64 && !file.storageKey)));
        assert.ok(snapshot.evidenceDrafting.facts.some((fact) => fact.sourceOffset >= 0 && fact.reviewStatus === "pending"));
        assert.ok(snapshot.obligations.every((item) => item.section.length > 0));
        assert.ok(JSON.stringify(snapshot).includes(pack.packId === "annex-xii-downstream" ? "Annex XII" : pack.packId === "annex-iv-high-risk" ? "Annex IV" : "Annex XI"));
        if (pack.packId === "gpai-annex-xi") {
          const gap = snapshot.obligations.find((item) => item.key === "bias_detection_methodology");
          assert.ok(gap);
          assert.ok(gap.blockers.includes("claims_missing"));
          const collaboration = await app.inject({ method: "GET", url: `/v1/workspaces/${pack.id}/models/${pack.modelId}/versions/${pack.modelVersionId}/review-collaboration?documentId=${pack.documentId}`, remoteAddress: "127.0.0.1", headers: { "x-jurisai-local-dev-secret": localSecret, "x-jurisai-local-dev-subject": "local-dev-owner" } });
          assert.equal(collaboration.statusCode, 200);
          const data = collaboration.json<{ comments: Array<{ blocking: boolean; resolutionStatus: string }>; requirements: Array<{ roleKey: string; requiredCount: number }> }>();
          assert.ok(data.comments.some((comment) => comment.blocking && comment.resolutionStatus === "open"));
          assert.deepEqual(data.requirements.map((item) => item.roleKey).sort(), ["legal", "technical"]);
        }
      }
      const hidden = await app.inject({ method: "GET", url: `/v1/workspaces/${created[0]!.id}/models`, remoteAddress: "127.0.0.1", headers: { "x-jurisai-local-dev-secret": localSecret, "x-jurisai-local-dev-subject": "local-dev-viewer" } });
      assert.equal(hidden.statusCode, 404);
    } finally {
      for (const pack of created) await withUserContext("local-dev-owner", (tx) => tx.delete(schema.organizations).where(eq(schema.organizations.id, pack.id)));
      await app.close();
      await pool.end();
      await rm(storageRoot, { recursive: true, force: true });
    }
  });
});
