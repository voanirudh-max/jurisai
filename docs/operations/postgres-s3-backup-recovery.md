# PostgreSQL and S3 backup/recovery

Complete a recovery drill before any customer data is accepted. The service depends on PostgreSQL metadata and S3 objects together; record a recovery point and verify hashes after restore. Set and approve RPO/RTO targets with the operator before launch rather than assuming defaults.

## PostgreSQL protection

- Keep RDS automated backups and point-in-time recovery enabled, encrypted with the approved KMS key, and retained according to the data policy.
- Take a manual snapshot before migrations and material infrastructure changes. Restrict snapshot sharing/copy permissions to the production account.
- For an additional logical backup, run `pg_dump --format=custom --no-owner --no-acl "$DATABASE_URL"` from an approved operator host and write it only to an encrypted, access-controlled backup destination. Never put the URL or dump in logs, shell history, or an unencrypted workstation directory.
- Periodically restore a snapshot/PITR copy into an isolated private subnet. Verify migration history through 0016, tenant RLS, representative model/evidence metadata, review sign-off history, and API readiness before considering a restore complete.

## S3 evidence protection

- Enable bucket versioning, default encryption, Block Public Access, and access logging/CloudTrail data events under the approved retention policy. Restrict delete/version-delete to the API task role and designated break-glass operators.
- For a full disaster recovery copy, use an approved encrypted backup bucket or cross-account/region replication with separate delete permissions and lifecycle controls. Apply the same residency and deletion requirements to replicas and backups.
- For recoverable accidental deletion, use an object version from the backup/replica and verify its SHA-256 against `evidence_files.sha256` before restoring data into service. Keep the original organization/key relationship private.
- `evidence.file_purged` means the API intentionally deleted every S3 version and delete marker for that object. Purged content is permanently unrecoverable by design; do not promise restoration after an approved purge. Database audit events retain the purge event, not the file contents.

## Recovery procedure

1. Declare the incident and suspend writes by scaling the API service to zero or placing it in maintenance mode. Preserve audit and infrastructure logs.
2. Select the approved RDS point-in-time recovery target and matching S3 recovery point/replica. Restore PostgreSQL to a new isolated instance; do not overwrite the current database during investigation.
3. Restore required S3 versions/replica objects to a private recovery bucket. Verify each recovered object's size and SHA-256 against metadata. Exclude records with an intentional `evidence.file_purged` audit event.
4. Run `backend/scripts/verify-ap-south-1.sh` against the isolated recovery environment after setting its region, Cognito, bucket, and database variables. Run tenant isolation tests and authenticated smoke tests using synthetic accounts.
5. Obtain the incident owner's approval, promote recovered database/storage configuration, and resume traffic. Record recovery point, missing objects, checksums, downtime, and follow-up work without copying file contents into the incident report.
6. Rotate credentials if they may have been exposed, then conduct a post-incident review and update the restore drill.
