CREATE TABLE evidence_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  evidence_id uuid NOT NULL,
  file_name varchar(200) NOT NULL CHECK (length(trim(file_name)) BETWEEN 1 AND 200 AND file_name !~ '[/\\\\]' AND file_name !~ '[[:cntrl:]]'),
  mime_type varchar(127) NOT NULL CHECK (mime_type IN ('application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  sha256 varchar(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  storage_key varchar(200) NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}$'),
  uploaded_by_subject varchar(255) NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  deleted_by_subject varchar(255),
  deleted_at timestamptz,
  UNIQUE (organization_id, model_id, model_version_id, evidence_id, id),
  FOREIGN KEY (organization_id, model_id, model_version_id, evidence_id)
    REFERENCES evidence_items (organization_id, model_id, model_version_id, id) ON DELETE CASCADE,
  CHECK ((deleted_at IS NULL AND deleted_by_subject IS NULL)
    OR (deleted_at IS NOT NULL AND deleted_by_subject IS NOT NULL))
);

CREATE INDEX evidence_files_evidence_active_idx
  ON evidence_files (organization_id, model_id, model_version_id, evidence_id, uploaded_at DESC)
  WHERE deleted_at IS NULL;

CREATE FUNCTION prevent_evidence_file_metadata_mutation() RETURNS trigger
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
    OR NEW.uploaded_at IS DISTINCT FROM OLD.uploaded_at
    OR OLD.deleted_at IS NOT NULL
    OR NEW.deleted_at IS NULL
    OR NEW.deleted_by_subject IS DISTINCT FROM current_setting('app.user_subject', true) THEN
    RAISE EXCEPTION 'evidence file metadata is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER evidence_files_metadata_immutable
  BEFORE UPDATE ON evidence_files
  FOR EACH ROW EXECUTE FUNCTION prevent_evidence_file_metadata_mutation();

ALTER TABLE evidence_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_files FORCE ROW LEVEL SECURITY;

CREATE POLICY evidence_files_select_member ON evidence_files
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_files.organization_id
      AND membership.user_subject = app_user_subject()
  ));
CREATE POLICY evidence_files_insert_editor ON evidence_files
  FOR INSERT WITH CHECK (
    uploaded_by_subject = app_user_subject() AND EXISTS (
      SELECT 1 FROM organization_memberships membership
      WHERE membership.organization_id = evidence_files.organization_id
        AND membership.user_subject = app_user_subject()
        AND membership.role IN ('owner', 'editor')
    )
  );
CREATE POLICY evidence_files_delete_editor ON evidence_files
  FOR UPDATE USING (deleted_at IS NULL AND EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_files.organization_id
      AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')
  )) WITH CHECK (
    deleted_by_subject = app_user_subject() AND deleted_at IS NOT NULL AND EXISTS (
      SELECT 1 FROM organization_memberships membership
      WHERE membership.organization_id = evidence_files.organization_id
        AND membership.user_subject = app_user_subject()
        AND membership.role IN ('owner', 'editor')
    )
  );
