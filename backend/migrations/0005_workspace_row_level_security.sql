CREATE FUNCTION app_user_subject() RETURNS text
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.user_subject', true), '') $$;

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE models ENABLE ROW LEVEL SECURITY;
ALTER TABLE models FORCE ROW LEVEL SECURITY;
ALTER TABLE model_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE model_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;

CREATE POLICY organizations_select_member ON organizations
  FOR SELECT USING (
    created_by_subject = app_user_subject()
    OR EXISTS (
      SELECT 1 FROM organization_memberships membership
      WHERE membership.organization_id = organizations.id
        AND membership.user_subject = app_user_subject()
    )
  );
CREATE POLICY organizations_insert_creator ON organizations
  FOR INSERT WITH CHECK (created_by_subject = app_user_subject());
CREATE POLICY organizations_update_owner ON organizations
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM organization_memberships membership
      WHERE membership.organization_id = organizations.id
        AND membership.user_subject = app_user_subject() AND membership.role = 'owner')
  ) WITH CHECK (created_by_subject = app_user_subject() OR EXISTS (
    SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = organizations.id
      AND membership.user_subject = app_user_subject() AND membership.role = 'owner'
  ));
CREATE POLICY organizations_delete_owner ON organizations
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM organization_memberships membership
      WHERE membership.organization_id = organizations.id
        AND membership.user_subject = app_user_subject() AND membership.role = 'owner')
  );

CREATE POLICY memberships_select_self ON organization_memberships
  FOR SELECT USING (user_subject = app_user_subject());
CREATE POLICY memberships_insert_owner_setup ON organization_memberships
  FOR INSERT WITH CHECK (
    user_subject = app_user_subject()
    AND role = 'owner'
    AND EXISTS (SELECT 1 FROM organizations organization
      WHERE organization.id = organization_memberships.organization_id
        AND organization.created_by_subject = app_user_subject())
  );

CREATE POLICY models_select_member ON models
  FOR SELECT USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = models.organization_id AND membership.user_subject = app_user_subject()));
CREATE POLICY models_insert_editor ON models
  FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = models.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')));
CREATE POLICY models_update_editor ON models
  FOR UPDATE USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = models.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')))
  WITH CHECK (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = models.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')));
CREATE POLICY models_delete_owner ON models
  FOR DELETE USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = models.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role = 'owner'));

CREATE POLICY model_versions_select_member ON model_versions
  FOR SELECT USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = model_versions.organization_id AND membership.user_subject = app_user_subject()));
CREATE POLICY model_versions_insert_editor ON model_versions
  FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = model_versions.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')));
CREATE POLICY model_versions_update_editor ON model_versions
  FOR UPDATE USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = model_versions.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')))
  WITH CHECK (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = model_versions.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')));
CREATE POLICY model_versions_delete_owner ON model_versions
  FOR DELETE USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = model_versions.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role = 'owner'));

CREATE POLICY document_versions_select_member ON document_versions
  FOR SELECT USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = document_versions.organization_id AND membership.user_subject = app_user_subject()));
CREATE POLICY document_versions_insert_editor ON document_versions
  FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = document_versions.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')));
CREATE POLICY document_versions_update_reviewer ON document_versions
  FOR UPDATE USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = document_versions.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor', 'reviewer')))
  WITH CHECK (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = document_versions.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor', 'reviewer')));

CREATE POLICY audit_events_select_member ON audit_events
  FOR SELECT USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = audit_events.organization_id AND membership.user_subject = app_user_subject()));
CREATE POLICY audit_events_insert_actor ON audit_events
  FOR INSERT WITH CHECK (
    actor_subject = app_user_subject()
    AND EXISTS (SELECT 1 FROM organization_memberships membership
      WHERE membership.organization_id = audit_events.organization_id AND membership.user_subject = app_user_subject())
  );
