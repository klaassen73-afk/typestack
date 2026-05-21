# API

The TypeStack server publishes a complete OpenAPI 3.1 specification, generated
from JSDoc annotations on each route. **Use the live docs as the source of
truth — this page is just a pointer + the things you'd want to know before
you start clicking around.**

| Endpoint               | What it is                                          |
|------------------------|-----------------------------------------------------|
| `/api/docs`            | Swagger UI (try-it-out console)                     |
| `/api/openapi.json`    | Raw OpenAPI 3.1 spec (paste into Postman, Insomnia) |

In dev: <http://localhost:3001/api/docs>

## Authentication

Every endpoint except `/api/auth/*`, `/api/health`, `/api/updates/*`, and the
swagger surfaces require a Bearer JWT.

### Login

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "...", "password": "...", "machineId": "stable-per-device" }
```

Returns:

```json
{
  "accessToken": "<JWT, 15min default TTL>",
  "refreshToken": "<opaque random string, 7 day default TTL>",
  "expiresIn": 900,
  "refreshExpiresIn": 604800,
  "user": { "id": "...", "email": "...", "name": "...", "role": "admin|user" }
}
```

### Subsequent requests

```http
GET /api/...
Authorization: Bearer <accessToken>
```

### Refresh

When the access token expires (server returns 401), exchange the refresh token:

```http
POST /api/auth/refresh
Content-Type: application/json

{ "refreshToken": "<...>", "machineId": "stable-per-device" }
```

**Refresh tokens are single-use.** Each refresh returns a new pair; the old
refresh token is immediately revoked. Replaying it returns 401.

**Refresh tokens are bound to a machineId.** Presenting a token from a
different machineId than it was issued for returns 401 *and defensively
revokes the token* (treats it as suspected theft).

### Logout

```http
POST /api/auth/logout
Content-Type: application/json

{ "refreshToken": "<...>" }
```

Idempotent: revokes the refresh token. Other sessions for the same user (web
and desktop simultaneously) are unaffected.

## Per-request observability

Every response includes:

- `X-Request-Id` — UUID echoed back from the request, or generated if absent.
  Useful for grepping `docker compose logs server` when debugging a failed call.
- `RateLimit-*` headers (draft-7 format) on rate-limited routes.

## Error shape

Errors are always JSON with this shape:

```json
{
  "error": {
    "code": "UNAUTHORIZED" | "VALIDATION_ERROR" | "NOT_FOUND" | "FORBIDDEN"
          | "CONFLICT" | "RATE_LIMITED" | "NOT_IMPLEMENTED" | "INTERNAL_ERROR",
    "message": "human-readable",
    "details": { /* present on VALIDATION_ERROR with zod's flattened issue tree */ },
    "requestId": "uuid-of-this-request"
  }
}
```

Status codes match the `code`: `UNAUTHORIZED` → 401, `FORBIDDEN` → 403, etc.

## Rate limits

| Routes                | Limit                |
|-----------------------|----------------------|
| `/api/auth/*`         | 100 req / min per IP |
| Everything else       | 1000 req / min per authenticated user (falls back to IP for unauthenticated) |

Limits are enforced via Redis. Exceeding them returns 429 with
`{ error: { code: "RATE_LIMITED", message: "Too many requests" } }`.

## Real-time activation stream (SSE)

```http
GET /api/activation/stream
Authorization: Bearer <accessToken>
```

Returns a `text/event-stream` that pushes a `state` event with the full
`ActivationState` payload whenever the user's active fonts change. Backed by
a per-user Redis pub/sub channel.

Used by the desktop client; the web dashboard uses polling instead because
the browser's native `EventSource` doesn't allow custom headers (and passing
the JWT in a query string is unsafe).

## Special endpoints

### Font preview

`GET /api/fonts/:id/preview?text=Aa Bb&size=48&width=800&bg=ffffff&fg=000000`

Returns a `image/png`, server-rendered via node-canvas + opentype.js. Cached
in Redis for 24h keyed by `(fontId, all query params md5)`. Use directly as
`<img src="...">` in your renderer.

`GET /api/fonts/waterfall/:id?text=...&width=...`

Same idea, but renders the text at 8/10/12/14/18/24/36/48/72pt stacked
vertically.

### Font import progress (SSE)

`GET /api/fonts/import/progress/:jobId`

After `POST /api/fonts/import` returns a `jobId`, subscribe to this stream to
get `progress` events as the ingestion service parses files. Emits `snapshot`
once on connect, then `progress` events on every state change.

### Adobe scan + upload (two-stage)

1. Desktop walks `~/Library/.../livetype/.r/`, gathers metadata via CoreText,
   computes SHA-256 of each binary as a stable `sourceId`
2. `POST /api/integrations/adobe/scan` with the metadata list → server returns
   `missingBinaries: string[]` (sourceIds not yet uploaded)
3. `POST /api/integrations/adobe/upload?machineId=...` with multipart files —
   each file's `fieldname` is the corresponding `sourceId`
4. Subsequent scans return `missingBinaries: []` once all binaries are present

## Generated clients

The OpenAPI spec at `/api/openapi.json` is consumable by any
codegen — `openapi-generator-cli`, `openapi-typescript`, etc. The web client in
this repo intentionally uses hand-written typed fetch wrappers under
`web/src/api/` rather than codegen because the API surface is small enough.
