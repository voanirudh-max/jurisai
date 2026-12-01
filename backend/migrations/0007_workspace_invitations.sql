CREATE FUNCTION app_user_email() RETURNS text
LANGUAGE sql STABLE
AS $$ SELECT nullif(lower(current_setting('app.user_email', true)), '') $$;

CREATE TABLE workspace_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  email_normalized varchar(320) NOT NULL,
  role organization_role NOT NULL CHECK (role IN ('editor', 'reviewer', 'viewer')),
  token_hash char(64) NOT NULL UNIQUE,
  invited_by_subject varchar(255) NOT NULL,
  accepted_by_subject varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  CHECK ((accepted_at IS NULL) = (accepted_by_subject IS NULL))
);

CREATE UNIQUE INDEX workspace_invitations_active_email_unique
  ON workspace_invitations (organization_id, email_normalized)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
CREATE INDEX workspace_invitations_email_idx
  ON workspace_invitations (email_normalized, expires_at);

ALTER TABLE workspace_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_invitations FORCE ROW LEVEL SECURITY;

CREATE POLICY workspace_invitations_select_owner_or_invitee ON workspace_invitations
  FOR SELECT USING (
    email_normalized = app_user_email()
    OR invited_by_subject = app_user_subject()
  );
CREATE POLICY workspace_invitations_insert_owner ON workspace_invitations
  FOR INSERT WITH CHECK (
    invited_by_subject = app_user_subject()
    AND role IN ('editor', 'reviewer', 'viewer')
    AND EXISTS (
      SELECT 1 FROM organizations organization
      WHERE organization.id = workspace_invitations.organization_id
        AND organization.created_by_subject = app_user_subject()
    )
  );
CREATE POLICY workspace_invitations_update_owner_or_invitee ON workspace_invitations
  FOR UPDATE USING (
    email_normalized = app_user_email()
    OR invited_by_subject = app_user_subject()
  ) WITH CHECK (
    (email_normalized = app_user_email()
      AND accepted_by_subject = app_user_subject()
      AND accepted_at IS NOT NULL
      AND revoked_at IS NULL)
    OR invited_by_subject = app_user_subject()
  );

CREATE POLICY memberships_insert_accepted_invitation ON organization_memberships
  FOR INSERT WITH CHECK (
    user_subject = app_user_subject()
    AND role IN ('editor', 'reviewer', 'viewer')
    AND EXISTS (
      SELECT 1 FROM workspace_invitations invitation
      WHERE invitation.organization_id = organization_memberships.organization_id
        AND invitation.accepted_by_subject = app_user_subject()
        AND invitation.email_normalized = app_user_email()
        AND invitation.role = organization_memberships.role
        AND invitation.accepted_at IS NOT NULL
        AND invitation.expires_at > now()
        AND invitation.revoked_at IS NULL
    )
  );

CREATE FUNCTION protect_workspace_invitation_identity() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id <> OLD.id
    OR NEW.organization_id <> OLD.organization_id
    OR NEW.email_normalized <> OLD.email_normalized
    OR NEW.role <> OLD.role
    OR NEW.token_hash <> OLD.token_hash
    OR NEW.invited_by_subject <> OLD.invited_by_subject
    OR NEW.created_at <> OLD.created_at
    OR NEW.expires_at <> OLD.expires_at THEN
    RAISE EXCEPTION 'invitation identity fields are immutable';
  END IF;
  IF OLD.accepted_at IS NOT NULL AND (NEW.accepted_at IS DISTINCT FROM OLD.accepted_at OR NEW.accepted_by_subject IS DISTINCT FROM OLD.accepted_by_subject) THEN
    RAISE EXCEPTION 'accepted invitations cannot be changed';
  END IF;
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'revoked invitations cannot be changed';
  END IF;
  IF NEW.accepted_at IS DISTINCT FROM OLD.accepted_at OR NEW.accepted_by_subject IS DISTINCT FROM OLD.accepted_by_subject THEN
    IF NEW.accepted_at IS NULL OR NEW.accepted_by_subject <> app_user_subject()
      OR NEW.email_normalized <> app_user_email() OR NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'only the invited verified identity can accept';
    END IF;
  END IF;
  IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at AND NEW.revoked_at IS NOT NULL
    AND NEW.invited_by_subject <> app_user_subject() THEN
    RAISE EXCEPTION 'only the workspace owner can revoke this invitation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workspace_invitation_identity_immutable
  BEFORE UPDATE ON workspace_invitations
  FOR EACH ROW EXECUTE FUNCTION protect_workspace_invitation_identity();
