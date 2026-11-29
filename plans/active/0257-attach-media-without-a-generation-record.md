# 0257 Attach Media Without A Generation Record

Status: complete (2026-11-11)
Date: 2026-11-11

## Review Attention

- **Behavior change, both editions.** Eight media purposes stop requiring a
  generation record (`generationProvenance`). Any image, video or audio file
  can be attached to them, whatever made it: Renku, a provider's website or
  MCP server, another app, a camera, or a person editing by hand.
- **Unchanged.** A record, when given, is validated and kept exactly as today,
  including the edit checks that a record names the edited file. The other
  purposes, Studio's screens, the CLI flags and the database schema do not
  change.
- **Removed rule.** ADR 0086's consequence "Required-provenance purposes fail
  before writing" is replaced by new ADR 0136. ADR 0134's cloud limitation goes
  away with it.
- **Renamed diagnostic.** `CORE_MEDIA_GENERATION_PROVENANCE_REQUIRED` is no
  longer thrown by attachment. Inspection of a file that has no record throws
  `CORE_MEDIA_GENERATION_PROVENANCE_MISSING` instead (no alias).
- **One visible UI change.** A dialogue audio take without a record no longer
  says "Generated audio"; its model line is left empty.
- **Data question for the user.** One Urban Basilica clip video carries a
  made-up record (provider `external`, model `user-supplied-video`). Removing it
  is a one-time change to the user's project and needs approval (decision 1).
- **Not included.** A Studio button for adding your own file to these slots
  (decision 2); writing records for cloud generations (separate follow-up).

## Summary

Today Renku refuses a file for eight purposes unless it comes with the record
`renku generation execute` writes. That blocks:

- a video made on a provider's website, or filmed, as a clip take;
- an image or video edited by hand as a new version;
- recorded dialogue as a dialogue audio take;
- every one of these purposes in Renku Cloud, where generation runs through the
  provider's own MCP server and no record is written.

The fix makes the record optional for those eight purposes. With a record,
nothing changes. Without one, the file is attached as outside media
(`origin: 'external'`), and Studio simply has no "how it was made" view for it.

## Context

- ADR 0086 (skill-directed engines and asset generation provenance): introduced
  per-asset records and the "required-provenance purposes" consequence this
  plan removes.
- ADR 0090 and ADR 0112 (dialogue audio): the record is the only place that
  remembers which route made a take. That stays true for takes that have one;
  a take without one has no route.
- ADR 0134 (cloud edition): lists the attachment limit this plan lifts.
- `docs/architecture/reference/project-files-and-assets.md` and
  `docs/architecture/reference/media-generation.md`.
- Code facts (branch `experimental-cloud-version`):
  - `packages/core/src/server/generation/attachments.ts`:
    `attachGenerationMedia` refuses `image.edit`, `video.edit` and
    `shot-plan.dialogue-audio` without a record, and refuses five asset types
    through `requiresGenerationProvenance`: `shot_plan_video`,
    `shot_plan_video_first_frame`, `shot_plan_video_last_frame`,
    `shot_plan_video_storyboard`, `shot_plan_video_reference` (reached by
    `shot-plan.video-generation`, `shot-plan.video-first-frame`,
    `shot-plan.video-last-frame`, `shot-plan.video-storyboard`,
    `shot-plan.video-reference` and `image.create`).
  - Every other purpose already accepts files without a record and stores them
    with `origin: 'external'`.
  - `image-edit-attachments/source.ts` and `video-edit-attachments/source.ts`
    take the edited file from the target Asset and use the record only to
    check that it names that file.
  - `shot-plan-dialogue-audio/attachment.ts` uses the record only to check it
    describes audio, then stores it.
  - Readers already handle a missing record: Studio shows the inspect button
    only when a record exists; Codex's dialogue direction panel marks takes
    without a record as not from the panel's route; Studio's dialogue audio
    card shows "Generated audio" when there is none.
  - The CLI passes `--provenance` through when given and never requires it.
- Urban Basilica today (read-only check): 19 clip videos, all with records, one
  of them made up (`asset_file_edpyttxm`, "Urban Before the Empire — Slow Push
  In", provider `external`, model `user-supplied-video`, created 2026-07-31);
  10 shot plan video references already attached without a record through
  `renku shot-plan reference import`.

## Architecture Shape Gate

- **Owner:** `packages/core`. The rule lives where it is today; no adapter
  gains or loses a check.
- **Files that change:**
  - `server/generation/attachments.ts`: the three `PROVENANCE_REQUIRED` throws
    and `requiresGenerationProvenance` are deleted; the function shrinks.
  - `server/image-edit-attachments/source.ts` and
    `server/video-edit-attachments/source.ts`: the record parameter becomes
    optional; the "record must name the source" and media-kind checks run only
    when a record is given.
  - `server/image-edit-attachments/attachment.ts`,
    `server/video-edit-attachments/attachment.ts`,
    `server/shot-plan-dialogue-audio/attachment.ts`: optional record; `origin`
    comes from whether a record is present.
  - New `server/generation/attachment-origin.ts`: one function,
    `attachmentOrigin(record)`, returning `'generated'` or `'external'`, used by
    the four attachment owners instead of four inline ternaries.
  - `server/media-generation-review/inspection.ts`: the renamed diagnostic.
  - `client/shot-plan-dialogue-audio.ts`: `AttachShotPlanDialogueAudioInput`'s
    record becomes optional.
  - Studio: `src/features/movie-studio/shot-plans/shot-plan-dialogue-audio.tsx`
    and `src/ui/media-card/media-card-audio-take.tsx` (model line optional).
- **Forbidden:** a CLI, Studio or Codex check about records; a flag or option
  that marks media as "outside"; any code path that writes a record the caller
  did not give; a fallback that guesses a provider or model.
- **Stop and revise if:** a purpose needs a new branch to accept media without
  a record, or a reader breaks on a missing record in a way that needs more
  than hiding a label.

## Contracts

- `attachGenerationMedia` (core service, `renku media import`): for every
  purpose, `generationProvenance` is optional. Without it the Asset is stored
  with `origin: 'external'` and no record.
- `image.edit` / `video.edit`: the target Asset is the edited source in both
  cases. When a record is given it must describe the right media kind and name
  the source file (`CORE_IMAGE_EDIT_SOURCE_REFERENCE_MISSING`,
  `CORE_VIDEO_EDIT_SOURCE_REFERENCE_MISSING`, unchanged). The new version is
  stored beside the source and left unselected, as today.
- `shot-plan.dialogue-audio`: target Shot Plan and `--turns` still required;
  record optional; when given it must describe audio (unchanged).
- Clip takes: a video attached with `shot-plan.video-generation` and
  `--clip` becomes a take whether or not it has a record. The clip still
  requires the video to be a Shot Plan video for that clip's Shot Plan and
  Previs revision (unchanged).
- Diagnostics: `CORE_MEDIA_GENERATION_PROVENANCE_REQUIRED` is retired;
  `readAssetFileMediaGenerationRequest` throws
  `CORE_MEDIA_GENERATION_PROVENANCE_MISSING` for a file without a record.
- Studio dialogue audio card: `provenance` label becomes `string | null`; null
  renders no model line.

### Worked examples (Urban Basilica)

- **A video made on fal.ai's website as a clip take.** Clip 1 of "The Gun and
  the Treasury — hard-cut Blender previs" has 3 takes.
  `renku media import --project urban-basilica --purpose shot-plan.video-generation --target shot-plan:<id> --previs-revision <id> --clip clip_myjzw6be --source tmp/uploads/gun-take.mp4`
  - Today: `CORE_MEDIA_GENERATION_PROVENANCE_REQUIRED`, nothing written.
  - After: take 4 of clip 1, `origin: 'external'`, no record, no inspect
    button.
- **Urban's profile image edited by hand.**
  `renku media import --purpose image.edit --target assetFile:<id of cast/urban/urban-profile-from-character-she.png> --source tmp/uploads/urban-profile-retouched.png`
  - Today: refused. After: a new unselected version beside the original.
- **A recorded line as dialogue audio.** "Doubt Before Fire", line 3, has one
  Eleven v3 take.
  `renku media import --purpose shot-plan.dialogue-audio --target shot-plan:<id> --turns 3 --source tmp/uploads/line-3-recorded.wav`
  - Today: refused. After: a second take for line 3, selected (as attaching a
    take does today), with no model line on its card.
- **Renku Cloud.** fal.ai's MCP server returns a video URL;
  `renku_upload { fromUrl }` puts it in `tmp/uploads/`; the same import as the
  first example attaches it.

## Implementation Slices

1. **Core rule.** Add `generation/attachment-origin.ts`; make the record
   optional in the three edit/audio owners and their source readers; delete
   `requiresGenerationProvenance` and the three throws in `attachments.ts`;
   rename the inspection diagnostic; make the client input type optional.
2. **Studio label.** Optional model line on the dialogue audio card; no other
   UI change.
3. **Skills** (studio-skills): rewrite media-producer `SKILL.md`'s "Ordinary
   external media has no generation provenance. Never fabricate provenance
   merely to satisfy a generated-only purpose." to say outside media attaches
   without `--provenance` for every purpose, and an agent never writes a
   record itself; drop the "cannot be attached this way yet" sentences from
   `fal-ai-media-provider`'s Renku Cloud section.
4. **Urban Basilica record (only if decision 1 is "remove").** Back up
   `.renku/project.sqlite`, then clear the record and set `origin` to
   `external` for `asset_file_edpyttxm` only, through a one-off SQL statement
   run once by hand (no code, no migration). Verify Studio still plays the take.
5. **Docs.** ADR 0136; update the two reference docs and
   `docs/architecture/cloud-edition.md`'s known limits.

## Tests And Guardrails

- Core, per purpose (`shot-plan.video-generation` with `--clip`,
  `shot-plan.video-first-frame`, `shot-plan.video-last-frame`,
  `shot-plan.video-storyboard`, `shot-plan.video-reference`, `image.create`,
  `image.edit`, `video.edit`, `shot-plan.dialogue-audio`): attaching without a
  record succeeds, stores `origin: 'external'` and a null record; attaching
  with a record still stores it with `origin: 'generated'`.
- Edits: a record that does not name the source is still refused; without a
  record the source comes from the target Asset and lineage matches the
  record case.
- The existing `reference-import.test.ts` case that expects the refusal is
  changed to expect success.
- Inspection of a file without a record fails with
  `CORE_MEDIA_GENERATION_PROVENANCE_MISSING`.
- Studio: a dialogue audio take without a record renders no model line.
- No architecture test change: the rule stays in core's existing owners.

## Documentation

- New `docs/decisions/0136-accept-media-without-a-generation-record.md`,
  superseding ADR 0086's required-provenance consequence and lifting ADR
  0134's limitation.
- `docs/architecture/reference/project-files-and-assets.md` (the `video.edit`
  line "Core requires that source path exactly once in safe video
  provenance") and `docs/architecture/reference/media-generation.md`.
- `docs/architecture/cloud-edition.md` known limits.
- studio-skills: media-producer `SKILL.md`, `fal-ai-media-provider` cloud
  section.

## Final Verification

- `pnpm --filter @gorenku/studio-core test`, `pnpm --filter @gorenku/studio test`,
  `pnpm --filter @gorenku/studio-codex test`, then `pnpm check` and `pnpm test`.
- studio-skills `pnpm test`.
- Hands-on, local: attach a video made outside Renku as a clip take in Urban
  Basilica and play it in Studio; attach a hand-edited image as a new version.
- Hands-on, cloud (`wrangler dev`): the same clip-take import through
  `renku_command` after `renku_upload { fromUrl }`.
- Shape review: `git diff --stat`; `attachments.ts` is shorter; no new
  branch per purpose; no check outside core.

## Completion Checklist

### Review Area

- [x] User answered decision 1 (made-up record) and decision 2 (Studio button):
      remove the record; no Studio button in this change.
- [x] The rule stays in core's existing attachment owners.
- [x] No new broad dispatcher, catch-all helper or god file.

### Architecture And Contracts

- [x] Record optional for all eight purposes; kept and validated when given.
- [x] `origin` from `attachmentOrigin` in all four attachment owners.
- [x] `CORE_MEDIA_GENERATION_PROVENANCE_REQUIRED` gone; inspection uses
      `CORE_MEDIA_GENERATION_PROVENANCE_MISSING`; no alias.
- [x] No CLI, Studio or Codex record checks added.

### Implementation Slices

- [x] 1. Core rule.
- [x] 2. Studio label.
- [x] 3. Skills wording.
- [x] 4. Urban Basilica record (approved), with a backup first:
      `.renku/project-database-backups/project-before-removing-made-up-record-20261111T100429Z.sqlite`.
- [x] 5. Docs and ADR 0136.

### Tests And Guardrails

- [x] Per-purpose attach without and with a record.
- [x] Edit checks still refuse a record that does not name the source.
- [x] Inspection diagnostic test.
- [x] Studio dialogue card test.

### Documentation

- [x] ADR 0136 written; reference docs and cloud-edition.md updated.
- [x] Skills updated in studio-skills.

### Final Verification

- [x] Focused package tests, then `pnpm check` and `pnpm test`.
- [x] Hands-on import done in the local cloud edition: a video fetched from the
      web became take 4 of clip 1 in the sandbox's copy of Urban Basilica (your
      local project was not given a test take).
- [x] `git diff --stat` reviewed; large changed files inspected; no checklist
      item satisfied by accepting unreviewable code.
