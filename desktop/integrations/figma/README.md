# Figma plugin

A Figma plugin that surfaces the team's TypeStack libraries inside Figma and
resolves missing fonts on imported designs.

## Scope (what Figma actually lets us do)

Figma uses the operating system's font list — the plugin sandbox cannot
register fonts. That's fine: TypeStack already activates fonts via CoreText
on each user's Mac, and Figma sees those activations.

Where the plugin earns its keep:

1. **Browse libraries inside Figma** — pulls libraries from the TypeStack API
   and shows the team's curated list (with previews) without leaving Figma.
2. **Missing-fonts triage** — Figma exposes `figma.listAvailableFontsAsync()`
   and missing-font references on imported designs. The plugin pipes those
   names to `/api/missing-fonts/resolve` and shows replacement suggestions.
3. **"In use" reporting** — walks the document and collects font names; sends
   them back to TypeStack for usage analytics.

## What's here

- `manifest.json` — Figma plugin manifest including network access for the
  TypeStack API.
- The actual `code.ts` / `ui.html` aren't checked in yet — see "Next steps".

## Next steps

1. `npx create-figma-plugin typestack` to scaffold a TS plugin with React UI.
2. Replace the template manifest with the one in this folder.
3. Import `../shared/typestackClient.ts` into the UI. Persist tokens via
   `figma.clientStorage.setAsync`.
4. Implement the two menu commands in the manifest.
5. Submit to the Figma Community when stable, or distribute privately to the
   org via Figma's "shared with team" plugin link.
