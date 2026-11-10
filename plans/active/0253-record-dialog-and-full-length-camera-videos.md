# 0253 Record Dialog And Full-Length Camera Videos

Status: accepted (implemented)
Date: 2026-11-10

## Summary

The Record dialog in the staging view is hard to read. Its list of videos is a
column of text lines that does not read as separate videos, and explainers,
direction cues and a description preview crowd it. This plan:

- **Redesigns the Record dialog** as layout A ("Videos on the scene's clock")
  from the private study `https://claude.ai/artifact/Ber1KmrhFJ6RLH6TnJ1RTs`.
  It lists only the videos that will be recorded, each with a picture and a bar
  on a 0–end ruler.
- **Adds full-length camera videos.** A camera can be set to also film the
  whole staging as its own video. The setting is saved with the staging
  (`fullLength` on the camera) and is changed only from the dialog's
  "+ Full-length video" menu.

The timeline does not change. The user reviews a separate visual page, not
this file.

## Review Attention

- **Added beyond the literal request.**
  - Studio renders small stills for the dialog: one per cut and one per camera.
    The approved mockup shows pictures, and nothing in Studio had them yet.
  - Core gains `stagingCameraOnAirThroughout`. The dialog needs it to disable a
    camera whose full-length video would be the Edit itself, and core's span
    derivation needs the same rule.
  - The saving, done and failed states drop their explainer copy, matching the
    idle redesign.
- **Changed contracts.**
  - `StagingCamera.fullLength?: boolean` goes into the staging type and JSON
    schema. The agent sees it through `renku shot-plan staging schema`.
  - `stagingCoverageSpans` returns one 0–frameCount span for a full-length
    camera.
- **No migrations, deletions or file moves.** The field is optional, so every
  saved staging stays valid. `frame-recorder.ts` loses its renderer setup to a
  shared module.
- **Kept unchanged.** The timeline and `stagingCameraRuns`, the camera
  inspector, the recording upload contract and diagnostics, storage tables,
  the Previs tab, video names and the CLI code.
- **Assumptions.**
  - Duplicating a camera does not copy `fullLength`, since `duplicateCamera`
    builds the copy from the view.
  - A full-length camera's coverage entries stay stored and come back into use
    when full length is turned off.
- **Needs approval.** The whole plan, through the review page.

## Decisions Made By The User (2026-11-10)

| Topic | Decision |
|---|---|
| Dialog layout | A: videos on the scene's clock, cameras added through one menu. |
| Removed from the dialog | Explainer paragraphs, Direction cues, Description, Camera views count, the "exact copy" note. |
| Timeline | Unchanged. No record marker for full length; the Edit and coverage have none either. |
| Where full length lives | Saved with the staging, so Studio and agent recordings make the same videos. |

## Context

- ADR 0131 (staging in Studio), ADR 0132 (extra coverage, one Record making a
  small set of videos), plan 0252 (implemented coverage and previs videos).
- `docs/architecture/data-model-and-storage.md` (staging and coverage video
  storage).
- Studio skills: `previs-staging/references/staging-documents.md` and
  `recording-and-handoff.md` in `$HOME/Projects/aitinkerbox/studio-skills`.
- Real data: Urban Basilica, Scene 04 "The Price of the Bombard"
  (`shot_plan_j95uckah`), 1008 frames at 24 fps, 7 cameras, 9 cuts, one
  coverage stretch on `urban-single` 212–314.

## Product Behavior

### Dialog, ready to record

- **Header.** Title "Record revision 3". One meta line:
  "**3 videos** · 42.0 s · 1280×720 · 24 fps". The count includes the Edit.
- **Ruler.** It runs from 0 to the staging's length, with ticks at the
  smallest step from 1, 2, 5, 10, 15, 30 or 60 s that gives at most six ticks.
  42 s gives ticks at 0, 10, 20, 30 and 40 s.
- **Rows.** The Edit row comes first, then every other video in core's order
  (`stagingCoverageSpans`: by start frame, then camera order). Each row has:
  - a picture: 48×27, the camera's still; the Edit uses a stacked first-cut
    still;
  - a name and a second line:
    - Edit: "9 cuts · 7 cameras";
    - extra coverage: "Extra coverage · 8.8–13.1 s";
    - full length: "Full length", or "Full length · includes its extra
      coverage" when the camera also has coverage stretches;
  - a bar on the ruler:
    - Edit: one cell per cut, filled with that cut's still;
    - extra coverage: the run as the timeline draws it, solid where the cuts
      show it and dashed for the extra;
    - full length: a full-width tinted bar;
  - the duration, e.g. "4.3 s";
  - on full-length rows only, a remove button labelled "Remove full-length
    video".
- **"+ Full-length video"** is a DropdownMenu listing every camera with its
  still, label, lens ("52 mm") and a check when on. Choosing an item turns the
  camera's full length on or off. A camera on air for the whole staging is
  disabled and reads "Already the whole edit".
- **Saving the choice.** Turning full length on or off is a staging edit
  through `staging.edit`. It saves like any other edit and the staging's undo
  reverses it. Record already waits for pending saves.
- **Footer.** "Close" and "Record 3 videos" ("Record 1 video" with only the
  Edit).

### Stills

- Studio renders 160×90 stills from the live staging when the dialog opens,
  using the recorder's own scene renderer:
  - **per cut:** the frame at the middle of the cut's on-air span, through the
    cut's camera;
  - **per camera:** the middle of its first on-air span; with none, the middle
    of its first coverage stretch; with neither, the middle of the staging.
- Picture slots show the muted placeholder until the stills are ready.
- Stills are decoration. If WebGL cannot render them, the slots stay
  placeholders and Record still works; the recorder reports its own errors.
  This is a deliberate, tested behavior, not a hidden fallback.

### Dialog, recording / saving / done / failed

- **Recording.** The list stays and the menu and remove buttons are disabled.
  A progress bar sits under the list with "Recording 3 videos · frame 1,240 of
  2,118". The only button is Cancel.
- **Saving.** "Saving revision 3…".
- **Done.** Title "Revision 3 saved". The list stays as the record of what was
  saved. Buttons: Close and Show in Previs. No explainer text.
- **Failed.** The error and suggestion, as today. Buttons: Close and
  "Record 3 videos".

### Unchanged

The timeline and its camera rows, the camera inspector, the Previs tab chips
and video names ("Revision 3 · The two men and the drawing 0.0–42.0 s"),
clip creation from coverage videos, and the CLI.

## Worked Example (Urban Basilica, "The Price of the Bombard")

The staging camera after the director turns on full length for "The two men
and the drawing":

```json
{ "key": "shared-frame", "label": "The two men and the drawing", "lens": 153,
  "fullLength": true, "placement": { "kind": "fixed", "position": [...], "aim": [...] }, "marks": [...] }
```

`stagingCoverageSpans` before: `[{ camera: "urban-single", startFrame: 212, endFrame: 314 }]`.

After:

```text
{ camera: "shared-frame", startFrame: 0,   endFrame: 1008 }   // full length
{ camera: "urban-single", startFrame: 212, endFrame: 314 }    // extra coverage
```

`stagingRecordingFrameCount` goes from 1008 + 102 = 1110 to
1008 + 1008 + 102 = 2118. Revision 3 then holds the Edit plus two
`shot_plan_previs_coverage_video` rows:

- "Revision 3 · The two men and the drawing 0.0–42.0 s"
- "Revision 3 · Urban across the plan 8.8–13.1 s"

With full length also on for `urban-single`, its coverage stays stored. The
spans become `shared-frame 0–1008` and `urban-single 0–1008` (3 videos).
Turning full length off again brings back `urban-single 212–314`.

## Architecture Shape Gate

### Ownership

- **`packages/core` owns the rule.** Core owns the `fullLength` field, its
  schema and which videos a staging records. Studio, the recorder, the server
  check and the CLI timeout already all call `stagingCoverageSpans` and
  `stagingRecordingFrameCount`; they keep doing so.
- **`packages/studio` owns the dialog projection, the stills and the edit
  transform** that sets the field. Core validates the edited staging on save,
  as for every staging edit.
- **No CLI code changes.** The schema command prints the new field from the
  core schema.

### Core layout

- `client/shot-plan-staging/types.ts`: `StagingCamera.fullLength?: boolean`
  with a doc comment.
- `client/shot-plan-staging/staging-json-schema.ts`: `fullLength: { type:
  'boolean' }` in the camera item.
- `client/shot-plan-staging/camera-runs.ts`:
  - new `stagingCameraOnAirThroughout(staging, cameraKey): boolean`;
  - `stagingCoverageSpans` maps each camera to either its full-length span or
    its runs with extra coverage, then sorts as today;
  - `stagingCameraRuns` is unchanged.
- `client/shot-plan-staging/index.ts`: export the new function (it is the
  module's public entrypoint).

### Studio layout (`features/movie-studio/shot-plans/staging/`)

- `recording/stage-camera-renderer.ts` (new): creates the WebGL renderer,
  `StageWorld` and evaluator for a resolved staging at a given size. Exposes
  `ready()`, `render(frame, cameraKey | 'cut')`, `canvas` and `dispose()`.
- `recording/frame-recorder.ts` (shrinks): uses `stage-camera-renderer.ts` and
  keeps only encoding and the video order.
- `recording/staging-stills.ts` (new): picks the still frames (per cut, per
  camera) and renders them to data URLs with `stage-camera-renderer.ts`.
- `recording/use-staging-stills.ts` (new): a hook that renders the stills once
  per dialog open and disposes the renderer.
- `recording/recording-video-list.tsx` (new): the ruler and the rows. Pure
  projection of `stagingCoverageSpans`, `stagingOnAirSpans` and the cameras.
- `recording/full-length-menu.tsx` (new): the DropdownMenu.
- `recording/record-dialog.tsx` (rewritten, smaller): the dialog shell, header,
  state blocks and footer.
- `edits/camera-edits.ts`: `setCameraFullLength(staging, cameraKey, on)`.
- `staging-tab.tsx`: passes `edit={staging.edit}` to `RecordDialog`.

### Forbidden shapes

- The dialog deciding on its own which videos are recorded, instead of
  rendering `stagingCoverageSpans`.
- A "recording options" parameter on the record API, CLI or recorder page.
- Changes to `stagingCameraRuns`, the timeline lanes or the camera inspector.
- Raw HTML controls in feature code; use `Button`, `DropdownMenu`, `Dialog`
  and `Progress` from `src/ui`.
- A second WebGL scene setup copied into `staging-stills.ts`.

### Stop conditions

Stop and revise the plan if:

- the dialog needs any recording rule core does not export;
- `record-dialog.tsx` grows back into one component holding the rows, the
  menu and the states;
- the shared renderer starts to carry recording-specific encoding.

## Contracts

- `StagingCamera.fullLength?: boolean`: "Also films the whole staging as its
  own video. Omitted means false." Schema: optional boolean.
- `stagingCameraOnAirThroughout(staging: Pick<ShotPlanStaging, 'cuts' |
  'frameCount'>, cameraKey: string): boolean`.
- `stagingCoverageSpans(staging)` uses the same input type plus
  `cameras[].fullLength`. Its output shape `StagingCoverageSpan` is unchanged.
- `setCameraFullLength(staging, cameraKey, on): ShotPlanStaging` (Studio edit
  transform). `on` writes `fullLength: true`; off removes the field.
- `RecordDialogProps` gains `edit(next: ShotPlanStaging): void`.
- No new diagnostic codes. A missing full-length video at upload is the
  existing `CORE_STAGING_RECORDING_COVERAGE_MISMATCH`.

## Implementation Slices

1. **Core rule.** Add the type, schema and `stagingCameraOnAirThroughout`, and
   update `stagingCoverageSpans` and its doc comments. Tests in
   `camera-runs.test.ts` and the staging validation tests.
2. **Shared renderer.** Extract `stage-camera-renderer.ts` from
   `frame-recorder.ts` with no behavior change.
3. **Stills.** Add `staging-stills.ts` and `use-staging-stills.ts`.
4. **Dialog.** Add `setCameraFullLength`, `recording-video-list.tsx` and
   `full-length-menu.tsx`, rewrite `record-dialog.tsx`, and wire
   `staging-tab.tsx`. Tests: `camera-edits.test.ts`, new
   `record-dialog.test.tsx`.
5. **Docs and skills.** ADR 0133, `data-model-and-storage.md`, and the
   studio-skills staging and recording references.

## Tests And Guardrails

- **Core.**
  - A full-length camera yields one 0–frameCount span.
  - Its coverage is absorbed, not listed twice.
  - A full-length camera on air throughout yields no span.
  - Order is by start, then camera order.
  - `fullLength` is accepted by validation; a non-boolean is a schema error.
  - A recording missing the full-length video fails with
    `CORE_STAGING_RECORDING_COVERAGE_MISMATCH` before anything is written.
- **Studio.**
  - `setCameraFullLength` sets and removes the field.
  - Dialog rows for Edit, coverage and full length show the right names,
    second lines and durations.
  - The button reads "Record 3 videos" / "Record 1 video".
  - The menu calls `edit` with the toggled staging; an on-air-throughout
    camera is disabled.
  - Controls are disabled while recording.
  - Placeholders show when stills fail.
- **Guardrail.** Existing import-boundary tests stay green: the studio
  `recording/` folder imports derivation from `@gorenku/studio-core/client`
  only.

## Documentation

- New `docs/decisions/0133-record-full-length-camera-videos.md` (extends 0132).
- `docs/architecture/data-model-and-storage.md`: add one sentence on
  full-length cameras next to the coverage paragraph.
- studio-skills:
  - `previs-staging/references/staging-documents.md`: document `fullLength`
    with the worked example;
  - `previs-staging/references/recording-and-handoff.md`: say that coverage
    videos include full-length ones.
- Plan 0252 is historical and stays untouched.

## Final Verification

- `pnpm --filter @gorenku/studio-core test`, `pnpm test:cli`, and the studio
  tests for the staging folder; then `pnpm check`.
- Record "The Price of the Bombard" in Studio with "The two men and the
  drawing" on full length. Revision 3 should hold three videos with the names
  above, and the Previs tab should show three chips.
- `git diff --stat`. Inspect `record-dialog.tsx`, `frame-recorder.ts`,
  `camera-runs.ts` and the new files for size and shape. Confirm `index.ts`
  only gained an export and that the diff has no formatting churn.

## Implementation Notes (2026-11-10)

- `stage-camera-renderer.ts` is an async factory, `createStageCameraRenderer(resolved, size)`,
  that resolves once image cards load, instead of a renderer with a separate `ready()`.
  `render(frame, cameraKey?)` films through the cut camera when the key is omitted.
- Two small files beyond the shape gate, both to satisfy the fast-refresh lint rule
  (component files export only components):
  - `recording/recording-videos.ts`: the dialog's row projection of `stagingCoverageSpans`,
    shared by the list and the dialog's video count;
  - `recording/still-picture.tsx`: the still slot used by the list rows, the Edit bar and the menu.
- The dialog is 720 px wide with a 260 px name column, so camera labels such as
  "The two men and the drawing" fit; the menu is 384 px wide for the same reason.
- A full-length camera that the cuts keep on air throughout stays enabled in the menu
  while it is on, so it can still be turned off.
- `CORE_STAGING_RECORDING_COVERAGE_MISMATCH` keeps its code; its message now names
  full-length cameras too.
- Verified in Studio on Urban Basilica: stills render, the menu toggles full length and
  the list shows 3 videos. Saving was refused (`CORE_STAGING_INVALID` on
  `cameras.3.fullLength`) because the running dev server had loaded core before the
  change; nothing was written. After the dev server restart, Revision 3
  (`previs_revision_9zevwryn`) recorded 2,118 frames and holds the Edit (1008 frames),
  The two men and the drawing 0–1008 and Urban across the plan 212–314 (102 frames),
  all 1280×720 at 24 fps. The Previs tab shows the three chips.

## Completion Checklist

### Review Area

- [x] Core alone decides which videos a recording makes; the dialog only renders it.
- [x] Timeline, camera inspector, Previs tab and CLI code unchanged.
- [x] Final file shape matches the Architecture Shape Gate.
- [x] No god file: `record-dialog.tsx` holds only the shell and states.

### Architecture And Contracts

- [x] `StagingCamera.fullLength?: boolean` in types and JSON schema, with doc comment.
- [x] `stagingCameraOnAirThroughout` exported from the core client entrypoint.
- [x] `stagingCoverageSpans` returns full-length spans; `StagingCoverageSpan` shape unchanged.
- [x] No new record API parameters, no compatibility branches, no new diagnostic codes.

### Implementation Slices

- [x] Slice 1: core rule and tests.
- [x] Slice 2: `stage-camera-renderer.ts` extracted; `frame-recorder.ts` shrinks, behavior unchanged.
- [x] Slice 3: `staging-stills.ts` and `use-staging-stills.ts`; renderer disposed after use.
- [x] Slice 4: `setCameraFullLength`, `recording-video-list.tsx`, `full-length-menu.tsx`, rewritten `record-dialog.tsx`, `staging-tab.tsx` wiring.
- [x] Removed copy: explainers, Direction cues, Description, Camera views, exact-copy note, done-state explainer.

### UI Surfaces

- [x] Only `src/ui` controls (Dialog, Button, DropdownMenu, Progress) in feature code.
- [x] Ruler ticks follow the step rule.
- [x] Edit, coverage and full-length rows match the review page.
- [x] Menu shows check marks and disables an on-air-throughout camera.
- [x] Counts and button text are singular and plural correct.
- [x] Recording, saving, done and failed states match Product Behavior.

### Tests And Guardrails

- [x] Core tests listed above.
- [x] Studio tests listed above.
- [x] Import-boundary tests green.

### Documentation

- [x] ADR 0133 written.
- [x] `data-model-and-storage.md` updated.
- [x] studio-skills `staging-documents.md` and `recording-and-handoff.md` updated.

### Final Verification

- [x] Focused tests and `pnpm check` pass.
- [x] Real recording of "The Price of the Bombard" with a full-length camera saved 3 videos with the expected names.
- [x] `git diff --stat` reviewed; large and changed files inspected; `index.ts` thin; no formatting churn.
- [x] No checklist item satisfied by accepting unreviewable structure.
- [x] Plan status set to accepted with implementation notes.
