import "dotenv/config";
import { Pool } from "pg";
import { assertLocalDevAuthSafe } from "../auth/local-dev.js";

export const LOCAL_DEV_FIXTURE = {
  organizationId: "10000000-0000-4000-8000-000000000001",
  modelId: "20000000-0000-4000-8000-000000000001",
  modelVersionId: "30000000-0000-4000-8000-000000000001",
  documentId: "40000000-0000-4000-8000-000000000001",
  evidenceId: "50000000-0000-4000-8000-000000000001",
  owner: "local-dev-owner",
  editor: "local-dev-editor",
  reviewer: "local-dev-reviewer",
  viewer: "local-dev-viewer",
} as const;

export async function seedLocalDevData(pool: Pool) {
  const fixture = LOCAL_DEV_FIXTURE;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`INSERT INTO organizations (id,name,created_by_subject) VALUES ($1,'JurisAI Local Development',$2)
      ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name`, [fixture.organizationId, fixture.owner]);
    await client.query(`INSERT INTO organization_memberships (organization_id,user_subject,role) VALUES
      ($1,$2,'owner'),($1,$3,'editor'),($1,$4,'reviewer'),($1,$5,'viewer')
      ON CONFLICT (organization_id,user_subject) DO UPDATE SET role=EXCLUDED.role`,
    [fixture.organizationId, fixture.owner, fixture.editor, fixture.reviewer, fixture.viewer]);
    await client.query(`INSERT INTO models (id,organization_id,name,provider_name,created_by_subject) VALUES
      ($1,$2,'Local Foundation Model','JurisAI demo provider',$3)
      ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, provider_name=EXCLUDED.provider_name`, [fixture.modelId, fixture.organizationId, fixture.owner]);
    await client.query(`INSERT INTO model_versions (id,organization_id,model_id,version_label,created_by_subject) VALUES
      ($1,$2,$3,'1.0-local',$4) ON CONFLICT (id) DO NOTHING`, [fixture.modelVersionId, fixture.organizationId, fixture.modelId, fixture.owner]);
    await client.query(`INSERT INTO workspace_obligations (organization_id,model_id,model_version_id,obligation_key,updated_by_subject)
      SELECT $1,$2,$3,key,$4 FROM unnest(ARRAY['model_overview','architecture_design','training_validation_data','evaluation_testing','risk_management','cybersecurity','compute_training','energy_consumption']) AS obligations(key)
      ON CONFLICT (organization_id,model_id,model_version_id,obligation_key) DO NOTHING`, [fixture.organizationId, fixture.modelId, fixture.modelVersionId, fixture.owner]);
    const evidenceMap = {
      extraction: "local_seed_fixture",
      claims: [{ id: "local-architecture", text: "The sample model uses a decoder-only transformer architecture.", section: "2. Architecture", origin: "draft_candidate" }],
    };
    await client.query(`INSERT INTO document_versions (id,organization_id,model_id,model_version_id,document_type,version_number,status,content,created_by_subject)
      VALUES ($1,$2,$3,$4,'annex_xi',1,'draft',$5::jsonb,$6) ON CONFLICT (id) DO NOTHING`, [
      fixture.documentId, fixture.organizationId, fixture.modelId, fixture.modelVersionId,
      JSON.stringify({ markdown: "## 2. Architecture\nThe sample model uses a decoder-only transformer architecture.", evidenceMap }), fixture.editor,
    ]);
    await client.query(`INSERT INTO document_claims (organization_id,model_id,model_version_id,document_id,claim_id,claim_text,origin,section,created_by_subject)
      VALUES ($1,$2,$3,$4,'local-architecture','The sample model uses a decoder-only transformer architecture.','draft_candidate','2. Architecture',$5)
      ON CONFLICT (document_id,claim_id) DO NOTHING`, [fixture.organizationId, fixture.modelId, fixture.modelVersionId, fixture.documentId, fixture.editor]);
    await client.query(`INSERT INTO evidence_items (id,organization_id,model_id,model_version_id,source_name,source_location,review_status,created_by_subject,reviewed_by_subject,reviewed_at)
      VALUES ($1,$2,$3,$4,'Local architecture note','Sample evidence · section 2','reviewed',$5,$6,now())
      ON CONFLICT (id) DO NOTHING`, [fixture.evidenceId, fixture.organizationId, fixture.modelId, fixture.modelVersionId, fixture.editor, fixture.reviewer]);
    await client.query(`INSERT INTO document_claim_evidence (organization_id,model_id,model_version_id,document_id,claim_id,evidence_id,linked_by_subject)
      VALUES ($1,$2,$3,$4,'local-architecture',$5,$6) ON CONFLICT DO NOTHING`, [fixture.organizationId, fixture.modelId, fixture.modelVersionId, fixture.documentId, fixture.evidenceId, fixture.editor]);
    await client.query(`INSERT INTO obligation_claim_links (organization_id,model_id,model_version_id,obligation_id,document_id,claim_id,linked_by_subject)
      SELECT $1,$2,$3,id,$4,'local-architecture',$5 FROM workspace_obligations WHERE organization_id=$1 AND model_id=$2 AND model_version_id=$3 AND obligation_key='architecture_design'
      ON CONFLICT DO NOTHING`, [fixture.organizationId, fixture.modelId, fixture.modelVersionId, fixture.documentId, fixture.editor]);
    await client.query("COMMIT");
    return fixture;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

if (process.argv[1]?.endsWith("seed-local-dev.ts")) {
  assertLocalDevAuthSafe();
  if (process.env.LOCAL_DEV_AUTH !== "true") throw new Error("Set LOCAL_DEV_AUTH=true before running seed:dev.");
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required.");
  const host = new URL(databaseUrl).hostname;
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) throw new Error("Refusing to seed a non-local database.");
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await seedLocalDevData(pool);
    console.info("Seeded local JurisAI owner/editor/reviewer/viewer and Annex XI workspace.");
  } finally {
    await pool.end();
  }
}
