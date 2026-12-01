# JurisAI

JurisAI is an early-stage web application for preparing reviewable drafts of GPAI technical documentation under Annex XI of Regulation (EU) 2024/1689. It is a drafting aid; it does not determine legal status, certify compliance, or replace advice from qualified counsel.

## Current product architecture

- **Web application:** Next.js App Router, React, and Tailwind CSS.
- **Generation endpoint:** `app/api/generate/route.js` receives the form payload.
- **Draft generation:** `lib/generateAnnexXiDocument.js` sends the form data from the server to Anthropic's Messages API using the `claude-sonnet-4-6` model. The API key is read from `ANTHROPIC_API_KEY` and must remain server-side.
- **Document formatting:** deterministic legal text handling is in `lib/annexXiDeterminism.js`; PDF rendering is in `lib/annexXiPdf.js` and runs in the browser.
- **Hosting:** Vercel, configured as a Next.js project.
- **Database and accounts:** the local PostgreSQL API and Cognito-based web sign-in integration are implemented, but no Cognito user pool is configured yet. When generation is enabled, a signed-in user can save a generated draft and its intake answers to the JurisAI database.

## Backend direction

- The project owner chose a JurisAI-owned application backend. The prior Supabase recommendation in `docs/architecture/0001-cloud-foundation.md` is superseded by the proposal in `docs/architecture/0002-owned-backend.md`.
- `backend/` is the local API and PostgreSQL slice: Fastify, Cognito token verification, explicit SQL migrations, workspaces, membership roles, model versions, and saved document drafts.
- The Next.js workspace now uses Auth.js with Cognito and sends access tokens to the API server-side. Configure Cognito and `JURISAI_API_URL` before sign-in can work; the browser never receives the API access token.
- Supabase sign-in and schema scaffolding remains unconnected and is not the active backend. Do not provision a Supabase organization or upload customer data there.
- AWS is still a candidate for hosting; no AWS resources or production database have been created. Region, budget, and cloud setup need review before provisioning.
- The API supports workspaces, memberships, models, model versions, saved drafts, claim/evidence links, document review transitions, and append-only review audit events in the local PostgreSQL database. This is prototype functionality, not a production audit or security certification. Private file storage, retention/deletion, production deployment, and recovery procedures are not yet active.

The generator sends submitted form details to the JurisAI server, which forwards them to Anthropic to create a draft. Do not submit confidential or personal information unless you are authorized to share it with these services. Review the applicable privacy notices and provider terms before using real customer or model information.

## Local setup

1. Install Node.js and npm.
2. Install dependencies with `npm install`.
3. Copy `.env.example` to `.env.local` and add an Anthropic API key locally. Never commit `.env.local` or paste the key into chat.
4. To start the local backend, see `backend/README.md`. The current development machine has PostgreSQL 17 installed locally and migrations applied. Protected workspace routes remain unavailable until a Cognito user pool is configured.
5. Start the web app with `npm run dev` and open `http://localhost:3000`.

## Scripts

- `npm run dev` — local development server
- `npm run build` — production build
- `npm run start` — serve a production build locally
- `npm run lint` — static lint checks
- `npm test` — automated tests

## Product work still needed

This repository is currently an early document-generation product with a local backend foundation, not a complete SaaS product. Before storing customer documents, configure and review identity, tenant isolation, private file storage, saved document versioning, retention and deletion, trusted audit writing, and operational recovery. Define those controls before migrating sensitive documents into persistent storage.

## Deployment

The production app is hosted on Vercel and the repository is connected to GitHub. Keep the Anthropic API key in Vercel's encrypted environment-variable settings for the appropriate environments. Preview deployments should use separate credentials and non-production data.
