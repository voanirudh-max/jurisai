ALTER TABLE evidence_files
  ADD COLUMN purged_by_subject varchar(255),
  ADD COLUMN purged_at timestamptz,
  ADD CONSTRAINT evidence_files_purge_state_check CHECK (
    (purged_at IS NULL AND purged_by_subject IS NULL)
    OR (purged_at IS NOT NULL AND purged_by_subject IS NOT NULL AND deleted_at IS NOT NULL)
  );

CREATE TABLE organization_retention_policies (
  organization_id uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  evidence_retention_days integer NOT NULL DEFAULT 30 CHECK (evidence_retention_days BETWEEN 1 AND 3650),
  updated_by_subject varchar(255) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE organization_retention_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_retention_policies FORCE ROW LEVEL SECURITY;
CREATE POLICY organization_retention_select_member ON organization_retention_policies
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = organization_retention_policies.organization_id
      AND membership.user_subject = app_user_subject()
  ));
CREATE POLICY organization_retention_insert_owner ON organization_retention_policies
  FOR INSERT WITH CHECK (updated_by_subject = app_user_subject() AND EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = organization_retention_policies.organization_id
      AND membership.user_subject = app_user_subject() AND membership.role = 'owner'
  ));
CREATE POLICY organization_retention_update_owner ON organization_retention_policies
  FOR UPDATE USING (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = organization_retention_policies.organization_id
      AND membership.user_subject = app_user_subject() AND membership.role = 'owner'
  )) WITH CHECK (updated_by_subject = app_user_subject() AND EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = organization_retention_policies.organization_id
      AND membership.user_subject = app_user_subject() AND membership.role = 'owner'
  ));

DROP POLICY evidence_files_delete_editor ON evidence_files;
CREATE POLICY evidence_files_delete_editor ON evidence_files
  FOR UPDATE USING (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_files.organization_id
      AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')
  )) WITH CHECK (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_files.organization_id
      AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')
      AND (evidence_files.purged_at IS NULL OR membership.role = 'owner')
  ));

CREATE OR REPLACE FUNCTION prevent_evidence_file_metadata_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.model_id IS DISTINCT FROM OLD.model_id
    OR NEW.model_version_id IS DISTINCT FROM OLD.model_version_id
    OR NEW.evidence_id IS DISTINCT FROM OLD.evidence_id
    OR NEW.file_name IS DISTINCT FROM OLD.file_name
    OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
    OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
    OR NEW.sha256 IS DISTINCT FROM OLD.sha256
    OR NEW.storage_key IS DISTINCT FROM OLD.storage_key
    OR NEW.uploaded_by_subject IS DISTINCT FROM OLD.uploaded_by_subject
    OR NEW.uploaded_at IS DISTINCT FROM OLD.uploaded_at THEN
    RAISE EXCEPTION 'evidence file metadata is immutable';
  END IF;

  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    IF OLD.deleted_at IS NOT NULL OR NEW.deleted_at IS NULL
      OR NEW.deleted_by_subject IS DISTINCT FROM app_user_subject() THEN
      RAISE EXCEPTION 'invalid evidence file delete transition';
    END IF;
  ELSIF NEW.deleted_by_subject IS DISTINCT FROM OLD.deleted_by_subject THEN
    RAISE EXCEPTION 'evidence file delete metadata is immutable';
  END IF;

  IF NEW.purged_at IS DISTINCT FROM OLD.purged_at THEN
    IF OLD.deleted_at IS NULL OR OLD.purged_at IS NOT NULL OR NEW.purged_at IS NULL
      OR NEW.purged_by_subject IS DISTINCT FROM app_user_subject() THEN
      RAISE EXCEPTION 'invalid evidence file purge transition';
    END IF;
  ELSIF NEW.purged_by_subject IS DISTINCT FROM OLD.purged_by_subject THEN
    RAISE EXCEPTION 'evidence file purge metadata is immutable';
  END IF;

  RETURN NEW;
END;
$$;
