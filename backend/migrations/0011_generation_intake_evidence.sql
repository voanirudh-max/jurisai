ALTER TABLE evidence_items
  ADD COLUMN source_type varchar(32) NOT NULL DEFAULT 'manual_reference'
    CHECK (source_type IN ('manual_reference', 'generation_intake')),
  ADD COLUMN source_value text,
  ADD CONSTRAINT evidence_items_source_value_length
    CHECK (source_value IS NULL OR length(source_value) <= 12000),
  ADD CONSTRAINT evidence_items_source_type_value
    CHECK ((source_type = 'manual_reference' AND source_value IS NULL)
      OR (source_type = 'generation_intake' AND source_value IS NOT NULL));

CREATE OR REPLACE FUNCTION prevent_evidence_reference_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.model_id IS DISTINCT FROM OLD.model_id
    OR NEW.model_version_id IS DISTINCT FROM OLD.model_version_id
    OR NEW.source_name IS DISTINCT FROM OLD.source_name
    OR NEW.source_location IS DISTINCT FROM OLD.source_location
    OR NEW.source_type IS DISTINCT FROM OLD.source_type
    OR NEW.source_value IS DISTINCT FROM OLD.source_value
    OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'evidence reference metadata is immutable';
  END IF;
  RETURN NEW;
END;
$$;
