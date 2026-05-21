# Vercel deployment — web client

This deploys the **web frontend** (`web/`) as a static SPA to Vercel.

> **Important — the API does not run on Vercel.**
> TypeStack's server (Express + Postgres + Redis + node-canvas + filesystem +
> background workers + SSE) is a long-lived workload that does not fit
> Vercel's serverless / edge runtime. Keep the server on docker-compose or a
> VPS (see `docs/DEPLOY.md`). Vercel hosts only the UI, which talks to that
> external API.

## What you need before you start

- A Vercel account with project access.
- The TypeStack server running and reachable on a public HTTPS URL (e.g.
  `https://api.typestack.example.com`). The server's `corsOrigins` must
  include the Vercel domain you'll be hosting the UI on.
- A GitHub (or other git provider) repo connected to the Vercel project.

## Project settings (one-time, on Vercel)

When you import the repo into Vercel:

| Setting               | Value                                              |
|-----------------------|----------------------------------------------------|
| Framework Preset      | **Vite**                                           |
| Root Directory        | `web`                                              |
| Build Command         | `npm run build` *(default — already in vercel.json)* |
| Output Directory      | `dist`                                             |
| Install Command       | `npm install --no-audit --no-fund`                 |
| Node Version          | 22.x                                               |

The repo's `web/vercel.json` already encodes these plus the SPA-fallback
rewrite and long-cache headers for `/assets/*`.

## Required environment variables

Set under **Project → Settings → Environment Variables** for each
environment (Production, Preview, Development):

| Variable          | Required                                  | Example                              |
|-------------------|-------------------------------------------|--------------------------------------|
| `VITE_API_BASE`   | yes (any environment with a real API)     | `https://api.typestack.example.com/api` |

- Must include the trailing `/api` path segment.
- Must NOT have a trailing slash.
- Production and Preview can point at different API instances (recommended).
- For local dev with `npm run dev`, leave this unset — the Vite dev server
  proxies `/api` to `http://localhost:3001` via `VITE_API_PROXY_TARGET`.

## Optional: same-origin via Vercel rewrites (advanced)

If you'd rather have the Vercel-hosted UI proxy `/api` itself (avoids CORS
on the backend), add this block to `web/vercel.json` and **omit** the
`VITE_API_BASE` env var:

```json
"rewrites": [
  { "source": "/api/:path*", "destination": "https://api.typestack.example.com/api/:path*" },
  { "source": "/(.*)",       "destination": "/index.html" }
]
```

Vercel will server-side rewrite `/api/foo` → your real API. The web client
keeps using relative `/api`, no env var needed.

## Server CORS

Whichever strategy you pick, your TypeStack server must trust the Vercel
origin(s). In the server's `.env`:

```
CORS_ORIGINS=https://typestack.vercel.app,https://typestack.example.com
```

## Preview deployment checklist

Per PR / branch:

- [ ] Vercel preview URL loads and shows the login page
- [ ] Sign-in succeeds against the configured `VITE_API_BASE`
- [ ] `/fonts`, `/libraries`, `/missing`, `/activation`, `/settings` all
      render
- [ ] Cmd-K palette opens and resolves a known font
- [ ] Hover any font card → preview panel appears
- [ ] Admin user sees the Admin tab; non-admin does not
- [ ] Star a font; refresh — star persists
- [ ] Add a tag from the font detail page; refresh — tag persists
- [ ] Visit `/collections/<old-id>` — redirects to `/libraries/<old-id>`
- [ ] Network tab: every `/api/*` request returns 200/401 (never 404)

## Production deployment checklist

- [ ] Production `VITE_API_BASE` points at the production API
- [ ] Production API has `CORS_ORIGINS` including the production domain
- [ ] Server is reachable over HTTPS (browsers will block mixed content)
- [ ] Database backups configured on the API host
- [ ] Server has the latest migrations applied (`runMigrations` runs on
      boot — confirm logs)
- [ ] Sentry or equivalent error tracking wired up (not in repo today —
      consider adding before any external rollout)
- [ ] You've signed + notarized the desktop `.dmg` (see
      `docs/RELEASE_DESKTOP.md`) if shipping to teammates

## Commands

```bash
# Local production build / sanity check
cd web
npm run build
npx serve -s dist          # serves at http://localhost:3000

# Run the full test suite (requires docker-compose stack up)
docker compose up -d
docker compose exec server npx vitest run
```

## When this won't work

- You'd like the **server** on Vercel too. Out of scope for this app's
  architecture — see the top of this doc. A k8s / Render / Fly.io / VPS
  deploy of the server is the right move; Vercel only hosts the SPA.
- You'd like SSR / Server Components. The web is a vanilla Vite SPA; we'd
  need to migrate to Next.js for that, which is a separate project.
