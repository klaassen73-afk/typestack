# Local development setup

## Prerequisites

- **Docker Desktop** (or Docker Engine + Compose v2). Tested on Docker Desktop
  for Mac 4.32+.
- **Node 22+** on the host — only needed if you want to run `npm run dev:web`
  or `npm run dev:server` outside Docker. The dockerised stack does not need
  Node on the host.
- **macOS 26 (Tahoe) with Xcode Command Line Tools** — only needed to build
  the Swift bridge and the Electron `.dmg`. The server + web work on Linux.

## First-time bring-up

```bash
git clone <your-repo-url> typestack
cd typestack
cp .env.example .env        # copy defaults; safe to keep as-is for dev
docker compose up --build   # postgres, redis, server (hot-reload), web (Vite)
```

On first run this takes ~3-5 minutes (image pulls + Cairo/Pango build inside
the server image). Subsequent starts are seconds.

Once the stack is healthy:

| Surface             | URL                                           |
|---------------------|-----------------------------------------------|
| API                 | <http://localhost:3001/api>                   |
| OpenAPI docs        | <http://localhost:3001/api/docs>              |
| Raw OpenAPI JSON    | <http://localhost:3001/api/openapi.json>      |
| Web dashboard       | <http://localhost:5173>                       |
| Health check        | <http://localhost:3001/api/health>            |

`/api/health` returns `{ "status": "ok", "database": "ok", "cache": "ok" }`
when everything's reachable.

## Seed sample data

```bash
docker compose exec -T server npm run seed
# or, from the repo root:
npm run seed
```

This creates 5 users (2 admin, 3 regular), syncs ~60 curated Google Fonts
families (~3-10 MB on disk), and builds three collections (Print Production,
Web Projects, Video Titles). Credentials are printed to the console — copy them
somewhere.

The seed is idempotent: re-running it skips anything already present.

## Sign in

Default after seeding:

| Email                       | Password                | Role  |
|-----------------------------|-------------------------|-------|
| `admin@typestack.local`     | `password123` *or* `admin-changeme-1` | admin |
| `admin2@typestack.local`    | `admin-changeme-2`      | admin |
| `alice@typestack.local`     | `user-changeme-1`       | user  |
| `bob@typestack.local`       | `user-changeme-2`       | user  |
| `carol@typestack.local`     | `user-changeme-3`       | user  |

(The first admin's password depends on whether you set one before seeding.
Seeding does not overwrite existing users.)

## Useful commands

```bash
# follow server logs
docker compose logs -f server

# psql into the dev database
docker compose exec postgres psql -U typestack -d typestack

# redis-cli for debugging caching / pub-sub
docker compose exec redis redis-cli

# run only the server tests
docker compose exec -T server npm test

# run all tests (server + desktop bridge parser)
npm test

# stop everything (data persists in named volumes)
docker compose down

# stop and DROP postgres + redis + fonts data
docker compose down -v
```

## Building the desktop client

The Electron client is macOS-only. See [`DESKTOP_BUILD.md`](DESKTOP_BUILD.md)
for the full process. Quick start:

```bash
# Build the Swift bridge first (~30s, requires Swift toolchain)
cd desktop/swift-bridge && swift build -c release && cd ../..

# Install Electron deps + run the dev workflow (3 processes managed by concurrently)
cd desktop
npm install
npm run dev
```

`npm run dev` starts: `tsc -w` for the main process, Vite for the renderer, and
Electron pointed at the renderer's dev URL.

## Troubleshooting

**`docker compose up` hangs after pulling images.** The server image has to
compile node-canvas's native bindings against Cairo/Pango on first build. Give
it ~2 minutes the first time; subsequent builds are cached.

**Server logs spam `Can't determine timestamp for 0001…`.** Harmless. node-pg-migrate
prefers Unix-timestamp prefixes; we use zero-padded sequence numbers. Migrations
still apply in alphabetical order correctly.

**The web client shows `unreachable` next to the API line on /login.** The Vite
dev server's `/api` proxy is misconfigured or the server container isn't
running. Check `docker compose ps` — `typestack-server` should be `(healthy)`.

**`tsconfig.node.json` not found inside the web container.** Restart the web
service: `docker compose restart web`. Known Docker Desktop bind-mount quirk on
macOS — happens after large host-side file edits.

**Stale package.json inside a container.** Same restart fixes it. If it
persists, `docker compose down web && docker compose up -d web`.
