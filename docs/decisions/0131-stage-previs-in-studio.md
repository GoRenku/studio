# 0131 Stage Previs In Studio

Date: 2026-11-07

Status: accepted

Applies [JSON Storage Validation](../architecture/json-storage-validation.md),
[ADR 0041](0041-keep-ai-artifacts-and-prompts-opaque.md) and
[ADR 0096](0096-use-typed-previs-direction-timelines.md). Implemented by plan
0251. Blender previs ([ADR 0094](0094-use-previs-shot-plans-and-retained-render-revisions.md))
stays available. Extra coverage, multi-video revisions and choosing a previs
video are in [ADR 0132](0132-record-extra-camera-coverage-in-staging.md).

## Context

Previs was authored by the agent as per-plan Blender Python and rendered in
Blender. The previs itself only uses rough block sets and simple stand-ins, so
Blender is more than the work needs, and the director could change nothing
without the agent rewriting code. The user asked for a self-contained 3D view
where the director and the agent direct the same previs: positions, walks,
poses, cameras, camera moves, cuts and dialogue timing.

## Decision

- **Staging.** A Previs Shot Plan can be staged in Studio's **Staging** tab, a
  three.js view of blocky stand-ins on a rough Location set with one timeline.
  The agent changes the same document through `renku`; there is no per-plan
  code.
- **Documents.** Core owns four JSON documents, each with a JSON Schema in
  `packages/core/src/client/` and validated on every write and read:
  - a Shot Plan's staging (`shot_plan_staging` table): frame rate and count,
    output size, Location, cast and extras with marks, props, plan-only
    dressing (blocks or image cards), cameras with camera marks, cuts, lines
    and the description;
  - a Location's set layout (`location.set_layout`);
  - a Cast Member's stand-in (`cast_member.stand_in`);
  - a Prop's stand-in (`prop.stand_in`).
  Every write replaces the whole document and carries the version it was based
  on; a different stored version fails with a `*_VERSION_CONFLICT` error and
  nothing is written. Writes fail while a referenced stand-in, set layout,
  image or audio file is missing.
- **Motion rules.** Everything on a mark is reached at the mark's frame. A
  position is walked from the previous position mark; pose, turn and look
  changes blend in over the mark's blend time just before it; camera marks are
  arrivals per field; a cut
  switches the recorded camera at its frame. Studio's evaluation module is the
  only implementation, used by the tab, the Record button and the recorder
  page.
- **Recording.** A recording renders every frame in order through the cut
  cameras, encodes a silent H.264 MP4 with WebCodecs and mediabunny in the
  browser, and uploads it with a fingerprint of the exact resolved staging.
  Core refuses a stale fingerprint or a video whose frame count, size or frame
  rate differs, then saves an ordinary Previs revision whose source holds
  `staging.json` (the resolved staging with the shared documents it used),
  `description.md` and a `playback.json` derived from cuts, mark notes and
  lines. The agent records with `renku shot-plan staging record`, which opens
  Studio's recorder page in Google Chrome in the background and starts a
  temporary Studio on a free port when none is running.
- **Editing at the playhead.** An edit sets what a figure or object does at the
  playhead: at or before its first mark it changes how it starts, on a later
  mark it edits that mark, and anywhere else it adds a mark. A later change can
  be made the start in one step. Option-drag turns a figure or object toward the
  pointer. A fixed camera is aimed with Pan (left and right) and Tilt (up and
  down); Option-drag changes only its pan, and moving or raising it keeps it
  pointing the same way. The camera window shows the selected camera, or the
  cut when no camera is selected. Camera moves are started and removed from a
  camera row's right-click menu and drawn as a line between their marks; once
  a camera has marks, a change at the playhead adds or edits its mark there.
- **Separate plans.** A staging can start only on a Previs plan without
  revisions, and Blender registration refuses a staged plan. A staged plan may
  import plan images without a revision, for image cards.
- **Opaque text.** Cue notes, lines and the description are never parsed.
  Frames, positions, poses and references are Studio-owned structure and are
  validated.
- **Routing.** The `previs-staging` skill is the default for new previs;
  `blender-shot-planner` is used when the user asks for Blender or the plan has
  Blender revisions.

## Consequences

- The director can direct the previs by hand and keep talking to the agent;
  each sees the other's changes.
- Shared sets and stand-ins are reused by every scene; changing them changes
  every staging that uses them, so the tab shows the set locked by default.
- Recording needs a browser with H.264 WebCodecs (Chrome or Edge); Studio
  reports `STUDIO_STAGING_ENCODER_UNSUPPORTED` otherwise.
- Removing Blender previs is a later decision, after the user has compared the
  two on real scenes.
