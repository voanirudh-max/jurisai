CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  actor_subject varchar(255) NOT NULL,
  action varchar(80) NOT NULL CHECK (length(trim(action)) BETWEEN 1 AND 80),
  entity_type varchar(80) NOT NULL CHECK (length(trim(entity_type)) BETWEEN 1 AND 80),
  entity_id uuid NOT NULL,
  from_status document_status,
  to_status document_status,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_events_org_entity_time_idx
  ON audit_events (organization_id, entity_id, occurred_at DESC);

CREATE FUNCTION prevent_audit_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events are append-only';
END;
$$;

CREATE TRIGGER audit_events_no_update_or_delete
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_event_mutation();
