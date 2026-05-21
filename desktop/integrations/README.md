# Creative tool integrations

TypeStack already activates fonts at the macOS CoreText level, which means any
app that uses the system font picker — Adobe Creative Cloud, Sketch, Figma
desktop, Pages, Keynote, Linear, Notion, etc. — sees the activations
immediately. That covers the 80% case.

This directory holds **first-party plugins** that go deeper: showing the
team's TypeStack libraries *inside* the creative app, surfacing missing-font
resolution at the point of friction, and reporting actively-used fonts back
to TypeStack so we can show "in use right now" status.

Each integration is its own deliverable with its own build chain and lives
side-by-side here so they share types and the small bit of common code in
`shared/`.

## Folders

| Folder      | Status   | Notes                                                                  |
|-------------|----------|------------------------------------------------------------------------|
| `adobe/`    | scaffold | UXP-based panel for Photoshop / Illustrator / InDesign (2026+ versions) |
| `figma/`    | scaffold | Figma plugin manifest + auth bootstrap                                 |
| `shared/`   | scaffold | Common TypeScript types + auth helpers shared by every integration    |

## Architecture

```
            ┌─────────────────────────┐
            │ TypeStack server (REST) │
            └─────────────┬───────────┘
                          │
        ┌─────────────────┼─────────────────┐
        │                 │                 │
   ┌────▼────┐       ┌────▼────┐       ┌────▼────┐
   │ Desktop │       │  Adobe  │       │  Figma  │
   │ Electron│       │   UXP   │       │ plugin  │
   └─────────┘       └─────────┘       └─────────┘
       │                  │                 │
   CoreText           Adobe app         Figma fonts API
   activate/          font picker       (read-only —
   deactivate         (read + write)    Figma uses system fonts)
```

Every integration:

1. Authenticates against the same `/api/auth/login` + refresh-token flow
   (small reusable client in `shared/auth.ts`).
2. Pulls the user's libraries, favorites, and tag taxonomy.
3. Reports "in use" font references back where the tool exposes them.

## Next steps per integration

See each subfolder's `README.md`.
