# 0252 Staging Cuts, Coverage And Previs Videos

Status: accepted (implemented 2026-11-08; see Implementation Notes)
Date: 2026-11-08

## Summary

Builds option B ("Cuts plus extra coverage") from the private study
`https://claude.ai/artifact/M1rgSxGNvCrVtuohSK4wCL`, on top of plan 0251.

- **Cuts edited on the timeline.** Insert, move, change camera, rename and
  delete cuts where they are drawn. Make a new camera from the current set view,
  rename cameras and duplicate a camera.
- **Extra coverage.** One timeline row per camera shows when it films. The
  parts the cuts use fill in by themselves; the director drags handles or draws
  on the row to have a camera film more.
- **Foldable timeline.** The Cuts row is pinned under the ruler. Cameras,
  Dialogue, and Cast and dressing fold; a folded group leaves a thin strip.
  Selecting something opens its group, and the open groups are remembered in
  this browser.
- **One Record, a small set of videos.** Record saves one revision holding the
  cut video plus one coverage video for each camera run that has extra coverage.
- **Previs tab video chips.** The left monitor plays the chosen video on the
  scene's clock; the right monitor shows takes made from that video.
- **Pointing the agent at a video.** Each video has a plain shared name. The
  Studio selection carries the revision and video. `renku project select` can
  open a video in Studio. Codex gets a "which previs video" chooser panel; other
  hosts get a choice question in chat.

AI video generation stays in the harness. The cut stays the main path; shot by
shot stays an experiment, and Studio does not push it.

The user reviews a separate visual page, not this file.

## Decisions Made By The User (2026-11-08)

| Topic | Decision |
|---|---|
| Model | Option B in full, including everything listed in option A. |
| Vertical space | Collapsible groups. Cuts row pinned. Folded groups keep a thin strip. |
| What Record films | Only camera runs with extra coverage, plus the cut. Runs fully inside the cut get no video; the agent excerpts them from the cut. |
| Codex | Build the previs video chooser now. |
| Claude and other hosts | A choice question in chat that shows the options, plus Studio Preview for the check. |
| Generation | Stays in the harness. The cut is the main path; one-camera coverage sits beside it; shot by shot is experimental. |

## Answered On The Review Page (2026-11-08)

The user took both recommendations: a run stretched past its cut is filmed
whole, and Studio can delete a camera that no cut or look uses.

1. **A run stretched past its cut.** Example: Urban close is on air 12.9–19.4 s
   and the director drags it to 12.5–20.0 s.
   - Film the whole run, 12.5–20.0 s (recommended). This matches a camera
     rolling on set, and the editor gets handles.
   - Film only the extra slivers, 12.5–12.9 s and 19.4–20.0 s.
2. **Deleting a camera in Studio.**
   - Allowed, except while a cut or a look uses it (recommended), since Studio
     can now add cameras.
   - Agent only, as today.

## Implementation Notes (2026-11-08)

Built as planned, with these differences:

- **Unknown previs ids in a selection.** Context resolution returns the
  existing `selectionNotFound` (`PROJECT_DATA119`), like a missing Beat or
  Shot. `renku project select --selection` reports it as `CLI177`; bad JSON is
  `CLI030` and an invalid selection `CLI031`. `STUDIO_COORDINATION042` is the
  warning `renku studio current` gives when Studio reports a revision or video
  that is not in the project. `StudioCurrent` scene context carries
  `previsVideo` so `--json` has the name too.
- **Names.** `PrevisVideoIdentity`'s coverage variant carries its frame rate;
  `formatPrevisVideoName({ revisionNumber, video })`. Core client also exports
  `stagingRecordingFrameCount`, used by the recorder and the CLI timeout.
- **Coverage video files** use the generated Asset naming like the cut; their
  Asset title is "Previs revision 2 · Loukas close 24.1–30.0 s".
- **Codex.** Zod inputs live in `previs-video/schemas.ts` (contract files hold
  types only); the package exports `./previs-video`. There is no `_BUSY` code.
  Videos without a file are left out of the candidates. The panel reuses the
  shared answer-panel hook.
- **Clip creation over HTTP** reuses `STUDIO_SERVER010`/`012` for its envelope
  (`server/http/shot-plan-clip-request.ts`).
- **Timeline details.** A cut menu's presses stop at the menu (React bubbles
  portal events to the lanes, which scrubbed). "Change camera" and cutting at
  an existing cut keep the cut's name. "New camera from this view" sits under
  the camera list. The set view keeps its orbit angle when adding or deleting
  a camera rebuilds the stage.
- **Previs tab.** The revision and video are URL state; an unknown revision
  shows an unavailable state with "Show latest revision". Moving to a newly
  recorded latest revision resets the video to Cut.

- **After the first review (2026-11-08).**
  - The camera window shows the selected camera, or the cut when none is
    selected. The "Camera window follows" switch is gone. A chosen cut or
    coverage stretch stays chosen only while its camera is selected.
  - A click on a cut selects it and moves the playhead. Option-click or
    right-click opens the cut menu.
  - Fixed cameras are aimed with Pan and Tilt instead of Aim height
    (`edits/camera-aim.ts`). Option-drag changes only the pan. Dragging or
    raising a camera keeps its direction. The selected camera draws a sight
    line to the first thing it looks at (`scene/camera-sight-line.ts`). The
    staging still stores an aim point; the agent's documents are unchanged.
  - A plain drag on a camera row moves the playhead; Option-drag on empty row
    space draws new coverage. Bar handles are unchanged.
  - **The Edit.** The Cuts row is now the "Edit" row, the first row of the
    Cameras group; it stays when Cameras folds. Selecting it (its name or a cut
    block) makes the camera window show and play the edit; selecting a camera
    shows and plays that camera; anything else shows the edit. The right panel
    for the edit shows the cut at the playhead: its camera, name and Delete.
    Delete in the timeline removes the cut at the playhead while the edit is
    selected. The recorded edit video is named "Edit" everywhere: "Edit ·
    30.0 s" chips, the Record dialog, and "Revision 2 · Edit" for the agent.
  - "New camera from this view" places the camera at eye height (1.6 m),
    standing back from the middle of the view toward where the view looks
    from, at most 4 m, and aims it at that middle (`eyeHeightView`).

- **After the second review (2026-11-08).**
  - Dragging a stretch's start edge no longer drops the drag after one step:
    lane drags listen on the window (`timeline/lane-pointer.ts`). A stretch
    that does not touch its camera's on-air parts slides when its middle is
    dragged (`slideCoverage`).
  - The camera inspector lost the Camera move section, the on-air list, "Not
    on air yet" and the "Also films" list. It has "Cut to this camera at …" and
    "Add coverage from …" (`addCoverageFrom`: from the playhead to the next
    cut), plus one line once the camera has marks.
  - Camera rows have a right-click menu (`timeline/camera-row-menu.tsx`, on a
    new `ui/context-menu.tsx`). Moves (`edits/camera-move-edits.ts`) are the
    stretches between the camera's start and its marks where the view changes,
    drawn as gold lines. "Start a camera move here" holds the view at that
    moment; "Remove this move" keeps the view from the move's start until the
    next move starts, drops trailing marks that only hold, and leaves a camera
    with no move still and without marks; "Make the camera still" keeps the
    view at the clicked moment.

Verified on a copy of Urban Basilica (migration to generation 80 on real
data): coverage drawn and resized on Loukas close, Record from Studio saved
revision 2 with the cut and "Loukas close 24.1–30.0 s", the Previs chips and
scene clock, `studio current` naming the video, `project select --selection`
switching Studio, a coverage clip, and `staging record` in background Chrome
saving revision 3 with both videos. The Codex chooser is covered by tests but
was not opened in Codex Desktop. The real Urban Basilica project is unchanged.

## Review Attention

- **Added beyond the literal request, and why.**
  - Camera rename field and Duplicate camera. A camera made from the set view
    needs a name. Duplicate is the "copy what the selected camera sees" half of
    "new camera from this view".
  - Delete camera (pending answer 2). Without it, cameras added in Studio can
    only be removed by undo or the agent.
  - "Add coverage from …" on the camera inspector and a right-click menu on
    camera rows. Option-drag alone was not discoverable.
  - Previs cues outside a coverage video's stretch are dimmed and cannot be
    seeked. Seeking to a moment the video does not contain is impossible.
  - Camera rows show camera-move diamonds and a gold line per move over the
    run bars. Moves are started and removed from the row menu; the camera
    inspector's Camera move section and marks list are gone.
- **New or changed contracts.**
  - Staging document: optional `coverage` list.
  - Core client: camera run and coverage span derivation, and the previs video
    name formatter.
  - Database: new table `shot_plan_previs_coverage_video` and nullable
    `shot_plan_clip.coverage_video_id`. Migration 0100, `user_version` 80,
    generated with drizzle-kit.
  - Client DTOs: `PrevisRevision.coverageVideos`, `ShotPlanClip.coverageVideoId`,
    and a recording report with coverage videos.
  - HTTP:
    - The recording upload becomes `multipart/form-data`, with a manifest and
      one part per video.
    - Clip creation accepts `coverageVideoId`.
  - Studio selection: scene variant gains `previsRevisionId` and
    `previsCoverageVideoId`; the URL gains `previsRevision` and `previsVideo`.
    `StudioSelectionContext` gains `previsVideo`.
  - CLI:
    - `renku project select --selection '<json>'`
    - `renku shot-plan clip create --coverage-video`
    - `shot-plan previs show` and `staging record` output now carry coverage
      videos.
    - `studio current` text gains a Previs video line.
  - Codex: tools `previs.video.choose`, `previs.video.respond` and
    `previs.video.consume`; resource `ui://renku/previs-video/chooser`.
  - Diagnostics:
    - `CORE_STAGING_COVERAGE_INVALID`
    - `CORE_STAGING_RECORDING_COVERAGE_MISMATCH`
    - `CORE_SHOT_PLAN_CLIP_COVERAGE_VIDEO_INVALID`
    - `STUDIO_COORDINATION041` and `STUDIO_COORDINATION042`
    - `STUDIO_SERVER373` and `STUDIO_SERVER374`
    - `CODEX_PREVIS_VIDEO_INVALID`, `_NOT_FOUND`, `_UNSUPPORTED` and `_BUSY`
  - One browser `localStorage` key for open timeline groups.
- **Destructive or hard-to-reverse effects.** None. The migration only adds a
  table and a nullable column; no data is rewritten. Urban Basilica is not
  changed by the build; verification uses a copy.
- **Kept unchanged.**
  - The Blender registration path and its single video. A Blender revision
    shows no chips.
  - `PrevisRevision.render` (the cut video) and `playback.json`.
  - Revision numbering and per-revision clip numbering.
  - `reference import`, AssetFile `authoredFrom.previsRevisionId`, and media
    import `--clip`.
  - The generation review panel code: the skill labels the previs reference
    with the video's name.
  - `renku project select <project>` without `--selection` still focuses Story
    Arc.
- **Assumptions.**
  - Hono's `c.req.formData()` handles uploads of tens of MB in Studio's Node
    server.
  - The panel media registry serves video for the Codex chooser, as it does for
    generation review.

## Context

- Plan `0251-previs-staging.md` and ADR 0131 (Staging, its documents, recording,
  editing at the playhead).
- ADR 0094 (Previs plans, retained render revisions) and ADR 0095 (description,
  playback, `authoredFrom.previsRevisionId`).
- ADR 0098 (numbered raw Clips per revision, Takes, linked monitors) and ADR 0099
  (prepared references with the revision).
- ADR 0105/0106 (generation review: Codex panel, Studio Preview or text with one
  chat confirmation).
- `docs/architecture/drizzle-migrations.md`, `json-storage-validation.md`,
  `structured-diagnostics.md`, `front-end-guidelines.md`.
- The Codex image-edit target chooser (`packages/codex/src/image-edit/target-chooser/`)
  is the pattern for the new chooser.
- studio-skills: `previs-staging`, `media-producer/references/shot-plan-video/*`,
  `media-producer/references/generation-review-routing.md`,
  `media-producer/references/image-edit-panels.md`.
- Real data: Urban Basilica scene 02 staging plan "The Gun and the Treasury —
  staging" (`shot_plan_krezghua`), recorded revision 1.

## Product Behavior

### Timeline

Order, top to bottom:

1. The ruler.
2. **Cuts**, pinned and never folded.
3. **Cameras.** One row per camera, in document order.
4. **Dialogue.** The Lines row.
5. **Cast and dressing.** One row per Cast Member, then extras, then each image
   card or object with marks.

Each group header has a chevron and the group name. A folded group shows one
12 px strip:

- Cameras: the extra coverage parts, dashed, in each camera's colour.
- Dialogue: the line blocks in speaker colours.
- Cast and dressing: every mark as a small diamond in its owner's colour.

Groups are open by default. Their state is stored under the `localStorage` key
`renku-studio.staging-timeline.groups`. Every read and write is wrapped in
try/catch, and the tab works without storage. Selecting a camera, from the set
view, outline, Cuts row or inspector, opens Cameras. Selecting a figure or object
opens Cast and dressing.

### Cuts row

- **Click.** Moves the playhead, selects the block (and its camera), and opens a
  small menu at the block:
  - "Cut here to ▸" lists the cameras and inserts a cut at the playhead. It is
    disabled at the block's own first frame.
  - "Change camera ▸" sets this cut's camera and keeps its name.
  - "Rename" edits the name inline.
  - "Delete cut" lets the block before grow. It is disabled for the first cut.
- **Drag along the row** scrubs without opening the menu.
- **Double-click a block's name** renames it inline with `Input`.
- **Drag the edge between two blocks** moves the later cut. It is clamped so
  each neighbouring block keeps at least one frame. The first cut stays at
  frame 0.
- **Delete or Backspace**, with a cut selected and focus in the timeline,
  deletes it (not the first cut).
- Undo and redo cover every edit.

### Camera rows

- A camera's **runs** are the union of its on-air spans (from cuts) and its
  coverage stretches. Spans that overlap or touch merge into one run.
- On-air parts are drawn solid. The extra parts are drawn dashed in the
  camera's colour.
- **Each run has a handle at both ends.**
  - Dragging a handle outward adds coverage up to the new edge.
  - Dragging it inward removes coverage, but stops at the on-air part.
- **Right-clicking a camera row** opens its menu at that moment: Add coverage
  here (from there to the next cut), Remove coverage, Cut to this camera here,
  Start a camera move here, Remove this move, and Make the camera still, each
  shown only where it applies. Option-dragging on empty row space still draws a
  stretch; a plain drag scrubs, as on every other row.
- **Clicking a dashed part** selects that coverage stretch, and Delete removes
  it. A stretch that does not touch the camera's on-air parts slides when its
  middle is dragged.
- Camera-move diamonds sit on the row over the bars, with a gold line through
  each move. Clicking a diamond selects the camera and seeks; diamonds and
  lines are not dragged.

### Cameras

- **"New camera from this view"** in the outline's Cameras header adds a fixed
  camera.
  - It takes the set view's eye position and orbit target as its aim, and the
    lens that matches the set view's field of view.
  - It is named "Camera N", where N is the next free number.
  - It is selected and opens Cameras.
- **Duplicate** in the camera inspector adds a fixed camera with the selected
  camera's pose and lens at the playhead, named "<label> copy".
- The camera inspector has a **Name** field.
- **Delete camera** (pending answer 2) sits in the camera inspector. It is
  disabled with a reason while a cut or a look uses the camera. Deleting removes
  the camera's coverage stretches.
- Under the camera's sliders the inspector has two buttons: "Cut to this
  camera at …" and "Add coverage from …". A camera with marks also shows one
  line saying a change now adds or edits its mark at the playhead.

### Recording

- **The Record dialog lists the videos.**
  - "Cut · 30.0 s".
  - One row per coverage video, e.g. "Loukas close · 24.0–30.0 s".
  - A footer with the count, e.g. "2 videos".
  - There is nothing to tick.
- The recorder renders the cut (frames 0..frameCount−1 through the cuts), then
  each coverage video: frames startFrame..endFrame−1 through that one camera.
  Same size and frame rate, silent.
- Progress covers all frames.
- The revision is saved only when every video is accepted.
- The CLI's background recording waits for the same completion. Its timeout
  grows with the total frames.

### Previs tab

- The revision row gains one chip per video, when the revision has coverage
  videos: "Cut · 30.0 s" first, then "<camera label> · <start>–<end> s".
  - The choice is kept in the URL (`previsVideo`). The revision is kept in the
    URL too (`previsRevision`).
  - When you are on the latest revision and a newer one is recorded, Studio
    still moves you to the new latest.
- **Left monitor.** Plays the chosen video. The transport track is the whole
  scene with the stretch coloured. Time reads in scene seconds, so 25.8 s is
  25.8 s in the cut too.
- **Cues.** They use the same clock. Cues outside the stretch are dimmed and
  cannot be seeked. Dialogue audio plays at its scene time.
- **Generation monitor.** `ClipReview` lists only clips made from the chosen
  video, and linked playback lines them up from the video's start. With Cut
  chosen, everything is exactly today's view. With no clips for a coverage
  video, the placeholder reads "No takes from this video yet".

### Names

Shared name format, owned by one Core client formatter:

- The cut: "Revision 2 · Cut".
- A coverage video: "Revision 2 · Loukas close 24.0–30.0 s". The times are
  startFrame/fps and endFrame/fps with one decimal.

Chips drop the "Revision N · " prefix.

### Telling the agent

1. **Studio is showing.** The selection carries the shot plan, the Previs tab,
   the revision and the coverage video (absent for the cut).
   `renku studio current` prints a line like
   `Previs video: Revision 2 · Loukas close 24.0–30.0 s`.
2. **Named in chat.** The agent finds the video in `renku shot-plan previs show`.
3. **The agent asks.**
   - Codex Desktop, with the panel capability: the agent opens the
     `previs.video.choose` panel.
   - Any other host: the agent asks a choice question listing the names, using
     the host's options question when it has one, plus "Show me in Studio
     first". Showing uses `renku project select <project> --selection '<json>'`.
4. The agent says the name back before anything is paid for. The previs
   reference in the review carries the video name as its label: the Codex
   review panel, or Studio Preview with one confirmation in chat.
5. **For a coverage video**, the agent creates a clip with
   `renku shot-plan clip create --previs-revision <id> --coverage-video <id>`
   and attaches takes with `media import --clip`, as today.

## Worked Examples (real data: Urban Basilica, "The Gun and the Treasury — staging")

### Staging document: cuts unchanged, one coverage stretch added

```json
{
  "frameCount": 720,
  "cameras": [
    { "key": "wide", "label": "Master wide", "lens": 32, "placement": { "kind": "fixed", "position": [0, 2.2, 5.6], "aim": [0, 1.3, -0.3] } },
    { "key": "loukas-close", "label": "Loukas close", "lens": 78, "placement": { "kind": "fixed", "…": "…" } }
  ],
  "cuts": [
    { "id": "master-opening", "frame": 0, "camera": "wide", "label": "Symmetrical master — unroll and present" },
    { "id": "gun-insert", "frame": 100, "camera": "insert", "label": "Cannon drawing — It changes the mind" },
    { "id": "loukas-close", "frame": 172, "camera": "loukas-close", "label": "Loukas — the treasurer" },
    { "id": "emperor-close", "frame": 254, "camera": "emperor-close", "label": "Constantine close-up — What would you require?" },
    { "id": "urban-list-close", "frame": 310, "camera": "urban-close", "label": "Urban close-up — Bronze through Oxen" },
    { "id": "master-return", "frame": 466, "camera": "wide", "label": "Return to master — A foundry that… and whisper" }
  ],
  "coverage": [
    { "id": "coverage-loukas-close-576", "camera": "loukas-close", "startFrame": 576, "endFrame": 720 }
  ]
}
```

### Derived camera runs

| Camera | Runs (frames, end exclusive) | Coverage video |
|---|---|---|
| wide | 0–100 on air; 466–720 on air | none |
| insert | 100–172 on air | none |
| loukas-close | 172–254 on air; 576–720 extra | 576–720 |
| emperor-close | 254–310 on air | none |
| urban-close | 310–466 on air | none |

If the director drags Urban close's run to 300–480, the document gains
`{ "camera": "urban-close", "startFrame": 300, "endFrame": 480 }`. That run
becomes 300–480 with extra parts 300–310 and 466–480. With answer 1 as
recommended, Record films "Urban close · 12.5–20.0 s".

### Revision 2 as stored

`shot_plan_previs_revision`: `{ id, shot_plan_id: "shot_plan_krezghua", number: 2, asset_file_id: <cut video> }`
(unchanged shape).

`shot_plan_previs_coverage_video`:

```json
{ "id": "previs_coverage_9w2k4h7q", "previs_revision_id": "<revision 2 id>",
  "camera_key": "loukas-close", "camera_label": "Loukas close",
  "start_frame": 576, "end_frame": 720, "asset_file_id": "<asset file id>" }
```

AssetFile: `type: shot_plan_previs`, `origin: rendered`, title
`Previs revision 2 · Loukas close 24.0–30.0 s`, file
`previs/renders/r002-loukas-close-0576-0720.mp4`.

### Previs report excerpt (`renku shot-plan previs show`)

```json
{ "id": "<revision 2 id>", "number": 2,
  "render": { "id": "<cut asset file>", "…": "…" },
  "coverageVideos": [
    { "id": "previs_coverage_9w2k4h7q", "cameraKey": "loukas-close", "cameraLabel": "Loukas close",
      "startFrame": 576, "endFrame": 720, "video": { "id": "<asset file id>", "…": "…" } } ],
  "clips": { "clips": [
    { "id": "<clip 1>", "number": 1, "coverageVideoId": null, "…": "…" },
    { "id": "<clip 2>", "number": 2, "coverageVideoId": null, "…": "…" },
    { "id": "<clip 3>", "number": 3, "coverageVideoId": "previs_coverage_9w2k4h7q", "…": "…" } ] } }
```

Clip numbers stay unique per revision, so `clip take resolve --number 3.1` stays
unambiguous.

### Studio selection while watching the whisper coverage

```json
{ "type": "scene", "id": "<scene 02 id>", "sceneTab": "shotPlans",
  "shotPlanId": "shot_plan_krezghua", "shotPlanTab": "previs",
  "previsRevisionId": "<revision 2 id>", "previsCoverageVideoId": "previs_coverage_9w2k4h7q" }
```

URL: `/projects/urban-basilica/scenes/<id>?sceneTab=shotPlans&shotPlan=shot_plan_krezghua&shotPlanTab=previs&previsRevision=<rev>&previsVideo=previs_coverage_9w2k4h7q`.

`StudioSelectionContext.previsVideo`:
`{ "shotPlanId": "shot_plan_krezghua", "revisionId": "<rev>", "revisionNumber": 2, "coverageVideoId": "previs_coverage_9w2k4h7q", "name": "Revision 2 · Loukas close 24.0–30.0 s" }`.

### Coverage generation inputs (agent-owned)

- **Previs reference.** An excerpt or the whole of
  `r002-loukas-close-0576-0720.mp4` (6.0 s), imported with
  `--previs-revision <rev>`, and labelled
  "Revision 2 · Loukas close 24.0–30.0 s" in the review.
- **Dialogue.** `urban-requirements` runs 310–638, so it overlaps 576–638. The
  agent trims Urban's recorded line to 24.0–26.6 s scene time, which is
  0.0–2.6 s in the clip.

## Architecture Shape Gate

### Ownership

- **`packages/core`** owns:
  - the `coverage` contract and its validation;
  - camera run and coverage span derivation (pure, client-safe), used by
    Studio and by Core's recording check;
  - the previs video name formatter;
  - recording acceptance of several videos and revision storage of coverage
    videos;
  - clip-to-coverage-video validation;
  - the Studio selection fields, their validation and context resolution.
- **`packages/studio`** owns:
  - timeline editing UI: groups, strips, cut, coverage and camera edits, all
    pure intent-to-document functions;
  - the set view's current-view handle;
  - multi-video rendering in `frame-recorder.ts`;
  - the multipart upload envelope;
  - the Previs tab chips and scene clock;
  - URL state, and the chooser panel UI.

  React builds whole documents and sends them; it does not re-validate. Server
  routes stay thin.
- **`packages/cli`** owns flag parsing and output for `project select --selection`,
  `clip create --coverage-video` and the record output, plus the timeout
  change. There are no rules in handlers.
- **`packages/codex`** owns the chooser tools, state and resources, and gets
  candidates from Core's previs report.
- **`studio-skills`** owns the agent workflow:
  - coverage editing;
  - choosing a video;
  - the host split between the chooser and the chat question;
  - naming the reference;
  - coverage clip creation.

### Core layout

```text
packages/core/src/client/shot-plan-staging/
  staging-json-schema.ts        + coverage items, STAGING_LIMITS.coverage = 256
  types.ts                      + StagingCoverage, StagingCameraRun, StagingCoverageSpan
  camera-runs.ts                NEW pure: stagingOnAirSpans, stagingCameraRuns, stagingCoverageSpans
packages/core/src/client/shot-plan-previs.ts   + PrevisCoverageVideo, PrevisRevision.coverageVideos
packages/core/src/client/previs-video-name.ts  NEW pure: formatPrevisVideoName, formatPrevisVideoTimes
packages/core/src/client/shot-plan-clips.ts    + ShotPlanClip.coverageVideoId
packages/core/src/client/resources.ts          + scene selection fields, StudioSelectionContext.previsVideo

packages/core/src/server/
  schema/shot-plan-previs.ts                   + shotPlanPrevisCoverageVideos table
  schema/shot-plan-clips.ts                    + coverageVideoId column
  shot-plan-staging/structure-validation.ts    + checkCoverage in DOCUMENT_CHECKS
  shot-plan-staging/recording.ts               cutVideo + coverageVideos; delegates matching
  shot-plan-staging/recording-coverage.ts      NEW: match uploaded spans to stagingCoverageSpans, collect issues
  shot-plan-previs/revision-writer.ts          + persist coverage videos in the same transaction
  shot-plan-previs/coverage-videos.ts          NEW: read/project coverage videos for a revision
  shot-plan-previs/projection.ts               + coverageVideos
  shot-plan-clips/commands.ts (existing file)  createShotPlanClip accepts coverageVideoId
  shot-plan-clips/validation.ts                + coverage video belongs to the clip's revision
  shot-plan-clips/projection.ts                + coverageVideoId
  studio-coordination/selection-validation.ts  + previs fields (041)
  studio-coordination/<context resolver>       + previsVideo context, unknown ids (042)
drizzle/0100_<generated>.sql                   drizzle-kit generate; PRAGMA user_version = 80
```

### Studio layout

```text
packages/studio/src/features/movie-studio/shot-plans/staging/
  edits/cut-edits.ts            NEW pure: insertCut, moveCut, setCutCamera, renameCut, deleteCut
  edits/coverage-edits.ts       NEW pure: extendRun, shrinkRun, addCoverage, removeCoverage, normalizeCameraCoverage
  edits/camera-edits.ts         NEW pure: addCameraFromView, duplicateCamera, renameCamera, deleteCamera
  staging-edits.ts              keeps mark edits; cutToCamera/removeCut move to edits/cut-edits.ts
  timeline/staging-timeline.tsx composition: ruler, pinned cuts, three groups
  timeline/timeline-group.tsx   NEW: header, fold toggle, strip slot
  timeline/timeline-strips.tsx  NEW: cameras, dialogue, cast-and-dressing strips
  timeline/cuts-lane.tsx        NEW: blocks, edge drag, menu, inline rename
  timeline/camera-run-lane.tsx  NEW: runs, handles, draw, coverage selection, camera diamonds
  timeline/timeline-geometry.ts NEW pure: frame <-> fraction, edge hit zones, clamping
  timeline/use-timeline-groups.ts NEW: open groups, storage, open-on-selection
  timeline/timeline-lanes.tsx   shared lane primitives (existing)
  inspector/camera-inspector.tsx + Name, Duplicate, Delete, Also films
  outline/staging-outline.tsx   + "New camera from this view"
  viewport/set-view.tsx         + SetViewHandle.currentView()
  scene/camera-view.ts          + lensForVerticalFieldOfView
  recording/frame-recorder.ts   recordStagingVideos: cut + coverage spans (only encoder)
  recording/record-dialog.tsx   video list
  recording/use-staging-recording.ts  upload all videos

packages/studio/src/services/shot-plan-staging/api.ts  multipart upload
packages/studio/server/http/staging-document-request.ts  readStagingRecordingRequest: multipart envelope (373, 374)

packages/studio/src/features/movie-studio/shot-plans/previs/
  video-chips.tsx               NEW
  use-previs.ts                 revision + video from the route
  use-previs-video.ts           NEW: chosen video, its clock offset and clip filter
  monitor.tsx, transport.tsx, cues.tsx, use-previs-playback.ts, clip-playback-sequence.ts: offset + filter

packages/studio/src/app/use-project-session.ts      + previsRevision, previsVideo params
packages/studio/src/app/use-studio-coordination.ts  navigation applies them

packages/studio/src/features/codex-previs-video/chooser/
  previs-video-chooser.tsx, use-previs-video-chooser.ts   NEW
packages/studio/src/app/codex-previs-video-chooser.tsx    NEW entry
packages/studio/codex-apps/previs-video-chooser.html      NEW
packages/studio/src/services/codex-previs-video.ts        NEW (message text)
packages/studio/vite.codex.config.ts, package.json        + entry, build mode, export
```

### CLI and Codex layout

```text
packages/cli/src/commands/project-selection-command.ts     + --selection
packages/cli/src/commands/shot-plan-clip-command-handlers.ts + --coverage-video
packages/cli/src/commands/shot-plan-command.ts             record output lists videos
packages/cli/src/commands/staging-recording/chrome-recording.ts  timeout from total frames
packages/cli/src/commands/studio/current-projection.ts     + Previs video line
packages/cli/src/commands/studio/mcp-command.ts            + chooser HTML

packages/codex/src/previs-video/
  contracts.ts                  zod inputs, choice union
  chooser/open.ts               previs.video.choose
  chooser/chooser-state.ts      connection-local state, once-only respond/consume
  chooser/choice.ts             previs.video.respond (app), previs.video.consume (model)
  chooser/resources.ts          renku-previs-video://{chooserId}, media
  index.ts                      registerPrevisVideo (thin)
packages/codex/src/server.ts    + previsVideoChooserHtml option, registerPrevisVideo
```

### Dispatch

- Timeline groups are a typed list of `{ key, label, lanes, strip }`. There is no
  switch on group names in rendering.
- Inspector selection kinds are unchanged. Coverage and cut selection is
  timeline state, not a new inspector kind: a selected cut shows its camera's
  inspector.
- Core recording matching is one function over the expected spans, not a
  branch per camera.

### Forbidden shapes

- No coverage, run or cut rules in Studio server routes, CLI handlers or Codex.
  Derivation is imported from Core client.
- No second renderer or encoder. `frame-recorder.ts` stays the only encoder.
- No per-video upload endpoint, and no generic patch.
- No parsing of cue, line, label or description text.
- No provider or model knowledge anywhere.
- No raw HTML controls. The menu uses `DropdownMenu`, inline rename uses
  `Input`, and handles are styled `div`s with pointer handlers (not form
  controls).
- No compatibility branches for documents without `coverage`. An absent list
  simply means none.
- `index.ts` files stay thin.

### Stop conditions

Stop and restructure if:

- `staging-timeline.tsx` passes about 200 lines;
- `camera-run-lane.tsx` or `cuts-lane.tsx` passes about 250 lines;
- `staging-tab.tsx` grows past about 320 lines;
- any coverage math appears outside `camera-runs.ts` and `coverage-edits.ts`;
- `recording.ts` grows per-video branches instead of delegating to
  `recording-coverage.ts`.

## Contracts

### Staging document

```ts
interface StagingCoverage { id: string; camera: string; startFrame: number; endFrame: number } // endFrame exclusive
interface ShotPlanStaging { /* … */ coverage?: StagingCoverage[] }
```

Validation, collected as structured issues before any write:

- `CORE_STAGING_KEY_DUPLICATE`: coverage ids must be unique within `coverage`.
- `CORE_STAGING_FRAME_RANGE`: requires 0 ≤ startFrame < endFrame ≤ frameCount.
- `CORE_STAGING_COVERAGE_INVALID`: an unknown camera, or overlapping stretches
  of the same camera. Touching stretches are allowed and merge into one run.
- `CORE_STAGING_SIZE_LIMIT`: more than 256 stretches.

### Core client derivation

```ts
interface FrameSpan { startFrame: number; endFrame: number }
interface StagingCameraRun extends FrameSpan { camera: string; onAir: FrameSpan[]; extra: FrameSpan[] }
interface StagingCoverageSpan extends FrameSpan { camera: string }
stagingOnAirSpans(staging): (FrameSpan & { cutId: string; camera: string })[]
stagingCameraRuns(staging): StagingCameraRun[]          // per camera, sorted, merged
stagingCoverageSpans(staging): StagingCoverageSpan[]    // runs with extra.length > 0, whole run (answer 1)
formatPrevisVideoName({ revisionNumber, video, frameRate }): string
```

### Recording

- **Studio → server.** `POST …/staging/recordings`, sent as
  `multipart/form-data`, with header `X-Renku-Staging-Hash`.
  - `manifest` part: `{ "coverage": [{ "camera", "startFrame", "endFrame", "part" }] }`.
  - `cut` part: a `video/mp4` file.
  - One `video/mp4` file per manifest `part`.
  - The server checks only the envelope:
    - `STUDIO_SERVER373`: the manifest is missing or malformed.
    - `STUDIO_SERVER374`: a listed part is missing or is not `video/mp4`.
- **Core `recordShotPlanStaging`** takes
  `{ shotPlanId, resolvedHash, cutVideo, coverageVideos: { camera, startFrame, endFrame, video }[] }`.
  - A stale hash fails with `CORE_STAGING_RECORDING_STALE`.
  - `CORE_STAGING_RECORDING_COVERAGE_MISMATCH` lists every missing or
    unexpected span.
  - `CORE_STAGING_RECORDING_INVALID` covers any video whose frames, size or
    rate is wrong, with the video's location.
  - Nothing is written unless all checks pass.
- **`ShotPlanStagingRecordingReport.revision`** gains
  `coverageVideos: { id, cameraKey, cameraLabel, startFrame, endFrame, assetFileId }[]`.

### Storage

- `shot_plan_previs_coverage_video`: `id` text PK (`previs_coverage_` prefix),
  `previs_revision_id` NOT NULL FK, `camera_key`, `camera_label`, `start_frame`,
  `end_frame`, `asset_file_id` NOT NULL FK UNIQUE, and `created_at`. Unique on
  (`previs_revision_id`, `camera_key`, `start_frame`).
- `shot_plan_clip.coverage_video_id`: nullable FK. Null means the clip was made
  from the revision's cut video.
- Migration 0100 is generated with `drizzle-kit generate` and sets
  `PRAGMA user_version = 80` as the earlier migrations do. It is applied
  per `docs/architecture/drizzle-migrations.md`.

### Clips

- `createShotPlanClip({ shotPlanId, previsRevisionId, coverageVideoId? })`.
- A coverage video from another revision fails with
  `CORE_SHOT_PLAN_CLIP_COVERAGE_VIDEO_INVALID`.
- CLI: `renku shot-plan clip create --shot-plan <id> --previs-revision <id> [--coverage-video <id>]`.
- HTTP POST clips: body `{ coverageVideoId? }`.

### Studio selection

- Scene variant gains `previsRevisionId?: string` and
  `previsCoverageVideoId?: string`.
- `STUDIO_COORDINATION041`: `previsRevisionId` requires `shotPlanTab: "previs"`,
  and `previsCoverageVideoId` requires `previsRevisionId`.
- `STUDIO_COORDINATION042`: during context resolution, a revision that is not
  this plan's, or a coverage video that is not this revision's.
- `StudioSelectionContext.previsVideo?: { shotPlanId, revisionId, revisionNumber, coverageVideoId: string | null, name }`.
- URL params are `previsRevision` and `previsVideo`.
- `renku project select <project> --selection '<json>'` validates through
  `parseStudioSelection` and the context check, then appends that focus
  request. Without the flag it behaves as today.

### Codex chooser

- **`previs.video.choose`** (model): input
  `{ project, shotPlanId, previsRevisionId? }`.
  - The candidates come from Core's previs report: that revision's videos, or
    every revision's videos newest first. There must be 2 to 24.
  - Fewer than 2 fails with `CODEX_PREVIS_VIDEO_INVALID` ("name the only video
    instead"). More than 24 without a revision also fails with
    `CODEX_PREVIS_VIDEO_INVALID`.
  - It returns "Previs video chooser <id> is open. End the turn now and wait…".
- **`previs.video.respond`** (app): `chosen { previsRevisionId, coverageVideoId | null } | canceled`.
- **`previs.video.consume`** (model):
  `chosen { chooserId, project, shotPlanId, previsRevisionId, coverageVideoId, name } | canceled | alreadyConsumed`.
- **Messages:**
  - `Previs video chosen · <name>. Chooser <id>. Consume it with previs.video.consume once.`
  - `Previs video choice canceled. Chooser <id>. Consume it with previs.video.consume once.`
- **Resource:** `ui://renku/previs-video/chooser`, titled "Choose a previs
  video", inline. The cards show a poster frame you can play, the name, and the
  "Use this video" button.

## Implementation Slices

1. **Core coverage contract.** Covers the schema, types, `camera-runs.ts`,
   `checkCoverage` and `previs-video-name.ts`, plus tests (First Patron runs
   table, overlap, ranges, unknown camera, merge of touching spans).
2. **Core storage and recording.**
   - Drizzle schema and migration 0100.
   - Revision writer with coverage videos.
   - `recording-coverage.ts`.
   - Previs and clip projection.
   - `createShotPlanClip` coverage validation.

   Tests cover mismatch, invalid video and atomicity: nothing is written on any
   failure.
3. **Studio server and services.** The multipart envelope, the clip POST field,
   and previs responses with coverage video URLs, with route tests.
4. **Staging timeline.**
   - Groups, strips and storage hook.
   - Pinned cuts lane with menu, rename and edge drag.
   - Camera run lanes with handles, drawing, selection and diamonds.
   - Edits modules.
   - Keyboard Delete.
   - Open-on-selection.

   Unit tests cover every pure edit; component tests cover folding, menu and
   drag.
5. **Cameras.** The set view handle, the lens from field of view, new from view,
   duplicate, rename and delete (pending answer 2), and the Also films list.
6. **Recording.** `recordStagingVideos`, the dialog list, multipart upload,
   recorder status report and CLI timeout and output, with tests.
7. **Previs tab.** URL state, chips, scene clock (transport, cues, dialogue),
   clip filter, linked playback and empty copy, with tests.
8. **Selection and CLI.** Selection fields, validation, context, `studio current`
   line, `project select --selection` and `clip create --coverage-video`, with
   tests and `docs/cli/commands.md`.
9. **Codex chooser.** The codex module, Studio panel UI and entry, the build
   mode, the CLI HTML resolve, and `server.test.ts` resource and tool lists, with
   chooser tests (choose, respond, consume, alreadyConsumed, errors) and the
   message text test.
10. **Skills (studio-skills).**
    - `previs-staging`: coverage editing and multi-video record.
    - media-producer `shot-plan-video`: choosing a video, coverage generation
      and clip creation.
    - New `previs-video-chooser.md` beside `image-edit-panels.md`.
    - `generation-review-routing.md`: the previs label is the video name.
11. **Docs.**
    - ADR 0132 "Record extra camera coverage in Staging".
    - ADR 0131 gets a one-line pointer.
    - `docs/cli/commands.md`.
    - The Previs and Staging sections of the data model doc.
12. **Verification on a copy of Urban Basilica.**
    - Add the whisper coverage, record from Studio and from the CLI, and check
      that revision 2 has 2 videos.
    - Watch both chips; select from the CLI.
    - Open the chooser in a Codex test harness.
    - Leave the real project untouched.

## Tests And Guardrails

- **Core.**
  - Runs derivation table tests from the worked example.
  - Coverage validation codes.
  - The recording rejects stale, mismatched and invalid inputs before any
    file or row write.
  - Revision with coverage persisted in one transaction.
  - Clip coverage validation.
  - Selection 041/042.
- **Studio.**
  - Pure edit tests: insert, move clamp, change keeps label, delete merge,
    first-cut guards, extend and shrink stop at on-air, touching merge, delete
    camera guards.
  - Groups storage tolerates throwing storage.
  - Previs clock offset and cue dimming.
  - Clip filter.
  - URL round trip.
- **Server.** Multipart envelope errors 373 and 374; a valid upload reaches core
  with all parts.
- **CLI.** `project select --selection` validation; record output; timeout
  computation.
- **Codex.** Chooser state once-only, and candidate limits.
- **Boundary scans.** These follow existing import-boundary tests; they do not
  check implementation names.
  - Studio server and CLI import no staging derivation except from
    `@gorenku/studio-core/client`.
  - No three.js in core or cli.

## Documentation

- `docs/decisions/0132-record-extra-camera-coverage-in-staging.md`.
- `docs/decisions/0131-stage-previs-in-studio.md`: add a "See also 0132" line.
- `docs/cli/commands.md`: `project select --selection`,
  `clip create --coverage-video`, previs show and record output, and
  `studio current`.
- `docs/architecture/data-model-and-storage.md`: coverage videos and the clip
  link.
- studio-skills files listed in slice 10.

## Final Verification

- `pnpm build`, `pnpm test`, `pnpm lint`, `pnpm check`.
- Studio dev server: edit cuts and coverage on the copy of Urban Basilica,
  record, and watch the chips (desktop only).
- `renku shot-plan staging record` against the copy, then
  `renku shot-plan previs show`.
- `git diff --stat`. Inspect `staging-timeline.tsx`, the lanes, `staging-tab.tsx`,
  `recording.ts` and `revision-writer.ts`. Confirm thin `index.ts` files and no
  formatting churn.

## Completion Checklist

### Review Area

- [x] Pending answers 1 and 2 confirmed by the user, and the plan updated if they differ.
- [x] Architecture boundaries preserved: coverage math only in Core client and Studio edit modules.
- [x] Final module shape matches the Architecture Shape Gate.
- [x] No god file, broad dispatcher or catch-all helper added.

### Architecture And Contracts

- [x] `coverage` schema, types, limits and validation codes.
- [x] `camera-runs.ts` and `previs-video-name.ts` are pure and client-safe.
- [x] Migration 0100 is generated by drizzle-kit, with `user_version` 80.
- [x] Coverage video table and clip column are in Drizzle schema.
- [x] Recording contract: multipart envelope, core matching and atomic write.
- [x] DTOs: `coverageVideos`, `coverageVideoId` and the recording report.
- [x] Selection fields, 041/042 and context `previsVideo`.
- [x] Codex tools, resource and diagnostics.
- [x] Every new error is a structured diagnostic with a stable code.

### Implementation Slices

- [x] Slice 1 core coverage contract.
- [x] Slice 2 storage and recording.
- [x] Slice 3 server and services.
- [x] Slice 4 timeline groups, cuts lane, camera run lanes, edits.
- [x] Slice 5 cameras: new from view, duplicate, rename, delete, Also films.
- [x] Slice 6 recording: renderer, dialog, upload, CLI.
- [x] Slice 7 Previs tab: URL state, chips, scene clock, clip filter.
- [x] Slice 8 selection and CLI.
- [x] Slice 9 Codex chooser.
- [x] Slice 10 skills.
- [x] Slice 11 docs and ADR 0132.

### UI, CLI And Agent Surfaces

- [x] Cuts row: click menu, drag scrub, edge drag, inline rename, Delete key, undo.
- [x] Camera rows: solid and dashed runs, handles, drawing, selection, diamonds.
- [x] Groups fold to strips; open-on-selection; remembered in this browser.
- [x] Record dialog lists videos; progress across all.
- [x] Previs chips only when coverage exists; Blender revisions unchanged.
- [x] `studio current` names the video; `project select --selection` opens it.
- [x] Codex chooser covered by tests (not opened in Codex Desktop); other hosts get the chat question in the skill.
- [x] Only `src/ui` controls in feature code; no raw controls.

### Tests And Guardrails

- [x] Core, Studio, server, CLI and Codex tests listed above.
- [x] Boundary scans use import paths, not implementation names.

### Documentation

- [x] ADR 0132, the 0131 pointer, CLI docs and the data model doc.
- [x] studio-skills updates.

### Final Verification

- [x] Root build, test, lint and check pass (one unrelated casting wardrobe panel test failed once under load and passes alone).
- [x] Verified on a copy of Urban Basilica from Studio and the CLI.
- [x] `git diff --stat` reviewed; large files inspected; `index.ts` thin; no formatting churn.
- [x] No checklist item satisfied by accepting unreviewable structure.
- [x] Plan marked accepted with implementation notes.
