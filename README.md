# Lumora Logistics

A responsive TruckersMP community website with a persistent staff dashboard, Discord OAuth2 sign-in, role-based access, gallery uploads, convoy/event management, partner listings, and moderated community reviews.

## Run locally

1. Install Node.js 24.12 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and set a random `SESSION_SECRET` of at least 32 characters.
4. In the Discord Developer Portal, configure the existing application (ID `1581374697440805008`) with the OAuth2 redirect URL `http://localhost:3000/auth/discord/callback`. The application ID is used as the client ID unless `DISCORD_CLIENT_ID` overrides it. Add the client secret to `.env`; keep it private.
5. Add your Discord server ID as `DISCORD_GUILD_ID`, and your existing bot token as `DISCORD_BOT_TOKEN`. The bot must be in that server and have permission to read guild members (enable the Server Members privileged intent for the bot).
6. Configure `AUTHORIZED_ROLES` with allowed role IDs from that server, for example `OWNER:111111111111111111,ADMIN:222222222222222222,MANAGEMENT:333333333333333333`. Put higher-priority roles first if a member can hold more than one allowed role.
7. Set the TruckersMP VTC and partnership URLs in `.env`, then run `npm start`.
8. Open `http://localhost:3000`.

OAuth uses the `identify` scope; server membership and roles are retrieved with the bot token, never trusted from the browser. The redirect URL must exactly match `DISCORD_REDIRECT_URI`. For production, set `NODE_ENV=production`, use HTTPS for `BASE_URL` and `DISCORD_REDIRECT_URI`, and provide all required credentials and at least one authorised role. Missing authentication configuration is logged, and Discord sign-in remains disabled with the existing setup error until configuration is complete. A random opaque session cookie is HTTP-only, Secure in production, and backed by revocable server-side SQLite session records. Sessions expire after eight hours. Admin changes and logout require a session-bound CSRF token. Discord permissions are checked again on every dashboard permission check, so leaving the server or losing an allowed role revokes access.

### Discord sign-in troubleshooting

If sign-in returns an OAuth error, check the server log for the failure stage; it records response status and safe error codes only, never OAuth codes, tokens, or secrets. In the Discord Developer Portal, the OAuth2 redirect URL must exactly match `DISCORD_REDIRECT_URI`. Use the same hostname throughout the flow (for example, do not start at `127.0.0.1` and return to `localhost`). Confirm `DISCORD_CLIENT_SECRET` belongs to the configured client ID, use a `SESSION_SECRET` of at least 32 characters, and map each authorised role name to its own role ID.

## Vercel deployment

1. Import the GitHub repository into Vercel and keep `main` as the production branch.
2. Use Node.js 24 and the existing `npm ci` install process. No custom build command or output directory is required.
3. Add a Vercel Postgres/Neon PostgreSQL integration and a Vercel Blob store. Set `POSTGRES_URL` or `DATABASE_URL` and `BLOB_READ_WRITE_TOKEN` in the project environment.
4. Set `NODE_ENV=production`, `BASE_URL=https://lumora-vtc.vercel.app`, `DISCORD_REDIRECT_URI=https://lumora-vtc.vercel.app/auth/discord/callback`, `SESSION_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, `AUTHORIZED_ROLES`, `TRUCKERSMP_VTC_URL`, and `PARTNERSHIP_URL`.
5. Register `https://lumora-vtc.vercel.app/auth/discord/callback` exactly in the Discord Developer Portal OAuth2 redirect list.
6. Run `npm run migrate:vercel` locally once with `POSTGRES_URL`/`DATABASE_URL` and `BLOB_READ_WRITE_TOKEN` to copy the existing SQLite records and uploads into the production database and Blob store.

The project keeps the complete Express application behind `api/index.js`. `vercel.json` rewrites API, authentication, upload, dashboard, and page-refresh routes to that serverless function. Static assets and the existing public HTML/CSS/JavaScript remain unchanged.

OAuth access tokens are used only during the callback and are never saved in the browser or database. The bot token and OAuth client secret must only exist in the server environment and must never be added to client-side code.

The navigation and footer radio buttons always open `https://rtradio.netlify.app/` in a new tab.
Lumora's Discord community invite is fixed to `https://discord.gg/Tc7YdK4Wae`, and the official VTC listing is `https://vtc.haulmp.com/LumoraLogistics`.

## Deploy on Netlify

The existing Express backend runs as a Netlify Server. Production content and sessions use Netlify Database (PostgreSQL), while uploaded images use Netlify Blobs; SQLite remains the local development database. The Netlify Server feature must be enabled for the site.

1. Sign in with the Netlify CLI and link this folder to the existing `lumoralogisticsvtc.netlify.app` site: `npx netlify-cli@27.29.0 login`, then `npx netlify-cli@27.29.0 link`.
2. Enable Netlify Server and create/enable Netlify Database for the linked site. Apply `netlify/database/migrations/0001_create_lumora_schema.sql` to the production database before the first deploy. Netlify runs the server from `netlify/server/index.mjs` and publishes the frontend from `public/`.
3. Configure these server-side environment variables in the Netlify site settings with the **Functions** scope enabled (Netlify Server uses this scope): `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, `AUTHORIZED_ROLES`, and a random `SESSION_SECRET` of at least 32 characters. Set `BASE_URL=https://lumoralogisticsvtc.netlify.app` and `DISCORD_REDIRECT_URI=https://lumoralogisticsvtc.netlify.app/auth/discord/callback`. `DISCORD_CLIENT_ID` defaults to the existing application ID. Never expose these secrets in frontend variables or source files.
4. In the Discord Developer Portal, register the exact callback URL above. Ensure the existing bot is in the configured guild with the Server Members intent enabled and can retrieve member roles.
5. To preserve the current local website content, run the one-time importer after configuring a secure local `NETLIFY_DATABASE_URL` for the production database: `npm run migrate:netlify`. It reads `data/lumora.sqlite` without modifying it, copies website records, skips active login sessions, and imports existing `public/uploads/` files to Blobs if present. An import marker prevents accidental repeats. Keep connection strings and Netlify tokens out of chat and source control.
6. Deploy the complete project from the linked folder with `npm run netlify:deploy`. Verify `/api/public`, `/api/me`, and `/auth/discord` on the deployed site. A production Discord sign-in also requires the Discord credentials and authorized role IDs to be set correctly.

Netlify deployment requires an authenticated CLI/site link, enabled Netlify Server and Database services, production environment variables, and a valid Discord bot configuration. Those account-level steps cannot be completed from this workspace alone.

## Deploy on Vercel

Vercel automatically detects the root `server.js` Express export and runs it as a Node.js Function. Files in `public/` are served as static assets by Vercel; no Edge runtime or `vercel.json` rewrite is needed. Vercel's function filesystem is temporary, so the app uses the existing Netlify PostgreSQL database and Blobs store for persistent data and uploads instead of local SQLite or disk storage.

Add these variables to the Vercel project's **Production** environment:

- `NETLIFY_DATABASE_URL` — connection string for the existing Netlify PostgreSQL database.
- `NETLIFY_SITE_ID` and `NETLIFY_AUTH_TOKEN` — credentials for the existing Netlify Blobs store used by gallery and partner uploads.
- `SESSION_SECRET` — random secret of at least 32 characters.
- `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, and `AUTHORIZED_ROLES` — existing Discord authentication and role configuration.
- `BASE_URL` — the deployed Vercel site's HTTPS origin.
- `DISCORD_REDIRECT_URI` — the exact OAuth callback URL, `https://<your-vercel-domain>/auth/discord/callback`. Register this exact URL in the Discord Developer Portal; the callback path does not include `/api`.

`DISCORD_CLIENT_ID` is optional and defaults to the existing application ID. `TRUCKERSMP_VTC_URL` and `PARTNERSHIP_URL` are optional and have existing defaults. Vercel supplies `VERCEL`, `VERCEL_ENV`, `NODE_ENV`, and `PORT`; do not set `DATA_DIR`, `UPLOADS_DIR`, or `LUMORA_STORAGE` for Vercel. Keep database and service credentials server-side, never in frontend variables.

## Content and data

The dashboard uses the Discord role IDs in `AUTHORIZED_ROLES`; access decisions are made by the server after checking the signed-in member's Discord guild roles. It manages the same partner and gallery records shown publicly, including partner visibility, uploaded logos, gallery titles, and display ordering. Staff changes are recorded in the dashboard activity feed. The dashboard can also edit homepage copy and statistics, manage events, and moderate reviews. Reviews are private until approved.

Locally, SQLite data is stored in `data/lumora.sqlite` and gallery uploads in `public/uploads/`. Netlify production data is stored in PostgreSQL and uploads in Blobs. The importer preserves the local SQLite database and imports a copy. Never commit these files. Uploaded images may be JPG, PNG, WEBP, or GIF, up to 8 MB.

Dashboard and website data currently use the project's SQLite database. Although the Firebase SDK dependency is present, this workspace has no Firebase client configuration or server credentials, so Firebase is not used for authentication, permissions, or data storage.

Do not commit `.env`, Discord client secrets, session secrets, SQLite databases, or private user data.
Keep real credentials out of `.env.example`; if a client secret or bot token has been placed there or committed, regenerate it in the Discord Developer Portal and use only the replacement in the server's ignored `.env` file.
