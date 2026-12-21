# Phase 2A.1 product foundation

## Baseline and boundaries

The production monorepo uses a Vite SPA served by Caddy, an Express API with Prisma and PostgreSQL, and Socket.IO with Redis for signaling. Auth requests go directly to Supabase and authenticated application requests use bearer tokens. Existing proxy prefixes cover the new application routes. The server still stores diagram JSON and the canvas still uses the existing renderer, explicit Save and WebRTC. The retired generator remains unavailable in production.

The prior two fixes were verified on Node 22 with 143 tests and a local browser fixture before they were pushed to main. Before this phase, email forms contained no submit handler or Supabase password call. No reset screen existed. OAuth supplied a callback but failures during local account provisioning could strand the browser. Dashboard search, favourites and document overflow controls were placeholders. Notifications were hardcoded. Lists fetched diagram details one card at a time. Profile editing had no persistence.

Node 22 validation includes the frozen workspace install, production build, strict type checks, frontend lint with 13 existing warnings, and 147 automated tests. The migration chain ran in PostgreSQL WASM with existing data seeded before the new migration. A local Chrome fixture used synthetic accounts and mocked HTTP services. It exercised registration and recovery UI, invalid and valid sign-in, logout, authorization redirects, search and workspace interactions, with 16 screenshots across desktop and mobile. The development assistant in those screenshots uses the existing mock runtime. Production hides its disconnected composer.

## Implementation and validation

See the [release rehearsal](PHASE-2A1-RELEASE.md) for the subsequent Docker, PostgreSQL and WebRTC results and the production checklist.

| Area | Implementation | Verification scope |
| --- | --- | --- |
| Identity and marketing | Neutral light and dark tokens, new mark and favicon, original workflow preview, product pillars and domain use cases | Desktop and mobile browser fixture |
| Authentication | Supabase email sign-up, sign-in, recovery and password update, same OAuth callback, bounded provisioning and retry | Local browser with provider double. Hosted confirmation delivery, recovery and new and existing OAuth accounts remain a release gate |
| Workspace | Search across authorized titles, sorting and filters, grid and list preferences, preview batches, favourites and role-aware actions | Local browser fixture and HTTP permissions tests. Mixed-account staging verification remains |
| Notifications | Incoming invitations supply notifications and the unread count. Read state is independent of invitation status. The browser refreshes while visible and on focus | Browser fixture and recipient-scope HTTP test |
| Invitations | Accept or decline, accepted diagram access, one pending invite per recipient for new requests and repeat-safe acceptance | Existing authorization tests and browser fixture. Historical duplicates remain readable. There is no invitation expiry |
| Account | Display name is persisted to the FlowDraw user row and read on new collaborator joins. Sign-in provider and email are displayed. Appearance and layout preference are stored in the browser | Browser fixture and signaling test. Profile image uploads are not available |
| Editor | Neutral shell, shared branding and theme, title updates separated from Save, existing drawing and export code retained, disconnected assistant composer hidden | Canvas opens in the fixture. Real concurrent editing and export still need staging coverage |

Permissions apply at the API. Owners can rename, duplicate, share and delete. Editors can rename and duplicate. Viewers can read but cannot copy using the duplication endpoint. Each member can star independently or remove their own shared membership. Duplicates copy the durable snapshot and never copy collaborators. New favorites use a pair of user and diagram IDs with cascading cleanup. Preview batches only include current members' diagrams and carry private, no-store headers. WebRTC sessions that were already authorized before a membership changes are a pre-existing architecture limit for immediate revocation.

## Supabase release gate

Configure the existing project or a separate production-equivalent staging project with email/password enabled, email confirmation enabled, working SMTP and the Google provider. Keep the auth rate limits for sign-up, sign-in and recovery enabled. Check the site URL and allowlist exact SPA return URLs for each intended origin at `/auth/callback` and `/auth/reset`. Preserve the current Google provider redirect to Supabase. Use the existing frontend public config and backend service credentials through their existing secret channels. [Password auth](https://supabase.com/docs/guides/auth/passwords) · [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Rate limits](https://supabase.com/docs/guides/auth/rate-limits)

The server provisions by the verified Supabase identity ID. An existing row with that identity is reused. An email collision with a different ID never links two application accounts. Test new and existing email and Google accounts, real mail delivery and expired links, password reset and subsequent sign-in, logout and refresh, and access to pre-existing diagrams. Inspect provider logs for delivery or redirect failures without exporting emails, URLs containing credentials or tokens. The repository confirms the original app-side failure. It does not establish the hosted provider's email settings or delivery status.

## Deployment and rollback

1. Build and smoke-test both candidate images in staging. Run the full authentication and multi-user matrix against the candidate containers.
2. Confirm the database backup and restore rehearsal using the existing release runbook. Apply migration `20261221000000_workspace_documents` with `pnpm --filter @flowdraw/backend exec prisma migrate deploy` from a controlled environment using the intended database configuration, or run the equivalent Prisma command from the candidate backend image. Confirm `prisma migrate status` and functional database access. This is an explicit step before main because main deploys automatically and deployment does not run database migrations.
3. Validate migration against a restored production-like database first. The migration creates a favourites table and indexes and adds a nullable invitation timestamp. It does not rewrite diagram JSON or user IDs. Large invitation tables can make index creation take time. Coordinate the apply window with staging measurements.
4. After the release gate and review, deploy the API and web images with the existing main workflows. Verify both releases and check the new route matrix, a new account, a legacy diagram save and reload, invitation acceptance, duplicate isolation and profile edit.
5. If an application fails, use the established manual digest rollback. Retain the additive schema. Older images continue to use the original fields. Roll back images rather than dropping columns that may contain new production writes. [Release guide](CUTOVER.md) · [Rollback](ROLLBACK.md)

Hosted identity-provider validation and cross-network collaboration remain required before release. Phase 2B remains separate.
