# 0249 Reference Face Masks

Date: 2026-10-31

Status: active

Related: [ADR 0024](../../docs/decisions/0024-keep-media-slicing-out-of-app-state.md),
[ADR 0041](../../docs/decisions/0041-keep-ai-artifacts-and-prompts-opaque.md),
[ADR 0088](../../docs/decisions/0088-use-exact-request-references-and-source-derived-image-continuation.md),
[ADR 0114](../../docs/decisions/0114-describe-models-as-skill-data-in-codex-panels.md).

## Review Attention

- **The agent paints the mask, like it crops storyboard sheets today.** Under
  ADR 0024 the agent owns looking at the image, deciding where to cut and
  doing the cut with its own tools. Face masks follow the same rule. Studio
  adds no image library, never touches pixels and does not change ADR 0041.
- **No new table.** The masked copy has a fixed name next to its source:
  `<source path without extension>.face-masked.<same extension>`. Core works
  out the source from the name. Whether the file exists is the cache.
- **Added beyond the literal request:**
  - Two Core commands. `renku asset face-mask import` copies the agent's
    painted file from `tmp/` to the fixed name: every other agent file enters
    Project folders through a Core import, so this one does too.
    `renku asset face-mask show` returns the fixed path and whether it exists,
    because the storage conventions forbid skills from building durable file
    names.
  - A narrow, documented exception to the storage rule that paths are never
    parsed: Core reads the source path from a `.face-masked` name only to
    check the source is an active image.
  - Empty Trash also moves a source's masked copy, so deleting a sheet leaves
    no orphan file behind.
- **New or changed contracts:** the commands above; Core reference resolution
  accepts a `.face-masked` copy of a registered image; the reference view gains
  `faceMasked: true` (a flag, not a path, because the Codex panel never
  receives project paths); new diagnostic codes under Contracts; a short ADR 0129
  recording the naming rule.
- **Kept unchanged:** sheet generation and layout; the AssetFile model (the
  masked copy is never an AssetFile, so no Studio list shows it); ADR 0041;
  Shot Plan reference imports; model knowledge stays in Skills.
- **Trade-off to accept:** redoing a mask replaces the file under the same
  name (`--replace`). Older generations that used it then show the newer copy
  in their References tab. Masks are rarely redone, so the plan accepts this
  in exchange for no table.
- **Assumption:** the agent has an image tool. Pillow and ImageMagick are
  already what agents use for storyboard crops on this machine. The skill
  names no specific tool, just as the crop guide doesn't.
- **Skills side (studio-skills):** a new face-mask guide for the agent, and
  mid-gray (18% gray, about #777777) backdrop wording for character sheet,
  prop sheet and casting candidate guides.
- **Not included:** automatic face finding, a mask editor in Studio, and a
  per-model on/off switch in Studio.

## Summary

Some video models hold a character's face better when the full-body views of a
reference sheet have their faces blanked out, leaving one large close-up as the
only face source. Directors should not have to generate masked sheets. When a
request uses a sheet as a video reference, the agent paints white ovals over
the small faces in a copy, checks it by eye and imports it under a fixed name
next to the sheet. The request points at that copy. Core recognises the name,
treats the copy as a reference derived from the registered sheet, and the
References tab shows it with a "Faces masked" label. The copy never appears in
any other Studio view.

## Context

- ADR 0024: the agent owns visual inspection, crop decisions and slicing.
  Studio stores no crop boxes or extraction details. The storyboard sheet guide
  forbids fixed crop coordinates and new crop dependencies. Face masks are the
  same kind of agent-side image preparation.
- ADR 0088: request references are `{ $file, reviewLabel, promptMention? }`
  markers. `media-generation-review/reference-files.ts` resolves a path to a
  registered AssetFile; an unregistered file gets "Referenced file has not
  been imported".
- Agents already prepare files in `tmp/media/` with Python (Pillow) or
  ImageMagick, as in the Urban Basilica storyboard and Shot Plan work.
- ADR 0114: which models benefit from masking is model knowledge, kept in
  studio-skills model guides as agent guidance.
- Codex uses `sharp` only to make 256-pixel reference thumbnails for its
  panels. It stays as is.

## Architecture Shape Gate

- **Naming:** `packages/core/src/server/project-asset-files/naming/face-masked-names.ts`,
  because `project-asset-files` is the sole durable path owner.
  `faceMaskedPathFor(sourcePath)` and `faceMaskedSourcePath(path)` (returns the
  source path, or null if the name doesn't follow the rule). Pure string
  functions, exported from the `project-asset-files` index.
- **Owner:** `packages/core/src/server/face-masked-references/`.
  - `index.ts`: exports only.
  - `target.ts`: `readFaceMaskTarget` checks the source AssetFile and returns
    its fixed copy path and whether the copy exists.
  - `show.ts`: `showFaceMaskedReference`.
  - `import.ts`: `importFaceMaskedReference` checks the `tmp/` file envelope,
    then copies to the fixed name through a staged file and rename. There is
    no database write, so no write-set.
  - `resolution.ts`: `resolveFaceMaskedReferenceFile` returns `available` only
    when the source is a registered, available image AssetFile and the copy
    exists without symlinks.
- **Reference resolution:** `media-generation-review/reference-files.ts` calls
  `resolveFaceMaskedReferenceFile` for a path that is not an AssetFile and
  matches the name rule, before its existing untracked check. No other mask
  logic lives there.
- **Trash:** the Empty Trash file list adds each moved image source's
  `.face-masked` copy when it exists. Discard leaves files in place, so
  restoring a discarded source needs no change.
- **CLI:** `packages/cli/src/commands/asset-file/face-mask.ts` parses flags,
  calls Core and formats output. It is one `face-mask` case in the existing
  `asset-file/commands.ts` dispatch.
- **Studio:** the reference card shows a "Faces masked" badge when
  `faceMasked` is set. The reference-file route needs no change,
  because it already serves whatever Core resolves.
- **Forbidden:** any image library or pixel work in Core, CLI or Studio;
  storing mask boxes; a new table; registering the copy as an AssetFile; a
  generic "derived file" suffix registry built for this one case.

Stop and revise if `reference-files.ts` grows mask rules beyond one call, or if
any code outside `face-masked-names.ts` builds or parses `.face-masked` names.

## Contracts

**Naming rule:** for a registered image AssetFile at
`cast/ottavio/costume-sheet-g003.png`, the copy is
`cast/ottavio/costume-sheet-g003.face-masked.png`. Same folder, same
extension. A source that is itself a `.face-masked` name is refused.

**Regenerated or edited sheets:** every generated or edited image is a new
AssetFile at a new path with its own `-gxxxx` suffix (ADR 0088), and
`renku asset update` changes metadata only. A new sheet therefore has no
`.face-masked` copy until the agent paints one; an old sheet's copy can never
stand in for it. Empty Trash moving the copy with its sheet means a reused
path never inherits an old copy. The skill tells the agent to start from the
costume's currently picked sheet (reported by Scene generation context) and
ask Core for its masked path with `face-mask show`.

**Commands:**

```bash
renku asset face-mask show --project <p> --asset-file <source-id> --json
renku asset face-mask import --project <p> --asset-file <source-id> --file tmp/media/<painted>.png [--replace] --json
```

- The source must be an active, ready image AssetFile.
- `--file` must be a Project-relative file under `tmp/` with the source's
  extension. Core does not read the image, so it doesn't check pixel size;
  the agent's own visual check covers that.
- Without `--replace`, an existing copy is an error. With it, the copy is
  replaced.
- `show` returns `{ sourceAssetFileId, sourceProjectRelativePath,
  faceMaskedProjectRelativePath, exists }`.
- `import` returns `{ sourceAssetFileId, sourceProjectRelativePath,
  faceMaskedProjectRelativePath, replaced }`.

**Request marker:** unchanged shape. The agent writes the copy's path in
`$file`, for example `{ "$file": "cast/ottavio/costume-sheet-g003.face-masked.png",
"reviewLabel": "Ottavio costume sheet, faces masked" }`.

**Reference view:** `MediaGenerationReferenceView` gains optional
`faceMasked: true`, set when the path resolved through the naming rule.

**Diagnostics:**

- `CORE_FACE_MASKED_REFERENCE_SOURCE_INVALID`: the source is missing,
  discarded, not ready, not an image, or itself a masked copy.
- `CORE_FACE_MASKED_REFERENCE_FILE_INVALID`: the painted file is outside
  `tmp/` or has a different extension. All issues are collected.
- `CORE_FACE_MASKED_REFERENCE_EXISTS`: a copy exists and `--replace` was not
  given.
- A request whose masked copy or source is unavailable keeps today's
  "Referenced media is unavailable" warning.

## Implementation Slices

1. **Core naming and resolution.** `face-masked-names.ts` and
   `resolution.ts`, plus the one call in `reference-files.ts` and the
   `faceMasked` view field in `local-media.ts`.
2. **Core show and import.** `target.ts`, `show.ts` and `import.ts`.
3. **Trash.** Include the copy when Empty Trash moves its source.
4. **CLI.** `asset-file/face-mask.ts` and a `docs/cli/commands.md` entry.
5. **Studio.** "Faces masked" badge on `media-generation-reference-card.tsx`,
   using existing `src/ui` primitives.
6. **Skills (studio-skills).** New
   `skills/media-producer/references/reference-face-masks.md`:
   - when to mask: full-body panels where the face is small, never the
     close-up, and only for video routes whose model guide recommends it;
   - how: check whether the `.face-masked` copy already exists and reuse it;
     otherwise paint white ovals over the faces in a `tmp/media/` copy with
     the agent's own image tool, look at the result, redo it if any face
     shows, then import with `renku asset face-mask import`;
   - in the request, use the copy's path with a label that says faces are
     masked.

   Add mid-gray backdrop wording to `cast-character-sheets.md`,
   `prop-sheet.md` and `cast-casting-candidate.md`.
7. **Docs.** ADR 0129 "Name face-masked reference copies by convention"; a
   storage conventions note that `.face-masked` copies are not AssetFiles and
   are the one parsed derived name.

## Tests And Guardrails

- `face-masked-names.ts`: round trip, refusal of nested masked names, paths with dots in
  folder names.
- Resolution: copy of an active image source resolves as available with
  `faceMasked`; discarded or non-image source, or missing copy, is
  unavailable; an unrelated unregistered file still gets "not imported".
- Import: copies into place; wrong folder or extension fails with every
  issue listed and nothing written; an existing copy without `--replace`
  fails; `--replace` overwrites.
- Trash: Empty Trash moves the copy with its source.
- Regeneration: after an image edit of a masked sheet, the new sheet's
  masked path resolves as unavailable until a copy is imported for it, and
  the old sheet's copy is untouched.
- Visibility: AssetFile listings for the owner don't change after an import.
- Architecture: an import-boundary test that core, CLI and Studio source
  import no image-processing library.
- CLI delegation test; Studio badge test with a fictional reference.

## Final Verification

- `pnpm build:core`, `pnpm test`, `pnpm lint`, `pnpm check`.
- Urban Basilica: have the agent mask one character sheet with the new guide,
  import it, write a request that uses it, run `renku generation preview` and
  check the References tab shows the masked copy and the badge.
- Inspect `git diff --stat` and the changed files for size and shape; confirm
  `index.ts` is exports only.

## Completion Checklist

### Review Area

- [ ] No image library or pixel work in Core, CLI or Studio.
- [ ] The masked copy is never an AssetFile and appears in no Studio list.
- [ ] Only `face-masked-names.ts` builds or parses `.face-masked` names.
- [ ] No model or provider knowledge outside studio-skills.

### Architecture And Contracts

- [ ] `renku asset face-mask show` and `import` added; no other new commands.
- [ ] `faceMasked` view field added; marker shape unchanged.
- [ ] All new failures use the listed diagnostic codes.

### Implementation Slices

- [ ] Slice 1: naming and resolution.
- [ ] Slice 2: show and import.
- [ ] Slice 3: trash.
- [ ] Slice 4: CLI.
- [ ] Slice 5: Studio badge.
- [ ] Slice 6: studio-skills face-mask guide and backdrop wording.
- [ ] Slice 7: ADR 0129 and storage conventions note.

### Tests And Guardrails

- [ ] Naming, resolution, import, trash and visibility tests pass.
- [ ] No-image-library import-boundary test added.
- [ ] CLI and Studio tests use fictional references only.

### Documentation

- [ ] `docs/cli/commands.md` documents the command.
- [ ] Historical plans untouched.

### Final Verification

- [ ] Root build, test, lint and check pass.
- [ ] Urban Basilica preview shows the masked copy and badge.
- [ ] `git diff --stat` reviewed; no formatting churn; large files inspected.
- [ ] No checklist item satisfied by accepting unreviewable code.
