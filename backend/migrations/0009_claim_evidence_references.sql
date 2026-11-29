CREATE TYPE evidence_review_status AS ENUM ('unreviewed', 'reviewed', 'conflicting');

ALTER TABLE document_versions
  ADD CONSTRAINT document_versions_org_model_version_id_unique
  UNIQUE (organization_id, model_id, model_version_id, id);

CREATE TABLE evidence_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  source_name varchar(200) NOT NULL CHECK (length(trim(source_name)) BETWEEN 1 AND 200),
  source_location varchar(240) NOT NULL CHECK (length(trim(source_location)) BETWEEN 1 AND 240),
  review_status evidence_review_status NOT NULL DEFAULT 'unreviewed',
  created_by_subject varchar(255) NOT NULL,
  reviewed_by_subject varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  UNIQUE (organization_id, model_id, model_version_id, id),
  FOREIGN KEY (organization_id, model_id, model_version_id)
    REFERENCES model_versions (organization_id, model_id, id) ON DELETE CASCADE,
  CHECK ((review_status = 'unreviewed' AND reviewed_by_subject IS NULL AND reviewed_at IS NULL)
    OR (review_status <> 'unreviewed' AND reviewed_by_subject IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE INDEX evidence_items_model_version_idx
  ON evidence_items (organization_id, model_id, model_version_id, created_at DESC);

CREATE TABLE document_claims (
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  document_id uuid NOT NULL,
  claim_id varchar(120) NOT NULL CHECK (length(trim(claim_id)) BETWEEN 1 AND 120 AND claim_id ~ '^[A-Za-z0-9._:-]+$'),
  claim_text varchar(2000) NOT NULL CHECK (length(trim(claim_text)) BETWEEN 1 AND 2000),
  section varchar(160) NOT NULL CHECK (length(trim(section)) BETWEEN 1 AND 160),
  rule_citation varchar(180),
  rule_version varchar(80),
  created_by_subject varchar(255) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, claim_id),
  UNIQUE (organization_id, model_id, model_version_id, document_id, claim_id),
  FOREIGN KEY (organization_id, model_id, model_version_id, document_id)
    REFERENCES document_versions (organization_id, model_id, model_version_id, id) ON DELETE CASCADE
);

ALTER TABLE document_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_claims FORCE ROW LEVEL SECURITY;

CREATE POLICY document_claims_select_member ON document_claims
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = document_claims.organization_id
      AND membership.user_subject = app_user_subject()
  ));
CREATE POLICY document_claims_insert_editor ON document_claims
  FOR INSERT WITH CHECK (
    created_by_subject = app_user_subject() AND EXISTS (
      SELECT 1 FROM organization_memberships membership
      WHERE membership.organization_id = document_claims.organization_id
        AND membership.user_subject = app_user_subject()
        AND membership.role IN ('owner', 'editor')
    )
  );
CREATE POLICY document_claims_delete_owner ON document_claims
  FOR DELETE USING (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = document_claims.organization_id
      AND membership.user_subject = app_user_subject() AND membership.role = 'owner'
  ));

CREATE FUNCTION prevent_document_claim_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'document claims are append-only';
END;
$$;

CREATE TRIGGER document_claims_no_update_or_delete
  BEFORE UPDATE ON document_claims
  FOR EACH ROW EXECUTE FUNCTION prevent_document_claim_mutation();

CREATE TABLE document_claim_evidence (
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  document_id uuid NOT NULL,
  claim_id varchar(120) NOT NULL CHECK (length(trim(claim_id)) BETWEEN 1 AND 120 AND claim_id ~ '^[A-Za-z0-9._:-]+$'),
  evidence_id uuid NOT NULL,
  linked_by_subject varchar(255) NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, claim_id, evidence_id),
  FOREIGN KEY (organization_id, model_id, model_version_id, document_id, claim_id)
    REFERENCES document_claims (organization_id, model_id, model_version_id, document_id, claim_id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, model_id, model_version_id, evidence_id)
    REFERENCES evidence_items (organization_id, model_id, model_version_id, id) ON DELETE CASCADE
);

CREATE INDEX document_claim_evidence_lookup_idx
  ON document_claim_evidence (organization_id, document_id, claim_id);

ALTER TABLE evidence_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_items FORCE ROW LEVEL SECURITY;
ALTER TABLE document_claim_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_claim_evidence FORCE ROW LEVEL SECURITY;

CREATE POLICY evidence_items_select_member ON evidence_items
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_items.organization_id
      AND membership.user_subject = app_user_subject()
  ));
CREATE POLICY evidence_items_insert_editor ON evidence_items
  FOR INSERT WITH CHECK (
    created_by_subject = app_user_subject() AND EXISTS (
      SELECT 1 FROM organization_memberships membership
      WHERE membership.organization_id = evidence_items.organization_id
        AND membership.user_subject = app_user_subject()
        AND membership.role IN ('owner', 'editor')
    )
  );
CREATE POLICY evidence_items_update_reviewer ON evidence_items
  FOR UPDATE USING (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_items.organization_id
      AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'reviewer')
  )) WITH CHECK (reviewed_by_subject = app_user_subject() OR review_status = 'unreviewed');
CREATE POLICY evidence_items_delete_owner ON evidence_items
  FOR DELETE USING (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_items.organization_id
      AND membership.user_subject = app_user_subject() AND membership.role = 'owner'
  ));

CREATE FUNCTION prevent_evidence_reference_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.model_id IS DISTINCT FROM OLD.model_id
    OR NEW.model_version_id IS DISTINCT FROM OLD.model_version_id
    OR NEW.source_name IS DISTINCT FROM OLD.source_name
    OR NEW.source_location IS DISTINCT FROM OLD.source_location
    OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'evidence reference metadata is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER evidence_items_metadata_immutable
  BEFORE UPDATE ON evidence_items
  FOR EACH ROW EXECUTE FUNCTION prevent_evidence_reference_mutation();

CREATE POLICY document_claim_evidence_select_member ON document_claim_evidence
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = document_claim_evidence.organization_id
      AND membership.user_subject = app_user_subject()
  ));
CREATE POLICY document_claim_evidence_insert_editor ON document_claim_evidence
  FOR INSERT WITH CHECK (
    linked_by_subject = app_user_subject() AND EXISTS (
      SELECT 1 FROM organization_memberships membership
      WHERE membership.organization_id = document_claim_evidence.organization_id
        AND membership.user_subject = app_user_subject()
        AND membership.role IN ('owner', 'editor')
    )
  );
CREATE POLICY document_claim_evidence_delete_owner ON document_claim_evidence
  FOR DELETE USING (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = document_claim_evidence.organization_id
      AND membership.user_subject = app_user_subject() AND membership.role = 'owner'
  ));

CREATE FUNCTION prevent_claim_evidence_link_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'claim evidence links are append-only';
END;
$$;

CREATE TRIGGER claim_evidence_links_no_update_or_delete
  BEFORE UPDATE ON document_claim_evidence
  FOR EACH ROW EXECUTE FUNCTION prevent_claim_evidence_link_mutation();
