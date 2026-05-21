# TypeStack

A self-hosted, Monotype Connect-style font management system for small creative teams.
Server, web dashboard, and macOS desktop client — all in one monorepo.

> Built for a team of ~20 Mac users on macOS Tahoe (26). Manages local/licensed fonts,
> Adobe Fonts (read from the local CC sync cache), and the Google Fonts catalog.

## Quick start

```bash
cp .env.example .env
docker compose up --build
```

When the stack is healthy:

- API:  <http://localhost:3001/api>
- Docs: <http://localhost:3001/api/docs>
- Web:  <http://localhost:5173>

Seed data (creates admin + user accounts, syncs Google Fonts, builds three sample collections):

```bash
npm run seed
```

## Repo layout

```
typestack/
├── docker-compose.yml          # local dev: postgres + redis + server + web
├── docker-compose.prod.yml     # production: + nginx, compiled server, static web
├── .env.example                # all environment variables, documented
├── server/                     # Node 22 + Express 5 + Postgres + Redis
├── web/                        # React 18 + Vite + Tailwind v4
├── desktop/                    # Electron 31 + Swift CLI bridge (macOS only)
├── shared/                     # shared TypeScript types
└── docs/                       # ARCHITECTURE, SETUP, DESKTOP_BUILD, API, DEPLOY
```

See [`docs/SETUP.md`](docs/SETUP.md) for full local-dev instructions and
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the system diagram.

## Scripts

| Script                | What it does                                      |
|-----------------------|---------------------------------------------------|
| `npm run dev`         | `docker compose up --build`                       |
| `npm run dev:server`  | Server only, hot-reload, outside Docker           |
| `npm run dev:web`     | Web only, Vite dev server                         |
| `npm run build:all`   | Build server + web + Swift bridge + Electron .dmg |
| `npm run seed`        | Populate the dev database                         |
| `npm run test`        | Vitest + Playwright                               |
| `npm run typecheck`   | TS typecheck across all workspaces                |

## License

Internal tooling — not published.
