# Architecture

TypeStack is three deployables — a server, a web dashboard, and a macOS desktop
client — coordinated around a shared Postgres + Redis data plane and a
filesystem volume of font binaries.

```
                                ┌──────────────────────────┐
                                │  Google Fonts REST API   │
                                │  fonts.googleapis.com    │
                                └─────────────┬────────────┘
                                              │ nightly cron + on-demand sync
                                              │ (server-side)
┌──────────────────┐  bearer JWT  ┌───────────▼─────────────┐    SQL    ┌────────────────┐
│  Web (React 18) ├──────────────▶│   Express 5 server      ├──────────▶│  Postgres 16   │
│  Vite :5173      │              │   :3001                 │           │  - 9 tables    │
│                  │◀──── JSON ───┤   - /api/auth/*         │           │  - 6 enums     │
│  - FontBrowser   │              │   - /api/fonts/*        │           └────────────────┘
│  - FontPreview   │              │   - /api/collections/*  │
│  - Collections   │              │   - /api/activation/*   │    Redis  ┌────────────────┐
│  - Activation    │              │   - /api/integrations/* ├──────────▶│  Redis 7       │
│  - Admin         │              │   - /api/admin/*        │           │  - rate limit  │
└──────────────────┘              │   - /api/updates/*      │           │  - preview     │
                                  │                         │           │    cache 24h   │
                                  │   Services:             │           │  - import jobs │
                                  │   - googleFonts sync    │           │  - pub/sub     │
                                  │   - fontIngestion       │           │    (activation │
                                  │   - preview (canvas)    │           │     channel)   │
                                  │   - adobeFonts (recv)   │           └────────────────┘
                                  │   - activation          │
                                  └───────────┬─────────────┘
                                              │ read/write
                                              ▼
                                  ┌──────────────────────────┐
                                  │  fonts-data Docker vol   │
                                  │  /fonts/local/{family}/  │
                                  │  /fonts/google/{family}/ │
                                  │  /fonts/adobe/{machine}/ │
                                  └──────────────────────────┘
                                              ▲
                                              │ scan + upload binaries (Adobe)
                                              │ Bearer JWT
                                              │
┌─────────────────────────────────────────────┴──┐
│  Electron 31 desktop (macOS Tahoe, arm64)      │
│  ┌──────────────────────────────────────────┐  │
│  │  Main process (Node)                     │  │
│  │  - electron-updater (24h check)          │  │
│  │  - 60-second polling of /activation      │  │
│  │  - diffs against last seen, filters out  │  │
│  │    source='adobe', sends paths to bridge │  │
│  │  - spawns + manages Swift bridge child   │  │
│  └────────────────┬─────────────────────────┘  │
│                   │ JSON lines on stdin/stdout │
│                   ▼                            │
│  ┌──────────────────────────────────────────┐  │
│  │  swift-bridge CLI                        │  │
│  │  - CTFontManagerRegisterFontsForURL      │──┼──▶ macOS font system
│  │    (scope: .user)                        │  │
│  │  - CTFontManagerCreateFontDescriptorsF.. │  │   (CoreText)
│  │    for Adobe livetype probing            │  │
│  │  - NSWorkspace frontmost-app watcher     │  │
│  └──────────────────────────────────────────┘  │
│                                                │
│  Renderer (React + Vite, packaged as static):  │
│  - sign-in screen                              │
│  - active fonts panel (split Adobe / non-Adobe)│
│  - one-click collection activate / deactivate  │
└────────────────────────────────────────────────┘
```

## Data ownership

| Source       | Catalog populated by                        | Binary lives          | System-activatable |
|--------------|---------------------------------------------|-----------------------|--------------------|
| `local`      | Admin upload via `POST /api/fonts/import`   | `/fonts/local/…`      | yes                |
| `google`     | Server sync from Google Fonts API           | `/fonts/google/…`     | yes                |
| `adobe`      | Desktop scans `~/Library/.../livetype/.r/` → posts metadata, then uploads binaries | `/fonts/adobe/{machineId}/…` | **no** (preview/browse only — policy) |

The Adobe restriction is enforced at exactly one place:
`desktop/src/main.ts:applyActivationDiff` filters `source === 'adobe'` out of
both `bridge.activate(...)` and `bridge.deactivate(...)`. The server happily
records Adobe entries in `user_font_activations`; only the desktop refuses to
hand the paths to CoreText.

## End-to-end activation data flow

User clicks "Activate" on a font in the web dashboard:

1. `POST /api/activation/activate` with `{ fontIds: [...] }` (auth via Bearer JWT)
2. Server `activate()` upserts into `user_font_activations`, appends to `activation_events`
3. Server publishes a message to Redis channel `activation:user:{userId}`
4. (a) SSE-subscribed clients (`GET /api/activation/stream`) receive a fresh `state` event
   (b) Polling clients pick up the new state on the next tick (web: 5s, desktop: 60s)
5. On the desktop, `runPoll()` fetches state, computes the diff against `lastActiveFonts`
6. For newly active **non-Adobe** entries with a `filePath`, the diff is sent to `bridge.activate(paths)`
7. Swift binary calls `CTFontManagerRegisterFontsForURL(url, .user, ...)` for each path
8. Font is live in every macOS application within a few hundred ms

Deactivation is the inverse: server removes the `user_font_activations` row,
publishes, desktop diffs, Swift unregisters.

## Source layout

```
typestack/
├── docker-compose.yml          dev stack: pg, redis, server, web
├── docker-compose.prod.yml     prod overlay: nginx, prod server, no host ports
├── infra/nginx/typestack.conf  reverse-proxy config consumed by prod compose
├── server/                     Express + services
│   ├── migrations/             SQL migrations (0001 → 0009)
│   ├── src/
│   │   ├── config/env.ts       zod-validated env loader
│   │   ├── db/                 pg pool + programmatic migrator
│   │   ├── redis/              ioredis singleton
│   │   ├── lib/                errors, sse, jobs, swagger, upload, pagination
│   │   ├── middleware/         auth, validate, rateLimit, errorHandler, requestId
│   │   ├── models/             font, collection, user, activation (snake → camel)
│   │   ├── services/           auth, googleFonts, fontIngestion, preview,
│   │   │                       adobeFonts, activation
│   │   ├── controllers/        thin HTTP layer per route group
│   │   ├── routes/             route registration with OpenAPI annotations
│   │   ├── validators/         zod schemas for body/query/params
│   │   └── types/api.ts        vendored shared API types
│   └── vitest.config.ts        unit + integration test config
├── web/                        React dashboard
│   ├── src/api/                fetch wrapper + per-route-group modules
│   ├── src/stores/             zustand auth store (persisted to localStorage)
│   ├── src/components/         Layout, ProtectedRoute, FontCard, CollectionPicker
│   └── src/pages/              LoginPage, FontBrowser, FontPreview, Collections,
│                               Activation, Admin
├── desktop/
│   ├── src/main.ts             Electron main: tray, BrowserWindow, polling
│   ├── src/bridge.ts           SwiftBridge spawn + line-delimited JSON protocol
│   ├── src/preload.ts          contextBridge-exposed IPC surface
│   ├── src/serverClient.ts     HTTP client used by main (refresh-on-401)
│   ├── src/renderer/           login screen + activation panel UI
│   ├── swift-bridge/           Swift Package — CoreText helper
│   └── electron-builder config in package.json (mac arm64, macOS 26 min)
├── shared/types/               canonical TS types (server + web vendor copies)
├── tests/e2e/                  Playwright specs
└── docs/                       you are here
```

## Decisions worth knowing about

These diverge from a literal reading of the original build spec; see also the
memory bank entry `project-typestack-decisions`.

1. **Refresh tokens are opaque (not JWTs) and stored hashed in a dedicated
   `refresh_tokens` table** — replaces the spec's single `users.refresh_token_hash`
   column so the same user can be signed in on web + desktop simultaneously,
   and each session can be revoked independently.
2. **Adobe Fonts: preview/browse only.** The spec said to activate them via
   CoreText; that would violate the Adobe Fonts licensing. The server still
   stores their metadata and binaries (for previewing), the desktop just
   refuses to register them with the system.
3. **Architecture target: macOS 26 (Tahoe), arm64 only.** No universal binary,
   no Intel build — the fleet is 2026-era M-series Macs.
4. **Generic prod Docker Compose, no host-specific tuning.** `docker-compose.prod.yml`
   works on any Linux VPS with Docker + nginx. See `docs/DEPLOY.md`.
5. **CSS grid, not `react-window`, in the font browser** — perceived perf is
   fine at the current dataset sizes. Swap in `FixedSizeGrid + AutoSizer` later
   if performance regresses.
6. **vitest for desktop tests instead of Jest** — keeps one test runner across
   the codebase; behaviour-equivalent.
