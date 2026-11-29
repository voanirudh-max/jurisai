# ADR 0002: JurisAI-owned application backend

- **Status:** Local backend foundation added; AWS cloud deployment remains a proposal
- **Date:** 2026-11-21
- **Decision owner:** JurisAI project owner
- **Supersedes:** Supabase as the default backend platform in ADR 0001

## Context

JurisAI is a Next.js application on Vercel. Its generation route forwards intake data to Anthropic. Sign-in and organization workspace scaffolding for Supabase exists in the working tree, but there is no connected cloud project and the migration is unapplied. The scaffold is not production infrastructure.

The product needs a backend it controls: domain APIs, tenant authorization, data model, workflow transitions, migrations, audit behavior, and integrations. "Our own backend" does not require owning physical servers. Managed cloud primitives can reduce operational work while JurisAI owns the application code and data contracts.

## Direction

Build a **modular monolith** first. Keep domain boundaries in code, but do not split into microservices until scale or team ownership makes that useful.

### Candidate deployment shape (AWS, pending confirmation)

- **Web:** keep the current Next.js site on Vercel during the first backend slice.
- **API:** JurisAI-owned TypeScript service, containerized and deployed on Amazon ECS with Fargate. Start with a small set of versioned HTTP APIs and explicit application/domain modules.
- **Identity:** Amazon Cognito for sign-in and token issuance; JurisAI's API remains responsible for organization membership, roles, authorization, and tenant access. Do not build password storage or cryptography ourselves.
- **Database:** Amazon RDS for PostgreSQL in private subnets. JurisAI owns schema, migrations, constraints, transactions, tenant rules, and backups/restore procedures.
- **Files:** Amazon S3 private bucket for source evidence and approved exports. Store metadata and references in PostgreSQL; issue short-lived authorized uploads/downloads only after organization membership checks.
- **Jobs:** add SQS and a worker when document parsing, evidence extraction, or generation needs durable asynchronous execution. Keep the first synchronous path simple if it meets latency limits.
- **AI:** retain a server-side provider adapter for Anthropic; persist provider/model/prompt/rule versions with each run. Keep document contents out of routine logs.
- **Operations:** infrastructure as code, separate development/production environments, Secrets Manager, least-privilege IAM, request IDs, content-free logs, encrypted backups, and an exercised restore process.

AWS is a proposed default because the project owner has been exploring AWS. No AWS resources, paid services, or production migration are authorized by this proposal alone.

## Logical boundaries

1. **HTTP/API:** authentication token verification, input validation, request limits, response contracts.
2. **Application:** use cases such as create workspace, add model version, accept evidence, generate draft, review/approve, export, and delete.
3. **Domain:** organizations, membership, models/versions, evidence provenance, obligations/rules, document versions, reviews, audit events, retention.
4. **Adapters:** PostgreSQL, private object storage, identity provider, AI providers, email, queue, and observability.
5. **Workers:** retryable and idempotent background jobs, introduced only when needed.

Routes must call application services; domain code must not depend on AWS SDKs, Next.js, or an AI provider. This makes the domain testable and keeps a later cloud change from rewriting product rules.

## First implementation milestone

1. Preserve the current Supabase scaffold and all pre-existing uncommitted changes; do not delete or apply the Supabase migration.
2. **Done locally:** add a separate Fastify API package, local PostgreSQL compose file, explicit checksum-tracked SQL migrations, liveness/readiness endpoints, Cognito access-token verification, atomic workspace creation, and role-checked model creation.
3. **Added locally:** organization-scoped model version routes and immutable JSON draft version persistence for Annex XI, model cards, and risk assessments. Database constraints bind drafts to the same organization, model, and model version. Local PostgreSQL 17 is running and migrations `0001` and `0002` have been applied.
4. **Prepared locally:** Next.js Cognito sign-in through Auth.js and server-only workspace API calls. Provider tokens stay in the encrypted Auth.js session and are not exposed through its browser session response.
5. **Prepared locally:** `infra/aws/cognito-dev.yaml` defines a development Cognito user pool, confidential web client, and managed-login domain in Mumbai (`ap-south-1`). The template has not been deployed because AWS CLI account authentication is not yet available.
6. **Added locally:** document submit/request-changes/approve transitions with role checks, author self-approval denial, and append-only audit events. PostgreSQL RLS is enabled and forced for tenant tables, using a verified Cognito subject set transaction-locally by the API.
7. **Still pending:** add automated allow/deny coverage for cross-tenant access and workflow transitions; deploy Cognito after reviewing the CloudFormation change set; exercise sign-in end to end; implement retention/deletion controls.
7. Keep private file uploads, production credentials, customer content, and production migration out of this slice.

## Security and trust gates

- Validate identity tokens server-side; never trust organization IDs or roles supplied by the browser.
- Deny by default; check membership on every organization-scoped request and add database constraints to prevent cross-tenant references.
- Use a separate database role for migrations and a restricted runtime role for the API.
- Keep RDS private, require TLS, encrypt data and backups, and constrain network access to the API service.
- Keep S3 private with public access blocked; use short-lived scoped URLs and audit upload/download/delete actions.
- Validate file type and size; malware scanning and safe extraction are required before exposing uploaded files to parsing or AI workflows.
- Use explicit retention/deletion policies; backups and derived artifacts must follow the same data lifecycle.
- Never send sensitive records to an AI provider until allowed data, provider terms, retention, and user disclosures are approved.

## Open decisions before cloud activation

1. Confirm AWS as the host, or choose another cloud.
2. Selected region for Cognito and planned future database: Mumbai (`ap-south-1`). Revalidate data residency with target customers before production.
3. Review AWS account access, budget alerts, and estimated monthly cost before provisioning.
4. API framework and database layer are selected for the local spike: Fastify, Drizzle ORM with node-postgres, and explicit SQL migrations.
5. Decide if the web app stays on Vercel or migrates to AWS only after the API is stable.
6. Define recovery objectives, retention, deletion, incident response, and production access owners before accepting customer data.

## Consequences

- JurisAI gains ownership of backend contracts and core product logic while delegating commodity compute, identity, database hosting, and object storage to cloud services.
- The team takes on infrastructure configuration, access management, cost monitoring, upgrades, backups, incident response, and security review.
- This is more operational work than a backend-as-a-service. A modular monolith and a narrow first slice keep that burden manageable.
- No customer data should be accepted until tenant isolation, private files, deletion, backup recovery, and AI-provider handling are verified.

## Sources

- [AWS ECS on Fargate getting started](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/getting-started-fargate.html)
- [Amazon Cognito user pools](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools.html)
- [Amazon RDS encryption](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Overview.Encryption.html)
- [Amazon S3 Block Public Access](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html)
- [Amazon SQS](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html)
