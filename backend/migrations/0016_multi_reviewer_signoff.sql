CREATE TABLE review_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  target_type varchar(20) NOT NULL CHECK (target_type IN ('obligation','claim','draft_section')),
  target_id varchar(120) NOT NULL,
  assignee_subject varchar(255) NOT NULL,
  due_on date,
  status varchar(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_review','changes_requested','signed_off')),
  created_by_subject varchar(255) NOT NULL,
  updated_by_subject varchar(255) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, model_id, model_version_id) REFERENCES model_versions(organization_id,model_id,id) ON DELETE CASCADE,
  UNIQUE (organization_id,model_id,model_version_id,id)
);
CREATE INDEX review_tasks_assignee_queue_idx ON review_tasks(organization_id,assignee_subject,status,due_on);

CREATE TABLE review_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  document_id uuid NOT NULL,
  target_type varchar(20) NOT NULL CHECK (target_type IN ('obligation','claim','draft_section')),
  target_id varchar(120) NOT NULL,
  parent_comment_id uuid,
  body varchar(2000) NOT NULL CHECK (length(trim(body)) > 0),
  blocking boolean NOT NULL DEFAULT false,
  created_by_subject varchar(255) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolution_status varchar(12) NOT NULL DEFAULT 'open' CHECK (resolution_status IN ('open','resolved')),
  resolved_by_subject varchar(255),
  resolved_at timestamptz,
  UNIQUE (organization_id,model_id,model_version_id,id),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,model_id,model_version_id,document_id)
    REFERENCES document_versions(organization_id,model_id,model_version_id,id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id,parent_comment_id)
    REFERENCES review_comments(organization_id,id) ON DELETE CASCADE,
  CHECK ((resolution_status = 'open' AND resolved_by_subject IS NULL AND resolved_at IS NULL)
    OR (resolution_status = 'resolved' AND resolved_by_subject IS NOT NULL AND resolved_at IS NOT NULL))
);
CREATE INDEX review_comments_open_blocker_idx ON review_comments(organization_id,model_version_id,document_id) WHERE blocking AND resolution_status = 'open';

CREATE TABLE review_signoff_requirements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  role_key varchar(80) NOT NULL CHECK (role_key ~ '^[a-z][a-z0-9_-]{0,79}$'),
  required_count integer NOT NULL DEFAULT 1 CHECK (required_count BETWEEN 0 AND 20),
  configured_by_subject varchar(255) NOT NULL,
  configured_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,model_id,model_version_id,role_key),
  UNIQUE (organization_id,model_id,model_version_id,id,role_key),
  FOREIGN KEY (organization_id,model_id,model_version_id) REFERENCES model_versions(organization_id,model_id,id) ON DELETE CASCADE
);

CREATE TABLE review_signoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  requirement_id uuid NOT NULL,
  role_key varchar(80) NOT NULL,
  actor_subject varchar(255) NOT NULL,
  rationale varchar(2000) NOT NULL CHECK (length(trim(rationale)) > 0),
  signed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,model_id,model_version_id,actor_subject),
  FOREIGN KEY (organization_id,model_id,model_version_id,requirement_id,role_key)
    REFERENCES review_signoff_requirements(organization_id,model_id,model_version_id,id,role_key) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['review_tasks','review_comments','review_signoff_requirements','review_signoffs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id = %I.organization_id AND m.user_subject = app_user_subject()))', t || '_select_member', t, t);
  END LOOP;
END $$;

CREATE POLICY review_tasks_insert_editor ON review_tasks FOR INSERT WITH CHECK (created_by_subject=app_user_subject() AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id=review_tasks.organization_id AND m.user_subject=app_user_subject() AND m.role IN ('owner','editor')));
CREATE POLICY review_tasks_update_assignee_or_editor ON review_tasks FOR UPDATE USING (EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id=review_tasks.organization_id AND m.user_subject=app_user_subject() AND (m.role IN ('owner','editor') OR review_tasks.assignee_subject=app_user_subject()))) WITH CHECK (updated_by_subject=app_user_subject());
CREATE POLICY review_comments_insert_member ON review_comments FOR INSERT WITH CHECK (created_by_subject=app_user_subject() AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id=review_comments.organization_id AND m.user_subject=app_user_subject() AND m.role IN ('owner','editor','reviewer')));
CREATE POLICY review_comments_resolve_reviewer ON review_comments FOR UPDATE USING (EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id=review_comments.organization_id AND m.user_subject=app_user_subject() AND m.role IN ('owner','reviewer'))) WITH CHECK (resolution_status IN ('open','resolved') AND (resolved_by_subject IS NULL OR resolved_by_subject=app_user_subject()));
CREATE POLICY review_signoff_requirements_owner ON review_signoff_requirements FOR ALL USING (EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id=review_signoff_requirements.organization_id AND m.user_subject=app_user_subject() AND m.role='owner')) WITH CHECK (configured_by_subject=app_user_subject() AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id=review_signoff_requirements.organization_id AND m.user_subject=app_user_subject() AND m.role='owner'));
CREATE POLICY review_signoffs_insert_reviewer ON review_signoffs FOR INSERT WITH CHECK (actor_subject=app_user_subject() AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id=review_signoffs.organization_id AND m.user_subject=app_user_subject() AND m.role IN ('owner','reviewer')));
CREATE FUNCTION prevent_review_signoff_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'review sign-offs are append-only';
END;
$$;
CREATE TRIGGER review_signoffs_append_only BEFORE UPDATE OR DELETE ON review_signoffs FOR EACH ROW EXECUTE FUNCTION prevent_review_signoff_mutation();
