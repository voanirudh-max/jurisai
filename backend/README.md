# JurisAI API

This is the first local service boundary for JurisAI. It is a TypeScript/Fastify modular API with PostgreSQL migrations. It is separate from the Next.js web app and does not depend on Supabase.

## Run locally

1. Copy `.env.example` to `.env` and set `DATABASE_URL` for the local PostgreSQL server.
2. Start local PostgreSQL with `docker compose up -d`.
3. Run `npm install`.
4. Apply checked-in SQL migrations using `npm run db:migrate`.
5. Start the API with `npm run dev`.

The API listens on `http://127.0.0.1:4000`. `GET /health/live` checks process liveness; `GET /health/ready` also checks PostgreSQL. The workspaces API requires a valid Cognito access token. Protected routes return `503 identity_provider_not_configured` until both Cognito environment values are set. No development bypass or fake sign-in is included.

For Docker Compose, the default database port is `5433`. For the current Homebrew PostgreSQL setup, use `postgresql://jurisai:jurisai_local_only@127.0.0.1:5432/jurisai_dev` in the local-only `.env` file.

## Current API slice

- `GET /v1/workspaces`: list workspaces for the authenticated identity.
- `GET /v1/generation-contexts`: list only organization/model/version combinations where the authenticated user has the `owner` or `editor` role.
- `POST /v1/workspaces`: create a workspace and owner membership atomically.
- `POST /v1/workspaces/:organizationId/invitations`: owner creates a one-time invitation for an email with the `editor`, `reviewer`, or `viewer` role. The API returns the raw token once; it stores only its SHA-256 hash. The owner must deliver the generated acceptance link to the invitee.
- `GET /v1/workspaces/:organizationId/invitations`: list invitations created by the workspace owner.
- `DELETE /v1/workspaces/:organizationId/invitations/:invitationId`: revoke a pending invitation.
- `POST /v1/invitations/accept`: accept an invitation using the token and a signed Cognito ID token whose verified email matches the invite. Acceptance creates the membership and audit event in one transaction.
- `GET /v1/workspaces/:organizationId/models`: list models after membership validation.
- `POST /v1/workspaces/:organizationId/models`: create a model after checking workspace membership and editor/owner role.
- `GET|POST /v1/workspaces/:organizationId/models/:modelId/versions`: list or create model versions.
- `GET /v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/generation-access`: recheck, in one RLS-scoped database transaction, that the caller is an owner/editor and that the selected model version belongs to the selected model and organization. The Next.js generator calls this before any Anthropic request.
- `GET|POST /v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/documents?documentType=annex_xi`: list or save immutable draft versions for Annex XI, model card, or risk assessment documents.
- `POST /v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/documents/:documentId/transitions`: submit a draft for review, request changes, or approve it. Editors/owners submit; reviewers/owners review; a draft author cannot approve their own document.
- `GET /v1/workspaces/:organizationId/models/:modelId/versions/:modelVersionId/documents/:documentId/audit`: read the organization-scoped activity history for a document version.

Document draft content is stored as structured JSON in PostgreSQL. Creating a draft increments its version number within the workspace/model/model-version/document-type scope. `generationMetadata` is available to record provider, model, prompt, and rule-set versions. Review actions update workflow status without changing the saved document content; each draft creation and transition appends an audit event in the same database transaction. The database rejects updates and deletes to audit rows. A new draft should be created for content changes.

PostgreSQL row-level security is enabled and forced on organizations, memberships, models, model versions, document versions, audit events, and invitations. Every authenticated API operation runs in a transaction that sets `app.user_subject` from the verified Cognito token; invitation acceptance also sets `app.user_email` from a Cognito ID token verified by the API. Database policies use these transaction-local values to scope reads and writes. Do not issue tenant-data queries outside `withUserContext`. The migration runner remains a separate operational path.

Run `npm run db:check-rls` to exercise the database policies locally. It is restricted to `localhost`/`127.0.0.1`/`::1` and the `jurisai_dev` or `jurisai_test` database names. The script creates two temporary workspaces inside one transaction, checks reads and writes across both tenants plus content/audit mutation protections, then rolls the transaction back. It does not use AWS or Cognito. This does not replace a full API authorization test suite.

Run `npm test` for the document review permission matrix used by the API service. It checks submit/review role boundaries, author self-approval, and valid workflow states. These policy tests do not verify Cognito token validation, invitation acceptance, or the HTTP/database integration. Invitations are manually delivered for now; an email provider and an owner-facing member roster/role-change screen remain future work. AWS Cognito is not configured in this environment, so live identity-token verification and invitation acceptance still require the AWS user pool/app-client setup.

Database migrations are explicit SQL under `migrations/`; edit them as new numbered files instead of changing a migration that has already been applied. The runner records checksums and serializes migration runs with a PostgreSQL advisory lock.

## Safety boundary

The compose database is disposable local development data. Do not put customer or confidential documents in it. Invitation APIs exist, but delivery is manual. The service has no file uploads, retention/deletion flow, or deployment-ready operational controls. This review/audit and row-level security slice is local development functionality and is not production-ready. Production credentials and cloud services have not been configured or applied.

The Annex XI generator now requires a selected workspace/model/version and performs the `generation-access` check before forwarding form content to Anthropic. On success, it saves the Markdown as an immutable `annex_xi` draft through the API; the same transaction appends `document_draft_created` to the audit log. Generation metadata records the provider, exact provider model, prompt version, target IDs, and timestamp without copying the intake form. The API caps draft content at 256 KiB and generation metadata at 8 KiB. Set `GENERATION_ENABLED=true` only after Cognito, approved AI-provider data handling, and the remaining production controls are in place. Local PostgreSQL and this integration are not approved for confidential customer data.
