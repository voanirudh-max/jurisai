ALTER TYPE document_type ADD VALUE IF NOT EXISTS 'annex_xii';
ALTER TYPE document_type ADD VALUE IF NOT EXISTS 'annex_iv';

ALTER TABLE model_versions
  ADD COLUMN template_pack_id varchar(80);

ALTER TABLE workspace_obligations
  ADD COLUMN section_label varchar(200),
  ADD COLUMN title varchar(200),
  ADD COLUMN description varchar(1200);

CREATE OR REPLACE FUNCTION seed_workspace_obligations_for_model_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Ordinary model versions keep the established Annex XI workboard defaults.
  -- Template packs install their own source-cited obligation catalog instead.
  IF NEW.template_pack_id IS NULL THEN
    INSERT INTO workspace_obligations (organization_id, model_id, model_version_id, obligation_key, updated_by_subject)
    SELECT NEW.organization_id, NEW.model_id, NEW.id, catalog.obligation_key, NEW.created_by_subject
    FROM (VALUES
      ('model_overview'), ('architecture_design'), ('training_validation_data'),
      ('evaluation_testing'), ('risk_management'), ('cybersecurity'),
      ('compute_training'), ('energy_consumption')
    ) AS catalog(obligation_key);
  END IF;
  RETURN NEW;
END;
$$;
