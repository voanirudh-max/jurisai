import type { PoolClient } from "pg";

// This pre-release 0007 checksum was applied locally before the migration file
// was normalized. Never accept it unless the complete invitation/RLS footprint
// still matches the checked-in migration.
const LEGACY_MIGRATION_CHECKSUMS: Record<string, string> = {
  "0007_workspace_invitations": "f6381096dcc325658035e09d50aac82c8dd2bff0563a4c553413ba72da0c6d67",
};

export async function isCompatibleLegacyMigrationChecksum(
  client: Pick<PoolClient, "query">,
  migrationId: string,
  appliedChecksum: string,
) {
  if (LEGACY_MIGRATION_CHECKSUMS[migrationId] !== appliedChecksum.trim()) return false;
  const result = await client.query<{ compatible: boolean }>(`SELECT
    to_regclass('public.workspace_invitations') IS NOT NULL
    AND to_regprocedure('public.app_user_email()') IS NOT NULL
    AND to_regprocedure('public.protect_workspace_invitation_identity()') IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM pg_class
      WHERE oid = to_regclass('public.workspace_invitations')
        AND relrowsecurity AND relforcerowsecurity
    )
    AND (SELECT count(*) = 3 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'workspace_invitations'
        AND policyname IN (
          'workspace_invitations_select_owner_or_invitee',
          'workspace_invitations_insert_owner',
          'workspace_invitations_update_owner_or_invitee'
        ))
    AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='organization_memberships' AND policyname='memberships_insert_accepted_invitation')
    AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('public.workspace_invitations') AND tgname='workspace_invitation_identity_immutable' AND NOT tgisinternal)
    AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='workspace_invitations' AND indexname='workspace_invitations_active_email_unique')
    AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='workspace_invitations' AND indexname='workspace_invitations_email_idx')
    AND (SELECT count(*) = 5 FROM pg_constraint WHERE conrelid=to_regclass('public.workspace_invitations')
      AND conname IN ('workspace_invitations_pkey','workspace_invitations_token_hash_key','workspace_invitations_check','workspace_invitations_role_check','workspace_invitations_organization_id_fkey'))
    AS compatible`);
  return result.rows[0]?.compatible === true;
}
