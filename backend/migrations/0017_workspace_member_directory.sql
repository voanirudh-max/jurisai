-- Member rosters are visible only after the API has verified the requester is
-- a member and set this transaction-local organization scope.
CREATE POLICY memberships_select_workspace_directory ON organization_memberships
  FOR SELECT USING (
    user_subject = app_user_subject()
    OR organization_id::text = nullif(current_setting('app.workspace_member_read_organization', true), '')
  );
