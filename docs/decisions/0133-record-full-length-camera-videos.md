# 0133 Record Full-Length Camera Videos

Date: 2026-11-10

Status: accepted

Extends [ADR 0132](0132-record-extra-camera-coverage-in-staging.md).
Implemented by plan 0253.

## Context

ADR 0132 lets a camera film stretches beside the cuts, and one Record saves the
edit plus one video per camera run with extra coverage. Directors also want a
camera's angle across the whole scene, such as a master beside the edit,
without drawing a coverage stretch from the first frame to the last. The
Record dialog listed its videos as text lines among explainers, direction cue
counts and a description preview, so it was hard to see what one Record makes.

## Decision

- **Full length is saved on the camera.** `StagingCamera.fullLength?: boolean`
  means the camera also films the whole staging as its own video. Omitted means
  false. It is part of the staging, so Studio's Record and the agent's
  `renku shot-plan staging record` make the same videos from the saved staging.
- **Core decides the videos.** `stagingCoverageSpans` gives a full-length
  camera one span from 0 to `frameCount` in place of its runs with extra
  coverage. A camera the cuts keep on air for the whole staging
  (`stagingCameraOnAirThroughout`) gets no span, because the edit is already
  that video. Its coverage stretches stay stored and come back into use when
  full length is turned off. Upload validation, the recorder and the CLI
  timeout already follow `stagingCoverageSpans`; there is no new diagnostic.
- **The timeline does not change.** Camera rows keep drawing on-air parts solid
  and extra coverage dashed. There is no recording marker for full length, as
  there is none for the edit or coverage.
- **The Record dialog lists the videos.** It shows one row per video (the
  edit, then core's spans) with a still, a name, a bar on the staging's clock
  and a duration. Full length is turned on or off only from its "Full-length
  video" menu, as a normal staging edit that saves and undoes like any other.
  The explainers, direction cue counts and description preview are gone.
- **Stills are decoration.** Studio renders small stills with the recorder's
  own stage renderer when the dialog opens. If WebGL cannot render them, the
  slots stay as placeholders and Record still works.

## Consequences

- A full-length camera adds a whole staging of frames to a recording, so
  recording takes longer in proportion.
- Revision storage and video names are unchanged: a full-length video is a
  `shot_plan_previs_coverage_video` from 0 to `frameCount`, named like any
  coverage video ("Revision 3 · The two men and the drawing 0.0–42.0 s").
