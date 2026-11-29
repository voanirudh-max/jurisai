# ADR 0001: Cloud foundation for JurisAI

- **Status:** Superseded by [ADR 0002: JurisAI-owned application backend](./0002-owned-backend.md)
- **Date:** 2026-11-19
- **Decision owner:** JurisAI project owner

This ADR records the original Supabase proposal for historical context. ADR 0002 replaces that platform decision with a JurisAI-owned backend using the AWS deployment shape described there. The implementation details below describe the proposal at the time and are not current architecture instructions.

## Context

JurisAI currently runs as a Next.js application on Vercel. Document generation is a server route that forwards intake data to Anthropic. The application does not have accounts, organizations, persistent customer records, private file storage, or a durable audit trail. It is not ready to store customer source documents.

## Decision

Keep Next.js on Vercel and use Supabase as the proposed first managed platform for PostgreSQL, authentication, and private object storage. Model each customer's data under an organization. Use PostgreSQL row-level security (RLS) as the data access boundary, alongside server-side authorization. The first migration creates the core organization, model, evidence, document-version, and audit tables. It intentionally does not create client-side organization provisioning or file access yet.

The current Anthropic integration remains server-side. A future application service layer should record generation metadata without writing document contents or prompts to operational logs.

## First implementation milestone

The application now has Supabase SSR client setup, sign-up/sign-in and callback routes, a server-protected workspace page, sign-out, and a database function that atomically creates an organization and its initial owner membership. The public landing page links to the workspace sign-in.

The migration remains unapplied and the app is not connected to a Supabase project. Customer file uploads, private Storage bucket policies, invitations, retained drafts, and audit event writing are not enabled. The audit table has no browser insert permission. Do not treat this scaffold as production-ready until the migration has been applied and tenant isolation has been validated against a real project.

## Security constraints

- The migration gives the authenticated role read access only where tenant policies permit. Organization and membership provisioning is reserved for the `create_workspace` security-definer function; direct table writes are closed.
- Tenant policies use a `SECURITY DEFINER` membership helper with a fixed empty search path and schema-qualified references to avoid recursive membership-table policies.
- All customer tables have RLS enabled. Each permitted operation has an explicit policy; document versions and audit events are append-only for normal users.
- Audit events are readable by tenant members but cannot be written from browser sessions; a trusted audit-writing workflow remains to be implemented.
- The migration does not create a Storage bucket or Storage policies. Do not upload customer files until those policies, signed access, deletion, and retention are implemented and reviewed.
- This migration has not been applied to a hosted database and has not been validated against a Supabase project. Review it and exercise allow/deny cases before production use.

## Consequences

- Local development can begin against a Supabase project after credentials are configured outside the repository.
- Organization creation and invitations need a trusted server-side provisioning path before end users can create workspaces.
- RLS policies must be tested for cross-organization isolation before persistent customer data is accepted.
- Region, data-processing terms, backup/restore, retention, deletion, and AI-provider handling remain launch decisions.

## References

- [Supabase SSR authentication](https://supabase.com/docs/guides/auth/server-side)
- [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control)
- [Supabase server package selection](https://supabase.com/docs/guides/auth/choosing-a-server-package)
