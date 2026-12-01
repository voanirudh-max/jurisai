#!/usr/bin/env bash
set -euo pipefail

required=(AWS_REGION EVIDENCE_STORAGE_DRIVER EVIDENCE_S3_BUCKET COGNITO_USER_POOL_ID COGNITO_CLIENT_ID DATABASE_URL)
for key in "${required[@]}"; do
  if [[ -z "${!key:-}" ]]; then
    echo "Missing required environment variable: ${key}" >&2
    exit 1
  fi
done

[[ "$AWS_REGION" == "ap-south-1" ]] || { echo "AWS_REGION must be ap-south-1" >&2; exit 1; }
[[ "$EVIDENCE_STORAGE_DRIVER" == "s3" ]] || { echo "EVIDENCE_STORAGE_DRIVER must be s3" >&2; exit 1; }
[[ "${COGNITO_USER_POOL_ID%%_*}" == "ap-south-1" ]] || { echo "Cognito pool must be in ap-south-1" >&2; exit 1; }
command -v aws >/dev/null || { echo "AWS CLI v2 is required" >&2; exit 1; }
command -v psql >/dev/null || { echo "psql is required" >&2; exit 1; }

aws sts get-caller-identity --output json >/dev/null
aws cognito-idp describe-user-pool --region "$AWS_REGION" --user-pool-id "$COGNITO_USER_POOL_ID" >/dev/null
aws cognito-idp describe-user-pool-client --region "$AWS_REGION" --user-pool-id "$COGNITO_USER_POOL_ID" --client-id "$COGNITO_CLIENT_ID" >/dev/null

bucket_region="$(aws s3api get-bucket-location --region "$AWS_REGION" --bucket "$EVIDENCE_S3_BUCKET" --query 'LocationConstraint' --output text)"
[[ "$bucket_region" == "ap-south-1" ]] || { echo "Evidence bucket must be in ap-south-1" >&2; exit 1; }
versioning="$(aws s3api get-bucket-versioning --region "$AWS_REGION" --bucket "$EVIDENCE_S3_BUCKET" --query 'Status' --output text)"
[[ "$versioning" == "Enabled" ]] || { echo "Evidence bucket versioning must be enabled" >&2; exit 1; }
encryption="$(aws s3api get-bucket-encryption --region "$AWS_REGION" --bucket "$EVIDENCE_S3_BUCKET" --query 'ServerSideEncryptionConfiguration.Rules[].ApplyServerSideEncryptionByDefault.SSEAlgorithm' --output text)"
[[ "$encryption" == *"AES256"* || "$encryption" == *"aws:kms"* ]] || { echo "Evidence bucket default encryption must be enabled" >&2; exit 1; }
public_access="$(aws s3api get-public-access-block --region "$AWS_REGION" --bucket "$EVIDENCE_S3_BUCKET" --query 'PublicAccessBlockConfiguration.[BlockPublicAcls,IgnorePublicAcls,BlockPublicPolicy,RestrictPublicBuckets]' --output text)"
read -r block_acls ignore_acls block_policy restrict_buckets <<< "$public_access"
[[ "$block_acls" == "True" && "$ignore_acls" == "True" && "$block_policy" == "True" && "$restrict_buckets" == "True" ]] || { echo "All S3 public access block settings must be enabled" >&2; exit 1; }

psql "$DATABASE_URL" -XAtq -v ON_ERROR_STOP=1 -c 'SELECT 1' >/dev/null
migrations="$(psql "$DATABASE_URL" -XAtq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM schema_migrations WHERE migration_id ~ '^(000[1-9]|001[0-6])_[a-z0-9_-]+$'")"
[[ "$migrations" == "16" ]] || { echo "Expected all 16 migrations (0001–0016) to be applied" >&2; exit 1; }

echo "Production wiring checks passed for ap-south-1 (identity, Cognito, private versioned S3, encryption, and migrations 0001–0016)."
