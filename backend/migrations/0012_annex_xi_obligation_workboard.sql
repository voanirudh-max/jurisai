CREATE TYPE obligation_status AS ENUM ('missing', 'in_progress', 'ready_for_review', 'approved');

CREATE TABLE workspace_obligations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  obligation_key varchar(80) NOT NULL,
  status obligation_status NOT NULL DEFAULT 'missing',
  assignee_subject varchar(255),
  updated_by_subject varchar(255) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workspace_obligations_scope_key_unique UNIQUE (organization_id, model_id, model_version_id, obligation_key),
  CONSTRAINT workspace_obligations_scope_id_unique UNIQUE (organization_id, model_id, model_version_id, id),
  CONSTRAINT workspace_obligations_version_fk FOREIGN KEY (organization_id, model_id, model_version_id)
    REFERENCES model_versions (organization_id, model_id, id) ON DELETE CASCADE,
  CONSTRAINT workspace_obligations_assignee_membership_fk FOREIGN KEY (organization_id, assignee_subject)
    REFERENCES organization_memberships (organization_id, user_subject)
);

CREATE TABLE obligation_claim_links (
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  obligation_id uuid NOT NULL,
  document_id uuid NOT NULL,
  claim_id varchar(120) NOT NULL,
  linked_by_subject varchar(255) NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (obligation_id, document_id, claim_id),
  CONSTRAINT obligation_claim_links_obligation_fk FOREIGN KEY (organization_id, model_id, model_version_id, obligation_id)
    REFERENCES workspace_obligations (organization_id, model_id, model_version_id, id) ON DELETE CASCADE,
  CONSTRAINT obligation_claim_links_claim_fk FOREIGN KEY (organization_id, model_id, model_version_id, document_id, claim_id)
    REFERENCES document_claims (organization_id, model_id, model_version_id, document_id, claim_id) ON DELETE CASCADE
);

CREATE FUNCTION seed_workspace_obligations_for_model_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO workspace_obligations (organization_id, model_id, model_version_id, obligation_key, updated_by_subject)
  SELECT NEW.organization_id, NEW.model_id, NEW.id, catalog.obligation_key, NEW.created_by_subject
  FROM (VALUES
    ('model_overview'),
    ('architecture_design'),
    ('training_validation_data'),
    ('evaluation_testing'),
    ('risk_management'),
    ('cybersecurity'),
    ('compute_training'),
    ('energy_consumption')
  ) AS catalog(obligation_key);
  RETURN NEW;
END;
$$;

CREATE TRIGGER model_versions_seed_annex_xi_obligations
  AFTER INSERT ON model_versions
  FOR EACH ROW EXECUTE FUNCTION seed_workspace_obligations_for_model_version();

CREATE FUNCTION prevent_workspace_obligation_identity_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.model_id IS DISTINCT FROM OLD.model_id
    OR NEW.model_version_id IS DISTINCT FROM OLD.model_version_id
    OR NEW.obligation_key IS DISTINCT FROM OLD.obligation_key THEN
    RAISE EXCEPTION 'workspace obligation identity is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER workspace_obligations_identity_immutable
  BEFORE UPDATE ON workspace_obligations
  FOR EACH ROW EXECUTE FUNCTION prevent_workspace_obligation_identity_mutation();

-- Annex XI Part I point 1 work items are initialized for every existing model version.
INSERT INTO workspace_obligations (organization_id, model_id, model_version_id, obligation_key, updated_by_subject)
SELECT mv.organization_id, mv.model_id, mv.id, catalog.obligation_key, mv.created_by_subject
FROM model_versions mv
CROSS JOIN (VALUES
  ('model_overview'),
  ('architecture_design'),
  ('training_validation_data'),
  ('evaluation_testing'),
  ('risk_management'),
  ('cybersecurity'),
  ('compute_training'),
  ('energy_consumption')
) AS catalog(obligation_key);

ALTER TABLE workspace_obligations ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_obligations FORCE ROW LEVEL SECURITY;
ALTER TABLE obligation_claim_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE obligation_claim_links FORCE ROW LEVEL SECURITY;

CREATE POLICY workspace_obligations_select_member ON workspace_obligations
  FOR SELECT USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = workspace_obligations.organization_id
      AND membership.user_subject = app_user_subject()));
CREATE POLICY workspace_obligations_insert_editor ON workspace_obligations
  FOR INSERT WITH CHECK (updated_by_subject = app_user_subject() AND EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = workspace_obligations.organization_id
      AND membership.user_subject = app_user_subject() AND membership.role IN ('owner', 'editor')));
CREATE POLICY workspace_obligations_update_member ON workspace_obligations
  FOR UPDATE USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = workspace_obligations.organization_id
      AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor', 'reviewer')))
  WITH CHECK (updated_by_subject = app_user_subject() AND EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = workspace_obligations.organization_id
      AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor', 'reviewer')));

CREATE POLICY obligation_claim_links_select_member ON obligation_claim_links
  FOR SELECT USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = obligation_claim_links.organization_id
      AND membership.user_subject = app_user_subject()));
CREATE POLICY obligation_claim_links_insert_editor ON obligation_claim_links
  FOR INSERT WITH CHECK (linked_by_subject = app_user_subject() AND EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = obligation_claim_links.organization_id
      AND membership.user_subject = app_user_subject() AND membership.role IN ('owner', 'editor')));
CREATE POLICY obligation_claim_links_delete_editor ON obligation_claim_links
  FOR DELETE USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = obligation_claim_links.organization_id
      AND membership.user_subject = app_user_subject() AND membership.role IN ('owner', 'editor')));
