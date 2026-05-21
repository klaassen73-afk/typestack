# Adobe CC integration

A UXP-based panel hosted inside Photoshop, Illustrator, and InDesign (CC 2024+).
The panel shows the team's TypeStack libraries with one-click activation, a
missing-fonts resolver wired to the active document, and a "report what's in
use" hook so TypeStack can show in-use status per font.

This folder is the **scaffold** — it's not buildable yet. What's here:

- `manifest.json` — UXP manifest with the three host targets (PS / ID / ILST)
  and the network permission for the TypeStack API.
- `panel/` — *(stub)* React entry point that will mount the panel UI.
- Shared types come from `../shared/typestackClient.ts`.

## What to build next

1. **Bootstrap**: `npx @adobe/uxp-developer-tool init typestack-panel` produces
   a working host + reload chain. Copy `manifest.json` over the template.
2. **Auth**: reuse `shared/typestackClient.ts`. Persist the session via
   `uxp.storage.localStorage`.
3. **Library list**: GET `/api/collections` + render with the same library /
   font / tag chip patterns as the web app. Cards stay simple; the host app
   does the heavy preview work since the font is already system-active.
4. **Missing-font flow**: when the host doc opens with missing fonts, call
   `/api/missing-fonts/resolve` and render replacement suggestions next to the
   real list.
5. **Reporting "in use"**: hook the host app's document-changed event, gather
   the family names used in the current doc, and POST to a future
   `/api/usage` endpoint (to scope when that ships).

## Why UXP, not CEP

CEP (`*.zxp` extensions) is deprecated in favor of UXP for new development.
UXP also gets us a real React/TS DX, sandboxed network access, and the
guarantee that Adobe will keep shipping it through the 2030+ release cycle.
