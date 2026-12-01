BEGIN;

DO $$
DECLARE
  subject_a text := 'rls-check-a-' || gen_random_uuid()::text;
  subject_b text := 'rls-check-b-' || gen_random_uuid()::text;
  organization_a uuid;
  organization_b uuid;
  model_a uuid;
  model_b uuid;
  model_version_a uuid;
  model_version_b uuid;
  document_a uuid;
  document_b uuid;
  audit_a uuid;
  audit_b uuid;
  row_count integer;
  error_message text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Check requires a database role that does not bypass row-level security';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('organizations', 'organization_memberships', 'models', 'model_versions', 'document_versions', 'audit_events')
      AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)
  ) THEN
    RAISE EXCEPTION 'One or more tenant tables do not have forced row-level security';
  END IF;

  PERFORM set_config('app.user_subject', subject_a, true);
  INSERT INTO organizations (name, created_by_subject)
    VALUES ('RLS check A', subject_a) RETURNING id INTO organization_a;
  INSERT INTO organization_memberships (organization_id, user_subject, role)
    VALUES (organization_a, subject_a, 'owner');
  INSERT INTO models (organization_id, name, created_by_subject)
    VALUES (organization_a, 'RLS model A', subject_a) RETURNING id INTO model_a;
  INSERT INTO model_versions (organization_id, model_id, version_label, created_by_subject)
    VALUES (organization_a, model_a, 'rls-check-a', subject_a) RETURNING id INTO model_version_a;
  INSERT INTO document_versions (organization_id, model_id, model_version_id, document_type, version_number, content, created_by_subject)
    VALUES (organization_a, model_a, model_version_a, 'annex_xi', 1, '{"source":"fixture-a"}', subject_a)
    RETURNING id INTO document_a;
  INSERT INTO audit_events (organization_id, actor_subject, action, entity_type, entity_id, to_status)
    VALUES (organization_a, subject_a, 'rls_check_created', 'document_version', document_a, 'draft')
    RETURNING id INTO audit_a;

  PERFORM set_config('app.user_subject', subject_b, true);
  INSERT INTO organizations (name, created_by_subject)
    VALUES ('RLS check B', subject_b) RETURNING id INTO organization_b;
  INSERT INTO organization_memberships (organization_id, user_subject, role)
    VALUES (organization_b, subject_b, 'owner');
  INSERT INTO models (organization_id, name, created_by_subject)
    VALUES (organization_b, 'RLS model B', subject_b) RETURNING id INTO model_b;
  INSERT INTO model_versions (organization_id, model_id, version_label, created_by_subject)
    VALUES (organization_b, model_b, 'rls-check-b', subject_b) RETURNING id INTO model_version_b;
  INSERT INTO document_versions (organization_id, model_id, model_version_id, document_type, version_number, content, created_by_subject)
    VALUES (organization_b, model_b, model_version_b, 'annex_xi', 1, '{"source":"fixture-b"}', subject_b)
    RETURNING id INTO document_b;
  INSERT INTO audit_events (organization_id, actor_subject, action, entity_type, entity_id, to_status)
    VALUES (organization_b, subject_b, 'rls_check_created', 'document_version', document_b, 'draft')
    RETURNING id INTO audit_b;

  PERFORM set_config('app.user_subject', subject_a, true);
  SELECT count(*) INTO row_count FROM organizations WHERE id = organization_a;
  IF row_count <> 1 THEN RAISE EXCEPTION 'User A cannot read its own workspace'; END IF;
  SELECT count(*) INTO row_count FROM organizations WHERE id = organization_b;
  IF row_count <> 0 THEN RAISE EXCEPTION 'User A can read user B workspace'; END IF;
  SELECT count(*) INTO row_count FROM models WHERE id = model_b;
  IF row_count <> 0 THEN RAISE EXCEPTION 'User A can read user B model'; END IF;
  SELECT count(*) INTO row_count FROM document_versions WHERE id = document_b;
  IF row_count <> 0 THEN RAISE EXCEPTION 'User A can read user B document'; END IF;
  SELECT count(*) INTO row_count FROM audit_events WHERE id = audit_b;
  IF row_count <> 0 THEN RAISE EXCEPTION 'User A can read user B audit event'; END IF;

  BEGIN
    INSERT INTO models (organization_id, name, created_by_subject)
      VALUES (organization_b, 'forbidden cross-tenant write', subject_a);
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Cross-tenant model insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    UPDATE document_versions SET content = '{"tampered":true}' WHERE id = document_a;
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Document content update unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS error_message = MESSAGE_TEXT;
    IF error_message <> 'document version content is immutable; create a new version' THEN
      RAISE;
    END IF;
  END;

  UPDATE audit_events SET action = 'tampered' WHERE id = audit_a;
  GET DIAGNOSTICS row_count = ROW_COUNT;
  IF row_count <> 0 THEN RAISE EXCEPTION 'Audit event update unexpectedly succeeded'; END IF;
  DELETE FROM audit_events WHERE id = audit_a;
  GET DIAGNOSTICS row_count = ROW_COUNT;
  IF row_count <> 0 THEN RAISE EXCEPTION 'Audit event delete unexpectedly succeeded'; END IF;

  PERFORM set_config('app.user_subject', '', true);
  SELECT count(*) INTO row_count FROM organizations;
  IF row_count <> 0 THEN RAISE EXCEPTION 'Tenant rows are visible without a user context'; END IF;
END;
$$;

ROLLBACK;
