import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

const testDatabaseUrl = process.env.JURISAI_TEST_DATABASE_URL;
const localSecret = "local-dev-integration-secret-0123456789";
if (testDatabaseUrl) {
  const parsed = new URL(testDatabaseUrl);
  if (!["localhost", "127.0.0.1", "::1"].includes(parsed.hostname) || parsed.pathname !== "/jurisai_review_test") throw new Error("JURISAI_TEST_DATABASE_URL must point to local jurisai_review_test.");
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.LOCAL_DEV_AUTH = "true";
  process.env.LOCAL_DEV_AUTH_SECRET = localSecret;
}

describe("local development authenticated workspace API", { skip: !testDatabaseUrl }, () => {
  it("reads and mutates seeded workspace data, uploads/downloads files, transitions review, and enforces roles and tenant scope", async () => {
    const [{ Pool }, { seedLocalDevData }, { buildApp }, { pool }] = await Promise.all([
      import("pg"), import("../dev/seed-local-dev.js"), import("../app.js"), import("../db/index.js"),
    ]);
    const seedPool = new Pool({ connectionString: testDatabaseUrl, max: 1 });
    const fixture = await seedLocalDevData(seedPool);
    await seedPool.end();
    const app = buildApp();
    await app.ready();
    const base = `/v1/workspaces/${fixture.organizationId}/models/${fixture.modelId}/versions/${fixture.modelVersionId}`;
    type InjectedResponse = { statusCode: number; payload: string; rawPayload: Buffer; json<T = unknown>(): T };
    const request = (role: "owner" | "editor" | "reviewer" | "viewer", path: string, options: { method?: "GET" | "POST" | "PATCH" | "DELETE"; payload?: string | Buffer | Record<string, unknown>; headers?: Record<string, string> } = {}) => app.inject({
      method: (options.method as "GET" | "POST" | "PATCH" | "DELETE") ?? "GET",
      url: path,
      headers: {
        "x-jurisai-local-dev-secret": localSecret,
        "x-jurisai-local-dev-subject": `local-dev-${role}`,
        ...(options.headers ?? {}),
      },
      ...(options.payload !== undefined ? { payload: options.payload } : {}),
    } as never) as Promise<InjectedResponse>;
    try {
      const workspaces = await request("editor", "/v1/workspaces");
      assert.equal(workspaces.statusCode, 200);
      assert.ok(workspaces.json<Array<{ id: string }>>().some((workspace) => workspace.id === fixture.organizationId));
      const unauthorized = await app.inject({ method: "GET", url: "/v1/workspaces" } as never) as InjectedResponse;
      assert.equal(unauthorized.statusCode, 401);

      const obligation = await request("editor", `${base}/annex-xi-obligations/evaluation_testing`, {
        method: "PATCH", payload: { status: "in_progress" },
      });
      assert.equal(obligation.statusCode, 200, obligation.payload);
      assert.equal(obligation.json<{ status: string }>().status, "in_progress");
      const viewerUpdate = await request("viewer", `${base}/annex-xi-obligations/evaluation_testing`, {
        method: "PATCH", payload: { status: "missing" },
      });
      assert.equal(viewerUpdate.statusCode, 403);
      const foreignTenant = await request("owner", `/v1/workspaces/${randomUUID()}/models`);
      assert.equal(foreignTenant.statusCode, 404);

      const uploadBytes = Buffer.from("%PDF-1.7\nLocal auth integration fixture\n");
      const boundary = `----jurisai-${randomUUID()}`;
      const multipart = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="local-proof.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
        uploadBytes,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const uploadPath = `${base}/evidence/${fixture.evidenceId}/files`;
      const uploaded = await request("editor", uploadPath, { method: "POST", payload: multipart, headers: { "content-type": `multipart/form-data; boundary=${boundary}` } });
      assert.equal(uploaded.statusCode, 201, uploaded.payload);
      const file = uploaded.json<{ id: string }>();
      const downloaded = await request("reviewer", `${uploadPath}/${file.id}`);
      assert.equal(downloaded.statusCode, 200, downloaded.payload);
      assert.deepEqual(downloaded.rawPayload, uploadBytes);
      const deniedUpload = await request("viewer", uploadPath, { method: "POST", payload: multipart, headers: { "content-type": `multipart/form-data; boundary=${boundary}` } });
      assert.equal(deniedUpload.statusCode, 403);

      const claimId = `local-auth-${randomUUID()}`;
      const createdDocument = await request("editor", `${base}/documents`, {
        method: "POST",
        payload: { documentType: "annex_xi", content: { markdown: "Local auth review test", evidenceMap: { claims: [{ id: claimId, text: "Local auth integration test claim", section: "2. Architecture" }] } }, generationMetadata: {} },
      });
      assert.equal(createdDocument.statusCode, 201, createdDocument.payload);
      const documentId = createdDocument.json<{ id: string }>().id;
      const link = await request("editor", `${base}/documents/${documentId}/claims/${claimId}/evidence`, { method: "POST", payload: { evidenceId: fixture.evidenceId } });
      assert.equal(link.statusCode, 201, link.payload);
      const submitted = await request("editor", `${base}/documents/${documentId}/transitions`, { method: "POST", payload: { action: "submit_for_review" } });
      assert.equal(submitted.statusCode, 200, submitted.payload);
      const approved = await request("reviewer", `${base}/documents/${documentId}/transitions`, { method: "POST", payload: { action: "approve", comment: "Local PostgreSQL integration review passed." } });
      assert.equal(approved.statusCode, 200, approved.payload);
      assert.equal(approved.json<{ status: string }>().status, "approved");

      const releaseArtifacts = await request("owner", `${base}/release-artifacts`);
      assert.equal(releaseArtifacts.statusCode, 200, releaseArtifacts.payload);
      const release = releaseArtifacts.json<{ current: { obligations: Array<{ key: string; status: string }>; documents: Array<{ evidence: Array<{ evidenceId: string; files: Array<Record<string, unknown>> }>; audit: Array<{ action: string; comment: string | null }> }> }; previous: unknown }>();
      assert.ok(release.current.obligations.some((item) => item.key === "evaluation_testing" && item.status === "in_progress"));
      assert.equal(release.previous, null);
      assert.ok(release.current.documents[0]?.audit.some((event) => event.action === "approve" && event.comment === "Local PostgreSQL integration review passed."));
      const linkedFile = release.current.documents[0]?.evidence.find((item) => item.evidenceId === fixture.evidenceId)?.files[0];
      assert.equal(linkedFile?.fileName, "local-proof.pdf");
      assert.equal(typeof linkedFile?.sha256, "string");
      assert.equal(typeof linkedFile?.uploadedBySubject, "string");
      assert.equal("storageKey" in (linkedFile ?? {}), false);
      const crossTenantArtifacts = await request("owner", `/v1/workspaces/${randomUUID()}/models/${fixture.modelId}/versions/${fixture.modelVersionId}/release-artifacts`);
      assert.equal(crossTenantArtifacts.statusCode, 404);
    } finally {
      await app.close();
      await pool.end();
    }
  });
});
