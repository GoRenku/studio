# 0129 Name Face-Masked Reference Copies By Convention

Date: 2026-10-31

Status: accepted

Applies [ADR 0024](0024-keep-media-slicing-out-of-app-state.md) and
[ADR 0041](0041-keep-ai-artifacts-and-prompts-opaque.md). Adds one narrow
exception to the "paths are never parsed" rule in
`docs/architecture/project-asset-storage-conventions.md`.
Implemented by plan 0249.

## Context

Many video models take a face from whichever view shows it. When a Character
Sheet goes in as a reference, the small faces of its full-length views
compete with the large close-up. Blanking those faces in the copy sent to the
provider leaves the close-up as the only face source. Directors should not
have to generate masked sheets, and the masked copy should not clutter Studio.

## Decision

- **The agent paints the mask.** As with storyboard slicing, the agent looks
  at the image, paints white ovals over the small faces in a `tmp/` copy with
  its own image tool, and checks the result. Studio never finds faces, never
  reads image contents and has no image-processing dependency.
- **The copy has a fixed name next to its source.**
  `cast/<handle>/costume-sheet-g003.png` has the copy
  `cast/<handle>/costume-sheet-g003.face-masked.png`. Only
  `project-asset-files/naming/face-masked-names.ts` builds or parses the name.
  The copy's existence is the cache; no table stores masks or face positions.
- **Core owns the write.** `renku asset face-mask show` returns the fixed path
  and whether it exists. `renku asset face-mask import` copies the agent's
  painted file into place; `--replace` replaces a wrong copy.
- **The copy is not an AssetFile.** No listing, board or Assets view shows it.
  A request reference names its path directly. Core resolves such a path only
  when its source is an active, ready image AssetFile, and marks the
  reference `faceMasked`, so the References tab shows a "Faces masked" label.
- **Copies follow their source.** A regenerated or edited image is a new
  AssetFile with a new name, so it has no copy until the agent makes one.
  Discarding the source makes the copy unavailable; Empty Trash moves both.
  A matching path registered as an independent AssetFile is not a cache:
  masked-copy import rejects that destination, and source cleanup leaves it alone.
- **When to mask is agent guidance.** The media-producer skill decides which
  references and routes to mask. Studio has no per-model setting.

## Consequences

- Replacing a copy changes what older generations show in their References
  tab, because the name is reused. Masks are rarely redone, so this is
  accepted instead of storing mask records.
  Masked preview URLs include a content hash so replacing the copy bypasses
  previously cached previews without storing additional metadata.
- A future derived reference copy would need its own decision; this does not
  create a general derived-file naming scheme.
