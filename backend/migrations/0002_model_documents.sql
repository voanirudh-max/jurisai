CREATE TYPE document_type AS ENUM ('annex_xi', 'model_card', 'risk_assessment');
CREATE TYPE document_status AS ENUM ('draft', 'in_review', 'approved', 'superseded');

ALTER TABLE model_versions
  ADD CONSTRAINT model_versions_org_model_id_unique UNIQUE (organization_id, model_id, id);

CREATE TABLE document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  document_type document_type NOT NULL,
  version_number integer NOT NULL CHECK (version_number > 0),
  status document_status NOT NULL DEFAULT 'draft',
  content jsonb NOT NULL,
  generation_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by_subject varchar(255) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, model_id, model_version_id, document_type, version_number),
  FOREIGN KEY (organization_id, model_id)
    REFERENCES models (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, model_id, model_version_id)
    REFERENCES model_versions (organization_id, model_id, id) ON DELETE CASCADE
);

CREATE INDEX document_versions_scope_created_idx
  ON document_versions (organization_id, model_id, model_version_id, document_type, created_at DESC);
