# 0132 Record Extra Camera Coverage In Staging

Date: 2026-11-08

Status: accepted

Extends [ADR 0131](0131-stage-previs-in-studio.md). Applies
[ADR 0098](0098-use-raw-clip-takes-and-independent-monitor-playback.md) and
[ADR 0099](0099-register-prepared-shot-plan-references.md). Implemented by plan
0252.

## Context

A staging held one line of cuts, and Record filmed only that path through the
cameras. On a set, each camera films the parts of the scene it is needed for
and usually more, so the editor has choices later. The director could not ask
for a close-up of the whisper without changing the cut. The timeline also grew
too tall to work on once cameras had rows of their own. And with several
previs videos, the director and the agent needed a plain way to agree which
one goes to AI video generation, which stays in the harness.

## Decision

- **Cuts plus extra coverage.** The staging keeps its cuts and gains an
  optional `coverage` list of `{ id, camera, startFrame, endFrame }` (end
  exclusive): stretches a camera also films. A camera's runs are its on-air
  spans merged with its coverage where they overlap or touch. Core rejects
  unknown cameras, frames outside the staging, duplicate ids and overlapping
  stretches of one camera (`CORE_STAGING_COVERAGE_INVALID`). There are no rules
  about which camera a cut may use.
- **One Record, a small set of videos.** A recording saves one revision
  holding the edit (the video filmed through the cuts) and one coverage video per camera run that has extra
  coverage, filmed whole through that camera. A run the cuts fully show gets no
  separate video; the agent excerpts it from the cut. Core accepts the upload
  only when the coverage videos match the staging exactly
  (`CORE_STAGING_RECORDING_COVERAGE_MISMATCH`) and every video has the right
  frames, size and rate; nothing is written otherwise. Blender revisions keep
  their single video.
- **Storage.** `shot_plan_previs_coverage_video` keeps each coverage video with
  its revision, camera key and label, frames and AssetFile.
  `shot_plan_clip.coverage_video_id` records which coverage video a clip was
  made from (null for the cut). Clip numbers stay unique per revision.
- **Names.** Core owns one formatter for the shared name: "Revision 2 · Edit"
  and "Revision 2 · Loukas close 24.0–30.0 s".
- **Timeline.** The Edit row, made of the cuts, leads the Cameras group, stays
  when that group folds, and is selected like a camera; its cuts are edited where they are
  drawn (insert, move, change camera, rename, delete). Cameras, Dialogue, and
  Cast and dressing fold to thin strips; selecting something opens its group,
  and the open groups are remembered in the browser. Studio can add a camera
  from the set view, duplicate, rename and delete cameras no cut or look uses.
  A camera's row draws its on-air parts solid and its extra coverage dashed;
  a stretch resizes at its ends and, when it does not touch the camera's
  on-air parts, slides. Coverage is added from the camera panel ("Add coverage
  from …", up to the next cut) or the row's right-click menu, which also
  removes coverage and cuts to the camera at the clicked moment.
- **Choosing a video.** The Previs tab shows a chip per video; the chosen
  revision and video are in the URL and in the Studio selection
  (`previsRevisionId`, `previsCoverageVideoId`), and `renku studio current`
  names the video. `renku project select --selection` opens one. Codex Desktop
  gets the `previs.video.choose` chooser panel; other hosts ask in chat with
  their options question. Generation stays in the harness; the previs
  reference in the review carries the video's name.

## Consequences

- The cut stays the main path to AI video. One-camera coverage sits beside it;
  generating a whole scene shot by shot remains an experiment.
- A recording renders more frames when coverage exists, so recording takes
  longer in proportion.
- Coverage that the cuts already show films nothing extra. Moving a cut can
  turn a stretch into extra coverage again, because coverage means "this
  camera also films here", independent of the cuts.
