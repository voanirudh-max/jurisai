# Production deployment runbook — ap-south-1

This runbook describes a repeatable deployment of the Fastify API and PostgreSQL-backed workspace. It does not provision AWS resources; complete the account, budget, residency, threat-model, and access reviews before deployment. Do not upload customer evidence until the checks in this runbook and the recovery drill pass.

## Prerequisites

- AWS CLI v2, Docker, `psql`, and access to the approved AWS account.
- A private RDS PostgreSQL instance in private subnets, with TLS enabled, automated backups/PITR configured, and ingress limited to the API task security group.
- An ECR repository, ECS/Fargate cluster and service, private subnets, security groups, and a health-check path at `/health/ready`.
- A Cognito user pool and app client in `ap-south-1`. Configure callback/logout URLs for the deployed Next.js origin, enable authorization-code flow with PKCE, and do not create a client secret for a browser client.
- A private S3 bucket in `ap-south-1` with versioning, default SSE-S3 or SSE-KMS encryption, all four Block Public Access settings, and TLS-only bucket policy.
- An ECS task role (no static AWS keys) scoped to the one evidence bucket. It needs `s3:PutObject`, `s3:GetObject`, `s3:ListBucketVersions`, and `s3:DeleteObjectVersion`; add KMS permissions only if SSE-KMS is selected. The task execution role should only pull ECR images and read the named Secrets Manager secrets.

## Configure

Store `DATABASE_URL`, Cognito identifiers, `AUTH_SECRET`, and any Anthropic key in Secrets Manager. Pass the bucket name and region as non-secret task environment variables. Never place credentials in an image, repository, build argument, or browser-visible `NEXT_PUBLIC_*` setting.

Set the API task environment:

```text
NODE_ENV=production
HOST=0.0.0.0
PORT=4000
AWS_REGION=ap-south-1
EVIDENCE_STORAGE_DRIVER=s3
EVIDENCE_S3_BUCKET=<private-bucket-name>
LOCAL_DEV_AUTH=false
GENERATION_ENABLED=false
```

Configure the Next.js deployment with `JURISAI_API_URL` pointing to the private/authenticated API entry point and the Cognito/Auth.js server settings from `.env.example`. Keep the local persona secret absent. API requests use Cognito access tokens; verified invitation acceptance also requires an ID token.

## Build and deploy

From the repository root, run root tests, backend tests/typecheck/lint, and the Next production build. Build and push the immutable API image from `backend/`:

```sh
aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin <account>.dkr.ecr.ap-south-1.amazonaws.com
docker build -t <account>.dkr.ecr.ap-south-1.amazonaws.com/jurisai-api:<git-sha> backend
docker push <account>.dkr.ecr.ap-south-1.amazonaws.com/jurisai-api:<git-sha>
```

Before deploying application tasks, run a one-off ECS task using the same image, VPC, secrets, and task role with command `node dist/db/migrate.js`. Confirm the task exits successfully and that `schema_migrations` contains every repository migration from `0001` through `0017_workspace_member_directory` (17 migrations). Never edit an already-applied migration; add a new numbered migration.

Update the ECS service to the image digest/tag, wait for steady state, then verify `/health/live` and `/health/ready`. Run `cd backend && npm run verify:ap-south-1` from an operator environment with the approved runtime configuration and credentials. Confirm a Cognito user can sign in and use the workspace, upload/download/delete evidence, and that two test organizations cannot access each other's records or objects. Keep generation disabled until reviewed evidence/data-handling controls are approved.

## Rollback

Roll back the ECS task definition to the previous image if readiness or authenticated smoke checks fail. Database migrations are additive and are not automatically reversed; restore a pre-deploy snapshot only under the database recovery runbook and after assessing writes since deployment. Keep the old image and migration logs until the rollback is closed.
