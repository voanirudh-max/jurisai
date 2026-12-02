# Database migrations and Cognito/S3 wiring

## Migrations

1. Confirm the target database is the approved `ap-south-1` RDS PostgreSQL instance and take a pre-deploy snapshot.
2. Verify the migration image contains the repository's `backend/migrations/` files and the application role can run DDL only through the migration task.
3. Run the one-off task command `node dist/db/migrate.js`; the runner takes a PostgreSQL advisory lock, validates checksums, and applies unapplied migrations in order.
4. Verify migration IDs and checksums without printing database credentials:

   ```sql
   SELECT migration_id, applied_at
   FROM schema_migrations
   ORDER BY migration_id;
   ```

5. Confirm all 17 migrations from `0001` through `0017_workspace_member_directory` are present, then deploy the API service. Stop on a checksum mismatch; do not edit old migration records or SQL to force the runner through.

For a local rehearsal, use a newly created throwaway database and `DATABASE_URL=<throwaway-url> npm run db:migrate` in `backend/`. Drop only that throwaway database after recording the result.

## Cognito

- Create the user pool and app client in `ap-south-1`, with authorization-code flow/PKCE and exact deployed callback/logout URLs.
- Put `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` in the API task environment. Configure Next.js `AUTH_COGNITO_ISSUER`, `AUTH_COGNITO_ID`, `AUTH_COGNITO_DOMAIN`, and `AUTH_SECRET` as server-only settings.
- Keep the `LOCAL_DEV_AUTH` switch off in production. The backend refuses production startup unless Cognito and S3 configuration are valid.
- Verify the browser session exchanges into a server-side API access token; verify invitation acceptance sends a matching verified Cognito ID token. Never log JWTs or session cookies.

## S3 evidence storage

- Set `EVIDENCE_STORAGE_DRIVER=s3`, `EVIDENCE_S3_BUCKET`, and `AWS_REGION=ap-south-1` on the API task. The AWS SDK default credential chain uses the ECS task role; no access keys are configured.
- Keep the bucket private and enable versioning, default encryption, TLS-only access, and all Block Public Access flags. The adapter sends `ServerSideEncryption=AES256` on every upload.
- Keys are UUID-only and start with the organization ID. The API never returns a storage key. Do not enable public websites, public ACLs, or customer-facing presigned URLs.
- The task role must allow object reads/writes and version enumeration/deletion. Purge removes every object version and delete marker for that exact key, so a purge is an irreversible destruction event and is audit logged.
- Organization owners set an evidence retention window from 1 to 3,650 days (default 30). File deletion is a soft delete; owner purge becomes eligible only after that many days. The API returns `purgeAfter` and rejects early purge attempts.
- Run `cd backend && npm run verify:ap-south-1` after environment configuration. It checks the caller identity, Cognito pool/client, bucket region/versioning/encryption/public-access block, PostgreSQL connectivity, and all 17 migrations (0001–0017) without printing secret values.
