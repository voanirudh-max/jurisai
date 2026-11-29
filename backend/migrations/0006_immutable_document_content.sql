CREATE FUNCTION prevent_document_content_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.model_id IS DISTINCT FROM OLD.model_id
    OR NEW.model_version_id IS DISTINCT FROM OLD.model_version_id
    OR NEW.document_type IS DISTINCT FROM OLD.document_type
    OR NEW.version_number IS DISTINCT FROM OLD.version_number
    OR NEW.content IS DISTINCT FROM OLD.content
    OR NEW.generation_metadata IS DISTINCT FROM OLD.generation_metadata
    OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'document version content is immutable; create a new version';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER document_versions_content_immutable
  BEFORE UPDATE ON document_versions
  FOR EACH ROW EXECUTE FUNCTION prevent_document_content_mutation();
