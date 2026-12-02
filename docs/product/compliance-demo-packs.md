# Zero-AWS EU AI Act demo packs

The local and opt-in Vercel demo experience provides three fictional, editable workspaces: GPAI provider documentation (Article 53(1)(a), Annex XI), downstream-provider information (Article 53(1)(b), Annex XII), and a high-risk system technical file (Article 11, Annex IV). The examples are illustrative workflow data, not legal advice or a compliance assessment. The GPAI pack includes an intentional missing bias-detection-methodology item with an open blocking review comment.

The legal section labels are based on [Regulation (EU) 2024/1689, official EUR-Lex text](https://eur-lex.europa.eu/eli/reg/2024/1689/oj/eng). Pack data is deterministic and generated without an LLM. Uploads use the same private local filesystem evidence driver as local development; pack creation is refused unless local development auth is enabled and the selected storage driver is `local`. Workspace, evidence, provenance, review tasks, comments, and sign-offs use the normal tenant-scoped APIs, audit events, and quorum gates.

## Run locally

1. Copy `.env.example` to `.env.local` and set local `AUTH_SECRET`, `LOCAL_DEV_AUTH_SECRET` (both at least 32 characters), `LOCAL_DEV_AUTH=true`, `NEXT_PUBLIC_DEMO_MODE=true`, `BACKEND_API_URL=http://127.0.0.1:4000`, and a local `DATABASE_URL`. Keep backend `EVIDENCE_STORAGE_DRIVER=local`.
2. Start PostgreSQL locally, then apply migrations and seed personas:

   ```sh
   cd backend
   npm run db:migrate
   npm run seed:dev
   npm run dev
   ```

3. In another terminal, start the frontend:

   ```sh
   npm run dev
   ```

4. Open `http://localhost:3000/login`, sign in as the local owner, then select **Load EU AI Act Demo Pack** in `/workspace`. The browser-only walkthrough is available at `/workspace/demo`.

`NEXT_PUBLIC_DEMO_MODE` only exposes the synthetic browser demo route in production builds; it does not enable local auth or connect demo data to the backend.
